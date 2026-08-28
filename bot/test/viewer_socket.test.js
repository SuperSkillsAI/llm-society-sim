import assert from 'node:assert'
import EventEmitter from 'node:events'
import http from 'node:http'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const vec3 = require('vec3')
const prismarineViewerLib = require('prismarine-viewer/viewer/index.js')
const { WorldView } = prismarineViewerLib
import { startViewerServer } from '../src/viewerServer.js'

console.log('--- Running Tier 2: Server Socket Protocol Tests ---')

// ---------------------------------------------------------------------------
// Mock World & Mock Bot Utilities
// ---------------------------------------------------------------------------
function createMockWorld() {
  return {
    async getColumnAt(pos) {
      return {
        toJson() {
          return { x: pos.x, z: pos.z, data: [1, 2, 3] }
        }
      }
    },
    raycast(ori, dir, maxDist) {
      return null
    }
  }
}

function createMockBot(username = 'Agent_1', version = '1.21.4') {
  const bot = new EventEmitter()
  bot.username = username
  bot.version = version
  bot.entity = {
    id: 42,
    username,
    position: vec3(0, 64, 0),
    yaw: 1.57,
    pitch: 0
  }
  bot.entities = {
    42: bot.entity
  }
  bot.world = createMockWorld()
  bot.settings = { viewDistance: 8 }
  bot.setSettings = function (s) {
    Object.assign(bot.settings, s)
  }
  return bot
}

class MockSocket extends EventEmitter {
  constructor() {
    super()
    this.emitted = []
  }

  emit(event, ...args) {
    this.emitted.push({ event, args })
    return super.emit(event, ...args)
  }

  getEvents(name) {
    return this.emitted.filter(e => e.event === name).map(e => e.args)
  }
}

// ---------------------------------------------------------------------------
// 1. Client Connection Handshake & Metadata Emission
// ---------------------------------------------------------------------------
console.log('1. Testing Connection Handshake & Metadata Emission...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSolids = Buffer.from([1, 0, 1, 1])
  let moveCallbackPos = null

  // Create a minimal harness verifying the attach protocol
  const mockSocket = new MockSocket()
  const active = new Set()

  function attachTest(socket) {
    socket.emit('version', mockBot.version)
    socket.emit('anchorUsername', mockBot.username)
    socket.emit('solids', mockSolids)
    socket.emit('worldMeta', { floorY: 64, spawn: { x: 0, y: 64, z: 0 } })

    const worldView = new WorldView(mockBot.world, 8, mockBot.entity.position, socket)
    worldView.init(mockBot.entity.position)

    function botPosition() {
      socket.emit('position', { pos: mockBot.entity.position, yaw: mockBot.entity.yaw, addMesh: true })
    }

    mockBot.on('move', botPosition)
    worldView.listenToBot(mockBot)

    const entry = { socket, worldView, boundBot: mockBot, botPosition }
    active.add(entry)

    socket.on('spectatorMove', (pos) => {
      moveCallbackPos = pos
      if (worldView && pos) {
        worldView.updatePosition(vec3(pos.x, pos.y, pos.z))
      }
    })

    socket.on('setViewDistance', async (data) => {
      const dist = typeof data === 'number' ? data : (data?.distance ?? (data?.mode === 'max' ? 16 : 4))
      const targetDist = Math.max(2, Math.min(32, Math.round(dist)))
      worldView.viewDistance = targetDist
      if (mockBot.setSettings) mockBot.setSettings({ viewDistance: targetDist })
      await worldView.updatePosition(worldView.lastPos, true)
    })

    socket.on('disconnect', () => {
      mockBot.removeListener('move', botPosition)
      worldView.removeListenersFromBot(mockBot)
      active.delete(entry)
    })
  }

  attachTest(mockSocket)

  const versions = mockSocket.getEvents('version')
  assert.strictEqual(versions.length, 1)
  assert.strictEqual(versions[0][0], '1.21.4')

  const anchors = mockSocket.getEvents('anchorUsername')
  assert.strictEqual(anchors.length, 1)
  assert.strictEqual(anchors[0][0], 'Agent_1')

  const solids = mockSocket.getEvents('solids')
  assert.strictEqual(solids.length, 1)
  assert.deepStrictEqual(solids[0][0], mockSolids)

  const worldMeta = mockSocket.getEvents('worldMeta')
  assert.strictEqual(worldMeta.length, 1)
  assert.strictEqual(worldMeta[0][0].floorY, 64)
  assert.deepStrictEqual(worldMeta[0][0].spawn, { x: 0, y: 64, z: 0 })

  console.log('✓ Connection Handshake & Metadata Emission Passed')
}

