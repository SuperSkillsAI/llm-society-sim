---
title: Fix Plan & Troubleshooting
aliases: [fix-plan, troubleshooting, bug-history]
tags: [bugs, fixes, diagnostics, history]
type: sub-node
parent: "[[LLM Society Simulation]]"
created: 2026-08-20
updated: 2026-08-20
---

# 🛠️ Fix Plan & Troubleshooting Log

> **Parent Node**: [[LLM Society Simulation]]  
> **Related Notes**: [[Core Architecture & Reference]] · [[Scaling & Collision Dynamics]] · [[Methodology & Telemetry Transcript]]

---

## 1. Resolved Failure Modes & Solutions

### A. The 3D Elevation Pathfinder Trap
* **Symptom**: Bots stood motionless while decision logs spammed actions constantly; terminal flooded with thousands of `noPath` errors.
* **Root Cause**: `wander()` called `GoalNear(x, y, z, 1)` with a fixed 3D Y coordinate. When wandering across stepped terraces or grass ledges, the 1-block sphere failed, restarting A* searches in a tight loop.
* **Fix**: Switched to horizontal goal resolution: `GoalNearXZ(x, z, 2)`. Mineflayer automatically navigates to `(x, z)` at whatever natural ground elevation `y` exists.

### B. World Chunk Streaming Stalls (90s+ Load Times)
* **Symptom**: Floor and terrain around the player took 1.5+ minutes to load, leaving the avatar floating in empty sky.
* **Root Cause**: `viewDistance = 7` queued 225 chunks (3,600 sections) over Socket.IO on the single Node.js thread, starving chunk serialization. The chunk spiral also started at `(0, 64, 0)` rather than player spawn `(-52, 64, 36)`.
* **Fix**: Reduced `viewDistance` to `4` (81 chunks) anchored directly at `playerSpawn`. Initial world load time dropped to **<1.5 seconds**.

### C. Speech Bubble `ReferenceError` & Chat Drops
* **Symptom**: Agents decided to speak, but no speech bubbles appeared in 3D, and user chat was ignored.
* **Root Cause**: An undeclared debug call inside `showBubble` threw an unhandled `ReferenceError`. Chat dropdown sent archetype names (`Farmhand`) instead of bot keys (`Agent_1`).
* **Fix**: Removed undeclared call, enabled `depthTest: true` to prevent X-ray wall punching, and mapped `#chat-target` options to `Agent_1`..`Agent_5` and `All`.

### D. Observer Spectator Overridden to Creative
* **Symptom**: Agents bumped into invisible solid obstacles near the spawn apron.
* **Root Cause**: Post-spawn command `gamemode creative @a` turned the `Observer` spectator bot into a physical block.
* **Fix**: Updated command to `gamemode creative @a[name=!Observer]` and explicitly enforced `gamemode spectator Observer`.

### E. Downward Developer Cheat Void Falling
* **Symptom**: Pressing `ArrowDown` (descend) allowed the player to fall through the floor and hover in space below the world.
* **Root Cause**: Descend movement had no ground clamp, and an `else if (y < 64)` branch disabled gravity completely when below the world.
* **Fix**: Clamped `descend` against `Math.max(floorY, groundBelow(...) ?? floorY)`. Avatar now lands solidly on the floor.

---

## 2. Ongoing & Future Troubleshooting Items

| Item | Priority | Planned Approach |
|---|---|---|
| **Dynamic Voxel Collision** | High | Sync live block place/break events into client `solid` Set. |
| **LLM Brain Integration** | High | Connect real LLM API keys to replace `StubBrain`. |
| **Undercover Agent** | High | Implement adversarial agent logic with 4x build speed. |
| **Cloud Hosting** | High | Containerize Paper + Node harness for AWS/GCP deployment. |
