// Brain: the only place an LLM (or a stub) is called.
// Swap StubBrain for a real implementation without touching agent.js.

const GOALS = ["farm", "mine", "gather_wood", "build", "wander", "chat", "trade"];

export class Brain {
  // profile: the agent's JSON profile (name, specialty, skills, ...)
  // context: { nearbyAgents, inventory, health, food, recentChat, incomingMessage }
  // returns: { goal: string, reason: string, say?: string }
  async decide(profile, context) {
    throw new Error("not implemented");
  }
}

// Zero-cost, zero-key stub. Lets the whole pipeline run before any model is wired up.
// With the fast 3–5s decision cadence, idle goals (chat/trade) are filtered out
// when there's no incoming message so agents stay visually active and moving.
const IDLE_GOALS = new Set(["chat", "trade"]);

export class StubBrain extends Brain {
  async decide(profile, context) {
    if (context.incomingMessage) {
      return {
        goal: "chat",
        reason: "stub: echoing player message",
        say: `${profile.name} heard: "${context.incomingMessage}"`,
      };
    }
    const allowed = GOALS.filter((g) => profile.skills.includes(g) && !IDLE_GOALS.has(g));
    const goal = allowed[Math.floor(Math.random() * allowed.length)] || "wander";
    return { goal, reason: `stub: random pick from ${profile.specialty} skillset` };
  }
}
