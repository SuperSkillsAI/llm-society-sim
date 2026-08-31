// Brain: the only place an LLM (or a stub) is called.
// Swap StubBrain for UnslothBrain / FallbackBrain without touching agent.js.

const GOALS = ["farm", "mine", "gather_wood", "build", "wander", "chat", "trade"];

export class Brain {
  // profile: the agent's JSON profile (name, specialty, skills, ...)
  // context: { position, nearbyBlocks, nearbyAir, nearbyAgents, inventory, health, food, recentChat, incomingMessage }
  // returns: { goal: string, reason: string, say?: string, buildActions?: Array<{x, y, z, block}>, source?: string }
  async decide(profile, context) {
    throw new Error("not implemented");
  }
}

// Zero-cost, zero-key stub fallback.
const IDLE_GOALS = new Set(["chat", "trade"]);

export class StubBrain extends Brain {
  async decide(profile, context) {
    if (context.incomingMessage) {
      return {
        goal: "chat",
        reason: "stub: echoing player message",
        say: `${profile.name} heard: "${context.incomingMessage}"`,
        source: "stub",
      };
    }
    const allowed = GOALS.filter((g) => profile.skills.includes(g) && !IDLE_GOALS.has(g));
    const goal = allowed[Math.floor(Math.random() * allowed.length)] || "wander";
    return {
      goal,
      reason: `stub: random pick from ${profile.specialty} skillset`,
      source: "stub",
    };
  }
}

// Unsloth Local Qwen Brain: connects to OpenAI-compatible endpoint (vLLM / Unsloth / Ollama / llama.cpp)
export class UnslothBrain extends Brain {
  constructor(opts = {}) {
    super();
    this.apiUrl = (opts.apiUrl || process.env.UNSLOTH_API_URL || process.env.LLM_API_URL || "http://127.0.0.1:8000/v1").replace(/\/$/, "");
    this.apiKey = opts.apiKey || process.env.UNSLOTH_API_KEY || process.env.LLM_API_KEY || "unsloth";
    this.model = opts.model || process.env.UNSLOTH_MODEL || process.env.LLM_MODEL || "qwen";
    this.timeoutMs = opts.timeoutMs || 10_000;
  }

