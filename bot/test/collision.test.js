import assert from 'node:assert'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

import {
  WorldCollision,
  ChunkWorld,
  isSolidState,
  isBottomSlab,
  packKey
} from '../frontend/collision.js'

const Chunks = require('prismarine-chunk')
const Chunk = Chunks('1.21.4')
const { Vec3 } = require('vec3')
const mcData = require('minecraft-data')('1.21.4')

console.log('--- Running Collision Physics Tests ---')

// 1. Test Block Solidity Classifications
console.log('1. Testing Block Solidity Classifications...');
assert.strictEqual(isSolidState(0), false, 'Air must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['air'].defaultState), false, 'Air state must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['cave_air'].defaultState), false, 'Cave air must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['water'].defaultState), false, 'Water must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['lava'].defaultState), false, 'Lava must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['short_grass'].defaultState), false, 'Short grass must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['poppy'].defaultState), false, 'Poppy must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['torch'].defaultState), false, 'Torch must not be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['oak_sign'].defaultState), false, 'Oak sign must not be solid')

assert.strictEqual(isSolidState(mcData.blocksByName['stone'].defaultState), true, 'Stone must be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['oak_planks'].defaultState), true, 'Oak planks must be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['dirt'].defaultState), true, 'Dirt must be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['deepslate'].defaultState), true, 'Deepslate must be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['glass'].defaultState), true, 'Glass must be solid')
assert.strictEqual(isSolidState(mcData.blocksByName['white_concrete'].defaultState), true, 'Concrete must be solid')
console.log('✓ Block Solidity Classifications Passed')

// 2. Test Slab Identification
console.log('2. Testing Slab Identification...');
const stoneSlabBlock = mcData.blocksByName['stone_slab']
let bottomSlabState = 0
let topSlabState = 0
for (let s = stoneSlabBlock.minStateId; s <= stoneSlabBlock.maxStateId; s++) {
  if (isBottomSlab(s)) bottomSlabState = s
  else if (isSolidState(s)) topSlabState = s
}
assert(bottomSlabState > 0, 'Must have found a bottom slab state')
assert.strictEqual(isBottomSlab(bottomSlabState), true, 'Bottom slab must be recognized')
assert.strictEqual(isBottomSlab(topSlabState), false, 'Top slab is not a bottom slab')
console.log('✓ Slab Identification Passed')

// 3. Test Coordinate Packing
console.log('3. Testing Coordinate Packing...');
const k1 = packKey(0, 64, 0)
const k2 = packKey(-52, 64, 36)
const k3 = packKey(-500, -30, 500)
const kMin = packKey(-524288, -2048, -524288)
const kMax = packKey(524287, 2047, 524287)
assert.notStrictEqual(k1, k2)
assert.notStrictEqual(k2, k3)
assert(Number.isSafeInteger(k1), 'k1 must be safe integer')
assert(Number.isSafeInteger(k2), 'k2 must be safe integer')
assert(Number.isSafeInteger(k3), 'k3 must be safe integer')
assert(Number.isSafeInteger(kMin), 'kMin boundary must be safe integer')
assert(Number.isSafeInteger(kMax), 'kMax boundary must be safe integer')
assert(kMin >= 0, 'Packed keys must be non-negative')
console.log('✓ Coordinate Packing Passed')

// 4. Test ChunkWorld Loading, Unloading & Queries (including 98,304-block multi-palette stress test)
console.log('4. Testing ChunkWorld Loading & Querying...');
const cw = new ChunkWorld()
const chunk1 = new Chunk()
chunk1.setBlockStateId(new Vec3(0, 64, 0), mcData.blocksByName['stone'].defaultState)
chunk1.setBlockStateId(new Vec3(7, 70, 7), mcData.blocksByName['water'].defaultState)
chunk1.setBlockStateId(new Vec3(15, -20, 15), mcData.blocksByName['deepslate'].defaultState)

