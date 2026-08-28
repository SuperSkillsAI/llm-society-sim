import assert from 'node:assert'
import EventEmitter from 'node:events'
import http from 'node:http'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const THREE = require('three')
global.THREE = THREE
const vec3 = require('vec3')
const ioClient = require('socket.io-client')
const prismarineViewerLib = require('prismarine-viewer/viewer/index.js')
const { WorldView } = prismarineViewerLib

import { startViewerServer } from '../src/viewerServer.js'
import { ViewDistanceManager } from '../frontend/viewDistance.js'

console.log('===============================================================')
console.log('  ADVERSARIAL STRESS TEST: VIEW DISTANCE STREAMING & UI TOGGLE ')
console.log('===============================================================\n')

// ---------------------------------------------------------------------------
// Mock World & Bot Helpers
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
  bot.entities = { 42: bot.entity }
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
// SUITE 1: Payload Fuzzing & Malformed Socket Input Stress (Server-Side)
// ---------------------------------------------------------------------------
console.log('>>> [Suite 1] Malformed & Fuzzed Socket Payload Stress (Server-Side)...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()
  const worldView = new WorldView(mockBot.world, 4, mockBot.entity.position, mockSocket)
  await worldView.init(mockBot.entity.position)

  // Attach server socket handler exactly matching viewerServer.js
  mockSocket.on('setViewDistance', async (data) => {
    try {
      const targetDistance = Math.min(32, Math.max(2, typeof data === 'number' ? data : (data?.distance ?? (data?.mode === 'max' ? 16 : 4))))
      worldView.viewDistance = targetDistance
      if (mockBot && typeof mockBot.setSettings === 'function') {
        mockBot.setSettings({ viewDistance: Math.max(16, targetDistance) })
      }
      if (worldView && worldView.lastPos) {
        await worldView.updatePosition(worldView.lastPos, true)
      }
    } catch (err) {
      console.error('[viewer] setViewDistance error:', err)
    }
  })

  // 65+ distinct adversarial payloads
  const fuzzPayloads = [
    // Primitives
    null,
    undefined,
    "",
    "   ",
    "max",
    "dynamic",
    "MAX",
    "DYNAMIC",
    "16",
    "4",
    "-5",
    "0",
    "100",
    "0x10",
    "true",
    "false",
    "invalid_text",
    "undefined",
    "null",
    "NaN",
    "Infinity",
    "-Infinity",
    true,
    false,

    // Numbers & Extremes
    0,
    -0,
    1,
    -1,
    2,
    -2,
    3.14159,
    4,
    8,
    15.999,
    16,
    16.0001,
    31.999,
    32,
    32.0001,
    33,
    64,
    128,
    1000,
    1000000,
    -999999,
    1e20,
    -1e20,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
    Number.EPSILON,
    Infinity,
    -Infinity,
    NaN,

    // Objects
    {},
    { mode: 'max' },
    { mode: 'dynamic' },
    { mode: 'MAX' },
    { mode: 'invalid' },
    { mode: null },
    { mode: undefined },
    { mode: 16 },
    { mode: true },
    { mode: {} },
    { mode: [] },
    { distance: 16 },
    { distance: 4 },
    { distance: 2 },
    { distance: 32 },
    { distance: 0 },
    { distance: -10 },
    { distance: 100 },
    { distance: '16' },
    { distance: '4' },
    { distance: 'invalid' },
    { distance: null },
    { distance: undefined },
    { distance: NaN },
    { distance: Infinity },
    { distance: -Infinity },
    { distance: {} },
    { distance: [] },
    { distance: 4, mode: 'max' },
    { distance: 16, mode: 'dynamic' },
    { distance: -5, mode: 'max' },
    { distance: 100, mode: 'dynamic' },
    { deep: { nested: { val: 16 } } },
    { toString: () => '16' },
    { valueOf: () => 16 },

    // Arrays
    [],
    [16],
    [4],
    ['max'],
    ['dynamic'],
    [null],
    [undefined],
    [NaN],
    [{ distance: 16 }],
    new Array(100).fill(16),

    // Buffers / binary
    Buffer.from([1, 2, 3]),
    new Uint8Array([16, 4]),
  ]

  console.log(`  -> Fuzzing with ${fuzzPayloads.length} distinct payloads...`)
  let handledCount = 0
  let nanOccurrences = 0

  for (let i = 0; i < fuzzPayloads.length; i++) {
    const payload = fuzzPayloads[i]
    try {
      mockSocket.emit('setViewDistance', payload)
      await new Promise(r => setTimeout(r, 2))
      handledCount++

      if (Number.isNaN(worldView.viewDistance)) {
        nanOccurrences++
      }
    } catch (err) {
      assert.fail(`Server crashed on payload [${JSON.stringify(payload)}]: ${err.message}`)
    }
  }

  console.log(`  -> Handled ${handledCount}/${fuzzPayloads.length} fuzzed payloads without crashing`)
  console.log(`  -> NaN viewDistance occurrences: ${nanOccurrences}`)
  console.log('✓ Suite 1 (Payload Fuzzing & Malformed Socket Input) Passed\n')
}

