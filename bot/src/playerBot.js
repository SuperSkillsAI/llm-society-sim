// The human player, as a real Mineflayer bot.
//
// Why a bot and not a browser-side avatar: collision then comes from
// `bot.world` — the actual live Minecraft world — instead of a hand-maintained
// mirror of it. The previous design fed browser physics a one-time snapshot of
// the .vox file, so anything the world gained afterwards (the apron, natural
// terrain, every block the agents placed) rendered as a solid wall you walked
// straight through. Sourcing collision from the same world that draws the
// frame makes that class of bug impossible rather than merely fixed.
//
// Movement uses Minecraft's own physics via mineflayer's control states, and
// noclip/flight are just spectator mode — no custom hacks to keep in sync.
import mineflayer from "mineflayer";

const CONTROLS = ["forward", "back", "left", "right", "jump", "sprint"];

export function spawnPlayerBot({ host, port, username = "Player", spawnPoint, onReady }) {
  const bot = mineflayer.createBot({ host, port, username, auth: "offline" });

  bot.once("spawn", () => {
    // Applies the browser's held-key set to the bot. Keys not present are
    // explicitly cleared, so a dropped keyup can't leave the player running.
    bot.applyInput = ({ controls = {}, yaw, pitch }) => {
      for (const c of CONTROLS) bot.setControlState(c, Boolean(controls[c]));
      if (Number.isFinite(yaw) && Number.isFinite(pitch)) {
        // force=true skips the smoothing tween; the browser already sends a
        // settled look direction each frame, and easing it again fights the
        // mouse and makes aiming feel laggy.
        bot.look(yaw, pitch, true).catch(() => {});
      }
    };
    onReady?.(bot);
  });

  bot.on("error", (e) => console.error(`[${username}] error:`, e.message));
  bot.on("kicked", (r) => console.error(`[${username}] kicked:`, r));

  bot._spawnPoint = spawnPoint;
  return bot;
}
