# Learning Proposal: Simulation Performance & Pathfinding Guardrails

> Status: Ready for review
> Classification: Behavioral Rules & Architecture Guardrails

## Identified Insights & Reusable Behaviors

### 1. Single-Threaded Chunk Streamer Scaling
* **Context**: `WorldView` in `prismarine-viewer` streams chunk JSON payloads over Socket.IO on the same Node.js thread as Mineflayer bots.
* **Finding**: `viewDistance = 7` queues 225 chunks (3,600 sections), causing severe event-loop starvation and 90+ second browser load stalls. Anchoring chunk streaming at the player's spawn (`center = playerSpawn`) with `viewDistance = 4` (81 chunks) loads the immediate world in <1.5s.
* **Guardrail**: Never use static (0,0) chunk anchors for non-center spawns, and maintain `viewDistance <= 5` when streaming from single-threaded Node harnesses.

### 2. Mineflayer Navigation on Stepped Terrain
* **Context**: Mineflayer bots wandering on non-flat voxel geometry.
* **Finding**: `GoalNear(x, y, z, 1)` requires a 3D spherical match at fixed `y`. On stepped terraces or grass ledges, pathfinder fails with `noPath` and loops indefinitely.
* **Guardrail**: Use `GoalNearXZ(x, z, range)` for wandering and fleeing so pathfinder resolves natural ground elevation automatically.

### 3. Preview Branch Isolation Protocol
* **Context**: Safe iterative testing in active simulations.
* **Rule**: All experimental changes must be tested on the isolated `preview` branch and logged in `session_changelog.md` before merging to `main`.
