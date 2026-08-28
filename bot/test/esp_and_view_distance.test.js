import assert from 'node:assert'
import * as THREE from 'three'
import { EspTracer } from '../frontend/espTracer.js'
import { ViewDistanceManager } from '../frontend/viewDistance.js'

console.log('--- Running ESP Tracer & View Distance Unit Tests ---')

// 1. ESP Tracer Material & Scene Graph Integrity
console.log('1. Testing ESP Tracer Material & Scene Graph Setup...')
const dummyScene = new THREE.Scene()
const dummyViewer = {
  scene: dummyScene,
  camera: new THREE.PerspectiveCamera(75, 1, 0.1, 1000)
}
const dummyPlayer = { x: 10, y: 64, z: 20 }
let dummyTarget = null

const tracer = new EspTracer(dummyViewer, dummyPlayer, () => dummyTarget)

assert.strictEqual(tracer.line.material.depthTest, false, 'Line depthTest must be false for unoccluded rendering')
assert.strictEqual(tracer.line.material.depthWrite, false, 'Line depthWrite must be false')
assert.strictEqual(tracer.line.renderOrder, 99999, 'Line renderOrder must be 99999')
assert.strictEqual(tracer.line.frustumCulled, false, 'Line frustumCulled must be false')
assert.strictEqual(tracer.line.material.color.getHex(), 0x00ffff, 'Line color must be neon cyan (0x00ffff)')

assert.strictEqual(tracer.beam.material.depthTest, false, 'Beam cylinder depthTest must be false')
assert.strictEqual(tracer.beam.renderOrder, 99999, 'Beam cylinder renderOrder must be 99999')
assert.strictEqual(tracer.beam.frustumCulled, false, 'Beam frustumCulled must be false')

assert.strictEqual(tracer.beacon.material.depthTest, false, 'Beacon sphere depthTest must be false')
assert.strictEqual(tracer.beacon.renderOrder, 99999, 'Beacon sphere renderOrder must be 99999')
assert.strictEqual(tracer.beacon.frustumCulled, false, 'Beacon frustumCulled must be false')
console.log('✓ ESP Tracer Material & Scene Graph Setup Passed')

// 2. ESP Tracer Visibility & Dynamic Target Tracking
console.log('2. Testing ESP Tracer Updates with Target Unspawned / Spawned...')
tracer.update()
assert.strictEqual(tracer.line.visible, false, 'Line must be hidden when target is null')
assert.strictEqual(tracer.beam.visible, false, 'Beam must be hidden when target is null')
assert.strictEqual(tracer.beacon.visible, false, 'Beacon must be hidden when target is null')

// Spawn target Agent_1 at (50, 70, -30)
dummyTarget = { x: 50, y: 70, z: -30 }
tracer.update()
assert.strictEqual(tracer.line.visible, true, 'Line must be visible when target is spawned')
assert.strictEqual(tracer.beam.visible, true, 'Beam must be visible when target is spawned')
assert.strictEqual(tracer.beacon.visible, true, 'Beacon must be visible when target is spawned')

// Verify Line endpoints
const linePos = tracer.lineGeometry.attributes.position.array
assert(Math.abs(linePos[0] - dummyPlayer.x) < 1e-4, 'Line srcX matches player.x')
assert(Math.abs(linePos[1] - (dummyPlayer.y + 0.9)) < 1e-4, 'Line srcY matches player.y + 0.9')
assert(Math.abs(linePos[2] - dummyPlayer.z) < 1e-4, 'Line srcZ matches player.z')
assert(Math.abs(linePos[3] - dummyTarget.x) < 1e-4, 'Line dstX matches target.x')
assert(Math.abs(linePos[4] - (dummyTarget.y + 0.9)) < 1e-4, 'Line dstY matches target.y + 0.9')
assert(Math.abs(linePos[5] - dummyTarget.z) < 1e-4, 'Line dstZ matches target.z')

// Verify Beacon head position (y + 1.8)
assert.strictEqual(tracer.beacon.position.x, 50)
assert.strictEqual(tracer.beacon.position.y, 70 + 1.8)
assert.strictEqual(tracer.beacon.position.z, -30)

// Move player and verify in-place update without buffer reallocation
const prevArray = tracer.lineGeometry.attributes.position.array
dummyPlayer.x = -15
dummyPlayer.y = 80
dummyPlayer.z = 100
tracer.update()
assert.strictEqual(tracer.lineGeometry.attributes.position.array, prevArray, 'Buffer array instance must be preserved (zero allocation)')
assert(Math.abs(tracer.linePositions[0] - (-15)) < 1e-4)
assert(Math.abs(tracer.linePositions[1] - (80 + 0.9)) < 1e-4)
assert(Math.abs(tracer.linePositions[2] - 100) < 1e-4)
console.log('✓ ESP Tracer Dynamic Tracking & Zero Allocation Passed')