cw.addChunk(-64, 32, chunk1.toJson())
assert.strictEqual(cw.getBlockStateId(-64 + 0, 64, 32 + 0), mcData.blocksByName['stone'].defaultState)
assert.strictEqual(cw.getBlockStateId(-64 + 7, 70, 32 + 7), mcData.blocksByName['water'].defaultState)
assert.strictEqual(cw.getBlockStateId(-64 + 15, -20, 32 + 15), mcData.blocksByName['deepslate'].defaultState)
assert.strictEqual(cw.getBlockStateId(-64 + 1, 64, 32 + 1), 0, 'Unset block is air')

// Multi-palette 24-section chunk verification (98,304 voxels)
const multiChunk = new Chunk()
for (let sec = 0; sec < 24; sec++) {
  const baseY = -64 + sec * 16
  const blockCount = (sec % 10) + 1
  for (let lx = 0; lx < 16; lx++) {
    for (let lz = 0; lz < 16; lz++) {
      const ly = (lx + lz) % 16
      const state = (sec * 50 + ((lx * 16 + lz) % blockCount) + 1)
      multiChunk.setBlockStateId(new Vec3(lx, baseY + ly, lz), state)
    }
  }
}
const multiCw = new ChunkWorld()
multiCw.addChunk(0, 0, multiChunk.toJson())
for (let sec = 0; sec < 24; sec++) {
  const baseY = -64 + sec * 16
  for (let lx = 0; lx < 16; lx++) {
    for (let lz = 0; lz < 16; lz++) {
      for (let ly = 0; ly < 16; ly++) {
        const pos = new Vec3(lx, baseY + ly, lz)
        const expected = multiChunk.getBlockStateId(pos)
        const actual = multiCw.getBlockStateId(pos.x, pos.y, pos.z)
        assert.strictEqual(actual, expected, `Voxel mismatch at ${pos.x},${pos.y},${pos.z}`)
      }
    }
  }
}

cw.removeChunk(-64, 32)
assert.strictEqual(cw.getBlockStateId(-64 + 0, 64, 32 + 0), null, 'Unloaded chunk returns null')
console.log('✓ ChunkWorld Loading & Querying Passed')

// 4b. Test Buffer Slicing in loadSolids
console.log('4b. Testing Buffer Slicing in loadSolids...');
const sliceWorld = new WorldCollision()
const rawCoords = new Int16Array([10, 64, -20, 15, 65, -30])
const largeBuf = Buffer.alloc(100)
Buffer.from(rawCoords.buffer).copy(largeBuf, 16)
const slicedBuf = largeBuf.subarray(16, 16 + rawCoords.byteLength)
sliceWorld.loadSolids(slicedBuf)
assert.strictEqual(sliceWorld.isSolid(10, 64, -20), true, 'Solid from sliced buffer must be recognized')
assert.strictEqual(sliceWorld.isSolid(15, 65, -30), true, 'Second solid from sliced buffer must be recognized')
assert.strictEqual(sliceWorld.isSolid(0, 0, 0), false, 'Byte offset 0 must not be read')
console.log('✓ Buffer Slicing in loadSolids Passed')

// 5. Test Unified WorldCollision (Solids + Chunks + Block Updates)
console.log('5. Testing Unified WorldCollision...');
const world = new WorldCollision()

// Add a chunk with ground at y=64 (x: 0..15, z: 0..15)
const groundChunk = new Chunk()
for (let x = 0; x < 16; x++) {
  for (let z = 0; z < 16; z++) {
    groundChunk.setBlockStateId(new Vec3(x, 63, z), mcData.blocksByName['dirt'].defaultState)
  }
}
world.addChunk(0, 0, groundChunk.toJson())

// Verify ground beneath footprint
const gAt0 = world.groundBelow(8, 64, 8)
assert.strictEqual(gAt0, 64, 'Ground below (8, 64, 8) must be 64 (top of dirt at 63)')

// Add monument custom structure solid at (8, 64, 8)
const solidsBuf = new Int16Array([8, 64, 8])
world.loadSolids(solidsBuf)
assert.strictEqual(world.isSolid(8, 64, 8), true, 'Monument solid must be recognized')
assert.strictEqual(world.groundBelow(8, 66, 8), 65, 'Ground below above monument solid must be 65')

// Test blockUpdate: replace monument solid with air (break block)
world.setBlockUpdate({ x: 8, y: 64, z: 8 }, 0)
assert.strictEqual(world.isSolid(8, 64, 8), false, 'Breaking block via update must make it non-solid')

