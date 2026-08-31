import mineflayer from "mineflayer";
import pathfinderPkg from "mineflayer-pathfinder";
import vec3 from "vec3";
import { makeBehaviorTree } from "./behaviorTree.js";

const { pathfinder, Movements } = pathfinderPkg;

// Brain decision cadence: randomized 3–5s per agent so they naturally
// stagger across server ticks.
const SLOW_LOOP_MIN = 3_000;
const SLOW_LOOP_MAX = 5_000;

function randomSlowDelay() {
  return SLOW_LOOP_MIN + Math.random() * (SLOW_LOOP_MAX - SLOW_LOOP_MIN);
}

// profile: entry from profiles/agents.json
// opts: { host, port, brain, placeBlock, onSpeak(name, text), logDecision(record) }
export function spawnAgent(profile, opts) {
  const bot = mineflayer.createBot({
    host: opts.host,
    port: opts.port,
    username: profile.name,
    auth: "offline",
  });

  const state = {
    currentGoal: "wander",
    pendingMessage: null,
    recentChat: [],
    placeBlock: opts.placeBlock || null,
  };
  bot.loadPlugin(pathfinder);

  bot.once("spawn", () => {
    opts.placeOnSpawn?.(bot.username);

    // Pathfinder tuning for 60-bot performance: shallow search, no digging,
    // allow parkour (jump gaps) for better monument navigation.
    const moves = new Movements(bot);
    moves.maxDropDown = 3;
    moves.canDig = false;
    moves.canPlaceOn = false;
    moves.allowParkour = true;
    bot.pathfinder.setMovements(moves);
    console.log(`[pathfinder] ${profile.name} initialized (maxDropDown=3, canDig=false, allowParkour=true)`);

    const tree = makeBehaviorTree(bot, state, opts);

    // Fast loop: survival reflexes, then (only if truly idle) start a new
    // goal. Calling act() unconditionally every tick was the reason agents
    // looked frozen despite constant decisions: wander() issues a fresh
    // random-direction path each time it runs, so an unconditional call here
    // aborted every in-flight path after ~2s and replaced it with an
    // unrelated new one — net displacement stayed near zero even though the
    // bots were "active" every tick. reflex() already forces a re-pick via
    // its own stuck/timeout detection, and goal_reached below re-picks the
    // instant a path actually finishes — so this only needs to fire when
    // pathfinder has nothing in flight at all (first tick, or after a goal
    // that resolved without a path, e.g. "chat").
    const fastTimer = setInterval(() => {
      if (tree.reflex()) return;
      if (!bot.pathfinder.isMoving()) tree.act();
    }, 2000);

    // Slow loop: the only place tokens get spent. Recursive setTimeout with
    // randomized delay so agents naturally stagger.
    let slowTimer = null;
    let isExecutingLoop = false;

    async function triggerSlowLoopNow () {
      if (isExecutingLoop) return;
      if (slowTimer) clearTimeout(slowTimer);
      isExecutingLoop = true;
      try {
        await runSlowLoop(bot, profile, state, opts);
      } catch (e) {
        console.error(`[brain] ${profile.name} loop error:`, e.message);
      } finally {
        isExecutingLoop = false;
        scheduleSlowLoop();
      }
    }

    function scheduleSlowLoop() {
      if (slowTimer) clearTimeout(slowTimer);
      slowTimer = setTimeout(async () => {
        await triggerSlowLoopNow();
      }, randomSlowDelay());
    }
    // First decision on startup
    scheduleSlowLoop();

    // Continuous movement: when a path completes, immediately pick a new target.
    bot.on("goal_reached", () => {
      tree.act();
    });

    // Pathfinder failure fallback: if pathfinder cannot compute a route, force
    // direct movement (lookAt + walk forward for 1.5s) so bots never idle.
    bot.on("path_update", (r) => {
      if (r.status === "noPath" || r.status === "timeout") {
        console.log(`[pathfinder] ${profile.name} ${r.status}, using direct-walk fallback`);
        tree.forceWalk();
      }
    });

    bot.on("end", () => {
      clearInterval(fastTimer);
      clearTimeout(slowTimer);
    });
  });

  bot.on("chat", (username, message) => {
    if (username === bot.username) return;
    state.recentChat.push({ from: username, message });
    state.recentChat = state.recentChat.slice(-10);
  });

  bot.on("error", (err) => console.error(`[${profile.name}] error:`, err.message));
  bot.on("kicked", (reason) => console.error(`[${profile.name}] kicked:`, reason));
  bot.on("end", (reason) => console.error(`[${profile.name}] disconnected:`, reason));

  // Called by the chat bridge when the human player messages this agent directly.
  bot.deliverPlayerMessage = (text, playerPos = null) => {
    state.pendingMessage = text;
    if (playerPos && bot.entity && bot.entity.position) {
      try {
        bot.lookAt(vec3(playerPos.x, playerPos.y + 1.5, playerPos.z));
      } catch (_) {}
    }
    // Instant cognitive interrupt: trigger brain decision immediately
    setTimeout(() => {
      triggerSlowLoopNow?.().catch(() => {});
    }, 50);
  };

  return bot;
}

