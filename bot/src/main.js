import fs from "node:fs";
import mineflayer from "mineflayer";
import { WebSocketServer } from "ws";
import { spawnAgent } from "./agent.js";
import { UnslothBrain, FallbackBrain, StubBrain } from "./brain.js";
import { startViewerServer } from "./viewerServer.js";
import { monumentSolids, floorY, MONUMENT_ORIGIN, agentSpawnPoints } from "./buildWorld.js";
import { Rcon } from "rcon-client";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = process.env.MC_HOST || "localhost";
const PORT = Number(process.env.MC_PORT || 25565);
const VIEWER_PORT = Number(process.env.VIEWER_PORT || 3000);
const CHAT_WS_PORT = Number(process.env.CHAT_WS_PORT || 3001);

const BOT_COUNT = 1; // 1 Agent to start off as requested
const SPAWN_DELAY = 350; // ms between each bot login
const MAX_RETRIES = 3;

process.on("uncaughtException", (err) => console.error("[uncaughtException]", err.message));
process.on("unhandledRejection", (err) => console.error("[unhandledRejection]", err));

// ---------------------------------------------------------------------------
// Generate bot profiles by cycling through the 5 archetypes in agents.json.
// ---------------------------------------------------------------------------
const archetypes = JSON.parse(fs.readFileSync(new URL("../profiles/agents.json", import.meta.url)));
const profiles = [];
for (let i = 1; i <= BOT_COUNT; i++) {
  const base = archetypes[(i - 1) % archetypes.length];
  profiles.push({
    name: `Agent_${i}`,
    specialty: base.specialty,
    skills: [...new Set([...base.skills, "build", "wander"])],
    startItems: base.startItems,
  });
}

// Unsloth Local/Remote Qwen Brain with resilient FallbackBrain
const unslothBrain = new UnslothBrain({
  apiUrl: process.env.UNSLOTH_API_URL || "http://100.93.37.27:8888/v1",
  apiKey: process.env.UNSLOTH_API_KEY || "sk-unsloth-16d5648902607331627668509a8a0628",
  model: process.env.UNSLOTH_MODEL || "unsloth/DeepSeek-V4-Flash-GGUF",
});
const brain = new FallbackBrain(unslothBrain, new StubBrain());
const decisionLog = fs.createWriteStream(new URL("../../logs/decisions.jsonl", import.meta.url), { flags: "a" });

// ---------------------------------------------------------------------------
// Chat bridge (WS on port 3001).
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ port: CHAT_WS_PORT });
const clients = new Set();
wss.on("connection", (ws) => {
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  ws.on("message", (raw) => {
    try {
      const { target, text, playerPos: msgPlayerPos } = JSON.parse(raw.toString());
      const posToPass = msgPlayerPos || (havePlayerPos ? playerPos : null);
      if (target === "all") {
        for (const b of Object.values(bots)) b.deliverPlayerMessage(text, posToPass);
      } else {
        const bot = bots[target];
        if (bot) bot.deliverPlayerMessage(text, posToPass);
      }
    } catch (e) {
      console.error("bad ws message", e);
    }
  });
});

function broadcast(event) {
  if (viewerHandle && typeof viewerHandle.broadcast === "function") {
    try { viewerHandle.broadcast(event); } catch (_) {}
  }
  const payload = JSON.stringify(event);
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(payload);
  }
}

// ---------------------------------------------------------------------------
// Shared RCON connection.
// ---------------------------------------------------------------------------
const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "server");
let rconPromise = null;
function getRcon() {
  if (!rconPromise) {
    const password = fs.readFileSync(path.join(SERVER_DIR, ".rcon-password"), "utf8").trim();
    rconPromise = Rcon.connect({ host: HOST, port: 25575, password }).catch((e) => {
      console.error("[rcon] unavailable:", e.message);
      return null;
    });
  }
  return rconPromise;
}

// ---------------------------------------------------------------------------
// Player & Agent placement.
// ---------------------------------------------------------------------------
// Tree-line plaza: solid flat ground at y=64 on the apron right next to natural trees and player spawn
const playerSpawn = { x: -52, y: 64, z: 36 };
const surfaceSpawns = [
  { x: -50, y: 64, z: 36 },
  { x: -48, y: 64, z: 38 },
  { x: -52, y: 64, z: 40 },
  { x: -46, y: 64, z: 34 },
];

