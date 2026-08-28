// Fast loop (runs every tick, no LLM). Handles survival reflexes, continuous
// movement, and stuck detection while wandering.
//
// Path timeout: every movement goal records when it started and where the bot
// was standing. If 6s elapse (hard timeout) or the bot hasn't moved more
// than 0.5 blocks in 2.5s (stuck on voxel geometry), the path is cancelled and
// a fresh destination is picked immediately.
//
// Direct-walk fallback: when pathfinder fails (noPath / timeout), the bot
// picks a random direction, looks at it, and walks forward for 1.5s using
// raw control states. This guarantees bots are never stationary.
import pathfinderPkg from "mineflayer-pathfinder";
import vec3 from "vec3";
// #region DEBUG
import fs from "node:fs";
// #endregion DEBUG

const { goals: pfGoals } = pathfinderPkg;

const PATH_HARD_TIMEOUT = 6000; // ms — cancel any path older than this
const PATH_STUCK_TIME = 2500;   // ms — after this long, check if bot actually moved
const PATH_STUCK_DIST = 0.5;    // blocks — less than this = stuck

const SAFE_X_MIN = -52;
const SAFE_X_MAX = 52;
const SAFE_Z_MIN = -52;
const SAFE_Z_MAX = 52;

export function makeBehaviorTree(bot, state, opts = {}) {
  const floorY = opts?.floorY ?? 64;
  const rescueAgent = opts?.rescueAgent;

  // Path-tracking state: detect stuck / timed-out navigation.
  let pathStartTime = 0;
  let pathStartPos = null;

  // Direct-walk fallback timer — prevents overlapping walks.
  let directWalkUntil = 0;

  function beginPath(goal) {
    // #region DEBUG
    try {
      fs.appendFileSync("/Users/luciansinger/llm-society-sim/.claude/debug.log",
        JSON.stringify({ t: Date.now(), tag: "[DEBUG H2]", type: "beginPath", bot: bot.username, pos: bot.entity.position, goalType: goal?.constructor?.name }) + "\n"
      );
    } catch {}
    // #endregion DEBUG
    bot.pathfinder.setGoal(goal);
    pathStartTime = Date.now();
    pathStartPos = bot.entity.position.clone();
  }

  function isPathStuck() {
    if (!pathStartTime) return false;
    const elapsed = Date.now() - pathStartTime;
    if (elapsed >= PATH_HARD_TIMEOUT) return true;
    if (elapsed >= PATH_STUCK_TIME && pathStartPos) {
      if (bot.entity.position.distanceTo(pathStartPos) < PATH_STUCK_DIST) return true;
    }
    return false;
  }

  function clearPath() {
    bot.pathfinder.setGoal(null);
    pathStartTime = 0;
    pathStartPos = null;
  }

  return {
    // Called frequently. Returns true if it took an action (skip goal execution this tick).
    reflex() {
      // --- Elevation check: rescue agent if fallen below ground plane ---
      if (bot.entity?.position && bot.entity.position.y < floorY - 0.5) {
        clearPath();
        if (directWalkUntil > 0) {
          bot.setControlState("forward", false);
          bot.setControlState("sprint", false);
          directWalkUntil = 0;
        }
        if (typeof rescueAgent === "function") {
          rescueAgent(bot.username);
        }
        return true;
      }

      // --- Don't interrupt an active direct-walk fallback ---
      if (Date.now() < directWalkUntil) return true;
      // If direct walk just expired, stop the forward control
      if (directWalkUntil > 0) {
        bot.setControlState("forward", false);
        bot.setControlState("sprint", false);
        directWalkUntil = 0;
      }

      // --- Stuck / timeout detection ---
      if (isPathStuck()) {
        clearPath();
        state.currentGoal = "wander";
        // Fall through to act() on this same tick by returning false.
      }

      // --- Survival reflexes ---
      if (bot.food < 15 && hasFood(bot)) {
        eat(bot);
        return true;
      }
      const hostile = bot.nearestEntity((e) => e.kind === "Hostile" && bot.entity.position.distanceTo(e.position) < 8);
      if (hostile) {
        flee(bot, hostile, beginPath);
        return true;
      }
      return false;
    },

    // Executes state.currentGoal (set by the slow LLM loop in agent.js).
    async act() {
      // Occasional sprint burst (~15% of movement ticks).
      bot.setControlState("sprint", Math.random() < 0.15);

      switch (state.currentGoal) {
        case "wander":
          return wander(bot, beginPath);
        case "gather_wood":
          return gatherWood(bot, beginPath);
        case "farm":
          return farm(bot, beginPath);
        case "mine":
          return mine(bot, beginPath);
        case "build":
          return wander(bot, beginPath);
        case "chat":
          return; // handled by agent.js via Brain.say
        case "trade":
          return; // placeholder for economy
        default:
          return wander(bot, beginPath);
      }
    },

    // Direct-walk fallback: used when pathfinder fails (called from agent.js).
    // Bot picks a safe direction (steering inward if near edges) and walks forward for 1.5s.
    forceWalk() {
      clearPath();
      const p = bot.entity.position;
      let angle;
      if (p.x < -46 || p.x > 46 || p.z < -46 || p.z > 46) {
        // Steer back towards center plaza
        angle = Math.atan2(36 - p.z, -52 - p.x);
      } else {
        angle = Math.random() * Math.PI * 2;
      }
      const dist = 3 + Math.random() * 2;
      const targetX = Math.max(SAFE_X_MIN, Math.min(SAFE_X_MAX, p.x + Math.cos(angle) * dist));
      const targetZ = Math.max(SAFE_Z_MIN, Math.min(SAFE_Z_MAX, p.z + Math.sin(angle) * dist));
      const target = vec3(targetX, Math.max(floorY, p.y), targetZ);
      bot.lookAt(target).then(() => {
        bot.setControlState("forward", true);
        directWalkUntil = Date.now() + 1500;
      }).catch(() => {
        bot.setControlState("forward", true);
        directWalkUntil = Date.now() + 1500;
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Movement helpers.
// ---------------------------------------------------------------------------
function hasFood(bot) {
  return bot.inventory.items().some((i) => i.name.includes("bread") || i.name.includes("apple") || i.name.includes("cooked"));
}

function eat(bot) {
  const item = bot.inventory.items().find((i) => i.name.includes("bread") || i.name.includes("apple") || i.name.includes("cooked"));
  if (item) bot.equip(item, "hand").then(() => bot.consume()).catch(() => {});
}

function flee(bot, hostile, beginPath) {
  const away = bot.entity.position.minus(hostile.position).normalize().scaled(6).plus(bot.entity.position);
  const targetX = Math.max(SAFE_X_MIN, Math.min(SAFE_X_MAX, away.x));
  const targetZ = Math.max(SAFE_Z_MIN, Math.min(SAFE_Z_MAX, away.z));
  beginPath(new pfGoals.GoalNearXZ(targetX, targetZ, 2));
}

// Pick a lively wander point bounded within the safe plaza / apron floor area
function wander(bot, beginPath) {
  const p = bot.entity.position;
  const originX = -52;
  const originZ = 36;
  const distFromCenter = Math.hypot(p.x - originX, p.z - originZ);

  let targetX, targetZ;
  if (p.x < -46 || p.x > 46 || p.z < -46 || p.z > 46 || distFromCenter > 16) {
    // Steer back towards plaza center if wandered too far or near edge
    const angle = Math.atan2(originZ - p.z, originX - p.x) + (Math.random() - 0.5) * 0.4;
    const dist = 3 + Math.random() * 4;
    targetX = p.x + Math.cos(angle) * dist;
    targetZ = p.z + Math.sin(angle) * dist;
  } else {
    // Local wander in plaza
    const angle = Math.random() * Math.PI * 2;
    const dist = 3 + Math.random() * 4;
    targetX = p.x + Math.cos(angle) * dist;
    targetZ = p.z + Math.sin(angle) * dist;
  }

  // Strictly clamp wander goals within the safe apron boundary
  targetX = Math.max(SAFE_X_MIN, Math.min(SAFE_X_MAX, targetX));
  targetZ = Math.max(SAFE_Z_MIN, Math.min(SAFE_Z_MAX, targetZ));
  beginPath(new pfGoals.GoalNearXZ(targetX, targetZ, 2));
}

function approachAndBreak(bot, block, beginPath) {
  const dist = bot.entity.position.distanceTo(block.position);
  if (dist <= 4.5) {
    if (bot.canDigBlock(block)) bot.dig(block).catch(() => {});
    return;
  }
  beginPath(new pfGoals.GoalLookAtBlock(block.position, bot.world));
}

function gatherWood(bot, beginPath) {
  const log = bot.findBlock({ matching: (b) => b.name.endsWith("_log"), maxDistance: 12 });
  if (log) approachAndBreak(bot, log, beginPath);
  else wander(bot, beginPath);
}

function farm(bot, beginPath) {
  const crop = bot.findBlock({ matching: (b) => b.name === "wheat" && b.metadata === 7, maxDistance: 12 });
  if (crop) approachAndBreak(bot, crop, beginPath);
  else wander(bot, beginPath);
}

function mine(bot, beginPath) {
  const ore = bot.findBlock({ matching: (b) => b.name.includes("_ore"), maxDistance: 12 });
  if (ore) approachAndBreak(bot, ore, beginPath);
  else wander(bot, beginPath);
}