// Test blockUpdate: place a stone block at (8, 68, 8)
world.setBlockUpdate({ x: 8, y: 68, z: 8 }, mcData.blocksByName['stone'].defaultState)
assert.strictEqual(world.isSolid(8, 68, 8), true, 'Placed stone block must be solid')
console.log('✓ Unified WorldCollision Passed')

// 6. Test 3D AABB Wall, Ceiling, and Elevation Collisions
console.log('6. Testing AABB Physics: Wall, Ceiling, Subterranean...');
const testWorld = new WorldCollision()

// Create subterranean cave floor at y=-31 (top=-30) and ceiling at y=-24 (bottom=-24)
// and a wall at x=5, y=-30..-28, z=-5..5
for (let x = -10; x <= 10; x++) {
  for (let z = -10; z <= 10; z++) {
    testWorld.solids.add(packKey(x, -31, z)) // floor (top -30)
    testWorld.solids.add(packKey(x, -24, z)) // ceiling (bottom -24)
  }
}
for (let y = -30; y <= -28; y++) {
  for (let z = -10; z <= 10; z++) {
    testWorld.solids.add(packKey(5, y, z)) // wall at x=5
  }
}

// Subterranean ground check
const subG = testWorld.groundBelow(0, -28, 0)
assert.strictEqual(subG, -30, 'Subterranean ground must clamp precisely to -30')

// Wall collision at x=5
// Player box is 0.6 wide (PW=0.3).
// At x=4.6, right edge is 4.9 < 5.0 -> no collision
assert.strictEqual(testWorld.collidesAt(4.6, -30, 0), false, 'Player at x=4.6 must not collide with wall at x=5')
// At x=4.75, right edge is 5.05 > 5.0 -> collides!
assert.strictEqual(testWorld.collidesAt(4.75, -30, 0), true, 'Player at x=4.75 must collide with wall at x=5')

// Ceiling collision:
// Standing at y=-30, height 1.8 -> head at -28.2. Ceiling is at y=-24 (head does not hit)
assert.strictEqual(testWorld.ceilingAbove(0, -30, 0), false, 'No ceiling collision at floor')
// Jumping upward: when player feet reach y=-25.7, head reaches -23.9 (intersects ceiling at -24)
assert.strictEqual(testWorld.ceilingAbove(0, -25.7, 0), true, 'Head must hit ceiling at y=-24 when jumping')
console.log('✓ AABB Physics: Wall, Ceiling, Subterranean Passed')

// 7. Test Auto-Step Traversal (R3)
console.log('7. Testing Auto-Step Traversal Over 0.5-Block Slabs & Snag Prevention...');
const stepWorld = new WorldCollision()

// Floor at y=63 everywhere (top=64)
for (let x = -10; x <= 10; x++) {
  for (let z = -10; z <= 10; z++) {
    stepWorld.solids.add(packKey(x, 63, z))
  }
}

// 0.5 bottom slab at x=1..3, y=64 (top=64.5)
for (let x = 1; x <= 3; x++) {
  for (let z = -10; z <= 10; z++) {
    stepWorld.setBlockUpdate({ x, y: 64, z }, bottomSlabState)
  }
}

// 2-block tall wall at x=6, y=64..65
for (let y = 64; y <= 65; y++) {
  for (let z = -10; z <= 10; z++) {
    stepWorld.setBlockUpdate({ x: 6, y, z }, mcData.blocksByName['stone'].defaultState)
  }
}

const player = { x: 0, y: 64, z: 0, onGround: true }
const MAX_STEP = 0.6