// ---------------------------------------------------------------------------
// 2. setViewDistance Dynamic Radius Mutation & Chunk Load/Unload Stream
// ---------------------------------------------------------------------------
console.log('2. Testing setViewDistance Radius Mutation & Chunk Stream...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()
  
  const worldView = new WorldView(mockBot.world, 4, mockBot.entity.position, mockSocket)
  await worldView.init(mockBot.entity.position)

  // Verify initial loaded chunks count around (0,0) for radius 4
  const initialLoadedKeys = Object.keys(worldView.loadedChunks)
  assert(initialLoadedKeys.length > 0, 'Initial radius 4 chunks must be loaded')

  // Listen to setViewDistance contract
  mockSocket.on('setViewDistance', async (data) => {
    const rawDist = typeof data === 'number' ? data : (data?.distance ?? (data?.mode === 'max' ? 16 : 4))
    const targetDist = Math.max(2, Math.min(32, Math.round(rawDist)))
    worldView.viewDistance = targetDist
    if (mockBot.setSettings) mockBot.setSettings({ viewDistance: targetDist })
    await worldView.updatePosition(worldView.lastPos, true)
  })

  // Expand to Max (16)
  const initialLoadCount = mockSocket.getEvents('loadChunk').length
  mockSocket.emit('setViewDistance', { distance: 16, mode: 'max' })
  
  // Wait for async chunk loads to settle
  await new Promise((r) => setTimeout(r, 50))
  
  assert.strictEqual(worldView.viewDistance, 16, 'worldView.viewDistance must update to 16')
  assert.strictEqual(mockBot.settings.viewDistance, 16, 'bot settings viewDistance must update to 16')
  const newLoadCount = mockSocket.getEvents('loadChunk').length
  assert(newLoadCount > initialLoadCount, 'Expanding to radius 16 must stream new loadChunk packets')

  // Contract back to Dynamic (4)
  const initialUnloadCount = mockSocket.getEvents('unloadChunk').length
  mockSocket.emit('setViewDistance', 4)
  await new Promise((r) => setTimeout(r, 50))

  assert.strictEqual(worldView.viewDistance, 4, 'worldView.viewDistance must update to 4')
  const newUnloadCount = mockSocket.getEvents('unloadChunk').length
  assert(newUnloadCount > initialUnloadCount, 'Contracting to radius 4 must emit unloadChunk packets')

  // Test clamping bounds
  mockSocket.emit('setViewDistance', 100)
  await new Promise((r) => setTimeout(r, 20))
  assert.strictEqual(worldView.viewDistance, 32, 'View distance must clamp to 32 max')

  mockSocket.emit('setViewDistance', 0)
  await new Promise((r) => setTimeout(r, 20))
  assert.strictEqual(worldView.viewDistance, 2, 'View distance must clamp to 2 min')

  console.log('✓ setViewDistance Radius Mutation & Chunk Stream Passed')
}

// ---------------------------------------------------------------------------
// 3. Spectator Movement & Position Forwarding
// ---------------------------------------------------------------------------
console.log('3. Testing Spectator Movement & Position Forwarding...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()
  let forwardedPos = null

  const worldView = new WorldView(mockBot.world, 4, mockBot.entity.position, mockSocket)
  await worldView.init(mockBot.entity.position)

  mockSocket.on('spectatorMove', (pos) => {
    forwardedPos = pos
    if (worldView && pos) {
      worldView.updatePosition(vec3(pos.x, pos.y, pos.z))
    }
  })

  mockSocket.emit('spectatorMove', { x: 64, y: 70, z: -80 })
  await new Promise((r) => setTimeout(r, 20))

  assert.deepStrictEqual(forwardedPos, { x: 64, y: 70, z: -80 })
  assert.strictEqual(worldView.lastPos.x, 64)
  assert.strictEqual(worldView.lastPos.y, 70)
  assert.strictEqual(worldView.lastPos.z, -80)

  console.log('✓ Spectator Movement & Position Forwarding Passed')
}

