# LLM Sim — Fix Plan (Round 1 Refinement)

Companion to [[llm-simulation]]. Working list of everything to fix in the prototype, with the intended approach for each. Work them **one at a time**, top to bottom.

Status: no API key yet — all of this is viewer/world work, independent of the Brain backend.

---

## ⚠️ Correction: the *first* ZIP was not a map

`prismarine-schematic-master.zip` is **not a 3D map**. It's a small library that reads/writes `.schem` files (Sponge + MCEdit formats). It contains no world data, no terrain, no renderer — just a file parser.

So "copy the 3D map from that repo" can't happen; there's nothing to copy.

**Superseded:** the later `voxel-model-master.zip` *does* contain real geometry (44 `.vox` scenes), and Item 4 is now solved with it — see below. `prismarine-schematic` is no longer needed.

---

## Item 1 — World takes ~5s to load, then stops halfway

**Symptom:** terrain streams in as a band, then quits. Everything past it is flat light blue (see screenshot). Looks "broken", but it's actually two separate bugs stacked.

**Diagnosis:**

- **Bug A — view distance mismatch.** `server.properties` has `view-distance=6`, but `main.js` starts the viewer with `viewDistance: 8`. The browser asks for a 17×17 chunk area; the anchor bot only ever receives a 13×13 area from the server. The outer ring is chunks the bot *does not have*, so they render as empty sky. That light blue is not a loading failure — it's the edge of what the bot can see.
- **Bug B — bulk chunk send on connect.** `WorldView.init()` serializes and pushes every chunk column at once over Socket.IO, uncompressed, then the browser meshes them on the main thread. That's the 5-second stall.