function tryMoveAxis (axis, delta) {
  if (delta === 0) return
  const targetX = axis === 'x' ? player.x + delta : player.x
  const targetZ = axis === 'z' ? player.z + delta : player.z

  if (!stepWorld.collidesAt(targetX, player.y, targetZ)) {
    if (axis === 'x') player.x = targetX
    if (axis === 'z') player.z = targetZ
  } else if (player.onGround) {
    for (let step = 0.05; step <= MAX_STEP + 1e-4; step += 0.05) {
      const stepY = player.y + step
      if (stepWorld.collidesAt(player.x, stepY, player.z)) break
      if (!stepWorld.collidesAt(targetX, stepY, targetZ)) {
        const g = stepWorld.groundBelow(targetX, stepY + 0.05, targetZ, 4)
        if (g !== null && g > player.y && g <= player.y + MAX_STEP + 1e-4) {
          if (!stepWorld.collidesAt(targetX, g, targetZ)) {
            if (axis === 'x') player.x = targetX
            if (axis === 'z') player.z = targetZ
            player.y = g
            break
          }
        }
      }
    }
  }

  // Smooth step-down
  if (player.onGround) {
    const g = stepWorld.groundBelow(player.x, player.y + 0.05, player.z, 2)
    if (g !== null && g < player.y && g >= player.y - MAX_STEP) {
      if (!stepWorld.collidesAt(player.x, g, player.z)) {
        player.y = g
      }
    }
  }
}

// Step 1: Walk from x=0 onto slab at x=1..3
for (let i = 0; i < 10; i++) tryMoveAxis('x', 0.2)
assert.strictEqual(player.x > 1.5, true, 'Player should have moved past x=1.5')
assert.strictEqual(player.y, 64.5, 'Player should have auto-stepped up onto the 0.5 slab (y=64.5)')

// Step 2: Walk off slab onto floor at x=4
for (let i = 0; i < 15; i++) tryMoveAxis('x', 0.2)
assert.strictEqual(player.x > 4.0, true, 'Player should have moved past x=4.0')
assert.strictEqual(player.y, 64, 'Player should have smoothly stepped down to y=64')

// Step 3: Attempt to walk through 2-block tall wall at x=6
const prevX = player.x
for (let i = 0; i < 20; i++) tryMoveAxis('x', 0.2)
assert(player.x <= 5.7, 'Player must be stopped before wall at x=6 (PW=0.3 -> max x=5.7)')
console.log('✓ Auto-Step Traversal Over 0.5 Slabs & Wall Stop Passed')

// 8. Test Gravity & Falling Clamping (at surface and subterranean elevations)
console.log('8. Testing Falling Simulation & Ground Clamping...');
const simWorld = new WorldCollision()
// Ground at y=63 (top 64) and subterranean ground at y=-41 (top -40)
for (let x = -5; x <= 5; x++) {
  for (let z = -5; z <= 5; z++) {
    simWorld.solids.add(packKey(x, 63, z))
    simWorld.solids.add(packKey(x, -41, z))
  }
}

// Surface fall from y=100
let pFalling = { x: 0, y: 100, z: 0, vy: 0, onGround: false }
const GRAVITY = 30, MAX_FALL = 40, dt = 0.016
for (let i = 0; i < 200; i++) {
  pFalling.vy = Math.max(-MAX_FALL, pFalling.vy - GRAVITY * dt)
  const ny = pFalling.y + pFalling.vy * dt
  const g = simWorld.groundBelow(pFalling.x, pFalling.y + 0.05, pFalling.z, 64)
  if (g !== null && pFalling.y >= g - 0.05 && ny <= g) {
    pFalling.y = g
    pFalling.vy = 0
    pFalling.onGround = true
    break
  } else {
    pFalling.y = ny
  }
}
assert.strictEqual(pFalling.onGround, true, 'Falling player must land on ground')
assert.strictEqual(pFalling.y, 64, 'Surface falling player must clamp precisely to y=64')
assert.strictEqual(pFalling.vy, 0, 'Vertical velocity must be zeroed upon landing')

// Subterranean fall from y=-20
let pSubFall = { x: 0, y: -20, z: 0, vy: 0, onGround: false }
for (let i = 0; i < 200; i++) {
  pSubFall.vy = Math.max(-MAX_FALL, pSubFall.vy - GRAVITY * dt)
  const ny = pSubFall.y + pSubFall.vy * dt
  const g = simWorld.groundBelow(pSubFall.x, pSubFall.y + 0.05, pSubFall.z, 64)
  if (g !== null && pSubFall.y >= g - 0.05 && ny <= g) {
    pSubFall.y = g
    pSubFall.vy = 0
    pSubFall.onGround = true
    break
  } else {
    pSubFall.y = ny
  }
}
assert.strictEqual(pSubFall.onGround, true, 'Subterranean falling player must land on ground')
assert.strictEqual(pSubFall.y, -40, 'Subterranean player must clamp precisely to y=-40')
console.log('✓ Falling Simulation & Ground Clamping Passed')

