import bitsets from './solid_bitset.json' with { type: 'json' }

function base64ToUint8Array (base64) {
  if (typeof atob === 'function') {
    const binary = atob(base64)
    const len = binary.length
    const bytes = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } else if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'))
  }
  throw new Error('No base64 decoder available')
}

const maxState = bitsets.maxState || 27865
const solidBytes = base64ToUint8Array(bitsets.solidB64)
const slabBytes = base64ToUint8Array(bitsets.slabB64)

export function isSolidState (stateId) {
  if (stateId <= 0) return false
  if (stateId > maxState) return true // unknown non-zero block treated as solid
  return (solidBytes[stateId >> 3] & (1 << (stateId & 7))) !== 0
}

export function isBottomSlab (stateId) {
  if (stateId <= 0 || stateId > maxState) return false
  return (slabBytes[stateId >> 3] & (1 << (stateId & 7))) !== 0
}

export function packKey (bx, by, bz) {
  return (bx + 524288) * 4294967296 + (by + 2048) * 1048576 + (bz + 524288)
}

function getFromBitArray (bitArray, index) {
  const valuesPerLong = bitArray.valuesPerLong
  const bitsPerValue = bitArray.bitsPerValue
  const valueMask = bitArray.valueMask
  const data = bitArray.data
  const startLongIndex = Math.floor(index / valuesPerLong)
  const indexInLong = (index - startLongIndex * valuesPerLong) * bitsPerValue
  if (indexInLong >= 32) {
    const indexInStartLong = indexInLong - 32
    const startLong = data[startLongIndex * 2 + 1]
    return (startLong >>> indexInStartLong) & valueMask
  }
  const startLong = data[startLongIndex * 2]
  const indexInStartLong = indexInLong
  let result = startLong >>> indexInStartLong
  const endBitOffset = indexInStartLong + bitsPerValue
  if (endBitOffset > 32) {
    const endLong = data[startLongIndex * 2 + 1]
    result |= endLong << (32 - indexInStartLong)
  }
  return result & valueMask
}

function getBlockStateFromSection (container, localX, localY, localZ) {
  const index = (localY << 8) | (localZ << 4) | localX
  if (container.type === 'single') return container.value ?? 0
  if (container.type === 'indirect') {
    const bitArrayData = typeof container.data === 'string' ? JSON.parse(container.data) : container.data
    const val = getFromBitArray(bitArrayData, index)
    return container.palette ? (container.palette[val] ?? 0) : 0
  }
  if (container.type === 'direct') {
    const bitArrayData = typeof container.data === 'string' ? JSON.parse(container.data) : container.data
    return getFromBitArray(bitArrayData, index)
  }
  return 0
}

export class ChunkWorld {
  constructor () {
    this.chunks = new Map()
  }

  addChunk (x, z, chunkData) {
    try {
      const obj = typeof chunkData === 'string' ? JSON.parse(chunkData) : chunkData
      if (!obj || !obj.sections) return
      const minY = obj.minY ?? -64
      const worldHeight = obj.worldHeight ?? 384
      const sections = []
      for (let i = 0; i < obj.sections.length; i++) {
        const sRaw = obj.sections[i]
        if (!sRaw) continue
        const s = typeof sRaw === 'string' ? JSON.parse(sRaw) : sRaw
        if (!s.data) continue
        const d = typeof s.data === 'string' ? JSON.parse(s.data) : s.data
        if (d && typeof d.data === 'string') {
          d.data = JSON.parse(d.data)
        }
        sections[i] = {
          solidBlockCount: s.solidBlockCount,
          container: d
        }
      }
      const chunkX = Math.floor(x / 16) * 16
      const chunkZ = Math.floor(z / 16) * 16
      this.chunks.set(`${chunkX},${chunkZ}`, { minY, worldHeight, sections })
    } catch (e) {
      console.warn('[collision] error parsing chunk', x, z, e)
    }
  }

  removeChunk (x, z) {
    const chunkX = Math.floor(x / 16) * 16
    const chunkZ = Math.floor(z / 16) * 16
    this.chunks.delete(`${chunkX},${chunkZ}`)
  }

  hasChunk (x, z) {
    const chunkX = Math.floor(x / 16) * 16
    const chunkZ = Math.floor(z / 16) * 16
    return this.chunks.has(`${chunkX},${chunkZ}`)
  }

  getBlockStateId (bx, by, bz) {
    const chunkX = Math.floor(bx / 16) * 16
    const chunkZ = Math.floor(bz / 16) * 16
    const chunk = this.chunks.get(`${chunkX},${chunkZ}`)
    if (!chunk) return null
    const secIndex = Math.floor((by - chunk.minY) / 16)
    if (secIndex < 0 || secIndex >= chunk.sections.length) return 0
    const sec = chunk.sections[secIndex]
    if (!sec || sec.solidBlockCount === 0) return 0
    return getBlockStateFromSection(sec.container, bx & 15, (by - chunk.minY) & 15, bz & 15)
  }
}

export class WorldCollision {
  constructor () {
    this.solids = new Set()
    this.blockOverrides = new Map()
    this.chunkWorld = new ChunkWorld()
    this.floorY = 64
    this.haveWorld = false
  }

