import assert from 'node:assert'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const { ViewRect, chunkPos } = require('prismarine-viewer/viewer/lib/simpleUtils')

console.log('--- Running Tier 1: Unit & Vector Math Tests ---')

// ---------------------------------------------------------------------------
// 1. Vector Math & Entity Center Offsets
// ---------------------------------------------------------------------------
console.log('1. Testing Vector Math & Entity Center Offsets...')

function calculateEntityCenter(pos) {
  return {
    x: pos.x,
    y: pos.y + 0.9, // 1.8m height / 2 = 0.9m center offset
    z: pos.z
  }
}

function calculateMidpoint(p1, p2) {
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
    z: (p1.z + p2.z) / 2
  }
}

function calculateDistance3D(p1, p2) {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const dz = p2.z - p1.z
  return Math.hypot(dx, dy, dz)
}

function calculateDistance2D(p1, p2) {
  const dx = p2.x - p1.x
  const dz = p2.z - p1.z
  return Math.hypot(dx, dz)
}

function calculateDirectionVector(p1, p2) {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const dz = p2.z - p1.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist === 0) {
    return { x: 0, y: 0, z: 0, dist: 0 }
  }
  return {
    x: dx / dist,
    y: dy / dist,
    z: dz / dist,
    dist
  }
}

// Test 1.1: Co-located player and agent
const pOrigin = { x: 0, y: 64, z: 0 }
const aOrigin = { x: 0, y: 64, z: 0 }
const c1 = calculateEntityCenter(pOrigin)
const c2 = calculateEntityCenter(aOrigin)
assert.deepStrictEqual(c1, { x: 0, y: 64.9, z: 0 }, 'Entity center must add 0.9 to Y')
assert.deepStrictEqual(c2, { x: 0, y: 64.9, z: 0 }, 'Entity center must add 0.9 to Y')
assert.strictEqual(calculateDistance3D(c1, c2), 0, 'Distance between co-located entities must be 0')
const dir0 = calculateDirectionVector(c1, c2)
assert.strictEqual(dir0.dist, 0, 'Zero distance direction must have dist = 0')
assert.strictEqual(dir0.x, 0, 'Zero vector must not produce NaN')
assert.strictEqual(dir0.y, 0, 'Zero vector must not produce NaN')
assert.strictEqual(dir0.z, 0, 'Zero vector must not produce NaN')

// Test 1.2: Horizontal separation (3-4-5 triangle scaled: dx=30, dz=40 -> dist=50)
const playerPos = { x: 10, y: 64, z: 20 }
const agentPos = { x: 40, y: 64, z: 60 }
const pCenter = calculateEntityCenter(playerPos)
const aCenter = calculateEntityCenter(agentPos)
assert.deepStrictEqual(pCenter, { x: 10, y: 64.9, z: 20 })
assert.deepStrictEqual(aCenter, { x: 40, y: 64.9, z: 60 })

const dist3D = calculateDistance3D(pCenter, aCenter)
const dist2D = calculateDistance2D(pCenter, aCenter)
assert.strictEqual(dist3D, 50, '3D distance must be exactly 50')
assert.strictEqual(dist2D, 50, '2D horizontal distance must be exactly 50')

const mid = calculateMidpoint(pCenter, aCenter)
assert.deepStrictEqual(mid, { x: 25, y: 64.9, z: 40 }, 'Midpoint must be at (25, 64.9, 40)')

const dir = calculateDirectionVector(pCenter, aCenter)
assert.strictEqual(dir.dist, 50)
assert.strictEqual(dir.x, 30 / 50)
assert.strictEqual(dir.y, 0)
assert.strictEqual(dir.z, 40 / 50)

// Test 1.3: Vertical elevation change
const pLow = { x: 0, y: 10, z: 0 }
const aHigh = { x: 0, y: 46, z: 0 }
const pLowCenter = calculateEntityCenter(pLow)
const aHighCenter = calculateEntityCenter(aHigh)
assert.strictEqual(calculateDistance3D(pLowCenter, aHighCenter), 36, 'Pure vertical distance must be 36')
assert.strictEqual(calculateDistance2D(pLowCenter, aHighCenter), 0, 'Horizontal distance must be 0')
const midVertical = calculateMidpoint(pLowCenter, aHighCenter)
assert.deepStrictEqual(midVertical, { x: 0, y: 28.9, z: 0 }, 'Vertical midpoint must be (0, 28.9, 0)')