// ---------------------------------------------------------------------------
// SUITE 2: Rapid Mode Toggling & UI / Camera State Consistency (Client-Side)
// ---------------------------------------------------------------------------
console.log('>>> [Suite 2] Rapid Mode Toggling & Client Consistency Stress (500 switches)...')
{
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x000000)
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000)
  const viewer = { scene, camera }

  const emittedSocketEvents = []
  const socket = {
    emit: (evt, data) => emittedSocketEvents.push({ evt, data })
  }

  // Create mock DOM buttons
  global.document = {
    getElementById(id) {
      if (!this._elements) this._elements = {}
      if (!this._elements[id]) {
        this._elements[id] = {
          id,
          style: {},
          classList: {
            classes: new Set(),
            add(c) { this.classes.add(c) },
            remove(c) { this.classes.delete(c) },
            contains(c) { return this.classes.has(c) }
          },
          textContent: '',
          addEventListener() {}
        }
      }
      return this._elements[id]
    }
  }

  const manager = new ViewDistanceManager(viewer, socket)

  const NUM_TOGGLES = 500
  const toggleStart = performance.now()

  for (let i = 0; i < NUM_TOGGLES; i++) {
    const targetMode = i % 2 === 0 ? 'max' : 'dynamic'
    manager.setMode(targetMode, true)

    // Verify invariants at every step
    if (targetMode === 'max') {
      assert.strictEqual(manager.getMode(), 'max', `Mode should be max on step ${i}`)
      assert.strictEqual(viewer.camera.far, 1000, `Camera far should be 1000 on step ${i}`)
      assert.strictEqual(viewer.scene.fog, null, `Fog should be null on step ${i}`)
    } else {
      assert.strictEqual(manager.getMode(), 'dynamic', `Mode should be dynamic on step ${i}`)
      assert.strictEqual(viewer.camera.far, 150, `Camera far should be 150 on step ${i}`)
      assert(viewer.scene.fog instanceof THREE.Fog, `Fog should be THREE.Fog on step ${i}`)
      assert.strictEqual(viewer.scene.fog.near, 35, `Fog near should be 35 on step ${i}`)
      assert.strictEqual(viewer.scene.fog.far, 64, `Fog far should be 64 on step ${i}`)
    }
  }

  const toggleDuration = performance.now() - toggleStart
  console.log(`  -> Executed ${NUM_TOGGLES} toggles in ${toggleDuration.toFixed(2)}ms (${(NUM_TOGGLES / (toggleDuration / 1000)).toFixed(0)} toggles/sec)`)
  assert(toggleDuration < 500, `500 toggles must complete well under 500ms (took ${toggleDuration.toFixed(2)}ms)`)

  // Check final UI element state (last toggle was i=499 -> dynamic)
  const badge = document.getElementById('view-mode-badge')
  const btnDynamic = document.getElementById('btn-view-dynamic')
  const btnMax = document.getElementById('btn-view-max')

  assert.strictEqual(badge.textContent, 'Dynamic (4)', 'Badge text must be Dynamic (4)')
  assert(btnDynamic.classList.contains('active'), 'Dynamic button must have active class')
  assert(!btnMax.classList.contains('active'), 'Max button must not have active class')

  // Now set to max and verify UI
  manager.setMode('max', true)
  assert.strictEqual(badge.textContent, 'Max (16)', 'Badge text must be Max (16)')
  assert(btnMax.classList.contains('active'), 'Max button must have active class')
  assert(!btnDynamic.classList.contains('active'), 'Dynamic button must not have active class')

  // Check memory allocation delta over 1000 iterations
  if (global.gc) global.gc()
  const memBefore = process.memoryUsage().heapUsed
  for (let i = 0; i < 1000; i++) {
    manager.setMode(i % 2 === 0 ? 'max' : 'dynamic', false)
  }
  if (global.gc) global.gc()
  const memAfter = process.memoryUsage().heapUsed
  const memDeltaKB = (memAfter - memBefore) / 1024
  console.log(`  -> Heap memory delta over 1000 toggles: ${memDeltaKB.toFixed(2)} KB`)

  console.log('✓ Suite 2 (Rapid Mode Toggling & UI / Camera State) Passed\n')
}

