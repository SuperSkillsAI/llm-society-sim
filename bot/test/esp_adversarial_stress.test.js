import assert from 'node:assert'
import * as THREE from 'three'
import { EspTracer } from '../frontend/espTracer.js'

console.log('======================================================================')
console.log('   ADVERSARIAL ESP TRACER STRESS & EMPIRICAL VERIFICATION HARNESS    ')
console.log('======================================================================\n')

function createHeadlessViewer() {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000)
  return { scene, camera }
}

// ---------------------------------------------------------------------------
// SUITE 1: Extreme Coordinates & Fractional Float Accuracy
// ---------------------------------------------------------------------------
console.log('>>> [Suite 1] Testing Extreme & Boundary Coordinates...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 0, z: 0 }
  let target = { x: 0, y: 0, z: 0 }
  const tracer = new EspTracer(viewer, player, () => target)

  const testCoordinates = [
    // Standard and Minecraft boundaries
    { name: 'Origin (0,0,0)', p: { x: 0, y: 64, z: 0 }, t: { x: 0, y: 64, z: 0 } },
    { name: 'Build height limit (255)', p: { x: 100, y: 0, z: 100 }, t: { x: 100, y: 255, z: 100 } },
    { name: 'Sub-zero bedrock (-64)', p: { x: 0, y: -64, z: 0 }, t: { x: 10, y: -64, z: 20 } },
    // Extreme coordinates (+/- 10,000, +/- 100,000)
    { name: 'Far Positive (+10000)', p: { x: 10000, y: 128, z: 10000 }, t: { x: 10050, y: 130, z: 10050 } },
    { name: 'Far Negative (-10000)', p: { x: -10000, y: 64, z: -10000 }, t: { x: -10100, y: 80, z: -9950 } },
    { name: 'Antipodal Extremes (-10000 to +10000)', p: { x: -10000, y: -64, z: -10000 }, t: { x: 10000, y: 320, z: 10000 } },
    { name: 'Massive world extent (1e5)', p: { x: -100000.5, y: 500.25, z: 100000.75 }, t: { x: 100000.5, y: -200.75, z: -100000.25 } },
    // High-precision fractional floats
    { name: 'Fractional Micro-offsets', p: { x: 1.0000001, y: 64.123456, z: 2.9999999 }, t: { x: 1.0000009, y: 64.123459, z: 3.0000001 } },
    // Vertical alignment (pure Y axis, testing quaternion singular vectors)
    { name: 'Directly Above (+Y)', p: { x: 50, y: 10, z: 50 }, t: { x: 50, y: 200, z: 50 } },
    { name: 'Directly Below (-Y anti-parallel)', p: { x: 50, y: 200, z: 50 }, t: { x: 50, y: 10, z: 50 } },
    // Micro distances
    { name: 'Sub-millimeter distance (0.0005m)', p: { x: 10, y: 64, z: 10 }, t: { x: 10.0003, y: 64.0004, z: 10 } }
  ]

  for (const tc of testCoordinates) {
    player.x = tc.p.x
    player.y = tc.p.y
    player.z = tc.p.z
    target.x = tc.t.x
    target.y = tc.t.y
    target.z = tc.t.z

    tracer.update()

    const expectedSrcX = tc.p.x
    const expectedSrcY = tc.p.y + 0.9
    const expectedSrcZ = tc.p.z
    const expectedDstX = tc.t.x
    const expectedDstY = tc.t.y + 0.9
    const expectedDstZ = tc.t.z

    const pArray = tracer.lineGeometry.attributes.position.array
    assert(Math.abs(pArray[0] - expectedSrcX) < 1e-3, `${tc.name}: Line srcX mismatch`)
    assert(Math.abs(pArray[1] - expectedSrcY) < 1e-3, `${tc.name}: Line srcY mismatch`)
    assert(Math.abs(pArray[2] - expectedSrcZ) < 1e-3, `${tc.name}: Line srcZ mismatch`)
    assert(Math.abs(pArray[3] - expectedDstX) < 1e-3, `${tc.name}: Line dstX mismatch`)
    assert(Math.abs(pArray[4] - expectedDstY) < 1e-3, `${tc.name}: Line dstY mismatch`)
    assert(Math.abs(pArray[5] - expectedDstZ) < 1e-3, `${tc.name}: Line dstZ mismatch`)

    // Head beacon verification (y + 1.8)
    assert(Math.abs(tracer.beacon.position.x - tc.t.x) < 1e-3, `${tc.name}: Beacon X mismatch`)
    assert(Math.abs(tracer.beacon.position.y - (tc.t.y + 1.8)) < 1e-3, `${tc.name}: Beacon Y mismatch`)
    assert(Math.abs(tracer.beacon.position.z - tc.t.z) < 1e-3, `${tc.name}: Beacon Z mismatch`)

    // 3D Distance & Beam properties
    const dist = Math.hypot(expectedDstX - expectedSrcX, expectedDstY - expectedSrcY, expectedDstZ - expectedSrcZ)
    if (dist > 0.001) {
      assert.strictEqual(tracer.beam.visible, true, `${tc.name}: Beam should be visible for dist > 0.001`)
      assert(Math.abs(tracer.beam.scale.y - dist) < 1e-3, `${tc.name}: Beam scale.y should equal distance`)
      assert(!Number.isNaN(tracer.beam.quaternion.x) && !Number.isNaN(tracer.beam.quaternion.w), `${tc.name}: Beam quaternion must not contain NaN`)
    } else {
      assert.strictEqual(tracer.beam.visible, false, `${tc.name}: Beam should be hidden when dist <= 0.001`)
    }
  }

  console.log(`  ✓ Successfully verified ${testCoordinates.length} extreme & boundary coordinate scenarios`)
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// SUITE 2: Rapid Teleportation & Direction Inversion Stress (1,000 Ticks)
// ---------------------------------------------------------------------------
console.log('\n>>> [Suite 2] Testing Rapid Teleportation & Direction Inversion...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 64, z: 0 }
  let target = { x: 0, y: 64, z: 0 }
  const tracer = new EspTracer(viewer, player, () => target)

  const TELEPORT_CYCLES = 1000
  let nanDetected = false

  for (let i = 0; i < TELEPORT_CYCLES; i++) {
    // Alternating between far negative and far positive quadrants with high angular swings
    const sign = (i % 2 === 0) ? 1 : -1
    player.x = sign * (1000 + i * 2.5)
    player.y = (i % 3 === 0) ? -60 : ((i % 3 === 1) ? 64 : 250)
    player.z = -sign * (500 + i * 1.5)

    target.x = -sign * (2000 + i * 3.0)
    target.y = (i % 3 === 0) ? 300 : ((i % 3 === 1) ? 128 : -40)
    target.z = sign * (1500 + i * 2.0)

    tracer.update()

    const pArray = tracer.linePositions
    for (let j = 0; j < 6; j++) {
      if (Number.isNaN(pArray[j]) || !Number.isFinite(pArray[j])) nanDetected = true
    }
    if (Number.isNaN(tracer.beam.quaternion.x) || Number.isNaN(tracer.beam.quaternion.y) ||
        Number.isNaN(tracer.beam.quaternion.z) || Number.isNaN(tracer.beam.quaternion.w)) {
      nanDetected = true
    }
  }

  assert.strictEqual(nanDetected, false, 'No NaNs or non-finite values permitted during rapid teleportation')
  console.log(`  ✓ Executed ${TELEPORT_CYCLES} rapid teleportations across opposing quadrants without numerical instability`)
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// SUITE 3: Malformed, Null, NaN, Undefined, and Lifecycle Transitions
// ---------------------------------------------------------------------------
console.log('\n>>> [Suite 3] Testing Malformed Inputs & Target Lifecycle Fuzzing...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 10, y: 64, z: 20 }
  let target = null
  const tracer = new EspTracer(viewer, player, () => target)

  const adversarialTargets = [
    { desc: 'null target', val: null },
    { desc: 'undefined target', val: undefined },
    { desc: 'empty object {}', val: {} },
    { desc: 'partial object { x: 10 }', val: { x: 10 } },
    { desc: 'partial object { y: 64, z: 20 }', val: { y: 64, z: 20 } },
    { desc: 'NaN in X', val: { x: NaN, y: 64, z: 20 } },
    { desc: 'NaN in Y', val: { x: 10, y: NaN, z: 20 } },
    { desc: 'NaN in Z', val: { x: 10, y: 64, z: NaN } },
    { desc: 'Infinity in X', val: { x: Infinity, y: 64, z: 20 } },
    { desc: '-Infinity in Y', val: { x: 10, y: -Infinity, z: 20 } },
    { desc: 'String values', val: { x: '10', y: '64', z: '20' } },
    { desc: 'Nested object', val: { x: {}, y: [], z: null } }
  ]

  for (const at of adversarialTargets) {
    target = at.val
    tracer.update()
    assert.strictEqual(tracer.line.visible, false, `Line should be hidden for ${at.desc}`)
    assert.strictEqual(tracer.beam.visible, false, `Beam should be hidden for ${at.desc}`)
    assert.strictEqual(tracer.beacon.visible, false, `Beacon should be hidden for ${at.desc}`)
  }

  // Fuzzing 500 spawn / despawn / corrupt transitions
  console.log('  Testing 500 interleaved spawn/despawn/fuzz cycles...')
  for (let c = 0; c < 500; c++) {
    const isSpawned = (c % 3 === 0)
    const isCorrupt = (c % 3 === 1)
    if (isSpawned) {
      target = { x: 20 + c, y: 64 + (c % 10), z: 30 - c }
      tracer.update()
      assert.strictEqual(tracer.line.visible, true, `Cycle ${c}: Line should be visible`)
      assert.strictEqual(tracer.beacon.visible, true, `Cycle ${c}: Beacon should be visible`)
    } else if (isCorrupt) {
      target = { x: (c % 2 === 0 ? NaN : 10), y: (c % 2 === 1 ? Infinity : 20), z: undefined }
      tracer.update()
      assert.strictEqual(tracer.line.visible, false, `Cycle ${c}: Line should be hidden on corruption`)
    } else {
      target = null
      tracer.update()
      assert.strictEqual(tracer.line.visible, false, `Cycle ${c}: Line should be hidden on null`)
    }
  }

  console.log('  ✓ Malformed inputs, NaNs, infinities, and 500 spawn/despawn transitions handled flawlessly')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// SUITE 4: Unoccluded Material & Depth Hierarchy Properties
// ---------------------------------------------------------------------------
console.log('\n>>> [Suite 4] Testing Unoccluded Visibility Properties (depthTest: false, renderOrder: 99999)...')
{
  const viewer = createHeadlessViewer()
  const player = { x: 0, y: 64, z: 0 }
  const target = { x: 20, y: 64, z: 20 }
  const tracer = new EspTracer(viewer, player, () => target)

  const components = [
    { name: 'Tracer Line (THREE.Line)', obj: tracer.line, mat: tracer.lineMaterial },
    { name: 'Laser Beam (THREE.Mesh/Cylinder)', obj: tracer.beam, mat: tracer.beamMaterial },
    { name: 'Head Beacon (THREE.Mesh/Sphere)', obj: tracer.beacon, mat: tracer.beaconMaterial }
  ]

  for (const c of components) {
    assert.strictEqual(c.mat.depthTest, false, `${c.name} depthTest must be false for unoccluded wall-penetrating visibility`)
    assert.strictEqual(c.mat.depthWrite, false, `${c.name} depthWrite must be false to avoid corrupting scene z-buffer`)
    assert.strictEqual(c.mat.transparent, true, `${c.name} transparent must be true`)
    assert.strictEqual(c.obj.renderOrder, 99999, `${c.name} renderOrder must be 99999 for overlay precedence`)
    assert.strictEqual(c.obj.frustumCulled, false, `${c.name} frustumCulled must be false to prevent viewport clipping`)
    assert.strictEqual(c.mat.color.getHex(), 0x00ffff, `${c.name} color must be neon cyan (0x00ffff)`)
  }

  console.log('  ✓ All 3 visual components strictly conform to unoccluded rendering specifications')
  tracer.dispose()
}

// ---------------------------------------------------------------------------
// SUITE 5: 10,000 Simulated Frame Ticks Allocation & Tracking Stress Harness
// ---------------------------------------------------------------------------
console.log('\n>>> [Suite 5] Executing 10,000 Simulated Frame Ticks Allocation & Accuracy Stress Harness...')
{
  const viewer = createHeadlessViewer()
  const player = { x: -50.0, y: 64.0, z: 30.0 }
  const target = { x: 100.0, y: 70.0, z: -80.0 }
  const tracer = new EspTracer(viewer, player, () => target)

  const initialBuffer = tracer.linePositions.buffer
  const initialLineGeometry = tracer.lineGeometry
  const initialLinePosAttr = tracer.linePosAttr
  const initialLineMaterial = tracer.lineMaterial
  const initialBeamGeometry = tracer.beamGeometry
  const initialBeamMaterial = tracer.beamMaterial
  const initialBeaconGeometry = tracer.beaconGeometry
  const initialBeaconMaterial = tracer.beaconMaterial

  const TICKS = 10000
  let maxPositionDelta = 0

  // Warm up V8 JIT
  for (let w = 0; w < 500; w++) {
    tracer.update()
  }

  // Force GC if available or record baseline
  if (global.gc) global.gc()
  const memStart = process.memoryUsage().heapUsed

  const tStart = performance.now()

  for (let frame = 0; frame < TICKS; frame++) {
    // Dynamic continuous movement simulating 60 FPS gameplay
    const angle = frame * 0.01
    player.x = Math.sin(angle) * 150
    player.y = 64 + Math.sin(angle * 2) * 20
    player.z = Math.cos(angle) * 150

    target.x = Math.cos(angle * 1.5) * 200
    target.y = 70 + Math.cos(angle * 0.5) * 15
    target.z = Math.sin(angle * 1.5) * 200

    tracer.update()

    // Endpoint tracking accuracy check
    const expectedSrcX = player.x
    const expectedSrcY = player.y + 0.9
    const expectedSrcZ = player.z
    const expectedDstX = target.x
    const expectedDstY = target.y + 0.9
    const expectedDstZ = target.z

    const p = tracer.linePositions
    const d0 = Math.abs(p[0] - expectedSrcX)
    const d1 = Math.abs(p[1] - expectedSrcY)
    const d2 = Math.abs(p[2] - expectedSrcZ)
    const d3 = Math.abs(p[3] - expectedDstX)
    const d4 = Math.abs(p[4] - expectedDstY)
    const d5 = Math.abs(p[5] - expectedDstZ)

    const frameMaxDelta = Math.max(d0, d1, d2, d3, d4, d5)
    if (frameMaxDelta > maxPositionDelta) maxPositionDelta = frameMaxDelta

    // Invariant checks on object identities (zero reallocation)
    assert.strictEqual(tracer.linePositions.buffer, initialBuffer, `Frame ${frame}: Buffer reallocated!`)
    assert.strictEqual(tracer.lineGeometry, initialLineGeometry, `Frame ${frame}: Line geometry recreated!`)
    assert.strictEqual(tracer.linePosAttr, initialLinePosAttr, `Frame ${frame}: BufferAttribute recreated!`)
    assert.strictEqual(tracer.lineMaterial, initialLineMaterial, `Frame ${frame}: Line material recreated!`)
    assert.strictEqual(tracer.beamGeometry, initialBeamGeometry, `Frame ${frame}: Beam geometry recreated!`)
    assert.strictEqual(tracer.beamMaterial, initialBeamMaterial, `Frame ${frame}: Beam material recreated!`)
    assert.strictEqual(tracer.beaconGeometry, initialBeaconGeometry, `Frame ${frame}: Beacon geometry recreated!`)
    assert.strictEqual(tracer.beaconMaterial, initialBeaconMaterial, `Frame ${frame}: Beacon material recreated!`)
  }

  const tEnd = performance.now()
  const durationMs = tEnd - tStart
  const timePerTickUs = (durationMs / TICKS) * 1000

  const memEnd = process.memoryUsage().heapUsed
  const heapDeltaKb = (memEnd - memStart) / 1024

  console.log(`  Completed ${TICKS} frames in ${durationMs.toFixed(2)}ms (${timePerTickUs.toFixed(2)} µs/frame)`)
  console.log(`  Max endpoint floating point deviation: ${maxPositionDelta.toExponential(4)}m (well below 1e-4 tolerance)`)
  console.log(`  Heap delta across ${TICKS} ticks: ${heapDeltaKb.toFixed(2)} KB`)
  console.log('  ✓ 100% Zero Buffer/Geometry/Material Reallocations over 10,000 frames')

  assert(maxPositionDelta < 1e-4, `Max position delta (${maxPositionDelta}) exceeded tolerance`)
  tracer.dispose()
}

console.log('\n======================================================================')
console.log('   🎉 ALL ADVERSARIAL CHALLENGE STRESS TESTS PASSED WITH 100% ACCURACY')
console.log('======================================================================\n')