// Test 1.4: Arbitrary floating point coords with negative values
const pNeg = { x: -52.5, y: 64.0, z: 36.2 }
const aNeg = { x: 12.3, y: 70.1, z: -45.8 }
const pNegCenter = calculateEntityCenter(pNeg)
const aNegCenter = calculateEntityCenter(aNeg)
const expectedDist = Math.sqrt((-52.5 - 12.3) ** 2 + (64.0 - 70.1) ** 2 + (36.2 - (-45.8)) ** 2)
const actualDist = calculateDistance3D(pNegCenter, aNegCenter)
assert(Math.abs(actualDist - expectedDist) < 1e-6, `Calculated distance ${actualDist} should match expected ${expectedDist}`)

console.log('✓ Vector Math & Entity Center Offsets Passed')

// ---------------------------------------------------------------------------
// 2. Chunk Coordinate & ViewRect Bounding Box Math
// ---------------------------------------------------------------------------
console.log('2. Testing Chunk Coordinates & ViewRect Bounds...')

// Test chunkPos coordinate conversion
assert.deepStrictEqual(chunkPos({ x: 0, z: 0 }), [0, 0])
assert.deepStrictEqual(chunkPos({ x: 15.9, z: 15.9 }), [0, 0])
assert.deepStrictEqual(chunkPos({ x: 16, z: 16 }), [1, 1])
assert.deepStrictEqual(chunkPos({ x: 31, z: 31 }), [1, 1])
assert.deepStrictEqual(chunkPos({ x: 32, z: 32 }), [2, 2])
assert.deepStrictEqual(chunkPos({ x: -0.1, z: -0.1 }), [-1, -1])
assert.deepStrictEqual(chunkPos({ x: -16.0, z: -16.0 }), [-1, -1])
assert.deepStrictEqual(chunkPos({ x: -16.1, z: -16.1 }), [-2, -2])
assert.deepStrictEqual(chunkPos({ x: -500, z: 300 }), [-32, 18])

// Test ViewRect radius = 4 (Dynamic mode)
const viewRectDynamic = new ViewRect(0, 0, 4)
assert.strictEqual(viewRectDynamic.x0, -4)
assert.strictEqual(viewRectDynamic.x1, 4)
assert.strictEqual(viewRectDynamic.z0, -4)
assert.strictEqual(viewRectDynamic.z1, 4)

// Points inside radius 4 ViewRect: x0 < x <= x1 && z0 < z <= z1
assert.strictEqual(viewRectDynamic.contains(0, 0), true, '(0,0) must be contained in radius 4')
assert.strictEqual(viewRectDynamic.contains(4, 4), true, '(4,4) must be contained in radius 4')
assert.strictEqual(viewRectDynamic.contains(-3, -3), true, '(-3,-3) must be contained in radius 4')
assert.strictEqual(viewRectDynamic.contains(1, -2), true, '(1,-2) must be contained in radius 4')

// Points outside radius 4 ViewRect
assert.strictEqual(viewRectDynamic.contains(-4, 0), false, '(-4,0) is on lower bound x0, so outside')
assert.strictEqual(viewRectDynamic.contains(5, 0), false, '(5,0) exceeds x1')
assert.strictEqual(viewRectDynamic.contains(0, 5), false, '(0,5) exceeds z1')
assert.strictEqual(viewRectDynamic.contains(5, 5), false, '(5,5) exceeds both bounds')
assert.strictEqual(viewRectDynamic.contains(16, 16), false, '(16,16) is far outside radius 4')

// Count total chunks inside radius 4 ViewRect
let countDynamic = 0
for (let x = -10; x <= 10; x++) {
  for (let z = -10; z <= 10; z++) {
    if (viewRectDynamic.contains(x, z)) countDynamic++
  }
}
assert.strictEqual(countDynamic, 8 * 8, 'Radius 4 ViewRect must contain exactly 64 chunks')

// Test ViewRect radius = 16 (Max mode)
const viewRectMax = new ViewRect(0, 0, 16)
assert.strictEqual(viewRectMax.x0, -16)
assert.strictEqual(viewRectMax.x1, 16)
assert.strictEqual(viewRectMax.z0, -16)
assert.strictEqual(viewRectMax.z1, 16)

