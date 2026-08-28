// One-shot world builder: pastes a .vox model into the Paper world as real
// Minecraft blocks, via RCON.
//
// Why RCON and not the mineflayer bots: a bot placing blocks is subject to
// reach distance, inventory, and per-tick placement limits. RCON runs
// server-side console commands with none of those constraints, so a /fill
// lands instantly regardless of where anyone is standing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Rcon } from "rcon-client";
import { parseVoxFile } from "./voxParser.js";
import { voxToFillCommands, surfaceHeightMap, solidBlockPositions } from "./voxToBlocks.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.join(__dirname, "..", "..", "server");

export const MONUMENT_ORIGIN = { x: 0, y: 64, z: 0 };
const VOX_ASSET = path.join(__dirname, "..", "assets", "monu10.vox");

// Written by the RCON setup step; kept out of git.
function rconPassword() {
  return fs.readFileSync(path.join(SERVER_DIR, ".rcon-password"), "utf8").trim();
}


const HEADROOM = 24; // air kept above the model so overhangs don't survive
const MARGIN = 24; // flat ground apron around the model's footprint

// The base Y the surrounding ground plane sits at — one below the model's
// lowest block, so the apron is flush with the monument's foot.
export function floorY() {
  const model = parseVoxFile(VOX_ASSET);
  const { minY } = solidBlockPositions(model, MONUMENT_ORIGIN);
  return minY; // players stand on top of the apron at this Y
}

// /fill caps at 32768 blocks per command, so wide clears/slabs are issued as a
// stack of horizontal layers. Returns commands that (1) clear the whole build
// box + apron to air, then (2) lay a solid apron at the base. Order matters:
// this runs BEFORE the monument fills, so the model overwrites the apron where
// they overlap and stands proud of it everywhere else.
function terrainCommands(model) {
  const [sx, sy, sz] = model.size;
  const x0 = MONUMENT_ORIGIN.x - Math.floor(sx / 2) - MARGIN;
  const z0 = MONUMENT_ORIGIN.z - Math.floor(sy / 2) - MARGIN;
  const x1 = MONUMENT_ORIGIN.x + Math.ceil(sx / 2) + MARGIN;
  const z1 = MONUMENT_ORIGIN.z + Math.ceil(sy / 2) + MARGIN;
  const width = (x1 - x0 + 1);
  const perLayer = width * (z1 - z0 + 1);
  const layersPerFill = Math.max(1, Math.floor(32768 / perLayer));

  const { minY } = solidBlockPositions(model, MONUMENT_ORIGIN);
  const cmds = [];
  // Clear everything from the base up past the model's top.
  const yTop = MONUMENT_ORIGIN.y + sz + HEADROOM;
  for (let y = minY; y <= yTop; y += layersPerFill) {
    const yEnd = Math.min(y + layersPerFill - 1, yTop);
    cmds.push(`fill ${x0} ${y} ${z0} ${x1} ${yEnd} ${z1} air`);
  }
  // Lay the apron one block below the base so its top face is at minY.
  cmds.push(`fill ${x0} ${minY - 1} ${z0} ${x1} ${minY - 1} ${z1} gray_concrete`);
  return cmds;
}

export async function buildMonument({ host = "localhost", port = 25575 } = {}) {
  const model = parseVoxFile(VOX_ASSET);
  const commands = voxToFillCommands(model, MONUMENT_ORIGIN);
  console.log(`[build] ${model.voxels.length} voxels -> ${commands.length} fill commands`);

  const rcon = await Rcon.connect({ host, port, password: rconPassword() });

  // Keep the build area loaded for the duration — /fill silently no-ops in
  // unloaded chunks, which would leave holes in the model.
  const [sx, sy] = model.size;
  const radius = Math.ceil(Math.max(sx, sy) / 2) + MARGIN + 4;
  await rcon.send(`forceload add ${MONUMENT_ORIGIN.x - radius} ${MONUMENT_ORIGIN.z - radius} ${MONUMENT_ORIGIN.x + radius} ${MONUMENT_ORIGIN.z + radius}`);

  // Clear the box + apron and lay the ground plane first, then the model.
  // This gives the whole area a clean, flush floor: no natural terrain to
  // clip through or float under, and idempotent across rebuilds.
  const terrain = terrainCommands(model);
  for (const cmd of terrain) await rcon.send(cmd);

  const t0 = Date.now();
  for (let i = 0; i < commands.length; i++) {
    await rcon.send(commands[i]);
    if (i % 2000 === 0 && i > 0) console.log(`[build] ${i}/${commands.length}`);
  }
  console.log(`[build] done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  await rcon.end();
  return { commandCount: commands.length };
}

// Full solid-block set of the monument in Minecraft coords, for client-side
// 3D collision. Flat Int16Array [x, y, z, ...] plus vertical extent.
export function monumentSolids() {
  const model = parseVoxFile(VOX_ASSET);
  return solidBlockPositions(model, MONUMENT_ORIGIN);
}

// Spawn points on the model's top surface. Picks the flattest columns near
// the horizontal center so agents start somewhere they can actually walk out
// of, rather than on a 1-block spire.
export function agentSpawnPoints(count) {
  const model = parseVoxFile(VOX_ASSET);
  const top = surfaceHeightMap(model, MONUMENT_ORIGIN);
  const minFloor = floorY();

  const candidates = [];
  for (const [key, y] of top) {
    const [x, z] = key.split(",").map(Number);
    // A column is "flat" if all 4 neighbors exist within one block of it —
    // the same step height Minecraft lets an entity walk up unaided.
    let flat = true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = top.get((x + dx) + "," + (z + dz));
      if (n === undefined || Math.abs(n - y) > 1) { flat = false; break; }
    }
    if (!flat) continue;
    const standingY = Math.max(minFloor, y + 1);
    const distSq = (x - MONUMENT_ORIGIN.x) ** 2 + (z - MONUMENT_ORIGIN.z) ** 2;
    candidates.push({ x, y: standingY, z, distSq }); // standing on top of that block at or above floorY
  }

  candidates.sort((a, b) => a.distSq - b.distSq);

  // Spread the picks out so agents don't all stack on one tile.
  const chosen = [];
  for (const c of candidates) {
    if (chosen.every((p) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 >= 9)) chosen.push(c);
    if (chosen.length === count) break;
  }
  return chosen.map(({ x, y, z }) => ({ x, y, z }));
}

// Run directly: node src/buildWorld.js
if (import.meta.url === `file://${process.argv[1]}`) {
  buildMonument()
    .then(() => { console.log("[build] spawn points:", agentSpawnPoints(5)); process.exit(0); })
    .catch((e) => { console.error("[build] failed:", e.message); process.exit(1); });
}
