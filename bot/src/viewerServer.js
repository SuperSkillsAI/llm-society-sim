// Express + Socket.IO server streaming world & entity state to the browser.
// Serves our frontend/ (custom Shell Shockers 3D viewer + speech bubbles + chat)
// and prismarine-viewer's public assets from the same origin.
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import http from "node:http";
import { Server as SocketIOServer } from "socket.io";
import vec3 from "vec3";
import prismarineViewerLib from "prismarine-viewer/viewer/index.js";
const { WorldView } = prismarineViewerLib;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRISMARINE_PUBLIC = path.join(
  __dirname,
  "..",
  "node_modules",
  "prismarine-viewer",
  "public"
);
const OUR_FRONTEND = path.join(__dirname, "..", "frontend");

function loadRecentDecisions(limit = 40) {
  try {
    const logPath = path.join(__dirname, "..", "..", "logs", "decisions.jsonl");
    if (!fs.existsSync(logPath)) return [];
    const content = fs.readFileSync(logPath, "utf-8").trim();
    if (!content) return [];
    const lines = content.split("\n").filter(Boolean);
    return lines.slice(-limit).map((l) => {
      try { return JSON.parse(l); } catch (_) { return null; }
    }).filter(Boolean);
  } catch (_) {
    return [];
  }
}

export function startViewerServer(bot, { port, viewDistance = 8, solids = null, floorY = 64, center = null, spawn = null, onPlayerMove = null, onPlayerChat = null }) {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    path: "/socket.io",
    cors: { origin: "*", methods: ["GET", "POST"] },
    perMessageDeflate: { threshold: 1024 },
    maxHttpBufferSize: 5e7
  });

  // Priority static files
  app.use(express.static(OUR_FRONTEND));
  app.get("/bubbles.js", (req, res) => res.sendFile(path.join(OUR_FRONTEND, "dist", "bubbles.js")));
  app.use(express.static(PRISMARINE_PUBLIC));

  let currentBot = bot;
  const active = new Set(); // { socket, worldView, boundBot, botPosition }

  function attach(socket) {
    const boundBot = currentBot;
    socket.emit("version", boundBot.version);
    socket.emit("anchorUsername", boundBot.username);

    // Ship the full solid-block set and floor height for client-side AABB collision
    if (solids) socket.emit("solids", solids);
    socket.emit("worldMeta", { floorY, spawn });

    // Stream recent cognitive decisions so new tabs/public mirrors immediately display transcript history
    const recent = loadRecentDecisions(40);
    if (recent.length > 0) {
      socket.emit("decisionHistory", recent);
    }

    // Anchor chunk streaming at monument center
    const anchor = center ? vec3(center.x, center.y, center.z) : boundBot.entity.position;
    const worldView = new WorldView(boundBot.world, viewDistance, anchor, socket);
    worldView.init(anchor);

    function botPosition() {
      socket.emit("position", { pos: boundBot.entity.position, yaw: boundBot.entity.yaw, addMesh: true });
    }

    boundBot.on("move", botPosition);
    worldView.listenToBot(boundBot);

    const entry = { socket, worldView, boundBot, botPosition };
    active.add(entry);

    // Forward player position from client back to main harness & stream new chunks
    socket.on("spectatorMove", (pos) => {
      if (onPlayerMove) onPlayerMove(pos);
      if (worldView && pos) {
        worldView.updatePosition(vec3(pos.x, pos.y, pos.z));
      }
    });

    // Real-time chunk view distance adjustment
    socket.on("setViewDistance", async (data) => {
      try {
        const targetDistance = Math.min(32, Math.max(2, typeof data === "number" ? data : (data?.distance ?? (data?.mode === "max" ? 16 : 4))));
        worldView.viewDistance = targetDistance;
        if (boundBot && typeof boundBot.setSettings === "function") {
          boundBot.setSettings({ viewDistance: Math.max(16, targetDistance) });
        }
        if (worldView && worldView.lastPos) {
          await worldView.updatePosition(worldView.lastPos, true);
        }
      } catch (err) {
        console.error("[viewer] setViewDistance error:", err);
      }
    });

    // Forward player chat/command to bots
    socket.on("playerChat", (data) => {
      try {
        if (typeof onPlayerChat === "function") {
          onPlayerChat(data);
        }
      } catch (err) {
        console.error("[viewer] playerChat error:", err);
      }
    });

    socket.on("disconnect", () => {
      boundBot.removeListener("move", botPosition);
      worldView.removeListenersFromBot(boundBot);
      active.delete(entry);
    });
  }

  io.on("connection", attach);

  function broadcast(event) {
    if (event && event.type) {
      io.emit(event.type, event);
      io.emit("event", event);
    }
  }

  function rebind(newBot) {
    const stale = [...active];
    for (const entry of stale) {
      entry.boundBot.removeListener("move", entry.botPosition);
      entry.worldView.removeListenersFromBot(entry.boundBot);
      active.delete(entry);
    }
    currentBot = newBot;
    for (const { socket } of stale) attach(socket);
    console.log(`[viewer] rebound ${stale.length} live connection(s) to the new anchor bot`);
  }

  server.listen(port, () => console.log(`Viewer live at http://localhost:${port}`));
  return { server, io, broadcast, rebind };
}