// Points inside radius 16 that were OUTSIDE radius 4
assert.strictEqual(viewRectMax.contains(5, 5), true, '(5,5) must be contained in radius 16')
assert.strictEqual(viewRectMax.contains(10, -8), true, '(10,-8) must be contained in radius 16')
assert.strictEqual(viewRectMax.contains(16, 16), true, '(16,16) must be contained in radius 16')
assert.strictEqual(viewRectMax.contains(-15, -15), true, '(-15,-15) must be contained in radius 16')

// Points outside radius 16
assert.strictEqual(viewRectMax.contains(-16, 0), false, '(-16,0) is on lower bound x0')
assert.strictEqual(viewRectMax.contains(17, 0), false, '(17,0) exceeds x1')
assert.strictEqual(viewRectMax.contains(0, 17), false, '(0,17) exceeds z1')

// Count total chunks inside radius 16 ViewRect
let countMax = 0
for (let x = -30; x <= 30; x++) {
  for (let z = -30; z <= 30; z++) {
    if (viewRectMax.contains(x, z)) countMax++
  }
}
assert.strictEqual(countMax, 32 * 32, 'Radius 16 ViewRect must contain exactly 1024 chunks')

// Test Offset Center ViewRect
const offsetRect = new ViewRect(6, -13, 4)
assert.strictEqual(offsetRect.x0, 2)
assert.strictEqual(offsetRect.x1, 10)
assert.strictEqual(offsetRect.z0, -17)
assert.strictEqual(offsetRect.z1, -9)
assert.strictEqual(offsetRect.contains(6, -13), true, 'Center chunk must be contained')
assert.strictEqual(offsetRect.contains(10, -9), true, 'Top right boundary chunk must be contained')
assert.strictEqual(offsetRect.contains(2, -13), false, 'Lower x boundary chunk must not be contained')

console.log('✓ Chunk Coordinates & ViewRect Bounds Passed')

// ---------------------------------------------------------------------------
// 3. View Distance Clamping & Mode Translation
// ---------------------------------------------------------------------------
console.log('3. Testing View Distance Clamping & Mode Parsing...')

function clampViewDistance(dist) {
  const num = typeof dist === 'number' ? dist : parseInt(dist, 10)
  if (Number.isNaN(num)) return 4
  return Math.max(2, Math.min(32, Math.round(num)))
}

function parseViewDistancePayload(payload) {
  if (typeof payload === 'number') {
    return clampViewDistance(payload)
  }
  if (typeof payload === 'string') {
    if (payload.toLowerCase() === 'dynamic') return 4
    if (payload.toLowerCase() === 'max') return 16
    return clampViewDistance(payload)
  }
  if (payload && typeof payload === 'object') {
    if (typeof payload.distance === 'number') {
      return clampViewDistance(payload.distance)
    }
    if (payload.mode === 'dynamic') return 4
    if (payload.mode === 'max') return 16
  }
  return 4
}

assert.strictEqual(clampViewDistance(-10), 2, 'Negative distance must clamp to min 2')
assert.strictEqual(clampViewDistance(0), 2, 'Zero distance must clamp to min 2')
assert.strictEqual(clampViewDistance(1), 2, 'Distance 1 must clamp to min 2')
assert.strictEqual(clampViewDistance(2), 2, 'Distance 2 is valid min')
assert.strictEqual(clampViewDistance(4), 4, 'Distance 4 is valid dynamic')
assert.strictEqual(clampViewDistance(8), 8, 'Distance 8 is valid intermediate')
assert.strictEqual(clampViewDistance(16), 16, 'Distance 16 is valid max')
assert.strictEqual(clampViewDistance(32), 32, 'Distance 32 is valid max clamp')
assert.strictEqual(clampViewDistance(100), 32, 'Distance 100 must clamp to max 32')
assert.strictEqual(clampViewDistance(4.7), 5, 'Floating point distance should round to integer')
assert.strictEqual(clampViewDistance(NaN), 4, 'NaN should fallback safely to default 4')

