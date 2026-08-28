---
title: LLM Society Simulation
aliases: [llm-sim, llm-society-sim, minecraft-sim, LLM Simulation MOC]
tags: [hub, moc, simulation, multi-agent, minecraft, threejs, llm]
type: master-node
created: 2026-08-20
updated: 2026-08-20
summary: Master hub node for the LLM Society Simulation — an autonomous multi-agent society in a voxel Minecraft world with a live Three.js browser viewer.
---

# 🌐 LLM Society Simulation (Master Hub)

> **Live Local Viewer**: `http://localhost:3000`  
> **Project Working Directory**: `~/llm-society-sim`  
> **Status**: Live & Stable on 5-Bot Architecture  

A multi-agent simulation where autonomous LLM-powered agents inhabit a 3D voxel Minecraft world, make decisions with visible reasoning streams, interact with the player via spatial chat/speech bubbles, and form emergent social behaviors.

```
                     ┌──────────────────────────────────────────────┐
                     │         🌐 LLM Society Simulation            │
                     │                 (Master Node)                │
                     └──────────────────────┬───────────────────────┘
                                            │
         ┌──────────────────┬───────────────┼───────────────┬──────────────────┐
         │                  │               │               │                  │
         ▼                  ▼               ▼               ▼                  ▼
┌──────────────────┐ ┌──────────────┐ ┌───────────┐ ┌──────────────┐ ┌───────────────────┐
│ 🎯 Goals & Vision│ │ 🏛️ Architecture│ │ 🛠️ Fix Plan│ │ ⚡ Scaling   │ │ 📊 Methodology    │
│                  │ │   & Reference│ │  & Issues │ │  & Collision │ │  & Changelog      │
└──────────────────┘ └──────────────┘ └───────────┘ └──────────────┘ └───────────────────┘
```

---

## 🗂️ Sub-Notes Directory

| Sub-Node | Description | Key Focus Areas |
|---|---|---|
| **[[Goals & Vision]]** | Project Roadmap & Core Milestones | Wall collision fix, Undercover Adversarial Agent, Cloud-hosted rendering scaling to 100+ agents. |
| **[[Core Architecture & Reference]]** | System Design & File Layout | Three.js viewer, Node.js Mineflayer harness, Paper 1.21.4 Minecraft server, Socket.IO channels. |
| **[[Fix Plan & Troubleshooting]]** | Historical Issues & Solutions | Chunk streaming deadlocks, Observer spectator mode, speech bubble exceptions, chat routing. |
| **[[Scaling & Collision Dynamics]]** | Physics, Scaling & Performance | Single-thread event loop optimization, 20 $\rightarrow$ 5 bot scaling, AABB collision, ground clamping. |
| **[[Methodology & Telemetry Transcript]]** | Prompting History & Diagnostics | In-depth breakdown of user prompts, diagnostic reasoning, profiling telemetry, and positive feedback milestones. |
| **[[Changelog & Session Record]]** | Granular Version History | Chronological record of every code change, diff block, and git commit across `main` and `preview`. |

---

## 🏗️ Architecture at a Glance

```
┌─────────────────────────────────────────────────────────────┐
│  Browser Client (Three.js WebGL + WASD + Chat Panel)        │
│  - First-person / third-person black box avatar             │
│  - Procedural limb-swing walk cycles                        │
│  - 3D overhead speech bubbles (depthTest enabled)           │
└──────────────────────────────┬──────────────────────────────┘
                               │
               Socket.IO / WS  │ (Port 3000 & 3001)
                               ↓
┌─────────────────────────────────────────────────────────────┐
│  Node.js Agent Harness (src/main.js)                        │
│  - 5 Mineflayer autonomous bots (Agent_1 .. Agent_5)        │
│  - Behavior tree engine (horizontal GoalNearXZ wander)      │
│  - Swappable Brain interface (StubBrain / LLM API)          │
│  - Spectator WorldView chunk streamer (viewDistance: 4)     │
└──────────────────────────────┬──────────────────────────────┘
                               │
            Minecraft Protocol │ (TCP Port 25565 / RCON 25575)
                               ↓
┌─────────────────────────────────────────────────────────────┐
│  Paper Minecraft Server 1.21.4 (Java OpenJDK 21)            │
│  - Real voxel terrain & gray concrete plaza foundation      │
│  - Native physics & chunk generation                        │
└─────────────────────────────────────────────────────────────┘
```

---

## 📌 Master Invariants & Guidelines

1. **Player-Centric Chunk Anchor**: Always anchor chunk streaming at active player coordinates (`center = playerSpawn`) with `viewDistance <= 5` to prevent event-loop starvation.
2. **Horizontal Pathfinder Resolution**: On natural or stepped terrain, use `GoalNearXZ(x, z, range)` so pathfinding calculates ground height automatically.
3. **Spectator Isolation**: Never include the spectator bot in `@a` creative mode commands (`gamemode creative @a[name=!Observer]`).
4. **Preview Branch Isolation**: Test all code changes on an isolated `preview` branch before merging into `main`.
