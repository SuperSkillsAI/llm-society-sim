# LLM Society Sim — Minecraft

Agents are Mineflayer bots in a local Paper server. Each has a specialty
(profiles/agents.json), a fast reflex loop (no LLM), and a slow loop every
30s that calls `Brain.decide()` for a goal + optional chat line.

## Run order
1. `server/start.sh` — Paper server (offline-mode, so no Mojang account needed)
2. `cd bot && npm install && npm start` — spawns agents, starts prismarine-viewer
   (http://localhost:3000) and the chat bridge (ws://localhost:3001)

## Brain
`bot/src/brain.js` defines the interface. `StubBrain` is the current
implementation — random goal picks, zero tokens, zero API key. Swap it for
a real backend (Ollama or an API) in `main.js` only; nothing else changes.

## Non-negotiables
- LLM calls happen ONLY in the slow loop (agent.js `runSlowLoop`). Never call
  the Brain from behaviorTree.js — that runs every 2s and would burn tokens fast.
- All decisions log to logs/decisions.jsonl (one JSON object per line): this is
  the transparency log and the only source of truth for "why did X happen."
- Speech bubbles are not yet wired into the viewer frontend — chat messages
  currently only appear in Minecraft's own chat and over the WS broadcast.
  Next step: patch prismarine-viewer's client JS with a CSS2DRenderer label
  per bot entity, driven by the `speak` WS event.
