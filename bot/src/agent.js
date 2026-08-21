import mineflayer from "mineflayer";
import pathfinderPkg from "mineflayer-pathfinder";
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

    const tree = makeBehaviorTree(bot, state);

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
    // randomized delay so all 60 agents naturally stagger.
    let slowTimer = null;
    function scheduleSlowLoop() {
      slowTimer = setTimeout(() => {
        runSlowLoop(bot, profile, state, opts);
        scheduleSlowLoop();
      }, randomSlowDelay());
    }
    runSlowLoop(bot, profile, state, opts); // first decision immediately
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
  bot.deliverPlayerMessage = (text) => {
    state.pendingMessage = text;
  };

  return bot;
}

async function runSlowLoop(bot, profile, state, opts) {
  const context = {
    health: bot.health,
    food: bot.food,
    inventory: bot.inventory.items().map((i) => i.name),
    nearbyAgents: Object.values(bot.players)
      .map((p) => p.username)
      .filter((n) => n !== bot.username),
    recentChat: state.recentChat,
    incomingMessage: state.pendingMessage,
  };
  state.pendingMessage = null;

  const decision = await opts.brain.decide(profile, context);
  state.currentGoal = decision.goal;

  if (decision.say) {
    bot.chat(decision.say);
    opts.onSpeak?.(profile.name, decision.say);
  }

  opts.logDecision?.({
    t: Date.now(),
    agent: profile.name,
    specialty: profile.specialty,
    goal: decision.goal,
    reason: decision.reason,
    say: decision.say ?? null,
  });
}