**Fix:**
1. Set viewer `viewDistance` to `4` (strictly inside the server's 6) so there is no empty ring by construction.
2. Enable `perMessageDeflate` on the Socket.IO server — chunk payloads are highly compressible.
3. Confirm chunk meshing is on the worker, not the main thread.
4. Re-measure time-to-first-frame before doing anything fancier.

**Success:** world is visible in under ~2s, with no light-blue void band at the edges.

**Files:** `bot/src/main.js`, `bot/src/viewerServer.js`, `server/server.properties`

---

## Item 2 — Camera/controls — ✅ DONE (playable third-person character)

Superseded the "free-fly spectator" idea with what was actually asked for next: **your own controllable character**, third-person from behind.

**Design decision — the character is browser-side, not a server entity.** It's a Three.js avatar + camera rig, not a 6th Mineflayer bot. Why: it makes movement latency-free, and makes the dev-hacks (noclip, fall-through) a one-line skip of the ground check instead of a fight with server physics. **Tradeoff:** the AI agents cannot physically see or react to your character (they can still be chatted with via the panel). If we ever want agents to react to your presence in-world, that needs a real controllable bot — a separate, heavier build.

**Controls (all verified live, full-speed, deterministic):**
| Input | Action | Verified |
|---|---|---|
| Arrow keys | walk fwd/back, turn L/R | 8 blocks/s exactly |
| Space | jump | peak ~1.4 blk |
| Left Shift | 3× speed + higher jump | 3.0× ratio measured |
| Right Shift | noclip through walls | pushed 7.68 blk through a wall |
| Both Shifts | fall through the floor | y drops, no clamp |
| (normal) | walls block you | blocked at a monument wall |

**How the browser character has ground to walk on:** the server ships the monument's surface heightmap (reusing `surfaceHeightMap`) to the client once on connect. Client does instant local ground lookup — no per-step round-trip. Off the monument it falls back to a base plane. Wall collision = reject horizontal moves where ground rises more than a 1.25-block step; noclip skips that check.

**Chunk-follow fix:** because the camera is decoupled from the anchor bot, the client streams its position back (`spectatorMove`) so chunk loading follows the player instead of the bot — otherwise walking off the monument would exit loaded chunks into the void.

**Robustness:** the render loop keeps stepping via a timer when the tab is backgrounded (rAF pauses when hidden), so the sim stays live when you tab away.

**Files:** `bot/frontend/main.js` (rewritten), `bot/src/viewerServer.js`, `bot/src/buildWorld.js`, `bot/src/main.js`

**Note:** OrbitControls fully removed. Speech bubbles + chat panel preserved.

---

## Item 3 — Agents render as tiny magenta dots

**Symptom:** the pink specks in the screenshot are the agents.

**Diagnosis:** magenta is the classic missing-texture color. The anchor mesh is constructed as `new Entity('1.16.4', 'player', ...)` — a hardcoded version mismatched against a 1.21.4 world — and other agents come through the entity channel without player skin textures resolving.

**Fix:** give agents a real, readable presence. Rather than fighting prismarine-viewer's player-skin pipeline, render each agent as a distinctly colored capsule/box with a floating nametag. Simpler, faster, and actually *more* legible at a distance than skinned players — which matters more for a spectator sim than fidelity.

**Success:** five visually distinct, labeled agents visible from across the map.

**Files:** `bot/frontend/main.js`

**Note:** speech bubbles depend on these meshes existing. Fixing this likely fixes bubble reliability too.

---

## Item 4 — World layout — ✅ DONE (voxel monument)

**Resolved via a 4th option that didn't exist when this plan was written:** the `voxel-model` pack (ephtracy, MIT) ships 44 MagicaVoxel `.vox` scenes. We now paste one into the Paper world as **real Minecraft blocks**, so agents genuinely walk on it.

**Why not the browser-side `VOXLoader` approach:** agents are Mineflayer bots on the *server*. Geometry loaded only into the Three.js scene would be invisible to pathfinding — bots would clip through a monument that exists only in the browser. Converting to real blocks is the only version where "agents walk on the surface" is true.

**Model chosen — `monu10.vox`** (72×72×126, 150,764 voxels). Picked by measuring walkability, not looks:

| model | footprint coverage | adjacent steps ≤1 blk |
|---|---|---|
| **monu10** | **100%** | **89%** |
| monu8 | 94% | 96% |
| monu16 | 48% | 95% |
| monu0 | 9% | 97% |

monu0/monu16 have high "flatness" only because they're sparse spires — little actual ground. monu10 is the one with a full walkable footprint.

**Pipeline (`bot/src/`):**
1. `voxParser.js` — reads SIZE/XYZI/RGBA chunks from `.vox`.
2. `voxToBlocks.js` — maps the 255-color palette to 16 solid concrete blocks (nearest RGB), converts Z-up→Y-up via an (x,y,z)→(x,z,y) coordinate swap (preserves handedness, so no mirroring), then **run-length encodes runs along X into `/fill` commands**.
3. `buildWorld.js` — clears the volume, then executes the fills over **RCON**.

**Numbers:** 150,764 voxels → **12,640 `/fill` commands (11.9× compression)** → **~2s** to build. Per-block placement would have been ~150k bot actions, rate-limited into the hour range.

**The clearing step matters.** First build had natural terrain intersecting the model — solid ground sitting *on top of* the surface, which would strand agents in rock. Surface-map verification caught it at 39/40 sampled columns. Clearing the bounding box (+24 headroom) first took it to **120/120**. Clearing also makes rebuilds idempotent.

**Agent placement:** `agentSpawnPoints()` picks the flattest columns nearest center (all 4 neighbors within 1 block), spaced ≥3 apart, and returns `y+1`. Bots are teleported there over RCON on spawn — deliberately *not* opped, so no `/tp` from bot chat.

**Verified:** 5/5 agents on the monument, y≈80, health 20.0, stable over 20s, pathfinding on the voxel geometry.

**RCON note:** enabled in `server.properties`; password generated into `server/.rcon-password` (chmod 600, gitignored).

**To swap models:** drop a `.vox` in `bot/assets/`, point `VOX_ASSET` at it, re-run `node src/buildWorld.js`. Also the path to a custom map later — build it in MagicaVoxel, same pipeline, no ownership question.

---

## Item 5 — "Walk up and do stuff"

**Symptom:** wanted — move through the world and interact, not just spectate.

**Diagnosis / scope split.** There are two very different asks bundled here:
- **Move around** → solved by Item 2 (free-fly camera). Cheap.
- **Actually interact with the world** (place/break blocks, hand items to agents) → requires a *real player entity* on the Minecraft server, not just a camera. That means a sixth bot the browser drives directly, with input forwarded over the WebSocket.

**Fix:** ship Item 2 first and see how far it gets. Then, if real interaction is still wanted, add a "player bot" — a controllable sixth agent whose movement/actions are driven by the browser. Talking to agents already works through the chat panel.

**Success:** free movement now; block interaction as a follow-on if it still matters after.

**Files:** `bot/frontend/main.js`, `bot/src/main.js`, new `bot/src/playerBot.js`

---

## Suggested order

1. ~~**Item 1** (perf + void band)~~ — ✅ done (viewDistance 4, perMessageDeflate)
2. ~~**Item 4** (world layout)~~ — ✅ done (voxel monument via RCON)
3. ~~**Item 2** (camera controls)~~ — ✅ done (playable third-person character)
4. **Item 3** (agent meshes) — ← **next**, makes the sim legible
5. **Item 5** (interaction) — largely folded into Item 2; true block-editing still open

Item 4 jumped the queue because the voxel zip arrived and it changed what the world looks like anyway.

---

## Open questions

- ~~Item 4: Option A, B, or C?~~ — resolved: voxel→blocks
- Item 5: is spectator movement enough, or do you want true block interaction?
- Item 3: colored capsules + nametags, or hold out for real Minecraft skins?
- Item 1 still needs your eyes — is the load actually fast now, and is the light-blue void band gone?

---

## Round 2 — Physics overhaul + control scheme (✅ DONE)

User feedback on the first player-character build: (1) double-shift fall-through snapped you back to your start height on release; (2) "physics aren't working — floating under land"; (3) walking through walls without pressing shift. Plus new asks: strafe on arrows + mouse-look; W to ascend; everything loaded on open.

**Root cause of 1–3:** the first build used a *fake* floor — a 2D top-surface heightmap of only the monument. Off-footprint it defaulted to a plane below natural terrain (float-under-land); it had no real walls (walk-through); and its downward clamp yanked you back up on release (snap-back).

**Fix: real 3D collision.** Server now ships the monument's **full solid-block set** (150,764 blocks, ~900KB Int16 binary, deflate-compressed) to the browser. Client builds a `Set` of packed-integer block keys and does true 3D collision: floors, walls, ceilings, being inside the structure. `voxToBlocks.solidBlockPositions()` + `buildWorld.monumentSolids()`.

**Ground plane / no more float-under-land:** the build now clears a 24-block apron around the monument and lays a flush `gray_concrete` ground plane at the base (`floorY`), so there's clean, known ground everywhere you can walk — no natural terrain to clip through or float under. Build reordered: clear box+apron → lay plane → place model.

**Fall-through fixed:** below `floorY` the player enters a hover state — release leaves you exactly where you let go (verified: sank to y=54, stayed at 54, no snap-back). The base plane only catches you descending onto it *from above*, never teleports you up from below.

**New control scheme (all verified live, deterministic):**
| Input | Action |
|---|---|
| ↑/↓ | walk forward / back (relative to facing) |
| ←/→ | strafe left / right |
| Mouse drag | look around (sets facing) — no pointer lock, chat stays clickable |
| Space | jump (peak ~1.3 blk) |
| W | ascend at 10 b/s (matched to sink pace) |
| Left Shift | 2.5× speed + higher jump |
| Right Shift | noclip through walls (pushed 12 blk through a real wall) |
| Both Shifts | sink through floor & stay |

**Load-on-open:** world stream now anchored at the monument centre with viewDistance 6 (= server view-distance, no void ring), so the whole model loads at once on connect instead of streaming in as you move.

**Files:** `bot/frontend/main.js` (physics/controls rewrite), `bot/src/voxToBlocks.js`, `bot/src/buildWorld.js`, `bot/src/viewerServer.js`, `bot/src/main.js`

**Still true:** the character is browser-side, so agents can't physically see it (chat still works). Debug hooks `window.__player` / `window.__stepDt` left in for testing (harmless, like `window.viewer`).