let playerPos = { x: playerSpawn.x, y: playerSpawn.y, z: playerSpawn.z };
let havePlayerPos = false;
let relocatedInitialClump = false;

const SAFE_X_MIN = -52;
const SAFE_X_MAX = 52;
const SAFE_Z_MIN = -52;
const SAFE_Z_MAX = 52;

async function placeAgent(username, index) {
  const rcon = await getRcon();
  if (!rcon) return;

  const minFloor = floorY();
  let x, y, z, where;
  if (havePlayerPos) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 1.5 + Math.random() * 2.5; // 1.5–4.0 blocks from player
    x = Number(Math.max(SAFE_X_MIN, Math.min(SAFE_X_MAX, playerPos.x + Math.cos(angle) * dist)).toFixed(1));
    y = Number(Math.max(minFloor, playerPos.y).toFixed(1));
    z = Number(Math.max(SAFE_Z_MIN, Math.min(SAFE_Z_MAX, playerPos.z + Math.sin(angle) * dist)).toFixed(1));
    where = "near player";
  } else {
    const p = surfaceSpawns[index % surfaceSpawns.length];
    x = p.x;
    y = p.y;
    z = p.z;
    where = "plaza surface";
  }
  await rcon.send(`tp ${username} ${x} ${y} ${z}`);
  console.log(`[spawn] tp ${username} → ${x} ${y} ${z} (${where})`);
}

