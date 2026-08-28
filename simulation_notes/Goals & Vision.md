---
title: Goals & Vision
aliases: [goals, llm-sim-goals, project-roadmap]
tags: [goals, roadmap, llm-sim, emergence]
type: sub-node
parent: "[[LLM Society Simulation]]"
created: 2026-08-20
updated: 2026-08-20
---

# 🎯 Goals & Vision

> **Parent Node**: [[LLM Society Simulation]]  
> **Related Notes**: [[Core Architecture & Reference]] · [[Fix Plan & Troubleshooting]] · [[Methodology & Telemetry Transcript]]

---

## Active Project Goals

### 1. Fix Walking Through Walls (AABB Precision)
* **Status**: Open / Active Fix
* **Objective**: Ensure solid AABB collisions prevent the player and agents from passing or clipping through walls, blocks, and dynamic structures in the 3D environment under all movement speeds and strafing angles.
* **Mechanism**: Continuous swept AABB intersection testing along velocity vectors on client and server.

### 2. Undercover Injustice Agent (Adversarial Catalyst)
* **Status**: High Priority Feature
* **Objective**: Spawn a specialized undercover agent with full global context and no physical limits that executes user-directed commands to cause injustice and chaos:
  * Fast-trapping agents with blocks built at 4x speed.
  * Inflicting damage and disrupting resource gathering.
  * Committing organized disruption.
* **Research Goal**: Study emergent self-defense, alliances, justice systems, detention rules, and rule of law formation among autonomous agents.

### 3. Cloud-Hosted Simulation & Offloaded Rendering (Unlimited Agents)
* **Status**: High Priority Architecture
* **Objective**: Migrate the Minecraft server, Mineflayer harness, and rendering pipeline completely off the local computer onto cloud infrastructure (AWS / GCP / DigitalOcean + Cloudflare Tunnels).
* **Scale Target**: Eliminate local RAM and CPU limits to support 50–100+ continuous agents operating 24/7 with public browser access via WebGL.

### 4. Connect Live LLM Brains to Agents
* **Status**: Upcoming
* **Objective**: Replace the `StubBrain` random skill selector with active LLM API integrations (OpenAI, Gemini, Anthropic) so agents make contextual decisions based on environment observations, nearby agents, and player chats.

### 5. Dynamic Solid Block Synchronization
* **Status**: Upcoming
* **Objective**: Dynamically update the client-side `solid` collision set when blocks are built or destroyed in real time, so physical collision geometry matches live rendered voxel geometry.

### 6. Interactive Agent Conversations & Dialogue
* **Status**: Upcoming
* **Objective**: Enable full two-way chat where agents remember conversational history with the player and speak with realistic speech bubbles above their heads in the 3D world.

### 7. Multi-Agent Societal Roles & Emergent Behavior
* **Status**: Upcoming
* **Objective**: Introduce specialized roles (builders, farmers, miners, explorers, diplomats) with resource trading and shared community objectives.
