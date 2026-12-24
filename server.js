const http = require("http");
const express = require("express");
const cors = require("cors");
const { WebSocketServer } = require("ws");

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.status(200).json({ ok: true, service: "mafia-voice-server" });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const rooms = new Map();

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      seats: Array.from({ length: 9 }, (_, i) => ({
        seat: i + 1,
        playerId: null,
        name: null,
        micOn: false,
        alive: true,
        votes: 0
      }))
    });
  }
  return rooms.get(roomId);
}

function broadcastRoom(roomId) {
  const room = getRoom(roomId);
  const msg = JSON.stringify({ type: "room_state", room });
  wss.clients.forEach((client) => {
    if (client.readyState === 1 && client.roomId === roomId) {
      client.send(msg);
    }
  });
}

function clearPlayerSeat(room, playerId) {
  room.seats.forEach((s) => {
    if (s.playerId === playerId) {
      s.playerId = null;
      s.name = null;
      s.micOn = false;
      s.alive = true;
      s.votes = 0;
    }
  });
}

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const roomId = String(data.roomId || "main").trim().slice(0, 32) || "main";
    const playerId = String(data.playerId || "").trim().slice(0, 40);
    if (!playerId) return;

    const room = getRoom(roomId);

    if (data.type === "join_room") {
      ws.roomId = roomId;
      ws.playerId = playerId;
      ws.send(JSON.stringify({ type: "room_state", room }));
    } else if (data.type === "take_seat") {
      const target = room.seats.find((s) => s.seat === Number(data.seat));
      if (!target || target.playerId) return;
      clearPlayerSeat(room, playerId);
      target.playerId = playerId;
      target.name = String(data.name || `لاعب ${target.seat}`).trim().slice(0, 20);
      target.micOn = false;
      ws.roomId = roomId;
      ws.playerId = playerId;
      broadcastRoom(roomId);
    } else if (data.type === "leave_seat") {
      clearPlayerSeat(room, playerId);
      broadcastRoom(roomId);
    } else if (data.type === "toggle_mic") {
      const seatObj = room.seats.find((s) => s.playerId === playerId);
      if (seatObj && seatObj.alive) {
        seatObj.micOn = Boolean(data.micOn);
        broadcastRoom(roomId);
      }
    } else if (data.type === "vote_seat") {
      const target = room.seats.find((s) => s.seat === Number(data.seat));
      if (target && target.playerId && target.alive) {
        target.votes += 1;
        broadcastRoom(roomId);
      }
    } else if (data.type === "reset_votes") {
      room.seats.forEach((s) => (s.votes = 0));
      broadcastRoom(roomId);
    }
  });

  ws.on("close", () => {
    if (!ws.roomId || !ws.playerId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    clearPlayerSeat(room, ws.playerId);
    broadcastRoom(ws.roomId);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Mafia server running on ${PORT}`);
});