async function teleportAllToPlayer() {
  const rcon = await getRcon();
  if (!rcon) return;
  const minFloor = floorY();
  const safeY = Number(Math.max(minFloor, playerPos.y).toFixed(1));
  console.log(`[spawn] Player joined at (${playerPos.x.toFixed(1)}, ${safeY}, ${playerPos.z.toFixed(1)}) — relocating all agents near player...`);
  for (const name of Object.keys(bots)) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 1.5 + Math.random() * 2.5; // 1.5–4.0 blocks from player
    const x = Number(Math.max(SAFE_X_MIN, Math.min(SAFE_X_MAX, playerPos.x + Math.cos(angle) * dist)).toFixed(1));
    const y = safeY;
    const z = Number(Math.max(SAFE_Z_MIN, Math.min(SAFE_Z_MAX, playerPos.z + Math.sin(angle) * dist)).toFixed(1));
    await rcon.send(`tp ${name} ${x} ${y} ${z}`).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Bot spawning with retry logic.
// ---------------------------------------------------------------------------
const bots = {};
let spawnCount = 0;

function spawnOne(profile, index, attempt = 0) {
  let spawned = false;

  const bot = spawnAgent(profile, {
    host: HOST,
    port: PORT,
    brain,
    floorY: floorY(),
    placeOnSpawn: (username) => {
      placeAgent(username, index).catch((e) => console.error(`[rcon] tp ${username} failed:`, e.message));
    },
    rescueAgent: async (username) => {
      const rcon = await getRcon();
      if (!rcon) return;
      const minFloor = floorY();
      const p = surfaceSpawns[index % surfaceSpawns.length] || { x: -52, y: minFloor, z: 36 };
      const safeY = Math.max(minFloor, p.y);
      await rcon.send(`tp ${username} ${p.x} ${safeY} ${p.z}`).catch(() => {});
      console.log(`[rescue] tp ${username} to safe surface (${p.x}, ${safeY}, ${p.z})`);
    },
    placeBlock: async (x, y, z, blockName) => {
      const rcon = await getRcon();
      if (!rcon) return;
      const cleanBlock = String(blockName).replace(/[^a-z0-9_:]/gi, "").toLowerCase() || "stone_bricks";
      const bx = Math.floor(x);
      const by = Math.floor(y);
      const bz = Math.floor(z);
      await rcon.send(`setblock ${bx} ${by} ${bz} ${cleanBlock}`).catch((e) => {
        console.warn(`[build] setblock error:`, e.message);
      });
      console.log(`[build] ${profile.name} placed ${cleanBlock} at (${bx}, ${by}, ${bz})`);
      broadcast({ type: "blockPlaced", x: bx, y: by, z: bz, block: cleanBlock, agent: profile.name });
    },
    onThinking: (name, active) => broadcast({ type: "thinking", agent: name, active }),
    onSpeak: (name, text) => broadcast({ type: "speak", agent: name, text }),
    logDecision: (record) => {
      decisionLog.write(JSON.stringify(record) + "\n");
      broadcast({ type: "decision", ...record });
    },
  });
  bots[profile.name] = bot;

  function retryOnFail(reason) {
    if (spawned) return;
    if (attempt < MAX_RETRIES) {
      console.log(`[spawn] ${profile.name} failed (${reason}), retry ${attempt + 1}/${MAX_RETRIES} in 2s...`);
      setTimeout(() => spawnOne(profile, index, attempt + 1), 2000);
    } else {
      console.error(`[spawn] ${profile.name} gave up after ${MAX_RETRIES} retries`);
    }
  }

  bot.once("kicked", (r) => retryOnFail(`kicked: ${r}`));
  bot.once("end", (r) => { if (!spawned) retryOnFail(`end: ${r}`); });
  bot.on("error", (e) => { if (!spawned) retryOnFail(`error: ${e.message}`); });

  bot.once("spawn", () => {
    spawned = true;
    spawnCount++;
    console.log(`[spawn] ${profile.name} online (${spawnCount}/${BOT_COUNT})`);
  });
}

// ---------------------------------------------------------------------------
// Observer: stationary spectator bot as camera chunk anchor.
// ---------------------------------------------------------------------------
let viewerHandle = null;

function spawnObserver() {
  const bot = mineflayer.createBot({ host: HOST, port: PORT, username: "Observer", auth: "offline" });

  bot.once("spawn", async () => {
    const rcon = await getRcon();
    if (rcon) {
      const p = playerSpawn;
      await rcon.send(`tp Observer ${p.x} ${p.y} ${p.z}`).catch(() => {});
      await rcon.send("gamemode spectator Observer").catch(() => {});
    }

    if (viewerHandle) {
      viewerHandle.rebind(bot);
      console.log("[spawn] Observer reconnected — viewer rebound");
      return;
    }

    const solids = monumentSolids();
    viewerHandle = startViewerServer(bot, {
      port: VIEWER_PORT,
      viewDistance: 4,
      solids: solids.positions,
      floorY: floorY(),
      center: playerSpawn,
      spawn: playerSpawn,
      onPlayerMove: (pos) => {
        playerPos = { x: pos.x, y: pos.y, z: pos.z };
        if (!havePlayerPos) {
          havePlayerPos = true;
          if (!relocatedInitialClump) {
            relocatedInitialClump = true;
            teleportAllToPlayer();
          }
        }
      },
      onPlayerChat: ({ target, text, playerPos: msgPlayerPos }) => {
        const posToPass = msgPlayerPos || (havePlayerPos ? playerPos : null);
        if (target === "all") {
          for (const b of Object.values(bots)) b.deliverPlayerMessage(text, posToPass);
        } else {
          const bot = bots[target];
          if (bot) bot.deliverPlayerMessage(text, posToPass);
        }
      },
    });
    console.log("[spawn] Observer online — viewer attached");
  });

  bot.on("error", (e) => console.error("[Observer] error:", e.message));
  bot.on("kicked", (r) => console.error("[Observer] kicked:", r));
  bot.on("end", (r) => {
    console.error("[Observer] disconnected:", r, "— retrying in 3s");
    setTimeout(spawnObserver, 3000);
  });
}

// Start Observer & Queue agent spawns
spawnObserver();

console.log(`[spawn] queuing ${BOT_COUNT} bots at ${SPAWN_DELAY}ms intervals...`);
profiles.forEach((profile, i) => {
  setTimeout(() => spawnOne(profile, i), 1000 + i * SPAWN_DELAY);
});

// Set creative mode for all bots after spawn (exclude Observer)
const totalSpawnTime = BOT_COUNT * SPAWN_DELAY;
setTimeout(async () => {
  const rcon = await getRcon();
  if (rcon) {
    await rcon.send("gamemode creative @a[name=!Observer]").catch(() => {});
    await rcon.send("gamemode spectator Observer").catch(() => {});
    console.log(`[rcon] set all agents to creative mode (${spawnCount}/${BOT_COUNT} online, Observer in spectator)`);
  }
}, totalSpawnTime + 5000);

console.log(`Chat bridge WS on ws://localhost:${CHAT_WS_PORT}`);
console.log(`Spawning ${BOT_COUNT} bots...`);