// 9. Test Jumping & Ceiling Clamping
console.log('9. Testing Jumping into Solid Ceiling...');
const jumpWorld = new WorldCollision()
// Floor at y=63 (top 64), Ceiling at y=66 (bottom 66, clearance = 2.0 blocks)
for (let x = -5; x <= 5; x++) {
  for (let z = -5; z <= 5; z++) {
    jumpWorld.solids.add(packKey(x, 63, z))
    jumpWorld.solids.add(packKey(x, 66, z))
  }
}
let pJump = { x: 0, y: 64, z: 0, vy: 9, onGround: false } // Jump with vy = 9
let hitCeiling = false
for (let i = 0; i < 60; i++) {
  const ny = pJump.y + pJump.vy * dt
  if (pJump.vy > 0) {
    if (jumpWorld.ceilingAbove(pJump.x, ny, pJump.z, 1.8, 0.3) || jumpWorld.collidesAt(pJump.x, ny, pJump.z, 0.3, 1.8)) {
      hitCeiling = true
      pJump.vy = 0
      const ceilBY = Math.floor(ny + 1.8 - 1e-5)
      pJump.y = Math.min(ny, ceilBY - 1.8)
    } else {
      pJump.y = ny
    }
  } else {
    pJump.vy = Math.max(-MAX_FALL, pJump.vy - GRAVITY * dt)
    const nyFall = pJump.y + pJump.vy * dt
    const g = jumpWorld.groundBelow(pJump.x, pJump.y + 0.05, pJump.z, 64)
    if (g !== null && pJump.y >= g - 0.05 && nyFall <= g) {
      pJump.y = g
      pJump.vy = 0
      pJump.onGround = true
      break
    } else {
      pJump.y = nyFall
    }
  }
}
assert.strictEqual(hitCeiling, true, 'Player jump must collide with ceiling at y=66')
assert(pJump.y <= 64.2, 'Player must not penetrate ceiling')
assert.strictEqual(pJump.onGround, true, 'Player must land back on floor at y=64')
console.log('✓ Jumping into Solid Ceiling Passed')

// 10. Test Footprint Elevation Bridging
console.log('10. Testing Footprint Bridging Two Different Height Voxels...');
const bridgeWorld = new WorldCollision()
// Block A at x=0 (top=65), Block B at x=1 (top=64)
bridgeWorld.solids.add(packKey(0, 64, 0))
bridgeWorld.solids.add(packKey(1, 63, 0))
// Player footprint centered at x=0.5 (spanning x=0.2 to x=0.8, overlapping both blocks)
const bridgeG = bridgeWorld.groundBelow(0.5, 65, 0)
assert.strictEqual(bridgeG, 65, 'Footprint covering two heights must clamp to the highest solid block (65)')
console.log('✓ Footprint Elevation Bridging Passed')

// 11. Test Diagonal Movement Sliding Along Walls
console.log('11. Testing Diagonal Sliding Along Walls...');
const slideWorld = new WorldCollision()
// Ground at y=63 (top 64)
for (let x = -5; x <= 5; x++) {
  for (let z = -5; z <= 5; z++) {
    slideWorld.solids.add(packKey(x, 63, z))
  }
}
// North-South wall at x=2, y=64..66
for (let z = -5; z <= 5; z++) {
  for (let y = 64; y <= 66; y++) {
    slideWorld.solids.add(packKey(2, y, z))
  }
}
const pSlide = { x: 1.6, y: 64, z: 0, onGround: true }
// Moving diagonally forward (+x) and sideways (+z)
function trySlideMove(dx, dz) {
  if (!slideWorld.collidesAt(pSlide.x + dx, pSlide.y, pSlide.z)) pSlide.x += dx
  if (!slideWorld.collidesAt(pSlide.x, pSlide.y, pSlide.z + dz)) pSlide.z += dz
}
for (let i = 0; i < 10; i++) {
  trySlideMove(0.1, 0.1)
}
assert(pSlide.x <= 1.7 + 1e-4, 'X movement must be blocked by wall at x=2')
assert.strictEqual(Math.abs(pSlide.z - 1.0) < 1e-4, true, 'Z movement along the wall must slide smoothly (+1.0)')
console.log('✓ Diagonal Sliding Along Walls Passed')