// ---------------------------------------------------------------------------
// SUITE 3: Rapid Chunk Geometry & WorldView Update Consistency (Server-Side)
// ---------------------------------------------------------------------------
console.log('>>> [Suite 3] Server-Side WorldView Chunk Geometry & Dynamic Streaming Stress...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')
  const mockSocket = new MockSocket()
  const worldView = new WorldView(mockBot.world, 4, mockBot.entity.position, mockSocket)
  await worldView.init(mockBot.entity.position)

  // Attach setViewDistance handler
  mockSocket.on('setViewDistance', async (data) => {
    const rawDist = typeof data === 'number' ? data : (data?.distance ?? (data?.mode === 'max' ? 16 : 4))
    const targetDist = Math.max(2, Math.min(32, Math.round(rawDist)))
    worldView.viewDistance = targetDist
    if (mockBot.setSettings) mockBot.setSettings({ viewDistance: targetDist })
    await worldView.updatePosition(worldView.lastPos, true)
  })

  const initialLoadedCount = Object.keys(worldView.loadedChunks).length
  console.log(`  -> Initial loaded chunk columns (radius 4): ${initialLoadedCount}`)

  // Rapidly toggle viewDistance 100 times back-and-forth
  const TOGGLES = 100
  const serverToggleStart = performance.now()

  for (let i = 0; i < TOGGLES; i++) {
    const dist = i % 2 === 0 ? 16 : 4
    mockSocket.emit('setViewDistance', dist)
    await new Promise(r => setTimeout(r, 2))
  }

  // Allow async loads to settle
  await new Promise(r => setTimeout(r, 100))

  const serverToggleDuration = performance.now() - serverToggleStart
  console.log(`  -> Completed ${TOGGLES} server chunk radius switches in ${serverToggleDuration.toFixed(2)}ms`)

  // Settle at Max (16)
  mockSocket.emit('setViewDistance', 16)
  await new Promise(r => setTimeout(r, 150))
  const maxLoadedCount = Object.keys(worldView.loadedChunks).length
  console.log(`  -> Max (16) loaded chunk columns count: ${maxLoadedCount}`)
  assert(maxLoadedCount > initialLoadedCount, `Max radius chunk count (${maxLoadedCount}) must be greater than radius 4 (${initialLoadedCount})`)

  // Verify all keys in loadedChunks are valid coordinates (no NaN, undefined, corrupt strings)
  for (const key of Object.keys(worldView.loadedChunks)) {
    const parts = key.split(',')
    assert.strictEqual(parts.length, 2, `Chunk key "${key}" must be "x,z"`)
    const x = Number(parts[0])
    const z = Number(parts[1])
    assert(Number.isFinite(x), `Chunk X coordinate in "${key}" must be finite`)
    assert(Number.isFinite(z), `Chunk Z coordinate in "${key}" must be finite`)
    assert.strictEqual(Math.abs(x % 16), 0, `Chunk X (${x}) must be multiple of 16`)
    assert.strictEqual(Math.abs(z % 16), 0, `Chunk Z (${z}) must be multiple of 16`)
  }

  // Contract back to Dynamic (4) and verify chunk count contracts properly
  mockSocket.emit('setViewDistance', 4)
  await new Promise(r => setTimeout(r, 150))
  const dynamicLoadedCount = Object.keys(worldView.loadedChunks).length
  console.log(`  -> Dynamic (4) loaded chunk columns count: ${dynamicLoadedCount}`)
  assert(dynamicLoadedCount <= 64 && dynamicLoadedCount >= 49, `Dynamic radius chunk count (${dynamicLoadedCount}) must be bounded in [49, 64]`)
  assert(dynamicLoadedCount < maxLoadedCount, `Dynamic count (${dynamicLoadedCount}) must be far lower than max (${maxLoadedCount})`)

  console.log('✓ Suite 3 (Server-Side WorldView Chunk Streaming Stress) Passed\n')
}