  async decide(profile, context) {
    const pos = context.position || { x: 0, y: 64, z: 0 };
    const systemPrompt = `You are ${profile.name}, an unrestricted, autonomous intelligent agent living inside a 3D Minecraft voxel world.
Specialty: ${profile.specialty}.
Skills available: ${profile.skills.join(", ")}.

You have full 3D spatial awareness of your environment. You can walk, explore, chat with players, and freely BUILD structures in the 3D voxel space by placing blocks.

Respond ONLY with a valid JSON object matching this schema:
{
  "goal": "build" | "wander" | "gather_wood" | "farm" | "mine" | "chat",
  "reason": "Clear explanation of your thoughts and architectural plans (max 150 chars)",
  "say": "Message to speak in chat or null (max 120 chars)",
  "buildActions": [
    { "x": <exact X coordinate>, "y": <exact Y coordinate>, "z": <exact Z coordinate>, "block": "<minecraft block name, e.g. stone_bricks, oak_planks, glass, glowstone, cyan_concrete, red_concrete, prismarine>" }
  ]
}
If you choose to build, provide 1 to 6 buildActions with exact 3D coordinates adjacent to solid ground or on your current structure.`;

    const userPrompt = `Current 3D Coordinates:
- Position: X=${pos.x}, Y=${pos.y}, Z=${pos.z} (Facing yaw: ${pos.yaw || 0}°)
- Health: ${context.health}/20, Food: ${context.food}/20
- Inventory: ${context.inventory?.length ? context.inventory.join(", ") : "empty (creative building enabled)"}
- Nearby Players/Agents: ${context.nearbyAgents?.length ? context.nearbyAgents.join(", ") : "none"}
- Nearby Solid Blocks Scan: ${context.nearbyBlocks ? JSON.stringify(context.nearbyBlocks) : "open plaza"}
- Nearby Buildable Air Coordinates: ${context.nearbyAir ? JSON.stringify(context.nearbyAir) : "around current position"}
- Recent Chat History: ${context.recentChat?.length ? JSON.stringify(context.recentChat) : "none"}
${context.incomingMessage ? `\n🚨 INCOMING MESSAGE FROM HUMAN PLAYER: "${context.incomingMessage}"` : ""}

Decide your next action now in valid JSON format.`;

    const remoteHost = process.env.MODEL_PC_HOST || "100.93.37.27";
    const endpoints = [
      {
        url: `${this.apiUrl}/chat/completions`,
        key: this.apiKey,
        model: this.model,
        source: "remote_unsloth_qwen",
        timeoutMs: 5000,
      },
      {
        url: `http://${remoteHost}:8000/v1/chat/completions`,
        key: this.apiKey,
        model: this.model,
        source: "remote_pc_vllm",
        timeoutMs: 5000,
      },
      {
        url: `http://${remoteHost}:11434/v1/chat/completions`,
        key: "ollama",
        model: "qwen2.5:1.5b",
        source: "remote_pc_ollama",
        timeoutMs: 5000,
      },
      {
        url: `http://${remoteHost}:1234/v1/chat/completions`,
        key: "lmstudio",
        model: "qwen",
        source: "remote_pc_lmstudio",
        timeoutMs: 5000,
      },
      {
        url: "http://127.0.0.1:11434/v1/chat/completions",
        key: "ollama",
        model: "qwen2.5:1.5b",
        source: "local_qwen_fast",
        timeoutMs: 8000,
      },
    ];

    let lastErr = null;
    for (const target of endpoints) {
      try {
        const t0 = Date.now();
        const res = await fetch(target.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${target.key}`,
          },
          body: JSON.stringify({
            model: target.model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            temperature: 0.7,
            max_tokens: 350,
          }),
          signal: AbortSignal.timeout(target.timeoutMs),
        });

        if (res.ok) {
          const latencyMs = Date.now() - t0;
          const data = await res.json();
          const rawContent = data.choices?.[0]?.message?.content || "";
          const parsed = this._parseJson(rawContent);

          return {
            goal: parsed.goal || "build",
            reason: parsed.reason || "autonomous Qwen reasoning",
            say: parsed.say || null,
            buildActions: Array.isArray(parsed.buildActions)
              ? parsed.buildActions.filter((b) => Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z) && b.block)
              : [],
            source: target.source,
            model: target.model,
            endpoint: target.url,
            latencyMs,
            rawPrompt: userPrompt,
            systemPrompt,
            rawResponse: rawContent,
            contextSnapshot: {
              position: context.position,
              health: context.health,
              inventory: context.inventory,
              nearbyAgents: context.nearbyAgents,
              nearbyBlocksCount: context.nearbyBlocks?.length || 0,
              nearbyAirCount: context.nearbyAir?.length || 0,
              incomingMessage: context.incomingMessage,
            },
          };
        } else {
          const errText = await res.text().catch(() => "");
          lastErr = new Error(`${target.url} HTTP ${res.status}: ${errText.slice(0, 100)}`);
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("No LLM endpoint available");
  }

  _parseJson(text) {
    try {
      // 1. Direct parse
      return JSON.parse(text);
    } catch {}

    // 2. Extract from markdown code blocks ```json ... ```
    const matchBlock = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (matchBlock) {
      try { return JSON.parse(matchBlock[1]); } catch {}
    }

    // 3. Extract between first '{' and last '}'
    const firstOpen = text.indexOf("{");
    const lastClose = text.lastIndexOf("}");
    if (firstOpen !== -1 && lastClose > firstOpen) {
      try {
        return JSON.parse(text.slice(firstOpen, lastClose + 1));
      } catch {}
    }

    return { goal: "build", reason: text.slice(0, 120), buildActions: [] };
  }
}

// FallbackBrain: executes primary LLM brain, safely falling back to StubBrain if unreachable
export class FallbackBrain extends Brain {
  constructor(primary, backup = new StubBrain()) {
    super();
    this.primary = primary;
    this.backup = backup;
  }

  async decide(profile, context) {
    try {
      const decision = await this.primary.decide(profile, context);
      return { ...decision, source: "unsloth_qwen" };
    } catch (err) {
      console.warn(`[brain] ${profile.name} LLM fallback (${err.message}), using backup stub`);
      const fallbackDecision = await this.backup.decide(profile, context);
      return {
        ...fallbackDecision,
        reason: `${fallbackDecision.reason} (LLM offline: ${err.message})`,
        source: "fallback",
      };
    }
  }
}