// 3D Spatial Scanner: collects solid blocks & air coordinates around the bot
function scanSurroundings(bot) {
  const p = bot.entity.position;
  if (!p) return { nearbyBlocks: [], nearbyAir: [] };

  const cx = Math.floor(p.x);
  const cy = Math.floor(p.y);
  const cz = Math.floor(p.z);

  const nearbyBlocks = [];
  const nearbyAir = [];

  for (let dx = -3; dx <= 3; dx++) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dy = -1; dy <= 3; dy++) {
        const pos = vec3(cx + dx, cy + dy, cz + dz);
        const block = bot.blockAt(pos);
        if (!block) continue;
        if (block.name !== "air" && block.name !== "cave_air") {
          if (nearbyBlocks.length < 15) {
            nearbyBlocks.push({ block: block.name, x: pos.x, y: pos.y, z: pos.z });
          }
        } else if (dy >= 0 && dy <= 2) {
          // Open air positions
          const below = bot.blockAt(vec3(pos.x, pos.y - 1, pos.z));
          if (below && below.name !== "air" && nearbyAir.length < 8) {
            nearbyAir.push({ x: pos.x, y: pos.y, z: pos.z, supportedBy: below.name });
          }
        }
      }
    }
  }

  return { nearbyBlocks, nearbyAir };
}

async function runSlowLoop(bot, profile, state, opts) {
  const p = bot.entity.position;
  const yawDeg = Math.round((bot.entity.yaw * 180) / Math.PI);
  const { nearbyBlocks, nearbyAir } = scanSurroundings(bot);

  // Proximity-filtered nearby players
  const nearbyAgents = Object.values(bot.players)
    .filter((player) => player.username !== bot.username && player.entity)
    .filter((player) => bot.entity.position.distanceTo(player.entity.position) < 20)
    .map((player) => ({
      name: player.username,
      x: Number(player.entity.position.x.toFixed(1)),
      y: Number(player.entity.position.y.toFixed(1)),
      z: Number(player.entity.position.z.toFixed(1)),
    }));

  const context = {
    position: {
      x: Number(p.x.toFixed(1)),
      y: Number(p.y.toFixed(1)),
      z: Number(p.z.toFixed(1)),
      yaw: yawDeg,
    },
    health: bot.health,
    food: bot.food,
    inventory: bot.inventory.items().map((i) => i.name),
    nearbyAgents,
    nearbyBlocks,
    nearbyAir,
    recentChat: state.recentChat,
    incomingMessage: state.pendingMessage,
  };
  state.pendingMessage = null;

  const tStart = Date.now();
  opts.onThinking?.(profile.name, true);
  let decision;
  try {
    decision = await opts.brain.decide(profile, context);
  } catch (e) {
    decision = { goal: "wander", reason: "error: " + e.message, source: "fallback" };
  } finally {
    opts.onThinking?.(profile.name, false);
  }
  const latencyMs = Date.now() - tStart;

  state.currentGoal = decision.goal;

  // Execute 3D Building Actions if provided by Qwen
  if (Array.isArray(decision.buildActions) && decision.buildActions.length > 0) {
    for (const action of decision.buildActions.slice(0, 6)) {
      if (Number.isFinite(action.x) && Number.isFinite(action.y) && Number.isFinite(action.z) && action.block) {
        opts.placeBlock?.(action.x, action.y, action.z, action.block);
      }
    }
  }

  if (decision.say) {
    const cleanSay = String(decision.say).replace(/\s+/g, " ").trim().slice(0, 200);
    if (cleanSay) {
      bot.chat(cleanSay);
      opts.onSpeak?.(profile.name, cleanSay);
    }
  }

  opts.logDecision?.({
    t: Date.now(),
    agent: profile.name,
    specialty: profile.specialty,
    goal: decision.goal,
    reason: decision.reason,
    say: decision.say ?? null,
    buildActions: decision.buildActions || [],
    latency_ms: latencyMs,
    source: decision.source || "llm",
    model: decision.model || null,
    endpoint: decision.endpoint || null,
    rawPrompt: decision.rawPrompt || null,
    rawResponse: decision.rawResponse || null,
    contextSnapshot: decision.contextSnapshot || {
      position: context.position,
      health: context.health,
      inventory: context.inventory,
      nearbyAgents: context.nearbyAgents,
      incomingMessage: context.incomingMessage,
    },
  });
}
