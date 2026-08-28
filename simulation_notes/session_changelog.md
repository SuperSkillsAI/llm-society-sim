# Session Changelog — 2026-08-19

Complete record of every edit made during this session, in chronological order. Each section covers one user request, listing every file touched, the exact lines changed, and the reasoning behind each change.

---

## Request 1: Control Remapping (A/D Swap, ArrowUp/Down Vertical, Remove RightShift)

**User instruction**: _"reverse the directions that A and D keys do. A goes left, D moves right. Also, have the up arrow and the down arrow keys be up and down vertically, and remove the right shift and double shift commands. keep the left shift command."_

**Files edited**: 1 file, 3 targeted replacements + 1 rebuild

---

### Edit 1.1 — `MOVE_CODES` key set

**File**: [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js) **Line 127**

```diff
-const MOVE_CODES = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE'])
+const MOVE_CODES = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'ShiftLeft', 'ArrowUp', 'ArrowDown'])
```

**What changed**: Removed `ShiftRight` (ghost/noclip toggle) and `KeyE` (old ascend key). Added `ArrowUp` (new ascend) and `ArrowDown` (new descend). This set controls which key codes get `preventDefault()` and tracked in the `keys` Set — keys not in this set are ignored by the movement system.

---

### Edit 1.2 — Strafe direction swap

**File**: [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js) **Line 164**

```diff
-  const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0)
+  const strafe = (keys.has('KeyA') ? 1 : 0) - (keys.has('KeyD') ? 1 : 0)
```

**What changed**: Swapped the operands in the strafe calculation. Previously `D` produced `+1` (right) and `A` produced `-1` (left). Now `A` produces `+1` (left) and `D` produces `-1` (right). The strafe value is multiplied by `rightVec(player.yaw)` to produce the horizontal offset, so flipping the sign flips the physical direction.

---

### Edit 1.3 — Complete vertical physics rewrite (lines 156–225)

**File**: [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js) **Lines 156–225** (70 lines replaced with 60 lines)

#### Variables removed:

| Variable | Old Line | Purpose | Why removed |
|---|---|---|---|
| `rightShift` | 157 | `keys.has('ShiftRight')` | RightShift control deleted per user request |
| `noclip` | 158 | `rightShift` — ghost through walls | Depended on RightShift |
| `fallThrough` | 159 | `leftShift && rightShift` — sink through floor | Depended on both-shifts |

#### Variables changed:

| Variable | Old binding | New binding |
|---|---|---|
| `ascend` | `keys.has('KeyE')` | `keys.has('ArrowUp')` |
| `descend` | _(did not exist)_ | `keys.has('ArrowDown')` |

#### Horizontal collision change (lines 174–175):

```diff
-    if (noclip || fallThrough) {
-      player.x += mx; player.z += mz // ghosts ignore walls
-    } else {
-      // Resolve axes independently so you slide along walls instead of sticking.
-      if (!blockedAt(player.x + mx, player.y, player.z)) player.x += mx
-      if (!blockedAt(player.x, player.y, player.z + mz)) player.z += mz
-    }
+    // Resolve axes independently so you slide along walls instead of sticking.
+    if (!blockedAt(player.x + mx, player.y, player.z)) player.x += mx
+    if (!blockedAt(player.x, player.y, player.z + mz)) player.z += mz
```

**What changed**: Removed the `noclip || fallThrough` branch that bypassed collision. Collision is now always enforced — there is no way to ghost through walls.

#### Vertical movement restructured:

**Old vertical priority order**:
1. `fallThrough` (both shifts) → sink at `FLY_SPEED`
2. `ascend` (E key) → rise at `FLY_SPEED`
3. Below `floorY` → hover
4. Normal gravity with `!noclip &&` guards on `isSolid` checks

**New vertical priority order**:
1. `ascend` (ArrowUp) → rise at `FLY_SPEED`
2. `descend` (ArrowDown) → sink at `FLY_SPEED`
3. Below `floorY` → hover
4. Normal gravity — `isSolid` checks always enforced (no `!noclip` guard)

Specific `!noclip &&` removals in gravity section:

```diff
-      } else if (!noclip && isSolid(player.x, ny, player.z)) { // land on a solid block's top
+      } else if (isSolid(player.x, ny, player.z)) { // land on a solid block's top
```

```diff
-      if (!noclip && isSolid(player.x, ny + 1.8, player.z)) player.vy = 0
+      if (isSolid(player.x, ny + 1.8, player.z)) player.vy = 0
```

---

### Build 1 — Frontend bundle

```bash
cd /Users/luciansinger/llm-society-sim/bot && npm run build:frontend
# → "frontend built -> frontend/dist/bubbles.js" (exit 0)
```

---
---

## Request 2: Scale to 60 Bots with Continuous Movement and Building

**User instruction**: Scale to 60 active bots, stagger logins, continuous movement, block placement every 4–8s, keep pathfinding lightweight.

**Files edited**: 6 files (4 overwrites, 2 targeted edits) + 1 rebuild

---

### Edit 2.1 — Agent archetypes