// 12. Test Thick Multi-Block Ceiling Clamping & Sprint Jumping
console.log('12. Testing Thick Multi-Block Ceiling Clamping & Sprint Jumping...');
const thickCeilWorld = new WorldCollision()
// Floor at y=63 (top 64), 3-block thick ceiling at y=66..68 (bottom=66.0, clearance=2.0)
for (let x = -5; x <= 5; x++) {
  for (let z = -5; z <= 5; z++) {
    thickCeilWorld.solids.add(packKey(x, 63, z))
    for (let cy = 66; cy <= 68; cy++) {
      thickCeilWorld.solids.add(packKey(x, cy, z))
    }
  }
}
// Sprint jump upward with JUMP_V_HACK = 14 and large dt = 0.05
let pSprintJump = { x: 0, y: 64, z: 0, vy: 14, onGround: false }
const dtLarge = 0.05
for (let i = 0; i < 40; i++) {
  const ny = pSprintJump.y + pSprintJump.vy * dtLarge
  if (pSprintJump.vy > 0) {
    const ceil = thickCeilWorld.ceilingContact(pSprintJump.x, pSprintJump.y, ny, pSprintJump.z, 0.3, 1.8)
    if (ceil !== null || thickCeilWorld.collidesAt(pSprintJump.x, ny, pSprintJump.z, 0.3, 1.8)) {
      pSprintJump.vy = 0
      if (ceil !== null) {
        pSprintJump.y = Math.min(ny, ceil - 1.8)
      } else {
        const ceilBY = Math.floor(ny + 1.8 - 1e-5)
        pSprintJump.y = Math.min(ny, ceilBY - 1.8)
      }
    } else {
      pSprintJump.y = ny
    }
  } else {
    pSprintJump.vy = Math.max(-40, pSprintJump.vy - 30 * dtLarge)
    const nyFall = pSprintJump.y + pSprintJump.vy * dtLarge
    const fallDist = Math.max(2.0, (pSprintJump.y - nyFall) + 0.5)
    const g = thickCeilWorld.groundBelow(pSprintJump.x, pSprintJump.y + 0.05, pSprintJump.z, fallDist, 0.3)
    if (g !== null && pSprintJump.y >= g - 0.05 && nyFall <= g) {
      pSprintJump.y = g
      pSprintJump.vy = 0
      pSprintJump.onGround = true
      break
    } else {
      pSprintJump.y = nyFall
    }
  }
}
assert.strictEqual(pSprintJump.y <= 64.2 + 1e-5, true, 'Head must not penetrate thick ceiling (max Y=64.2, head=66.0)')
assert.strictEqual(pSprintJump.onGround, true, 'Player must safely land back on floor at y=64')
console.log('✓ Thick Multi-Block Ceiling Clamping Passed')

// 13. Test Falling Through Holes / Ravines in Plaza Floor
console.log('13. Testing Falling Through Holes / Ravines in Plaza Floor...');
const pitWorld = new WorldCollision()
// Ground at x <= 0: y=63 (top=64)
// Ground at x > 0: subterranean cave floor at y=-41 (top=-40)
for (let z = -5; z <= 5; z++) {
  for (let x = -5; x <= 0; x++) pitWorld.solids.add(packKey(x, 63, z))
  for (let x = 1; x <= 5; x++) pitWorld.solids.add(packKey(x, -41, z))
}

