import assert from 'node:assert'
import EventEmitter from 'node:events'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

global.THREE = require('three')
const THREE = global.THREE

const { EspTracer } = require('../frontend/espTracer.js')

console.log('--- Running Tier 4: Scene Graph E2E Tests ---')

// ---------------------------------------------------------------------------
// Headless Three.js Scene & Viewer Mock
// ---------------------------------------------------------------------------
function createHeadlessViewer() {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x000000)
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000)
  camera.updateProjectionMatrix()

  return {
    scene,
    camera,
    entities: {
      entities: {}
    }
  }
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
// 1. ESP Tracer Line & Material Scene Graph Properties
// ---------------------------------------------------------------------------
console.log('1. Testing ESP Tracer Line & Material Properties...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 64, z: 0 }
  let targetPos = { x: 10, y: 64, z: 20 }
  const tracer = new EspTracer(viewer, player, () => targetPos)

  // Verify Line object properties
  assert(tracer.line instanceof THREE.Line, 'tracer.line must be an instance of THREE.Line')
  assert(tracer.line.geometry instanceof THREE.BufferGeometry, 'tracer line geometry must be THREE.BufferGeometry')
  assert.strictEqual(tracer.line.renderOrder, 99999, 'renderOrder must be 99999 for top-level overlay rendering')
  assert.strictEqual(tracer.line.frustumCulled, false, 'frustumCulled must be false so tracer is never culled off-screen')

  // Verify Line Material unoccluded neon shader properties
  assert.strictEqual(tracer.lineMaterial.depthTest, false, 'depthTest must be false for wall-penetrating ESP')
  assert.strictEqual(tracer.lineMaterial.depthWrite, false, 'depthWrite must be false')
  assert.strictEqual(tracer.lineMaterial.transparent, true, 'transparent must be true')
  assert.strictEqual(tracer.lineMaterial.color.getHex(), 0x00ffff, 'color must be neon cyan (0x00ffff)')

  // Verify 2-vertex, 6-float buffer attribute
  assert.strictEqual(tracer.linePositions.length, 6, 'linePositions must contain exactly 6 floats')
  assert.strictEqual(tracer.linePosAttr.count, 2, 'BufferAttribute must have 2 vertices')
  assert.strictEqual(tracer.linePosAttr.itemSize, 3, 'BufferAttribute itemSize must be 3')

  console.log('✓ ESP Tracer Line & Material Properties Passed')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// 2. 3D Laser Beam Mesh & Head Beacon Scene Graph Properties
// ---------------------------------------------------------------------------
console.log('2. Testing 3D Laser Beam & Head Beacon Objects...')
{
  const viewer = createHeadlessViewer()
  const player = { x: -5, y: 64, z: 10 }
  const targetPos = { x: 25, y: 64, z: 50 }
  const tracer = new EspTracer(viewer, player, () => targetPos)

  // Verify Beam Mesh
  assert(tracer.beam instanceof THREE.Mesh, 'tracer.beam must be a THREE.Mesh')
  assert(tracer.beam.geometry instanceof THREE.CylinderGeometry, 'beam geometry must be CylinderGeometry')
  assert.strictEqual(tracer.beam.renderOrder, 99999, 'beam renderOrder must be 99999')
  assert.strictEqual(tracer.beamMaterial.depthTest, false, 'beam depthTest must be false')
  assert.strictEqual(tracer.beamMaterial.depthWrite, false, 'beam depthWrite must be false')
  assert.strictEqual(tracer.beamMaterial.transparent, true, 'beam transparent must be true')
  assert.strictEqual(tracer.beamMaterial.color.getHex(), 0x00ffff, 'beam color must be 0x00ffff')

  // Verify Head Beacon Mesh
  assert(tracer.beacon instanceof THREE.Mesh, 'tracer.beacon must be a THREE.Mesh')
  assert(tracer.beacon.geometry instanceof THREE.SphereGeometry, 'beacon geometry must be SphereGeometry')
  assert.strictEqual(tracer.beacon.renderOrder, 99999, 'beacon renderOrder must be 99999')
  assert.strictEqual(tracer.beaconMaterial.depthTest, false, 'beacon depthTest must be false')
  assert.strictEqual(tracer.beaconMaterial.depthWrite, false, 'beacon depthWrite must be false')
  assert.strictEqual(tracer.beaconMaterial.transparent, true, 'beacon transparent must be true')
  assert.strictEqual(tracer.beaconMaterial.color.getHex(), 0x00ffff, 'beacon color must be 0x00ffff')

  // Verify scene attachment
  assert(viewer.scene.children.includes(tracer.line), 'tracer.line must be in scene')
  assert(viewer.scene.children.includes(tracer.beam), 'tracer.beam must be in scene')
  assert(viewer.scene.children.includes(tracer.beacon), 'tracer.beacon must be in scene')

  console.log('✓ 3D Laser Beam & Head Beacon Objects Passed')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// 3. Real-Time Dynamic Endpoint Synchronization & Transformations
// ---------------------------------------------------------------------------
console.log('3. Testing Real-Time Dynamic Endpoint Synchronization...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 10, y: 64, z: 20 }
  let targetPos = { x: 40, y: 64, z: 60 }
  const tracer = new EspTracer(viewer, player, () => targetPos)

  // Initial update
  tracer.update()

  assert.strictEqual(tracer.line.visible, true, 'line must be visible when target is active')
  assert.strictEqual(tracer.beam.visible, true, 'beam must be visible when target is active')
  assert.strictEqual(tracer.beacon.visible, true, 'beacon must be visible when target is active')

  // Source endpoints: player center (10, 64.9, 20)
  assert.strictEqual(tracer.linePositions[0], 10)
  assert(Math.abs(tracer.linePositions[1] - 64.9) < 1e-4)
  assert.strictEqual(tracer.linePositions[2], 20)

  // Target endpoints: agent center (40, 64.9, 60)
  assert.strictEqual(tracer.linePositions[3], 40)
  assert(Math.abs(tracer.linePositions[4] - 64.9) < 1e-4)
  assert.strictEqual(tracer.linePositions[5], 60)
  assert(tracer.linePosAttr.version > 0, 'BufferAttribute version must increment on needsUpdate = true')

  // Beam cylinder position at midpoint: (25, 64.9, 40)
  assert.strictEqual(tracer.beam.position.x, 25)
  assert(Math.abs(tracer.beam.position.y - 64.9) < 1e-4)
  assert.strictEqual(tracer.beam.position.z, 40)

  // Beam scale height: distance = 50
  assert(Math.abs(tracer.beam.scale.y - 50) < 1e-4, `Beam scale.y (${tracer.beam.scale.y}) must equal distance 50`)

  // Beacon position at head level: (40, 64 + 1.8, 60) = (40, 65.8, 60)
  assert.strictEqual(tracer.beacon.position.x, 40)
  assert(Math.abs(tracer.beacon.position.y - 65.8) < 1e-4)
  assert.strictEqual(tracer.beacon.position.z, 60)

  // Simulate 60 FPS motion over 60 frames
  for (let f = 1; f <= 60; f++) {
    player.x += 0.2
    player.z -= 0.1
    targetPos.x -= 0.3
    targetPos.z += 0.4
    targetPos.y += 0.05
    tracer.update()

    assert(Math.abs(tracer.linePositions[0] - player.x) < 1e-4)
    assert(Math.abs(tracer.linePositions[1] - (player.y + 0.9)) < 1e-4)
    assert(Math.abs(tracer.linePositions[2] - player.z) < 1e-4)
    assert(Math.abs(tracer.linePositions[3] - targetPos.x) < 1e-4)
    assert(Math.abs(tracer.linePositions[4] - (targetPos.y + 0.9)) < 1e-4)
    assert(Math.abs(tracer.linePositions[5] - targetPos.z) < 1e-4)
    assert(Math.abs(tracer.beacon.position.y - (targetPos.y + 1.8)) < 1e-4)
  }

  console.log('✓ Real-Time Dynamic Endpoint Synchronization Passed')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// 4. Target Visibility Transitions & Unloaded Target Graceful Fallback
// ---------------------------------------------------------------------------
console.log('4. Testing Target Visibility Transitions...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 64, z: 0 }
  let targetPos = null
  const tracer = new EspTracer(viewer, player, () => targetPos)

  // Target is null (e.g. Agent_1 has not spawned yet)
  tracer.update()
  assert.strictEqual(tracer.line.visible, false, 'line must be hidden when target is null')
  assert.strictEqual(tracer.beam.visible, false, 'beam must be hidden when target is null')
  assert.strictEqual(tracer.beacon.visible, false, 'beacon must be hidden when target is null')

  // Target spawns
  targetPos = { x: 50, y: 70, z: -30 }
  tracer.update()
  assert.strictEqual(tracer.line.visible, true, 'line must be shown when target spawns')
  assert.strictEqual(tracer.beam.visible, true, 'beam must be shown when target spawns')
  assert.strictEqual(tracer.beacon.visible, true, 'beacon must be shown when target spawns')

  // Target despawns / becomes invalid
  targetPos = { x: NaN, y: 70, z: 0 }
  tracer.update()
  assert.strictEqual(tracer.line.visible, false, 'line must hide on NaN coordinates')
  assert.strictEqual(tracer.beam.visible, false, 'beam must hide on NaN coordinates')
  assert.strictEqual(tracer.beacon.visible, false, 'beacon must hide on NaN coordinates')

  // Target reappears
  targetPos = { x: 10, y: 64, z: 10 }
  tracer.update()
  assert.strictEqual(tracer.line.visible, true, 'line must reappear when target valid')

  console.log('✓ Target Visibility Transitions Passed')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// 5. View Distance Mode Transitions: Camera Far Plane & Fog Behavior
// ---------------------------------------------------------------------------
console.log('5. Testing View Distance Camera Far Plane & Fog Behavior...')
{
  const viewer = createHeadlessViewer()
  const socket = new MockSocket()

  // Dynamic / Max coordinator logic
  function applyViewDistanceMode(viewerInstance, socketInstance, mode) {
    const isMax = mode === 'max' || mode === 16
    if (viewerInstance.scene) {
      if (isMax) {
        viewerInstance.scene.fog = null
      } else {
        const bg = viewerInstance.scene.background || new THREE.Color(0x000000)
        viewerInstance.scene.fog = new THREE.Fog(bg, 35, 64)
      }
    }
    if (viewerInstance.camera) {
      viewerInstance.camera.far = isMax ? 1000 : 150
      viewerInstance.camera.updateProjectionMatrix()
    }
    if (socketInstance) {
      socketInstance.emit('setViewDistance', isMax ? 16 : 4)
    }
  }

  // 5.1 Apply Dynamic mode
  applyViewDistanceMode(viewer, socket, 'dynamic')
  assert.strictEqual(viewer.camera.far, 150, 'Dynamic mode camera.far must be 150')
  assert(viewer.scene.fog instanceof THREE.Fog, 'Dynamic mode scene.fog must be THREE.Fog')
  assert.strictEqual(viewer.scene.fog.near, 35, 'Dynamic fog near distance must be 35')
  assert.strictEqual(viewer.scene.fog.far, 64, 'Dynamic fog far distance must be 64')
  assert.strictEqual(socket.getEvents('setViewDistance').slice(-1)[0][0], 4)

  // 5.2 Apply Max mode
  applyViewDistanceMode(viewer, socket, 'max')
  assert.strictEqual(viewer.camera.far, 1000, 'Max mode camera.far must be 1000')
  assert.strictEqual(viewer.scene.fog, null, 'Max mode scene.fog must be null for unclipped full-map view')
  assert.strictEqual(socket.getEvents('setViewDistance').slice(-1)[0][0], 16)

  // 5.3 Repeated toggles
  for (let i = 0; i < 10; i++) {
    applyViewDistanceMode(viewer, socket, i % 2 === 0 ? 'dynamic' : 'max')
  }
  assert.strictEqual(viewer.camera.far, 1000)
  assert.strictEqual(viewer.scene.fog, null)

  console.log('✓ View Distance Camera Far Plane & Fog Behavior Passed')
}

// ---------------------------------------------------------------------------
// 6. Scene Cleanup & Resource Disposal
// ---------------------------------------------------------------------------
console.log('6. Testing Scene Cleanup & Resource Disposal...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 64, z: 0 }
  const targetPos = { x: 10, y: 64, z: 10 }
  const tracer = new EspTracer(viewer, player, () => targetPos)

  assert(viewer.scene.children.includes(tracer.line))
  assert(viewer.scene.children.includes(tracer.beam))
  assert(viewer.scene.children.includes(tracer.beacon))

  tracer.dispose()

  assert(!viewer.scene.children.includes(tracer.line), 'line must be removed from scene after dispose')
  assert(!viewer.scene.children.includes(tracer.beam), 'beam must be removed from scene after dispose')
  assert(!viewer.scene.children.includes(tracer.beacon), 'beacon must be removed from scene after dispose')

  console.log('✓ Scene Cleanup & Resource Disposal Passed')
}

console.log('\n=============================================')
console.log('ALL TIER 4 SCENE GRAPH E2E TESTS PASSED! (6/6)')
console.log('=============================================\n')