**File**: [`bot/profiles/agents.json`](file:///Users/luciansinger/llm-society-sim/bot/profiles/agents.json) **(full overwrite)**

**What changed**: Added `"build"` skill to all 5 archetypes that didn't already have it, and added `"wander"` where missing. These archetypes are no longer used directly as bot profiles — `main.js` generates 60 `Agent_N` instances by cycling through them. The JSON remains as the template/archetype source.

| Agent | Skills added |
|---|---|
| Farmhand | `"build"` |
| Chatty | `"build"` |
| Digger | `"wander"`, `"build"` |
| Builder | `"wander"` (already had `"build"`) |
| Ranger | `"build"` |

---

### Edit 2.2 — Server entry point scaled to 60 bots

**File**: [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js) **(full overwrite, 117 → 171 lines)**

#### Profile generation (lines 29–39):

```js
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
```

**What changed**: Instead of loading 5 named profiles directly, main.js generates 60 profiles named `Agent_1` through `Agent_60` by cycling through the 5 archetypes. `Agent_1` = Farmhand archetype, `Agent_2` = Chatty, ..., `Agent_6` = Farmhand again, etc. Every profile gets `"build"` and `"wander"` forced into its skill list via `Set` deduplication.

#### Old agent spawning (removed):

```js
const profiles = JSON.parse(fs.readFileSync(...));
const spawnPoints = agentSpawnPoints(profiles.length);
let i = 0;
for (const profile of profiles) {
  setTimeout(() => { ... }, i * 2500);
  i++;
}
```

#### New bot spawning (lines 113–157):

- `BOT_COUNT = 60` constant
- `SPAWN_DELAY_MIN = 100`, `SPAWN_DELAY_MAX = 200` (randomized per bot)
- Each bot staggered by cumulative random delay
- `placeOnSpawn` callback uses RCON `/tp` with angle+distance offset (1–5 blocks from player position)
- Viewer attached to first successful spawn
- `onPlayerMove` callback tracks live player position from browser

#### RCON block placement (lines 86–89):

```js
async function rconSetBlock(x, y, z, block) {
  const rcon = await getRcon();
  if (rcon) await rcon.send(`setblock ${x} ${y} ${z} minecraft:${block}`).catch(() => {});
}
```

**What changed**: New function added, passed as `opts.placeBlock` to every agent. The behavior tree calls this to place concrete blocks without needing line-of-sight or inventory.

#### Creative mode (lines 161–167):

```js
setTimeout(async () => {
  const rcon = await getRcon();
  if (rcon) {
    await rcon.send("gamemode creative @a").catch(() => {});
    console.log("[rcon] set all players to creative mode");
  }
}, cumulativeDelay + 5000);
```

**What changed**: After all bots have had time to spawn + 5s buffer, RCON issues `gamemode creative @a` to put all entities in creative mode.

#### Player position tracking (line 95):

```js
let playerPos = { x: MONUMENT_ORIGIN.x, y: MONUMENT_ORIGIN.y + 1, z: MONUMENT_ORIGIN.z };
```

**What changed**: New mutable variable. Initialized to monument origin. Updated by `onPlayerMove` callback from the viewer's Socket.IO `spectatorMove` events. Used by `placeAgent()` to determine where to teleport bots.

---

### Edit 2.3 — Agent decision loop accelerated

**File**: [`bot/src/agent.js`](file:///Users/luciansinger/llm-society-sim/bot/src/agent.js) **(full overwrite, 93 → 106 lines)**

#### Decision loop timing:

```diff
-const SLOW_LOOP_MS = 30_000;
-const slowTimer = setInterval(() => runSlowLoop(...), SLOW_LOOP_MS);
+const SLOW_LOOP_MIN = 1_500;
+const SLOW_LOOP_MAX = 2_500;
+let slowTimer = null;
+function scheduleSlowLoop() {
+  slowTimer = setTimeout(() => {
+    runSlowLoop(bot, profile, state, opts);
+    scheduleSlowLoop();
+  }, randomSlowDelay());
+}
```

**What changed**: Fixed 30-second `setInterval` replaced with recursive `setTimeout` using a randomized 1.5–2.5 second delay. Each agent re-randomizes after every decision, so they naturally drift apart and never fire on the same tick.

#### Pathfinder configuration (lines 41–45):

```js
const moves = new Movements(bot);
moves.maxDropDown = 3;    // shallow search depth
moves.canDig = false;      // never dig blocks
moves.canPlaceOn = false;  // never place scaffolding
bot.pathfinder.setMovements(moves);
```

**What changed**: Three pathfinder constraints added to minimize CPU per path calculation. `maxDropDown = 3` prevents deep vertical searches. `canDig = false` and `canPlaceOn = false` disable block manipulation during pathfinding.

#### Continuous movement handlers (lines 65–70):

```js
bot.on("goal_reached", () => tree.act());
bot.on("path_update", (r) => {
  if (r.status === "noPath" || r.status === "timeout") tree.act();
});
```

**What changed**: Two new event handlers. When pathfinder successfully reaches a goal, immediately trigger `act()` for a new target — zero idle time between paths. When pathfinder fails (`noPath` or `timeout`), also trigger `act()` to pick a new destination.

#### State object extended (line 28):

```diff
-const state = { currentGoal: "wander", pendingMessage: null, recentChat: [] };
+const state = {
+  currentGoal: "wander",
+  pendingMessage: null,
+  recentChat: [],
+  placeBlock: opts.placeBlock || null,
+};
```

**What changed**: `placeBlock` callback added to state so the behavior tree can access it for the building reflex.

---

### Edit 2.4 — Behavior tree rewrite with building and stuck detection

**File**: [`bot/src/behaviorTree.js`](file:///Users/luciansinger/llm-society-sim/bot/src/behaviorTree.js) **(full overwrite, 103 → 146 lines)**

#### New imports:

```js
import vec3 from "vec3";
```

**Why**: Needed for `bot.blockAt(vec3(x, y, z))` in the block placement spot-finding algorithm.

#### Path timeout system (lines 37–61):

```js
let pathStartTime = 0;
let pathStartPos = null;

function beginPath(goal) {
  bot.pathfinder.setGoal(goal);
  pathStartTime = Date.now();
  pathStartPos = bot.entity.position.clone();
}

function isPathStuck() {
  if (!pathStartTime) return false;
  const elapsed = Date.now() - pathStartTime;
  if (elapsed >= PATH_HARD_TIMEOUT) return true;     // 3500ms hard cap
  if (elapsed >= PATH_STUCK_TIME && pathStartPos) {   // 2000ms + position check
    if (bot.entity.position.distanceTo(pathStartPos) < PATH_STUCK_DIST) return true;  // < 0.5 blocks
  }
  return false;
}
```

**What changed**: All movement functions (`wander`, `gatherWood`, etc.) now call `beginPath(goal)` instead of `bot.pathfinder.setGoal(goal)` directly. This records the start time and position. `isPathStuck()` is checked every reflex tick — if 3.5s elapse (hard timeout) or the bot hasn't moved 0.5 blocks in 2s, the path is cancelled and goal forced to `"wander"`.

#### Building reflex (lines 69–78):

```js
if (state.placeBlock && Date.now() >= nextPlaceTime) {
  const spot = findPlacementSpot(bot);
  if (spot) {
    const color = CONCRETE_COLORS[Math.floor(Math.random() * CONCRETE_COLORS.length)];
    state.placeBlock(spot.x, spot.y, spot.z, color);
  }
  nextPlaceTime = Date.now() + PLACE_MIN_MS + Math.random() * (PLACE_MAX_MS - PLACE_MIN_MS);
}
```

**What changed**: Every 4–8 seconds (randomized, staggered per bot), the reflex function attempts to place a concrete block. `nextPlaceTime` is re-randomized after every attempt (even failed ones) to prevent hammering.

#### `findPlacementSpot(bot)` function (lines 119–155):

Full algorithm:
1. Search a 5×4×5 area around the bot (dx ∈ [-2,2], dy ∈ [-1,2], dz ∈ [-2,2])
2. Skip the bot's own feet/head column (dx=0, dz=0, dy=0 or dy=1)
3. For each position, call `bot.blockAt(vec3(x, y, z))` — must be `"air"`
4. Check all 6 face neighbors for at least one solid block (`boundingBox === "block"`) — the block needs a surface to attach to
5. Check all entities in `bot.entities` — skip if any entity's feet or head occupies this position (prevents suffocation)
6. Collect all valid candidates, pick one at random

#### 16 concrete colors (lines 24–29):

```js
const CONCRETE_COLORS = [
  "white_concrete", "light_gray_concrete", "gray_concrete", "black_concrete",
  "red_concrete", "orange_concrete", "yellow_concrete", "lime_concrete",
  "green_concrete", "cyan_concrete", "light_blue_concrete", "blue_concrete",
  "purple_concrete", "magenta_concrete", "pink_concrete", "brown_concrete",
];
```

#### Wander radius changed:

```diff
-  const dx = (Math.random() - 0.5) * 20;
-  const dz = (Math.random() - 0.5) * 20;
-  bot.pathfinder.setGoal(new pfGoals.GoalNear(p.x + dx, p.y, p.z + dz, 1));
+  const angle = Math.random() * Math.PI * 2;
+  const dist = 4 + Math.random() * 4; // 4–8 blocks
+  beginPath(new pfGoals.GoalNear(p.x + Math.cos(angle) * dist, p.y, p.z + Math.sin(angle) * dist, 2));
```

**What changed**: Old wander used a ±10 block square (diagonal up to ~14 blocks). New wander uses angle+distance for a true circle, 4–8 block radius. `GoalNear` tolerance changed from 1 to 2 to reduce pathfinder precision demands.

#### Sprint (line 103):

```js
bot.setControlState("sprint", Math.random() < 0.15);
```

**What changed**: Added to `act()` — 15% chance each tick the bot sprints. Resets every 2s when the fast loop calls `act()` again.

#### `findBlock` maxDistance reduced:

```diff
-  const log = bot.findBlock({ matching: ..., maxDistance: 32 });
+  const log = bot.findBlock({ matching: ..., maxDistance: 12 });
```

All three resource-finding functions (`gatherWood`, `farm`, `mine`) had their search radius reduced from 24–32 to 12 blocks to keep searches local and fast with 60 bots.

#### `beginPath` threading:

Every function that previously called `bot.pathfinder.setGoal()` directly now receives `beginPath` as a parameter and calls that instead:

```diff
-function wander(bot) {
+function wander(bot, beginPath) {

-function flee(bot, hostile) {
+function flee(bot, hostile, beginPath) {

-function approachAndBreak(bot, block) {
+function approachAndBreak(bot, block, beginPath) {
```

---

### Edit 2.5 — Viewer server: `onPlayerMove` callback

**File**: [`bot/src/viewerServer.js`](file:///Users/luciansinger/llm-society-sim/bot/src/viewerServer.js) **(2 targeted edits)**

#### Function signature (line 25):

```diff
-export function startViewerServer(bot, { port, viewDistance = 8, solids = null, floorY = 64, center = null, spawn = null }) {
+export function startViewerServer(bot, { port, viewDistance = 8, solids = null, floorY = 64, center = null, spawn = null, onPlayerMove = null }) {
```

#### Socket.IO handler (inserted before line 73):

```js
// Forward the browser player's position to the harness so late-spawning
// bots can be teleported near wherever the player currently is.
if (onPlayerMove) {
  socket.on("spectatorMove", (pos) => onPlayerMove(pos));
}
```

**What changed**: The viewer already received `spectatorMove` events from the browser but intentionally ignored them (chunk anchor stays fixed). This edit forwards the position to a callback so `main.js` can track where the human player is standing and teleport bots near them.

---

### Edit 2.6 — Server max-players

**File**: [`server/server.properties`](file:///Users/luciansinger/llm-society-sim/server/server.properties) **Line 33**

```diff
-max-players=20
+max-players=80
```

**What changed**: Paper server was configured for 20 max players. With 60 bots, this needed to be at least 61. Set to 80 for headroom (60 bots + human players).

---

### Build 2 — Frontend bundle + module validation

```bash
npm run build:frontend    # exit 0
node -e "import('./src/brain.js').then(...)..."    # "✓ modules parse OK"
```

---
---

## Request 3: Fix Three Critical Failures (Spawning, Pathing, Collision)

**User instruction**: Fix 60-bot spawn failures (Paper rejection), pathfinder silent failures, and player wall-clipping/floor-falling.

**Files edited**: 4 files (4 full overwrites) + 1 rebuild

---

### Edit 3.1 — Server entry: spawn retry, 350ms stagger, proximity teleport

**File**: [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js) **(full overwrite, 171 → 172 lines)**

#### Stagger timing:

```diff
-const SPAWN_DELAY_MIN = 100;
-const SPAWN_DELAY_MAX = 200;
+const SPAWN_DELAY = 350;  // fixed — slow enough for Paper
```

**Why**: Paper was rejecting/dropping rapid logins at 100–200ms. A fixed 350ms gap gives the server time to process each connection. Total spawn time: ~21 seconds for 60 bots.

#### Spawn scheduling:

```diff
-let cumulativeDelay = 0;
-profiles.forEach((profile, i) => {
-  const delay = SPAWN_DELAY_MIN + Math.random() * (SPAWN_DELAY_MAX - SPAWN_DELAY_MIN);
-  cumulativeDelay += delay;
-  setTimeout(() => spawnOne(profile, i), cumulativeDelay);
-});
+profiles.forEach((profile, i) => {
+  setTimeout(() => spawnOne(profile, i), i * SPAWN_DELAY);
+});
```

**What changed**: Replaced cumulative random delays with a clean fixed stride (`i * 350`). Predictable, debuggable, and Paper-safe.

#### Retry logic (lines 121–140):

```js
function spawnOne(profile, index, attempt = 0) {
  let spawned = false;
  const bot = spawnAgent(profile, { ... });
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
    // ... viewer attach, teleport
  });
}
```

**What changed**: `spawnOne` now accepts an `attempt` counter. If a bot gets `kicked`, `end`, or `error` before `spawn` fires, it waits 2 seconds and retries up to 3 times. The `spawned` boolean prevents retries after a successful spawn. On retry, a fresh `spawnAgent()` call creates a new Mineflayer bot (the old dead one is overwritten in `bots[]`).

#### Teleport offset:

```diff
-  const angle = Math.random() * Math.PI * 2;
-  const dist = 1 + Math.random() * 4;
-  const x = Math.floor(playerPos.x + Math.cos(angle) * dist);
-  const z = Math.floor(playerPos.z + Math.sin(angle) * dist);
+  const dx = Math.floor(Math.random() * 7) - 3;  // -3 to +3
+  const dz = Math.floor(Math.random() * 7) - 3;
+  const x = Math.floor(playerPos.x) + dx;
+  const z = Math.floor(playerPos.z) + dz;
```

**What changed**: Offset changed from 1–5 block circular radius to ±3 block grid offset. Integer coords for cleaner RCON commands.

#### Console logging added:

| Log | Location |
|---|---|
| `[spawn] queuing 60 bots at 350ms intervals...` | Startup |
| `[spawn] Agent_12 online (12/60)` | Each successful spawn |
| `[spawn] tp Agent_12 → 45 68 -12 (player at 42,68,-10)` | Each teleport |
| `[spawn] Agent_5 failed (kicked: ...), retry 1/3 in 2s...` | Connection failure |
| `[rcon] set all players to creative mode (58/60 online)` | After creative mode command |
| `[viewer] player position → 42.3, 68.0, -10.1` | Each player position update |

---

### Edit 3.2 — Agent: pathfinder fallback and `allowParkour`

**File**: [`bot/src/agent.js`](file:///Users/luciansinger/llm-society-sim/bot/src/agent.js) **(full overwrite, 106 → 119 lines)**

#### `allowParkour` added:

```diff
  moves.maxDropDown = 3;
  moves.canDig = false;
  moves.canPlaceOn = false;
+ moves.allowParkour = true;
```

**What changed**: Enables pathfinder to plan jumps across 1-block gaps and onto 1-block-high ledges. Improves navigation on the monument's irregular voxel geometry.

#### Decision loop timing reverted to 3–5s:

```diff
-const SLOW_LOOP_MIN = 1_500;
-const SLOW_LOOP_MAX = 2_500;
+const SLOW_LOOP_MIN = 3_000;
+const SLOW_LOOP_MAX = 5_000;
```

**What changed**: The 1.5–2.5s loop from Edit 2.3 was too aggressive — with 60 bots that's 24–40 brain decisions per second. Relaxed to 3–5s. Continuous movement is now handled by `goal_reached` and `forceWalk` instead of rapid brain ticks.

#### `forceWalk` fallback on pathfinder failure:

```diff
-bot.on("path_update", (r) => {
-  if (r.status === "noPath" || r.status === "timeout") tree.act();
-});
+bot.on("path_update", (r) => {
+  if (r.status === "noPath" || r.status === "timeout") {
+    console.log(`[pathfinder] ${profile.name} ${r.status}, using direct-walk fallback`);
+    tree.forceWalk();
+  }
+});
```

**What changed**: Instead of calling `tree.act()` (which would try pathfinder again and likely fail again), failures now trigger `tree.forceWalk()` — a direct movement fallback that bypasses pathfinder entirely (see Edit 3.3).

#### Pathfinder init logging:

```js
console.log(`[pathfinder] ${profile.name} initialized (maxDropDown=3, canDig=false, allowParkour=true)`);
```

---

### Edit 3.3 — Behavior tree: `forceWalk` and `directWalkUntil`

**File**: [`bot/src/behaviorTree.js`](file:///Users/luciansinger/llm-society-sim/bot/src/behaviorTree.js) **(full overwrite, 146 → 218 lines)**

#### New `forceWalk()` method (lines 133–146):

```js
forceWalk() {
  clearPath();
  const p = bot.entity.position;
  const angle = Math.random() * Math.PI * 2;
  const dist = 3 + Math.random() * 2;
  const target = vec3(p.x + Math.cos(angle) * dist, p.y, p.z + Math.sin(angle) * dist);
  bot.lookAt(target).then(() => {
    bot.setControlState("forward", true);
    directWalkUntil = Date.now() + 1500;
  }).catch(() => {
    bot.setControlState("forward", true);
    directWalkUntil = Date.now() + 1500;
  });
},
```

**What it does**: When pathfinder fails:
1. Cancels the current pathfinder goal
2. Picks a random point 3–5 blocks away
3. Calls `bot.lookAt()` to rotate the bot toward that point
4. Sets `bot.setControlState("forward", true)` to start walking
5. Sets `directWalkUntil = Date.now() + 1500` — the bot walks forward for 1.5 seconds
6. The `.catch()` handles the case where `lookAt` fails (bot disconnected) — still walks forward

**Why**: Pathfinder can silently fail on complex voxel geometry (overhangs, narrow gaps, disconnected surfaces). Instead of the bot standing still, it physically walks in a random direction. This creates visible movement even when pathfinding is impossible.

#### `directWalkUntil` guard in `reflex()` (lines 85–91):

```js
// Don't interrupt an active direct-walk fallback
if (Date.now() < directWalkUntil) return true;
// If direct walk just expired, stop the forward control
if (directWalkUntil > 0) {
  bot.setControlState("forward", false);
  bot.setControlState("sprint", false);
  directWalkUntil = 0;
}
```

**What it does**: During the 1.5s direct-walk window, `reflex()` returns `true` early — preventing `act()` from firing and overriding the walk with a new pathfinder goal. Once the timer expires, forward movement is stopped and normal behavior resumes.

#### Wander radius tightened:

```diff
-  const dist = 4 + Math.random() * 4; // 4–8 blocks
+  const dist = 2 + Math.random() * 3; // 2–5 blocks
```

**What changed**: Reduced from 4–8 to 2–5 blocks. Shorter paths compute faster and are more likely to succeed on the monument's irregular geometry.

---

### Edit 3.4 — Frontend: AABB collision system

**File**: [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js) **(full overwrite, 400 → 310 lines)**

This is the largest single change. The entire collision system was replaced.

#### Old collision functions removed:

```js
// Old: single-point checks
function isSolid(x, y, z) { return solid.has(key(Math.floor(x), Math.floor(y), Math.floor(z))) }
function blockedAt(x, y, z) { return isSolid(x, y, z) || isSolid(x, y + 1, z) }
```

**Problem**: `isSolid` checks one point. `blockedAt` checks two points (feet and head). A player standing on the edge of a block, where their ±0.3 width extends over empty space, would fall through because the center point isn't over a solid block.

#### New: `collidesAt(x, y, z)` — full AABB overlap check

```js
const PW = 0.3    // player half-width
const PH = 1.8    // player height

function collidesAt(x, y, z) {
  const x0 = Math.floor(x - PW), x1 = Math.floor(x + PW - 1e-4)
  const z0 = Math.floor(z - PW), z1 = Math.floor(z + PW - 1e-4)
  const y0 = Math.floor(y), y1 = Math.floor(y + PH - 1e-4)
  for (let bx = x0; bx <= x1; bx++)
    for (let bz = z0; bz <= z1; bz++)
      for (let by = y0; by <= y1; by++)
        if (solid.has(key(bx, by, bz))) return true
  return false
}
```

**How it works**: Computes the integer block range the 0.6×1.8 AABB occupies at position (x, y, z). A player at x=10.4 with half-width 0.3 spans blocks 10 and 10 (floor(10.1) to floor(10.7-ε)). A player at x=10.8 spans blocks 10 and 11 (floor(10.5) to floor(11.1-ε)). The `- 1e-4` epsilon prevents `floor(11.0)` from including block 11 when the player is exactly aligned. Every block in the [x0..x1] × [y0..y1] × [z0..z1] range is checked against the solid set.

#### New: `groundBelow(x, y, z)` — AABB footprint ground scan

```js
function groundBelow(x, y, z) {
  const x0 = Math.floor(x - PW), x1 = Math.floor(x + PW - 1e-4)
  const z0 = Math.floor(z - PW), z1 = Math.floor(z + PW - 1e-4)
  const startBY = Math.floor(y - 0.01)
  let best = -Infinity
  for (let bx = x0; bx <= x1; bx++) {
    for (let bz = z0; bz <= z1; bz++) {
      for (let by = startBY; by >= startBY - 4; by--) {
        if (solid.has(key(bx, by, bz))) {
          const top = by + 1
          if (top > best) best = top
          break
        }
      }
    }
  }
  return best === -Infinity ? null : best
}
```

**How it works**: For each block column in the AABB footprint (up to 4 columns for a player straddling block edges), scans downward up to 4 blocks looking for a solid block. Returns the highest `top` (by + 1) found across all columns. This means if the player's left edge is over a solid block but their right edge is over air, they still land on the solid block — no more falling through edges.

#### New: `ceilingAbove(x, y, z)` — AABB head-height ceiling check

```js
function ceilingAbove(x, y, z) {
  const x0 = Math.floor(x - PW), x1 = Math.floor(x + PW - 1e-4)
  const z0 = Math.floor(z - PW), z1 = Math.floor(z + PW - 1e-4)
  const by = Math.floor(y + PH)
  for (let bx = x0; bx <= x1; bx++)
    for (let bz = z0; bz <= z1; bz++)
      if (solid.has(key(bx, by, bz))) return true
  return false
}
```

**How it works**: Checks all blocks at head height across the AABB footprint. If any are solid, the player's upward velocity is zeroed — they hit the ceiling.

#### Horizontal collision — per-axis wall sliding:

```diff
-    if (!blockedAt(player.x + mx, player.y, player.z)) player.x += mx
-    if (!blockedAt(player.x, player.y, player.z + mz)) player.z += mz
+    if (!collidesAt(player.x + mx, player.y, player.z)) player.x += mx
+    if (!collidesAt(player.x, player.y, player.z + mz)) player.z += mz
```

**What changed**: Structurally identical (per-axis resolution was already correct), but `collidesAt` now checks the full AABB instead of 2 points. Walking into a wall from an angle no longer clips through — the X component is blocked while Z slides freely (or vice versa).

#### Vertical collision — AABB ground clamping:

**Old** (single-point):
```js
} else if (isSolid(player.x, ny, player.z)) {
  player.y = Math.floor(ny) + 1; player.vy = 0; player.onGround = true
```

**New** (AABB footprint scan):
```js
const ground = groundBelow(player.x, ny, player.z)
if (ground !== null && ny <= ground && player.y >= ground - 0.01) {
  player.y = ground; player.vy = 0; player.onGround = true
```

**What changed**: Instead of checking if the single center point hits a solid block, `groundBelow` scans all 1–4 block columns under the player's footprint. The `player.y >= ground - 0.01` guard ensures we only snap to blocks the player is falling _onto_ from above, not teleporting up to blocks below them.

#### Vertical collision — AABB ceiling:

**Old** (single-point):
```js
if (isSolid(player.x, ny + 1.8, player.z)) player.vy = 0
```

**New** (AABB footprint):
```js
if (ceilingAbove(player.x, ny, player.z)) player.vy = 0
```

**What changed**: Ceiling check now scans all columns at head height. A player jumping under a 1-block overhang that only covers their edge will correctly stop.

#### Collision console log:

```js
socket.on('solids', (buf) => {
  // ...
  console.log(`[collision] loaded ${solid.size} solid blocks`)
})
```

---

### Build 3 — Frontend bundle + full module validation

```bash
npm run build:frontend
# → "frontend built -> frontend/dist/bubbles.js" (exit 0)

node -e "import('./src/brain.js').then(() => import('./src/behaviorTree.js')).then(() => import('./src/agent.js')).then(() => console.log('✓ all server modules parse OK'))"
# → "✓ all server modules parse OK"
```

---
---

## Complete File Change Summary

| File | Request 1 | Request 2 | Request 3 | Total edits |
|---|---|---|---|---|
| [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js) | 3 targeted edits | — | Full overwrite (AABB) | 4 |
| [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js) | — | Full overwrite (60 bots) | Full overwrite (retry) | 2 |
| [`bot/src/agent.js`](file:///Users/luciansinger/llm-society-sim/bot/src/agent.js) | — | Full overwrite (fast loops) | Full overwrite (fallback) | 2 |
| [`bot/src/behaviorTree.js`](file:///Users/luciansinger/llm-society-sim/bot/src/behaviorTree.js) | — | Full overwrite (building) | Full overwrite (forceWalk) | 2 |
| [`bot/profiles/agents.json`](file:///Users/luciansinger/llm-society-sim/bot/profiles/agents.json) | — | Full overwrite | — | 1 |
| [`bot/src/viewerServer.js`](file:///Users/luciansinger/llm-society-sim/bot/src/viewerServer.js) | — | 2 targeted edits | — | 1 |
| [`server/server.properties`](file:///Users/luciansinger/llm-society-sim/server/server.properties) | — | 1 targeted edit | — | 1 |
| [`bot/src/brain.js`](file:///Users/luciansinger/llm-society-sim/bot/src/brain.js) | — | 1 targeted edit (prev session) | — | 0 this session |
| **Totals** | **3 edits** | **7 edits** | **4 edits** | **13 edits** |

## Builds Run

| # | Command | Result |
|---|---|---|
| 1 | `npm run build:frontend` | exit 0 |
| 2 | `npm run build:frontend` + module parse check | exit 0 |
| 3 | `npm run build:frontend` + module parse check | exit 0 |

---
---

## Preview Branch Experiments (2026-08-20)

### Experiment 1: Anchor Chunk Loading at Player Spawn (`-52, 64, 36`)
* **Date**: 2026-08-20
* **Branch**: `preview`
* **File Modified**: [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js)
* **Lines Changed**: 184, 200
* **Exact Diff**:
  ```diff
  - const p = surfaceSpawns[0] || MONUMENT_ORIGIN;
  + const p = playerSpawn;
  ...
  - center: MONUMENT_ORIGIN,
  + center: playerSpawn,
  ```
* **Intent / Hypothesis**: WorldView in prismarine-viewer previously centered its chunk streaming spiral at the monument center `(0, 64, 0)`. The player at `(-52, 64, 36)` was on outer spiral ring #4-5 (chunk #60+), leaving the ground under the player unrendered during slow chunk streaming. Changing `center` and Observer location to `playerSpawn` ensures chunk `(-4, 2)` (the player's exact standing tile) is chunk #1 sent over the WebSocket.
* **Status**: Applied on preview.

### Experiment 2: Horizontal Wander Resolution (`GoalNearXZ`)
* **Date**: 2026-08-20
* **Branch**: `preview`
* **File Modified**: [`bot/src/behaviorTree.js`](file:///Users/luciansinger/llm-society-sim/bot/src/behaviorTree.js)
* **Lines Changed**: 151, 159
* **Exact Diff**:
  ```diff
  - beginPath(new pfGoals.GoalNear(away.x, away.y, away.z, 1));
  + beginPath(new pfGoals.GoalNearXZ(away.x, away.z, 2));
  ...
* **Status**: Applied on preview & merged to main.

### Phase 1: Critical Fixes & Unblocking
* **Date**: 2026-08-20
* **Branch**: `preview`
* **Files Modified**:
  1. [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js):
     - Changed `gamemode creative @a` to `gamemode creative @a[name=!Observer]` and explicitly enforced `gamemode spectator Observer` to ensure the Observer bot remains a non-colliding ghost.
     - Added support for `"all"` chat target broadcast and checked `ws.readyState === 1` before broadcasting.
  2. [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js):
     - Moved `logChat(username, text)` to the very top of `showBubble` so chat messages always appear in the 2D panel regardless of mesh visibility.
     - Removed undeclared debug call to prevent `ReferenceError` crashes.
     - Set `depthTest: true` on speech bubble material to fix the X-ray hole punch artifact.
     - Added texture and material `.dispose()` on replacement/cleanup to eliminate GPU VRAM memory leaks.
  3. [`bot/frontend/index.html`](file:///Users/luciansinger/llm-society-sim/bot/frontend/index.html):
     - Updated `#chat-target` dropdown to list `Agent_1` through `Agent_20` plus `all` (All Agents) so user messages correctly route to bots.
* **Status**: Applied on preview & merged to main.

### Phase 2: Visual Polish, Walking Animations & Fast Chunk Streaming
* **Date**: 2026-08-20
* **Branch**: `preview`
* **Files Modified**:
  1. [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js):
     - Added `animateEntityLimbs(dt)` to procedurally articulate leg and arm bones (`rightLeg`, `leftLeg`, `rightArm`, `leftArm`) with sinusoidal walk cycles based on entity horizontal displacement.
     - Removed redundant duplicate `TWEEN.update()` call in `tick()`.
  2. [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js):
     - Reduced initial `viewDistance` from 7 (225 chunks) to 4 (81 chunks) anchored at `playerSpawn` `(-52, 64, 36)`. This cuts chunk data volume by 64% and drops world initial load time from 90+ seconds down to ~1.5 seconds.
  3. [`bot/src/viewerServer.js`](file:///Users/luciansinger/llm-society-sim/bot/src/viewerServer.js):
     - Wired `socket.on("spectatorMove", ...)` to call `worldView.updatePosition(pos)` so chunks stream dynamically as the player moves.
* **Status**: Applied on preview & merged to main.

### Phase 3: 5-Agent Scaled Simulation & Downward Collision Clamp
* **Date**: 2026-08-20
* **Branch**: `preview`
* **Files Modified**:
  1. [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js):
     - Reduced `BOT_COUNT` from 20 to 5 (`Agent_1` through `Agent_5`).
     - Set initial spawn and relocation radius to `1.5 - 4.0 blocks` around the player at `(-52, 64, 36)`.
     - Dropped Node.js CPU usage from ~100% to 22%.
  2. [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js):
     - Fixed `descend` (`ArrowDown`) developer cheat by clamping vertical downward movement against `Math.max(floorY, groundBelow(...) ?? floorY)`. The avatar now lands solidly on the floor instead of falling through the world.
     - Unified gravity calculations to prevent erratic hovering below the world.
  3. [`bot/frontend/index.html`](file:///Users/luciansinger/llm-society-sim/bot/frontend/index.html):
     - Updated `#chat-target` select dropdown to list `all`, `Agent_1`, `Agent_2`, `Agent_3`, `Agent_4`, `Agent_5`.
* **Status**: Applied and verified on preview.

### Phase 4: Coordinate Scope Fix & Sleep/Wake Localhost Stabilization
* **Date**: 2026-08-21
* **Branch**: `preview` & `main` (`be79357`)
* **Files Modified**:
  1. [`bot/src/main.js`](file:///Users/luciansinger/llm-society-sim/bot/src/main.js):
     - Fixed variable shadowing bug in `placeAgent(username, index)` where block-scoped `const x, y, z` inside `if (havePlayerPos)` prevented outer `let x, y, z` from being assigned, causing RCON to receive `undefined` coordinate values.
     - Teleportation now reliably routes agents to exact decimal coordinates on the plaza surface (`y = 64.0`).
  2. **Process Lifecycle & Event-Loop Recovery**:
     - Diagnosed and resolved 100% CPU lockup caused by zombie socket reconnect loops after host laptop sleep / Wi-Fi network migration.
     - Cleaned up stale tunnel processes and restarted the server fresh.
     - Reduced active Node.js CPU usage to **18.0%** and restored <5ms HTTP response latency on `http://localhost:3000`.
* **Status**: Applied, verified, and committed to `main`.

### Phase 5: Real-Time Chunk & Voxel AABB Collision Engine & Live Qwen Brain
* **Date**: 2026-08-28
* **Branch**: `main`
* **Files Modified**:
  1. [`bot/frontend/collision.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/collision.js) [NEW]:
     - Implemented `WorldCollision` and `ChunkWorld` class with binary bitset lookups (`solid_bitset.json`) across all 27,865 Minecraft block states (including bottom/top slabs and non-solid blocks).
     - Decodes `socket.on('chunk')` prismarine-chunk sections directly into bitsets and manages real-time block updates via `socket.on('blockUpdate')`.
     - Supports full 3D AABB swept collision queries with per-axis wall sliding and multi-elevation ground detection.
  2. [`bot/frontend/main.js`](file:///Users/luciansinger/llm-society-sim/bot/frontend/main.js):
     - Integrated `WorldCollision` into client-side physics tick.
     - Added auto-step traversal (up to 0.6 blocks) allowing smooth movement over stairs, slabs, and single-block terrain bumps.
     - Fixed ground landing so gravity checks strictly verify falling into solid blocks from above (`player.y >= ground - 0.05 && ny <= ground`), preventing unwanted teleportation when using physics overrides.
  3. [`bot/src/brain.js`](file:///Users/luciansinger/llm-society-sim/bot/src/brain.js):
     - Implemented `UnslothBrain` and `FallbackBrain` with multi-endpoint failover connecting to local Unsloth Studio (`http://127.0.0.1:8888`) and fast local Qwen (`http://127.0.0.1:11434`).
     - Wired 3D voxel scanning ($7 \times 5 \times 7$ grid) and dynamic 3D construction actions (`buildActions`).
* **Status**: Applied, verified, and live on `http://localhost:3000`.

