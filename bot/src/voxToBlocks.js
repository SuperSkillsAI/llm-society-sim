// Turns a parsed .vox model into Minecraft /fill commands.
//
// Two things make this tractable for a 150k-voxel model:
//   1. Palette colors are matched once to a small set of Minecraft blocks,
//      not per-voxel.
//   2. Runs of the same block along X collapse into a single /fill, which
//      takes the command count from ~150k down to ~15k.

// Blocks chosen to span the color space while all being full, solid, opaque
// cubes — pathfinder treats them uniformly, so the monument stays walkable
// regardless of which colors the model happens to use.
const BLOCK_PALETTE = [
  { name: "white_concrete",      rgb: [207, 213, 214] },
  { name: "light_gray_concrete", rgb: [125, 125, 115] },
  { name: "gray_concrete",       rgb: [54, 57, 61] },
  { name: "black_concrete",      rgb: [8, 10, 15] },
  { name: "red_concrete",        rgb: [142, 32, 32] },
  { name: "orange_concrete",     rgb: [224, 97, 0] },
  { name: "yellow_concrete",     rgb: [240, 175, 21] },
  { name: "lime_concrete",       rgb: [94, 168, 24] },
  { name: "green_concrete",      rgb: [73, 91, 36] },
  { name: "cyan_concrete",       rgb: [21, 119, 136] },
  { name: "light_blue_concrete", rgb: [36, 137, 199] },
  { name: "blue_concrete",       rgb: [45, 47, 143] },
  { name: "purple_concrete",     rgb: [100, 32, 156] },
  { name: "magenta_concrete",    rgb: [169, 48, 159] },
  { name: "pink_concrete",       rgb: [214, 101, 143] },
  { name: "brown_concrete",      rgb: [96, 60, 32] },
];

// Nearest color in plain RGB space. Perceptual distance would be marginally
// better, but with 16 well-separated targets the two agree almost everywhere.
function nearestBlock(r, g, b) {
  let best = BLOCK_PALETTE[0], bestDist = Infinity;
  for (const entry of BLOCK_PALETTE) {
    const dr = r - entry.rgb[0], dg = g - entry.rgb[1], db = b - entry.rgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) { bestDist = dist; best = entry; }
  }
  return best.name;
}

// Maps each of the 255 palette slots to a block name up front, so the
// per-voxel loop is a single array lookup.
function mapPaletteToBlocks(palette) {
  return palette.map((c) => (c.a === 0 ? null : nearestBlock(c.r, c.g, c.b)));
}

// .vox is Z-up; Minecraft is Y-up. The conversion is (x, y, z)vox ->
// (x, z, y)mc, which is a coordinate swap rather than a rotation — it
// preserves handedness, so the model isn't mirrored.
export function voxToFillCommands(model, origin) {
  const blockFor = mapPaletteToBlocks(model.palette);
  const [sx, sy] = model.size;

  // Center horizontally on the origin so the monument sits where we want it.
  const offX = origin.x - Math.floor(sx / 2);
  const offZ = origin.z - Math.floor(sy / 2);

  // Bucket by (mcY, mcZ) so each bucket is a single row along X, which is
  // what we run-length encode.
  const rows = new Map();
  for (const v of model.voxels) {
    const block = blockFor[v.c - 1];
    if (!block) continue; // fully transparent palette entry
    const mcX = offX + v.x;
    const mcY = origin.y + v.z;
    const mcZ = offZ + v.y;
    const key = mcY + "," + mcZ;
    let row = rows.get(key);
    if (!row) { row = []; rows.set(key, row); }
    row.push({ x: mcX, block });
  }

  const commands = [];
  for (const [key, row] of rows) {
    const [y, z] = key.split(",").map(Number);
    row.sort((a, b) => a.x - b.x);
    let runStart = row[0].x, runBlock = row[0].block, prevX = row[0].x;
    const flush = (endX) => commands.push(`fill ${runStart} ${y} ${z} ${endX} ${y} ${z} ${runBlock}`);
    for (let i = 1; i < row.length; i++) {
      const cur = row[i];
      // Break the run on a gap or a block change.
      if (cur.x !== prevX + 1 || cur.block !== runBlock) {
        flush(prevX);
        runStart = cur.x; runBlock = cur.block;
      }
      prevX = cur.x;
    }
    flush(prevX);
  }
  return commands;
}

// Every solid block position in Minecraft coords, as a flat Int16Array
// [x, y, z, x, y, z, ...]. Shipped to the browser so the client can do REAL
// 3D collision (floors, walls, ceilings, being inside the structure) instead
// of a fake top-surface heightmap. Also reports the vertical extent so the
// client can place a ground plane at the base and spawn on top.
export function solidBlockPositions(model, origin) {
  const blockFor = mapPaletteToBlocks(model.palette);
  const [sx, sy] = model.size;
  const offX = origin.x - Math.floor(sx / 2);
  const offZ = origin.z - Math.floor(sy / 2);

  const out = [];
  let minY = Infinity, maxY = -Infinity;
  for (const v of model.voxels) {
    if (!blockFor[v.c - 1]) continue;
    const mcX = offX + v.x, mcY = origin.y + v.z, mcZ = offZ + v.y;
    out.push(mcX, mcY, mcZ);
    if (mcY < minY) minY = mcY;
    if (mcY > maxY) maxY = mcY;
  }
  return { positions: Int16Array.from(out), minY, maxY };
}

// Highest solid voxel per horizontal column, in Minecraft coords — this is
// what agents need in order to be placed *on* the model rather than inside it.
export function surfaceHeightMap(model, origin) {
  const blockFor = mapPaletteToBlocks(model.palette);
  const [sx, sy] = model.size;
  const offX = origin.x - Math.floor(sx / 2);
  const offZ = origin.z - Math.floor(sy / 2);

  const top = new Map(); // "mcX,mcZ" -> highest mcY
  for (const v of model.voxels) {
    if (!blockFor[v.c - 1]) continue;
    const mcX = offX + v.x, mcY = origin.y + v.z, mcZ = offZ + v.y;
    const key = mcX + "," + mcZ;
    if (!top.has(key) || top.get(key) < mcY) top.set(key, mcY);
  }
  return top;
}
