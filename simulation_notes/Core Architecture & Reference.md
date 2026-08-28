---
title: Core Architecture & Reference
aliases: [architecture, llm-simulation, code-reference]
tags: [architecture, tech-stack, mineflayer, threejs]
type: sub-node
parent: "[[LLM Society Simulation]]"
created: 2026-08-20
updated: 2026-08-20
---

# 🏛️ Core Architecture & Technical Reference

> **Parent Node**: [[LLM Society Simulation]]  
> **Related Notes**: [[Goals & Vision]] · [[Fix Plan & Troubleshooting]] · [[Scaling & Collision Dynamics]]

---

## 1. System Topology

```
┌──────────────────────────────────────────────────────────────┐
│  Browser (Any Device via WebGL / Three.js)                   │
│  - 3D World Canvas + First-person/third-person avatar        │
│  - Decision Log Stream + Live Chat Panel                     │
│  - Procedural Limb Walking Animations                        │
│  - Overhead 3D Speech Bubbles                                │
└──────────────┬───────────────────────────────────────────────┘
               │ (Two-Way Socket.IO on :3000 + WS on :3001)
               ↓
┌──────────────────────────────────────────────────────────────┐
│  Viewer Server (Express.js + Socket.IO) [src/viewerServer.js]│
│  - Streams world chunks (viewDistance = 4) anchored at player│
│  - Forwards spectatorMove to worldView.updatePosition        │
│  - Broadcasts entity movement and chat events                │
└──────────────┬───────────────────────────────────────────────┘
               │
┌──────────────┴───────────────────────────────────────────────┐
│  Bot Harness (Node.js / Mineflayer) [src/main.js]            │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ 5 Autonomous Agents (Agent_1 .. Agent_5)               │  │
│  │ - Fast Loop (2s): BehaviorTree reflex + wander()       │  │
│  │ - Slow Loop (3-5s): Brain decides goal                 │  │
│  │ - Movement: mineflayer-pathfinder (GoalNearXZ)         │  │
│  │ - Log: decisions.jsonl                                 │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────┬───────────────────────────────────────────────┘
               │ (Minecraft Protocol 1.21.4 TCP :25565 / RCON :25575)
               ↓
┌──────────────────────────────────────────────────────────────┐
│  Paper Server (Java OpenJDK 21) [server/]                    │
│  - Real voxel terrain & concrete plaza foundation at Y=64    │
│  - Offline mode, peaceful difficulty                         │
│  - Native physics & chunk generation                         │
└──────────────────────────────────────────────────────────────┘
```

---

## 2. Directory Layout & File Roles

```
~/llm-society-sim/
├── server/                          # Minecraft Paper server
│   ├── paper.jar                    # Paper 1.21.4 server binary
│   ├── server.properties            # Config (offline-mode=true, peaceful, view-distance=10)
│   ├── start.sh                     # Java startup script
│   └── world/                       # Minecraft world files
│
├── bot/                             # Node.js bot harness
│   ├── src/
│   │   ├── main.js                  # Entry point: spawns 5 bots, starts viewerServer, handles RCON
│   │   ├── agent.js                 # Agent lifecycle, slow/fast loops, chat handler
│   │   ├── brain.js                 # Decision interface (StubBrain / LLM integration)
│   │   ├── behaviorTree.js          # Fast reflex loop (GoalNearXZ horizontal wander, flee)
│   │   ├── viewerServer.js          # Express + Socket.IO bridge (WorldView streaming)
│   │   └── buildWorld.js            # Voxel loader (pasting .vox into Minecraft world)
│   ├── profiles/
│   │   └── agents.json              # Archetypes (Farmhand, Chatty, Digger, Builder, Ranger)
│   ├── frontend/
│   │   ├── index.html               # Canvas slot + Decision panel + Chat form
│   │   ├── main.js                  # Custom Three.js viewer, AABB collision, limb animations
│   │   └── build.js                 # esbuild bundler -> dist/bubbles.js
│   └── dist/
│       └── bubbles.js               # Compiled client bundle
│
├── simulation_notes/                # Local project notes mirror
│   ├── goals for llm simulation.md
│   ├── session_changelog.md
│   └── positive_feedback_and_methodology_transcript.md
```

---

## 3. Key Technical Contracts

| Subsystem | Contract / Implementation | Invariant |
|---|---|---|
| **Player Avatar** | Client-side black box with white nose | Rendered locally in Three.js at 60 FPS; zero server lag. |
| **Chunk Streaming** | `WorldView` in `viewerServer.js` | Anchored at `playerSpawn` `(-52, 64, 36)` with `viewDistance = 4` to prevent Node thread starvation. |
| **Pathfinding** | `mineflayer-pathfinder` | `GoalNearXZ(x, z, range)` resolves terrain elevation automatically. |
| **Spectator Bot** | `Observer` bot | Locked in `gamemode spectator Observer` to prevent physical collisions with agents. |