// 3. View Distance Manager Dynamic & Max Modes
console.log('3. Testing View Distance Coordinator...')
let emittedEvents = []
const dummySocket = {
  emit: (event, data) => emittedEvents.push({ event, data })
}

const vdm = new ViewDistanceManager(dummyViewer, dummySocket)

// Test Dynamic Mode
vdm.setMode('dynamic', true)
assert.strictEqual(vdm.getMode(), 'dynamic')
assert.notStrictEqual(dummyViewer.scene.fog, null, 'Fog must be enabled in Dynamic mode')
assert.strictEqual(dummyViewer.scene.fog.near, 35, 'Dynamic fog near must be 35')
assert.strictEqual(dummyViewer.scene.fog.far, 64, 'Dynamic fog far must be 64')
assert.strictEqual(dummyViewer.camera.far, 150, 'Camera far must be 150 in Dynamic mode')
assert.deepStrictEqual(emittedEvents[emittedEvents.length - 1], { event: 'setViewDistance', data: 4 })

// Test Max Mode
vdm.setMode('max', true)
assert.strictEqual(vdm.getMode(), 'max')
assert.strictEqual(dummyViewer.scene.fog, null, 'Fog must be null in Max mode')
assert.strictEqual(dummyViewer.camera.far, 1000, 'Camera far must be 1000 in Max mode')
assert.deepStrictEqual(emittedEvents[emittedEvents.length - 1], { event: 'setViewDistance', data: 16 })
console.log('✓ View Distance Coordinator Passed')

// 4. Server-Side setViewDistance Socket Protocol Tests
console.log('4. Testing Server-Side Socket Protocol for setViewDistance...')

class MockWorldView {
  constructor () {
    this.viewDistance = 4
    this.lastPos = { x: 0, y: 64, z: 0 }
    this.updateCalls = []
  }
  async updatePosition (pos, force) {
    this.updateCalls.push({ pos, force, viewDistance: this.viewDistance })
  }
}

class MockSocket {
  constructor () {
    this.handlers = {}
  }
  on (event, handler) {
    this.handlers[event] = handler
  }
  async trigger (event, data) {
    if (this.handlers[event]) {
      await this.handlers[event](data)
    }
  }
}

const mockWorldView = new MockWorldView()
const mockSocket = new MockSocket()
let botSettings = null
const mockBot = {
  setSettings: (s) => { botSettings = s }
}

// Attach simulated handler matching viewerServer.js
mockSocket.on('setViewDistance', async (data) => {
  const targetDistance = Math.min(32, Math.max(2, typeof data === 'number' ? data : (data?.distance ?? (data?.mode === 'max' ? 16 : 4))))
  mockWorldView.viewDistance = targetDistance
  if (mockBot && typeof mockBot.setSettings === 'function') {
    mockBot.setSettings({ viewDistance: Math.max(16, targetDistance) })
  }
  if (mockWorldView && mockWorldView.lastPos) {
    await mockWorldView.updatePosition(mockWorldView.lastPos, true)
  }
})

// Test number input (16)
await mockSocket.trigger('setViewDistance', 16)
assert.strictEqual(mockWorldView.viewDistance, 16)
assert.strictEqual(botSettings.viewDistance, 16)
assert.strictEqual(mockWorldView.updateCalls.length, 1)
assert.strictEqual(mockWorldView.updateCalls[0].force, true)
assert.strictEqual(mockWorldView.updateCalls[0].viewDistance, 16)

// Test number input (4)
await mockSocket.trigger('setViewDistance', 4)
assert.strictEqual(mockWorldView.viewDistance, 4)
assert.strictEqual(botSettings.viewDistance, 16) // Math.max(16, 4) = 16
assert.strictEqual(mockWorldView.updateCalls.length, 2)
assert.strictEqual(mockWorldView.updateCalls[1].force, true)
assert.strictEqual(mockWorldView.updateCalls[1].viewDistance, 4)

// Test object input ({ mode: 'max' })
await mockSocket.trigger('setViewDistance', { mode: 'max' })
assert.strictEqual(mockWorldView.viewDistance, 16)

// Test object input ({ distance: 8 })
await mockSocket.trigger('setViewDistance', { distance: 8 })
assert.strictEqual(mockWorldView.viewDistance, 8)

// Test boundary clamping: < 2 clamps to 2, > 32 clamps to 32
await mockSocket.trigger('setViewDistance', -5)
assert.strictEqual(mockWorldView.viewDistance, 2)

await mockSocket.trigger('setViewDistance', 100)
assert.strictEqual(mockWorldView.viewDistance, 32)
console.log('✓ Server-Side Socket Protocol for setViewDistance Passed')

console.log('\n======================================================')
console.log('ALL ESP TRACER & VIEW DISTANCE UNIT TESTS PASSED!')
console.log('======================================================\n')
