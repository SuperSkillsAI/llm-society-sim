# goals for llm simulation

## Active Project Goals

### 1. Fix Walking Through Walls
- **Status**: Open / In Progress
- **Description**: Ensure solid AABB collisions prevent the player and agents from passing or clipping through walls, blocks, and dynamic structures in the 3D environment under all movement speeds and strafing angles.

### 2. Undercover Injustice Agent (Adversarial Agent)
- **Status**: High Priority
- **Description**: Spawn a specialized undercover agent with full global context and no physical limits that executes user-directed commands to cause injustice and chaos (harming agents, rapidly trapping agents with blocks at 4x speed, instigating crime).
- **Research Objective**: Observe emergent agent dynamics, justice systems, societal self-organization, defense alliances, and rule of law formation in response to adversarial disruption.

### 3. Cloud-Hosted Simulation & Offloaded Rendering (Unlimited Agents)
- **Status**: High Priority Architecture
- **Description**: Migrate simulation backend and 3D rendering pipeline off the local machine to cloud infrastructure (e.g. AWS / GCP / DigitalOcean + Cloudflare Tunnel).
- **Scale Goal**: Decouple hardware limits so the simulation can scale from 5 agents to 50–100+ unconstrained autonomous agents running 24/7.

### 4. Connect Live LLM Brains to Agents
- **Status**: Upcoming
- **Description**: Replace the `StubBrain` random skill selector with active LLM API integrations (e.g. OpenAI / Anthropic / Gemini SDKs) so agents make contextual decisions based on environment observations, nearby agents, and player chats.

### 5. Dynamic Solid Block Synchronization
- **Status**: Upcoming
- **Description**: Dynamically update the client-side `solid` collision set when blocks are built or destroyed in real time, so physical collision geometry matches live rendered voxel geometry.

### 6. Interactive Agent Conversations & Dialogue
- **Status**: Upcoming
- **Description**: Enable full two-way chat where agents remember conversational history with the player and speak with realistic speech bubbles above their heads in the 3D world.

### 7. Multi-Agent Societal Roles & Emergent Behavior
- **Status**: Upcoming
- **Description**: Introduce specialized roles (builders, farmers, miners, explorers, diplomats) with resource trading and shared community objectives.