let pPit = { x: 2, y: 64, z: 0, vy: 0, onGround: true }
const floorY = 64
for (let frame = 0; frame < 300; frame++) {
  if (!pPit.onGround) pPit.vy = Math.max(-40, pPit.vy - 30 * 0.016)
  const ny = pPit.y + pPit.vy * 0.016

  if (pPit.vy <= 0) {
    const fallDist = Math.max(2.0, (pPit.y - ny) + 0.5)
    const ground = pitWorld.groundBelow(pPit.x, pPit.y + 0.05, pPit.z, fallDist, 0.3)
    if (ground !== null && pPit.y >= ground - 0.05 && ny <= ground) {
      pPit.y = ground
      pPit.vy = 0
      pPit.onGround = true
      break
    } else if (!pitWorld.hasChunk(pPit.x, pPit.z) && pitWorld.solids.size === 0 && floorY !== null && pPit.y >= floorY - 0.05 && ny <= floorY) {
      pPit.y = floorY
      pPit.vy = 0
      pPit.onGround = true
      break
    } else {
      pPit.y = ny
      pPit.onGround = false
    }
  }
}
assert.strictEqual(pPit.onGround, true, 'Player must land on subterranean cave ground')
assert.strictEqual(pPit.y, -40, 'Player must fall through the hole to y=-40 without getting stuck at floorY=64')
console.log('✓ Falling Through Holes / Ravines in Plaza Floor Passed')

// 14. Test Auto-Step Headroom Check Under Low Ceiling
console.log('14. Testing Auto-Step Headroom Check Under Low Ceiling...');
const lowCeilWorld = new WorldCollision()
for (let x = -5; x <= 0; x++) {
  for (let z = -5; z <= 5; z++) {
    lowCeilWorld.solids.add(packKey(x, 63, z)) // floor top=64
    lowCeilWorld.solids.add(packKey(x, 67, z)) // high ceiling bottom=67
  }
}
// Slabs at x=1..3 (top=64.5) with low ceiling at y=66 (clearance = 1.5 < 1.8)
for (let x = 1; x <= 3; x++) {
  for (let z = -5; z <= 5; z++) {
    lowCeilWorld.setBlockUpdate({ x, y: 64, z }, bottomSlabState)
    lowCeilWorld.solids.add(packKey(x, 66, z))
  }
}
let pLowCeil = { x: 0, y: 64, z: 0, onGround: true }
function tryMoveLowCeil (axis, delta) {
  if (delta === 0) return
  const maxSubStep = 0.2
  const steps = Math.ceil(Math.abs(delta) / maxSubStep)
  const stepDelta = delta / steps
  for (let s = 0; s < steps; s++) {
    const targetX = axis === 'x' ? pLowCeil.x + stepDelta : pLowCeil.x
    const targetZ = axis === 'z' ? pLowCeil.z + stepDelta : pLowCeil.z
    if (!lowCeilWorld.collidesAt(targetX, pLowCeil.y, targetZ, 0.3, 1.8)) {
      if (axis === 'x') pLowCeil.x = targetX
      if (axis === 'z') pLowCeil.z = targetZ
    } else if (pLowCeil.onGround) {
      let stepped = false
      for (let step = 0.05; step <= 0.6 + 1e-4; step += 0.05) {
        const stepY = pLowCeil.y + step
        if (lowCeilWorld.collidesAt(pLowCeil.x, stepY, pLowCeil.z, 0.3, 1.8)) break
        if (!lowCeilWorld.collidesAt(targetX, stepY, targetZ, 0.3, 1.8)) {
          const g = lowCeilWorld.groundBelow(targetX, stepY + 0.05, targetZ, 4, 0.3)
          if (g !== null && g > pLowCeil.y && g <= pLowCeil.y + 0.6 + 1e-4) {
            if (!lowCeilWorld.collidesAt(targetX, g, targetZ, 0.3, 1.8)) {
              if (axis === 'x') pLowCeil.x = targetX
              if (axis === 'z') pLowCeil.z = targetZ
              pLowCeil.y = g
              stepped = true
              break
            }
          }
        }
      }
      if (!stepped) break
    } else {
      break
    }
  }
}
for (let i = 0; i < 20; i++) tryMoveLowCeil('x', 0.1)
assert(pLowCeil.x <= 0.7 + 1e-4, 'Auto-step must be blocked when ceiling clearance < 1.8 blocks')
assert.strictEqual(pLowCeil.y, 64, 'Player must remain on floor at y=64')
console.log('✓ Auto-Step Headroom Check Under Low Ceiling Passed')

