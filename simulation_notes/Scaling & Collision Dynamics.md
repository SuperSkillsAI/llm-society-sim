---
title: Scaling & Collision Dynamics
aliases: [scaling, collision-dynamics, performance-profiling]
tags: [physics, scaling, cpu, ram, collision]
type: sub-node
parent: "[[LLM Society Simulation]]"
created: 2026-08-20
updated: 2026-08-20
---

# ⚡ Scaling & Collision Dynamics

> **Parent Node**: [[LLM Society Simulation]]  
> **Related Notes**: [[Core Architecture & Reference]] · [[Fix Plan & Troubleshooting]] · [[Methodology & Telemetry Transcript]]

---

## 1. The Single-Thread Bottleneck (Bot Count Scaling)

Because Node.js runs on a single event loop thread, running physics simulation and chunk streaming on the same thread creates a hard resource ceiling on consumer hardware:

| Bot Count | Node.js CPU Usage | Chunks/Sec Streaming | Event Loop Lag | Experience |
|---|---|---|---|---|
| **60 Bots** | **150%+ (Maxed/Stalled)** | <0.5 chunks/s | 800ms–2000ms | Severe deadlock; chunks stopped rendering completely; browser frozen. |
| **20 Bots** | **88.8% – 109.5% CPU** | 2–5 chunks/s | 100ms–250ms | World took 90s+ to load; micro-stuttering; rapid swap thrashing. |
| **5 Bots (Current)** | **`22.0% CPU`** | **50+ chunks/s** | **<5ms** | Instant world loading (<1.5s); smooth 60 FPS client rendering; responsive bot AI. |

---

## 2. AABB Swept Collision & Ground Clamping

### Client-Side AABB Collision Engine
* **Coordinate Space**: The client tracks the player position `(player.x, player.y, player.z)` with bounding box size `0.6m × 1.8m × 0.6m`.
* **Per-Axis Sliding**: Horizontal movement resolves X and Z separately against the `solid` voxel set:
  ```js
  if (!collidesAt(player.x + mx, player.y, player.z)) player.x += mx;
  if (!collidesAt(player.x, player.y, player.z + mz)) player.z += mz;
  ```
  This allows smooth sliding along walls without sticking or jitter.

### Vertical Gravity & Floor Clamping
* **Downward Movement (`ArrowDown`)**:
  ```js
  const ground = groundBelow(player.x, player.y, player.z) ?? floorY;
  const targetY = player.y - FLY_SPEED * dt;
  if (targetY <= ground) {
    player.y = ground;
    player.vy = 0;
    player.onGround = true;
  } else {
    player.y = targetY;
    player.vy = 0;
    player.onGround = false;
  }
  ```
* **Solid Floor Invariant**: Floor level is clamped at `y=64` (concrete plaza apron) and natural terrain elevation, permanently preventing floor tunneling into the void.