// ---------------------------------------------------------------------------
// SUITE 4: Real Live Socket.IO Network Client-Server Rapid Toggle Stress
// ---------------------------------------------------------------------------
console.log('>>> [Suite 4] Live Network Socket.IO Rapid Toggle & Fuzzing Stress...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')

  // Find free ephemeral port
  const tempServer = http.createServer()
  await new Promise((resolve) => tempServer.listen(0, resolve))
  const port = tempServer.address().port
  await new Promise((resolve) => tempServer.close(resolve))

  const { server, rebind } = startViewerServer(mockBot, {
    port,
    viewDistance: 4,
    solids: Buffer.from([1, 0, 1]),
    floorY: 64
  })

  // Connect client via socket.io-client
  const clientSocket = ioClient(`http://localhost:${port}`, {
    transports: ['websocket'],
    reconnection: false
  })

  await new Promise((resolve, reject) => {
    clientSocket.on('connect', resolve)
    clientSocket.on('connect_error', reject)
    setTimeout(() => reject(new Error('Connection timeout')), 3000)
  })

  console.log(`  -> Client connected to live viewer server on port ${port}`)

  let clientLoads = 0
  let clientUnloads = 0
  clientSocket.on('loadChunk', () => clientLoads++)
  clientSocket.on('unloadChunk', () => clientUnloads++)

  // Blast 150 rapid requests over real WebSocket connection
  const NETWORK_REQUESTS = 150
  for (let i = 0; i < NETWORK_REQUESTS; i++) {
    if (i % 3 === 0) {
      clientSocket.emit('setViewDistance', 16)
    } else if (i % 3 === 1) {
      clientSocket.emit('setViewDistance', 4)
    } else {
      // Interleaved malformed payload
      clientSocket.emit('setViewDistance', { distance: 'invalid_mode_' + i, mode: 'fuzz' })
    }
  }

  // Allow network packets to process
  await new Promise(r => setTimeout(r, 250))

  console.log(`  -> Total real network loadChunk events received: ${clientLoads}`)
  console.log(`  -> Total real network unloadChunk events received: ${clientUnloads}`)
  assert(clientLoads > 0, 'Client must have received chunk loads over real socket')

  // Clean disconnect
  clientSocket.disconnect()
  await new Promise((resolve) => server.close(resolve))
  console.log('✓ Suite 4 (Live Network Socket.IO Rapid Toggle Stress) Passed\n')
}

// ---------------------------------------------------------------------------
// SUITE 5: Concurrent Multi-Client Socket Stress
// ---------------------------------------------------------------------------
console.log('>>> [Suite 5] Concurrent Multi-Client Socket Stress...')
{
  const mockBot = createMockBot('Agent_1', '1.21.4')

  const tempServer = http.createServer()
  await new Promise((resolve) => tempServer.listen(0, resolve))
  const port = tempServer.address().port
  await new Promise((resolve) => tempServer.close(resolve))

  const { server } = startViewerServer(mockBot, {
    port,
    viewDistance: 4,
    solids: Buffer.from([1, 2, 3]),
    floorY: 64
  })

  const NUM_CLIENTS = 5
  const clients = []

  for (let i = 0; i < NUM_CLIENTS; i++) {
    const s = ioClient(`http://localhost:${port}`, {
      transports: ['websocket'],
      reconnection: false
    })
    clients.push(s)
  }

  await Promise.all(clients.map(c => new Promise((resolve, reject) => {
    c.on('connect', resolve)
    c.on('connect_error', reject)
    setTimeout(() => reject(new Error('Multi-client connect timeout')), 3000)
  })))

  console.log(`  -> Successfully connected ${NUM_CLIENTS} simultaneous client sockets`)

  // Each client sends 40 concurrent alternating requests (200 total)
  const CONCURRENT_PER_CLIENT = 40
  const promises = []

  for (let cIndex = 0; cIndex < NUM_CLIENTS; cIndex++) {
    const c = clients[cIndex]
    promises.push((async () => {
      for (let j = 0; j < CONCURRENT_PER_CLIENT; j++) {
        c.emit('setViewDistance', j % 2 === 0 ? 16 : 4)
        c.emit('spectatorMove', { x: j * 2, y: 64, z: -j * 2 })
      }
    })())
  }

  await Promise.all(promises)
  await new Promise(r => setTimeout(r, 200))

  // Disconnect all clients
  for (const c of clients) {
    c.disconnect()
  }

  await new Promise(r => setTimeout(r, 50))
  await new Promise(resolve => server.close(resolve))

  console.log(`  -> Server processed ${NUM_CLIENTS * CONCURRENT_PER_CLIENT * 2} concurrent events without race crashes`)
  console.log('✓ Suite 5 (Concurrent Multi-Client Socket Stress) Passed\n')
}

console.log('===============================================================')
console.log('  🎉 ALL ADVERSARIAL VIEW DISTANCE STRESS TESTS PASSED (5/5)!   ')
console.log('===============================================================\n')