// 15. Test Terminal Velocity Drop Onto Thin 0.5 Bottom Slab
console.log('15. Testing Terminal Velocity Drop Onto Thin 0.5 Slab...');
const slabFallWorld = new WorldCollision()
for (let x = -2; x <= 2; x++) {
  for (let z = -2; z <= 2; z++) {
    slabFallWorld.setBlockUpdate({ x, y: 64, z }, bottomSlabState)
  }
}
let pSlabFall = { x: 0, y: 100, z: 0, vy: -40, onGround: false }
for (let frame = 0; frame < 200; frame++) {
  pSlabFall.vy = Math.max(-40, pSlabFall.vy - 30 * 0.05)
  const ny = pSlabFall.y + pSlabFall.vy * 0.05
  const fallDist = Math.max(2.0, (pSlabFall.y - ny) + 0.5)
  const ground = slabFallWorld.groundBelow(pSlabFall.x, pSlabFall.y + 0.05, pSlabFall.z, fallDist, 0.3)
  if (ground !== null && pSlabFall.y >= ground - 0.05 && ny <= ground) {
    pSlabFall.y = ground
    pSlabFall.vy = 0
    pSlabFall.onGround = true
    break
  } else {
    pSlabFall.y = ny
  }
}
assert.strictEqual(pSlabFall.onGround, true, 'Falling player must land on slab')
assert.strictEqual(pSlabFall.y, 64.5, 'Must land precisely on 0.5 slab top (y=64.5) without tunneling')
console.log('✓ Terminal Velocity Drop Onto Thin 0.5 Slab Passed')

// 16. Test Horizontal Substepping Against 1-Block Thin Walls During Frame Lag
console.log('16. Testing Horizontal Substepping Against 1-Block Walls...');
const lagWorld = new WorldCollision()
for (let x = -5; x <= 5; x++) {
  for (let z = -5; z <= 5; z++) lagWorld.solids.add(packKey(x, 63, z))
}
// Thin 1-block wall at x=2, y=64..65
for (let z = -5; z <= 5; z++) {
  lagWorld.solids.add(packKey(2, 64, z))
  lagWorld.solids.add(packKey(2, 65, z))
}
let pLag = { x: 0.5, y: 64, z: 0, onGround: true }
// Single large sprint step: delta = 0.8 blocks (simulating dt = 0.05 at sprint speed 16)
function tryMoveLag (axis, delta) {
  if (delta === 0) return
  const maxSubStep = 0.2
  const steps = Math.ceil(Math.abs(delta) / maxSubStep)
  const stepDelta = delta / steps
  for (let s = 0; s < steps; s++) {
    const targetX = axis === 'x' ? pLag.x + stepDelta : pLag.x
    const targetZ = axis === 'z' ? pLag.z + stepDelta : pLag.z
    if (!lagWorld.collidesAt(targetX, pLag.y, targetZ, 0.3, 1.8)) {
      if (axis === 'x') pLag.x = targetX
      if (axis === 'z') pLag.z = targetZ
    } else {
      break
    }
  }
}
for (let i = 0; i < 5; i++) tryMoveLag('x', 0.8)
assert(pLag.x <= 1.7 + 1e-4, 'Player must be stopped at x=1.7 before wall at x=2 without tunneling')
assert(pLag.x >= 1.69, 'Substepping must allow player to smoothly reach the wall edge')
console.log('✓ Horizontal Substepping Against 1-Block Walls Passed')

// 17. Test hasChunk Queries
console.log('17. Testing hasChunk across coordinates...');
const hasChunkWorld = new WorldCollision()
const dummyChunk = new Chunk()
hasChunkWorld.addChunk(-32, 48, dummyChunk.toJson())
assert.strictEqual(hasChunkWorld.hasChunk(-32, 48), true)
assert.strictEqual(hasChunkWorld.hasChunk(-25, 55), true, 'Unaligned coords within chunk must return true')
assert.strictEqual(hasChunkWorld.hasChunk(0, 0), false, 'Unloaded chunk must return false')
console.log('✓ hasChunk Queries Passed')

console.log('\n==========================================')
console.log('ALL COLLISION PHYSICS TESTS PASSED! (17/17)')
console.log('==========================================\n')