assert.strictEqual(parseViewDistancePayload('dynamic'), 4)
assert.strictEqual(parseViewDistancePayload('max'), 16)
assert.strictEqual(parseViewDistancePayload({ mode: 'dynamic' }), 4)
assert.strictEqual(parseViewDistancePayload({ mode: 'max' }), 16)
assert.strictEqual(parseViewDistancePayload({ distance: 16, mode: 'max' }), 16)
assert.strictEqual(parseViewDistancePayload({ distance: 4, mode: 'dynamic' }), 4)
assert.strictEqual(parseViewDistancePayload(16), 16)
assert.strictEqual(parseViewDistancePayload(4), 4)
assert.strictEqual(parseViewDistancePayload(null), 4)

console.log('✓ View Distance Clamping & Mode Parsing Passed')

// ---------------------------------------------------------------------------
// 4. Zero-Allocation Float32 Buffer Updating
// ---------------------------------------------------------------------------
console.log('4. Testing Zero-Allocation Float32 Buffer Updating...')

// Emulate THREE.BufferAttribute position array for 2 vertices (6 floats)
const positionArray = new Float32Array(6)

function updateTracerBuffer(array, p1, p2) {
  // Source vertex
  array[0] = p1.x
  array[1] = p1.y + 0.9
  array[2] = p1.z
  // Target vertex
  array[3] = p2.x
  array[4] = p2.y + 0.9
  array[5] = p2.z
}

// Initial state
const pStart = { x: 0, y: 64, z: 0 }
const aStart = { x: 10, y: 64, z: 20 }
updateTracerBuffer(positionArray, pStart, aStart)
assert.strictEqual(positionArray[0], 0)
assert.strictEqual(positionArray[1], 64.9000015258789) // 32-bit float representation of 64.9
assert.strictEqual(positionArray[2], 0)
assert.strictEqual(positionArray[3], 10)
assert.strictEqual(positionArray[4], 64.9000015258789)
assert.strictEqual(positionArray[5], 20)

// Simulate 1000 animation frames updating in-place
const originalBufferRef = positionArray.buffer
for (let frame = 1; frame <= 1000; frame++) {
  pStart.x += 0.05
  pStart.z += 0.02
  aStart.x -= 0.03
  aStart.z += 0.04
  updateTracerBuffer(positionArray, pStart, aStart)
  assert.strictEqual(positionArray.buffer, originalBufferRef, 'Buffer must never reallocate')
}

// Verify final frame values
assert(Math.abs(positionArray[0] - pStart.x) < 1e-4)
assert(Math.abs(positionArray[1] - (pStart.y + 0.9)) < 1e-4)
assert(Math.abs(positionArray[2] - pStart.z) < 1e-4)
assert(Math.abs(positionArray[3] - aStart.x) < 1e-4)
assert(Math.abs(positionArray[4] - (aStart.y + 0.9)) < 1e-4)
assert(Math.abs(positionArray[5] - aStart.z) < 1e-4)

console.log('✓ Zero-Allocation Float32 Buffer Updating Passed')

// ---------------------------------------------------------------------------
// 5. Head Beacon & Vertical Marker Offsets
// ---------------------------------------------------------------------------
console.log('5. Testing Head Beacon & Vertical Marker Offsets...')

function calculateHeadBeaconPosition(entityPos) {
  return {
    x: entityPos.x,
    y: entityPos.y + 1.8, // Top of entity head
    z: entityPos.z
  }
}

const botPos = { x: -15, y: 72, z: 80 }
const bodyCenter = calculateEntityCenter(botPos)
const headBeacon = calculateHeadBeaconPosition(botPos)

assert.deepStrictEqual(bodyCenter, { x: -15, y: 72.9, z: 80 })
assert.deepStrictEqual(headBeacon, { x: -15, y: 73.8, z: 80 })
assert.strictEqual(headBeacon.y - bodyCenter.y, 0.8999999999999915, 'Head beacon must be exactly 0.9m above body center')
assert.strictEqual(headBeacon.x, botPos.x, 'Head beacon X must align with entity')
assert.strictEqual(headBeacon.z, botPos.z, 'Head beacon Z must align with entity')

console.log('✓ Head Beacon & Vertical Marker Offsets Passed')

console.log('\n==========================================')
console.log('ALL TIER 1 UNIT MATH TESTS PASSED! (5/5)')
console.log('==========================================\n')