  loadSolids (buf) {
    if (!buf) return
    let arr
    if (buf instanceof Int16Array) {
      arr = buf
    } else if (buf.buffer instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && buf.buffer instanceof SharedArrayBuffer)) {
      arr = new Int16Array(buf.buffer, buf.byteOffset || 0, Math.floor((buf.byteLength || buf.length || 0) / 2))
    } else if (buf instanceof ArrayBuffer) {
      arr = new Int16Array(buf)
    } else {
      arr = new Int16Array(buf)
    }
    for (let i = 0; i < arr.length; i += 3) {
      this.solids.add(packKey(arr[i], arr[i + 1], arr[i + 2]))
    }
    this.haveWorld = true
  }

  addChunk (x, z, chunk) {
    this.chunkWorld.addChunk(x, z, chunk)
    this.haveWorld = true
  }

  removeChunk (x, z) {
    this.chunkWorld.removeChunk(x, z)
  }

  hasChunk (x, z) {
    return this.chunkWorld.hasChunk(x, z)
  }

  setBlockUpdate (pos, stateId) {
    const k = packKey(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z))
    this.blockOverrides.set(k, stateId)
  }

  getBlockBounds (bx, by, bz) {
    bx = Math.floor(bx)
    by = Math.floor(by)
    bz = Math.floor(bz)
    const k = packKey(bx, by, bz)
    if (this.blockOverrides.has(k)) {
      const stateId = this.blockOverrides.get(k)
      if (!isSolidState(stateId)) return null
      const top = isBottomSlab(stateId) ? 0.5 : 1.0
      return [bx, by, bz, bx + 1, by + top, bz + 1]
    }
    if (this.solids.has(k)) {
      return [bx, by, bz, bx + 1, by + 1.0, bz + 1]
    }
    const stateId = this.chunkWorld.getBlockStateId(bx, by, bz)
    if (stateId === null || stateId === 0 || !isSolidState(stateId)) return null
    const top = isBottomSlab(stateId) ? 0.5 : 1.0
    return [bx, by, bz, bx + 1, by + top, bz + 1]
  }

  isSolid (bx, by, bz) {
    return this.getBlockBounds(bx, by, bz) !== null
  }

  collidesAt (x, y, z, pw = 0.3, ph = 1.8) {
    const px0 = x - pw, px1 = x + pw
    const py0 = y, py1 = y + ph
    const pz0 = z - pw, pz1 = z + pw

    const bx0 = Math.floor(px0), bx1 = Math.floor(px1 - 1e-5)
    const by0 = Math.floor(py0), by1 = Math.floor(py1 - 1e-5)
    const bz0 = Math.floor(pz0), bz1 = Math.floor(pz1 - 1e-5)

    for (let bx = bx0; bx <= bx1; bx++) {
      for (let bz = bz0; bz <= bz1; bz++) {
        for (let by = by0; by <= by1; by++) {
          const b = this.getBlockBounds(bx, by, bz)
          if (!b) continue
          if (px1 > b[0] + 1e-5 && px0 < b[3] - 1e-5 &&
              py1 > b[1] + 1e-5 && py0 < b[4] - 1e-5 &&
              pz1 > b[2] + 1e-5 && pz0 < b[5] - 1e-5) {
            return true
          }
        }
      }
    }
    return false
  }

  groundBelow (x, y, z, maxDrop = 64, pw = 0.3) {
    const px0 = x - pw, px1 = x + pw
    const pz0 = z - pw, pz1 = z + pw
    const bx0 = Math.floor(px0), bx1 = Math.floor(px1 - 1e-5)
    const bz0 = Math.floor(pz0), bz1 = Math.floor(pz1 - 1e-5)
    const startBY = Math.floor(y + 0.05)
    const maxDropBlocks = Math.ceil(maxDrop)

    let best = -Infinity
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let bz = bz0; bz <= bz1; bz++) {
        for (let by = startBY; by >= startBY - maxDropBlocks; by--) {
          const b = this.getBlockBounds(bx, by, bz)
          if (!b) continue
          if (b[4] <= y + 0.05) {
            if (b[4] > best) best = b[4]
            break
          }
        }
      }
    }
    return best === -Infinity ? null : best
  }

  ceilingAbove (x, y, z, ph = 1.8, pw = 0.3) {
    const px0 = x - pw, px1 = x + pw
    const pz0 = z - pw, pz1 = z + pw
    const bx0 = Math.floor(px0), bx1 = Math.floor(px1 - 1e-5)
    const bz0 = Math.floor(pz0), bz1 = Math.floor(pz1 - 1e-5)
    const headY = y + ph

    for (let bx = bx0; bx <= bx1; bx++) {
      for (let bz = bz0; bz <= bz1; bz++) {
        for (let by = Math.floor(headY - 1e-5); by <= Math.floor(headY + 0.2); by++) {
          const b = this.getBlockBounds(bx, by, bz)
          if (b && headY > b[1] + 1e-5 && headY < b[4] + 1e-5) {
            return true
          }
        }
      }
    }
    return false
  }

  ceilingContact (x, y0, y1, z, pw = 0.3, ph = 1.8) {
    const px0 = x - pw, px1 = x + pw
    const pz0 = z - pw, pz1 = z + pw
    const bx0 = Math.floor(px0), bx1 = Math.floor(px1 - 1e-5)
    const bz0 = Math.floor(pz0), bz1 = Math.floor(pz1 - 1e-5)
    const head0 = y0 + ph
    const head1 = y1 + ph
    const byMin = Math.floor(head0 - 1e-5)
    const byMax = Math.floor(head1 + 1e-5)

    let lowestCeil = Infinity
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let bz = bz0; bz <= bz1; bz++) {
        for (let by = byMin; by <= byMax; by++) {
          const b = this.getBlockBounds(bx, by, bz)
          if (!b) continue
          if (head1 > b[1] + 1e-5 && head0 < b[4] - 1e-5) {
            if (b[1] < lowestCeil) lowestCeil = b[1]
          }
        }
      }
    }
    return lowestCeil === Infinity ? null : lowestCeil
  }
}