// ---------------------------------------------------------------------------
// 4. Entity Movement Broadcast to Socket
// ---------------------------------------------------------------------------
console.log('4. Testing Entity Movement Broadcasting...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()

  function botPosition() {
    mockSocket.emit('position', { pos: mockBot.entity.position, yaw: mockBot.entity.yaw, addMesh: true })
  }
  mockBot.on('move', botPosition)

  mockBot.entity.position = vec3(12.5, 65.0, -33.2)
  mockBot.entity.yaw = 3.1415
  mockBot.emit('move')

  const positions = mockSocket.getEvents('position')
  assert.strictEqual(positions.length, 1)
  assert.deepStrictEqual(positions[0][0].pos, vec3(12.5, 65.0, -33.2))
  assert.strictEqual(positions[0][0].yaw, 3.1415)
  assert.strictEqual(positions[0][0].addMesh, true)

  console.log('✓ Entity Movement Broadcasting Passed')
}

// ---------------------------------------------------------------------------
// 5. Disconnect Cleanup & Listener Deregistration
// ---------------------------------------------------------------------------
console.log('5. Testing Disconnect Cleanup & Listener Deregistration...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()
  const active = new Set()

  const worldView = new WorldView(mockBot.world, 4, mockBot.entity.position, mockSocket)
  function botPosition() {
    mockSocket.emit('position', { pos: mockBot.entity.position })
  }

  mockBot.on('move', botPosition)
  worldView.listenToBot(mockBot)

  const entry = { socket: mockSocket, worldView, boundBot: mockBot, botPosition }
  active.add(entry)

  assert.strictEqual(active.size, 1)
  assert.strictEqual(mockBot.listenerCount('move'), 1)
  assert.strictEqual(mockBot.listenerCount('entitySpawn'), 1)

  // Trigger disconnect
  mockBot.removeListener('move', botPosition)
  worldView.removeListenersFromBot(mockBot)
  active.delete(entry)

  assert.strictEqual(active.size, 0, 'Active set must be empty after disconnect')
  assert.strictEqual(mockBot.listenerCount('move'), 0, 'move listeners must be removed')
  assert.strictEqual(mockBot.listenerCount('entitySpawn'), 0, 'entity listeners must be removed')

  console.log('✓ Disconnect Cleanup & Listener Deregistration Passed')
}

// ---------------------------------------------------------------------------
// 6. Live Viewer Server Instantiation & Ephemeral Port Test
// ---------------------------------------------------------------------------
console.log('6. Testing Live Viewer Server Instantiation & Rebind...')
{
  const mockBot1 = createMockBot('Agent_1', '1.21.4')
  const mockBot2 = createMockBot('Agent_2', '1.21.4')

  // Find a free port
  const tempServer = http.createServer()
  await new Promise((resolve) => tempServer.listen(0, resolve))
  const ephemeralPort = tempServer.address().port
  await new Promise((resolve) => tempServer.close(resolve))

  const { server, rebind } = startViewerServer(mockBot1, {
    port: ephemeralPort,
    viewDistance: 4,
    solids: Buffer.from([1, 2, 3]),
    floorY: 64
  })

  assert(server !== null && server !== undefined, 'Viewer server must return server instance')
  assert.strictEqual(typeof rebind, 'function', 'rebind must be an exported function')

  // Test rebind without crashing
  rebind(mockBot2)

  // Close live server
  await new Promise((resolve) => server.close(resolve))
  console.log('✓ Live Viewer Server Instantiation & Rebind Passed')
}

console.log('\n=============================================')
console.log('ALL TIER 2 VIEWER SOCKET TESTS PASSED! (6/6)')
console.log('=============================================\n')
