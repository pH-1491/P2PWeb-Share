import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";

const PORT = process.env.PORT || 4000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const MAX_PEERS_PER_ROOM = 2;

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "p2p-web-share-signaling" });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: CLIENT_ORIGIN,
    methods: ["GET", "POST"]
  }
});

const rooms = new Map();

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Map());
  }
  return rooms.get(roomId);
}

function publicPeers(room) {
  return [...room.values()].map(({ id, role }) => ({ id, role }));
}

function removePeer(socket) {
  const { roomId } = socket.data;
  if (!roomId || !rooms.has(roomId)) return;

  const room = rooms.get(roomId);
  room.delete(socket.id);
  socket.to(roomId).emit("peer-left", { peerId: socket.id });

  if (room.size === 0) {
    rooms.delete(roomId);
  } else {
    io.to(roomId).emit("room-peers", publicPeers(room));
  }
}

io.on("connection", (socket) => {
  socket.on("join-room", ({ roomId, role }, ack) => {
    if (!roomId || !role) {
      ack?.({ ok: false, error: "Room ID and role are required." });
      return;
    }

    const normalizedRole = role === "sender" ? "sender" : "receiver";
    const room = getRoom(roomId);

    if (room.size >= MAX_PEERS_PER_ROOM && !room.has(socket.id)) {
      ack?.({ ok: false, error: "This room already has two peers connected." });
      return;
    }

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = normalizedRole;
    room.set(socket.id, { id: socket.id, role: normalizedRole });

    ack?.({ ok: true, peerId: socket.id, peers: publicPeers(room) });
    socket.to(roomId).emit("peer-joined", { peer: { id: socket.id, role: normalizedRole } });
    io.to(roomId).emit("room-peers", publicPeers(room));
  });

  socket.on("signal", ({ roomId, targetId, payload }) => {
    if (!roomId || !payload) return;

    const message = { from: socket.id, payload };
    if (targetId) {
      io.to(targetId).emit("signal", message);
      return;
    }

    socket.to(roomId).emit("signal", message);
  });

  socket.on("leave-room", () => {
    removePeer(socket);
  });

  socket.on("disconnect", () => {
    removePeer(socket);
  });
});

server.listen(PORT, () => {
  console.log(`Signaling server listening on http://localhost:${PORT}`);
});
