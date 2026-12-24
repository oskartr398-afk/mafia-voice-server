const http = require("http");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
app.use(cors());
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => res.json({ ok: true, service: "mafia-aqua", rooms: rooms.size }));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const rooms = new Map();
const worldChat = [];
const WORLD_CHAT_LIMIT = 100;
const ROOM_TTL = 6 * 60 * 60 * 1000;
const MAX_CHAT = 180;

function id() { return crypto.randomBytes(8).toString("hex"); }
function code() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function clean(value, max = 24) { return String(value || "").replace(/[<>]/g, "").trim().slice(0, max); }
function roomFor(codeValue) {
  const key = clean(codeValue, 12).toUpperCase();
  return rooms.get(key);
}
function makeRoom(hostId, name, settings = {}) {
  const roomCode = code();
  const maxPlayers = ([6,8,10,12].includes(Number(settings.maxPlayers)) ? Number(settings.maxPlayers) : 6);
  const room = {
    id: roomCode, hostId, createdAt: Date.now(), updatedAt: Date.now(),
    settings: { maxPlayers, daySeconds: 90, nightSeconds: 35, private: settings.private !== false },
    phaseEndsAt: null, phaseTimer: null,
    phase: "lobby", round: 0, winner: null, players: [], actions: {},
    votes: {}, chat: [], log: [{ text: "أهلاً بك في مافيا أكوا. استعدوا للجولة!", at: Date.now() }]
  };
  rooms.set(roomCode, room);
  return room;
}
function player(room, playerId) { return room.players.find(p => p.id === playerId); }
function alive(room) { return room.players.filter(p => p.alive); }
function rolesFor(count) {
  const mafia = count >= 10 ? 3 : count >= 7 ? 2 : 1;
  const roles = Array(mafia).fill("mafia");
  roles.push("doctor");
  if (count >= 6) roles.push("detective");
  while (roles.length < count) roles.push("citizen");
  return roles;
}
function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function publicRoom(room, viewerId) {
  const me = player(room, viewerId);
  const mafiaIds = me && me.role === "mafia"
    ? room.players.filter(p => p.role === "mafia").map(p => p.id) : [];
  return {
    id: room.id, settings: room.settings, phase: room.phase, round: room.round,
    winner: room.winner, hostId: room.hostId, phaseEndsAt: room.phaseEndsAt,
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, connected: p.connected,
      role: p.id === viewerId && room.phase !== "lobby" ? p.role : undefined,
      isMafia: mafiaIds.includes(p.id), isHost: p.id === room.hostId,
      ready: p.ready, micOn: p.micOn, cameraOn: p.cameraOn
    })),
    chat: room.chat.slice(-40), log: room.log.slice(-25),
    myRole: me && room.phase !== "lobby" ? me.role : null,
    mafiaTeammates: mafiaIds,
    myAction: room.actions[viewerId] || null, myVoteTarget: room.votes[viewerId] || null,
    voteCount: Object.keys(room.votes).length
  };
}
function broadcast(room) {
  room.updatedAt = Date.now();
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN && ws.roomId === room.id) {
      send(ws, { type: "room_state", room: publicRoom(room, ws.playerId) });
    }
  }
  broadcastWorld();
}
function note(room, text) {
  room.log.push({ text, at: Date.now() });
  room.log = room.log.slice(-60);
}
function sendError(ws, message) { send(ws, { type: "error", message }); }
function worldSnapshot() {
  const online = new Map();
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && client.worldPlayerId) {
      online.set(client.worldPlayerId, { id: client.worldPlayerId, name: client.worldName || "لاعب" });
    }
  }
  const publicRooms = [...rooms.values()]
    .filter(room => !room.settings.private && room.phase === "lobby" && room.players.length < room.settings.maxPlayers)
    .map(room => ({ id: room.id, players: room.players.length, maxPlayers: room.settings.maxPlayers }));
  return { onlineCount: online.size, onlinePlayers: [...online.values()].slice(0, 40), messages: worldChat.slice(-50), publicRooms };
}
function broadcastWorld() {
  const world = worldSnapshot();
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && client.worldPlayerId) send(client, { type: "world_state", world });
  }
}
function resetRound(room) {
  room.actions = {};
  room.votes = {};
}
function clearPhaseTimer(room) { if (room.phaseTimer) clearTimeout(room.phaseTimer); room.phaseTimer = null; room.phaseEndsAt = null; }
function schedulePhase(room) {
  clearPhaseTimer(room);
  const duration = room.phase === "night" ? room.settings.nightSeconds : room.settings.daySeconds;
  room.phaseEndsAt = Date.now() + duration * 1000;
  room.phaseTimer = setTimeout(() => {
    if (room.phase === "night") resolveNight(room);
    else if (room.phase === "day") resolveVote(room);
    broadcast(room);
  }, duration * 1000);
  if (room.phaseTimer.unref) room.phaseTimer.unref();
}
function finish(room, winner) {
  clearPhaseTimer(room);
  room.phase = "ended"; room.winner = winner;
  note(room, winner === "town" ? "فاز أهل المدينة! تمت تصفية المافيا." : "فازت المافيا وسيطرت على المدينة.");
}
function checkWinner(room) {
  const living = alive(room);
  const mafia = living.filter(p => p.role === "mafia").length;
  if (!mafia) finish(room, "town");
  else if (mafia >= living.length - mafia) finish(room, "mafia");
  return room.phase === "ended";
}
function startGame(room) {
  const participants = room.players.filter(p => p.connected);
  if (participants.length < 6) throw new Error("تحتاجون 6 لاعبين على الأقل لبدء اللعبة.");
  if (participants.length > room.settings.maxPlayers) throw new Error("عدد اللاعبين أكبر من سعة الغرفة.");
  const roles = rolesFor(participants.length);
  for (let i = roles.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [roles[i], roles[j]] = [roles[j], roles[i]]; }
  participants.forEach((p, i) => { p.role = roles[i]; p.alive = true; p.ready = false; });
  room.players = participants;
  room.round = 1; room.winner = null; room.phase = "night"; resetRound(room);
  note(room, "بدأت اللعبة. حلّ الليل على المدينة..."); schedulePhase(room);
}
function resolveNight(room) {
  clearPhaseTimer(room);
  const actions = room.actions;
  const mafiaVotes = Object.entries(actions).filter(([pid, a]) => player(room, pid)?.role === "mafia" && a.type === "kill").map(([, a]) => a.targetId);
  const mafiaCounts = mafiaVotes.reduce((acc, targetId) => (acc[targetId] = (acc[targetId] || 0) + 1, acc), {});
  const mafiaRanked = Object.entries(mafiaCounts).sort((a,b) => b[1] - a[1]);
  const mafiaTarget = mafiaRanked.length && !(mafiaRanked[1] && mafiaRanked[0][1] === mafiaRanked[1][1]) ? mafiaRanked[0][0] : null;
  const doctorTarget = Object.entries(actions).find(([pid, a]) => player(room, pid)?.role === "doctor" && a.type === "protect")?.[1]?.targetId;
  const detectiveAction = Object.entries(actions).find(([pid, a]) => player(room, pid)?.role === "detective" && a.type === "inspect");
  if (mafiaTarget && mafiaTarget !== doctorTarget) {
    const victim = player(room, mafiaTarget);
    if (victim && victim.alive) { victim.alive = false; note(room, "عُثر على أحد السكان مقتولاً هذا الصباح."); }
  } else if (mafiaTarget) note(room, "نجح الطبيب في إنقاذ الضحية هذه الليلة.");
  if (detectiveAction) {
    const detective = player(room, detectiveAction[0]);
    const target = player(room, detectiveAction[1].targetId);
    if (detective && target) sendToPlayer(detective.id, { type: "private_result", text: target.role === "mafia" ? "تحقيقك كشف أن هذا اللاعب من المافيا." : "هذا اللاعب ليس من المافيا." });
  }
  if (checkWinner(room)) return;
  room.phase = "day"; room.votes = {}; room.actions = {};
  note(room, "أشرقت الشمس. افتحوا النقاش وحددوا المشتبه به."); schedulePhase(room);
}
function sendToPlayer(playerId, payload) {
  for (const ws of wss.clients) if (ws.playerId === playerId && ws.readyState === WebSocket.OPEN) send(ws, payload);
}
function resolveVote(room) {
  const counts = {};
  Object.values(room.votes).forEach(target => counts[target] = (counts[target] || 0) + 1);
  const ranked = Object.entries(counts).sort((a,b) => b[1] - a[1]);
  if (!ranked.length || (ranked[1] && ranked[0][1] === ranked[1][1])) {
    note(room, "انتهى التصويت بالتعادل. لم يُطرد أحد.");
  } else {
    const target = player(room, ranked[0][0]);
    if (target && target.alive) {
      target.alive = false;
      note(room, "تم إخراج " + target.name + " من المدينة.");
    }
  }
  if (checkWinner(room)) return;
  room.phase = "night"; room.round += 1; resetRound(room);
  note(room, "عاد الليل. على أصحاب الأدوار السرية تنفيذ مهامهم."); schedulePhase(room);
}
function action(room, ws, data) {
  const p = player(room, ws.playerId);
  if (!p) return sendError(ws, "اجلس في مقعد أولاً.");
  const target = player(room, clean(data.targetId, 40));
  if (!p.alive) return sendError(ws, "اللاعب المقصي لا يمكنه تنفيذ هذا الإجراء.");
  if (room.phase === "night") {
    if (room.actions[p.id]) return sendError(ws, "لقد أرسلت اختيارك لهذه الليلة بالفعل.");
    const expected = { mafia: "kill", doctor: "protect", detective: "inspect" }[p.role];
    if (!expected || data.action !== expected) return sendError(ws, "هذا الإجراء غير متاح لدورك.");
    if (!target || !target.alive || target.id === p.id && p.role !== "doctor") return sendError(ws, "اختر لاعباً حياً صالحاً.");
    if (p.role === "mafia" && target.role === "mafia") return sendError(ws, "لا يمكنك استهداف زميلك في المافيا.");
    room.actions[p.id] = { type: expected, targetId: target.id };
    note(room, "تم استلام إجراء ليلي سري.");
    const required = room.players.filter(x => x.alive && x.connected && ["mafia","doctor","detective"].includes(x.role));
    if (required.every(x => room.actions[x.id])) resolveNight(room);
  } else if (room.phase === "day" && data.action === "vote") {
    if (Object.prototype.hasOwnProperty.call(room.votes, p.id)) return sendError(ws, "لقد صوّت بالفعل في هذه الجولة.");
    if (!target || !target.alive || target.id === p.id) return sendError(ws, "اختر لاعباً حياً آخر للتصويت له.");
    room.votes[p.id] = target.id;
    if (alive(room).filter(x => x.connected).every(x => room.votes[x.id])) resolveVote(room);
  } else return sendError(ws, "لا يمكن تنفيذ هذا الإجراء في هذه المرحلة.");
  broadcast(room);
}
function handle(ws, data) {
  const type = data.type;
  const pid = clean(data.playerId || ws.playerId, 40);
  if (type === "ping") { send(ws, { type: "pong", clientSentAt: Number(data.clientSentAt) || 0, serverTime: Date.now() }); return; }
  if (type === "create_room") {
    if (!pid) return sendError(ws, "معرّف اللاعب غير صالح.");
    const room = makeRoom(pid, clean(data.name, 20), data.settings || {});
    ws.roomId = room.id; ws.playerId = pid; ws.worldPlayerId = pid; ws.worldName = clean(data.name, 20) || "المضيف";
    room.players.push({ id: pid, name: clean(data.name, 20) || "المضيف", seat: 1, alive: true, connected: true, ready: true, micOn: false, cameraOn: false, role: null });
    broadcast(room); return;
  }
  if (type === "world_join") {
    if (!pid) return sendError(ws, "معرّف اللاعب غير صالح.");
    ws.worldPlayerId = pid;
    ws.worldName = clean(data.name, 20) || "لاعب";
    send(ws, { type: "world_state", world: worldSnapshot() });
    broadcastWorld();
    return;
  }
  if (type === "world_list") {
    if (!ws.worldPlayerId) { ws.worldPlayerId = pid; ws.worldName = clean(data.name, 20) || "لاعب"; }
    send(ws, { type: "world_state", world: worldSnapshot() });
    return;
  }
  if (type === "world_chat") {
    if (!ws.worldPlayerId) return sendError(ws, "ادخل العالم أولاً.");
    const now = Date.now();
    if (now - (ws.lastWorldChatAt || 0) < 900) return sendError(ws, "تمهّل قليلاً قبل إرسال رسالة أخرى.");
    const message = clean(data.message, MAX_CHAT);
    if (!message) return;
    ws.lastWorldChatAt = now;
    worldChat.push({ id:id(), playerId:ws.worldPlayerId, name:ws.worldName || "لاعب", message, at:now });
    if (worldChat.length > WORLD_CHAT_LIMIT) worldChat.splice(0, worldChat.length - WORLD_CHAT_LIMIT);
    broadcastWorld();
    return;
  }
  if (type === "quick_match") {
    if (!pid) return sendError(ws, "معرّف اللاعب غير صالح.");
    const name = clean(data.name, 20) || "لاعب";
    ws.worldPlayerId = pid; ws.worldName = name;
    let publicRoom = [...rooms.values()].find(candidate =>
      !candidate.settings.private && candidate.phase === "lobby" &&
      candidate.players.length < candidate.settings.maxPlayers &&
      !candidate.players.some(existing => existing.id === pid)
    );
    if (!publicRoom) publicRoom = makeRoom(pid, name, { maxPlayers: 10, private: false });
    if (!player(publicRoom, pid)) {
      const used = publicRoom.players.map(existing => existing.seat);
      const seat = Array.from({length:publicRoom.settings.maxPlayers},(_,i)=>i+1).find(n=>!used.includes(n));
      publicRoom.players.push({ id:pid, name, seat, alive:true, connected:true, ready:true, micOn:false, cameraOn:false, role:null });
    } else {
      const existing = player(publicRoom, pid); existing.connected = true; existing.name = name;
    }
    ws.roomId = publicRoom.id; ws.playerId = pid;
    broadcast(publicRoom);
    return;
  }
  const room = roomFor(data.roomId || ws.roomId);
  if (!room) return sendError(ws, "الغرفة غير موجودة. تحقق من الرمز.");
  if (type === "join_room") {
    if (!pid) return sendError(ws, "معرّف اللاعب غير صالح.");
    const existing = player(room, pid);
    if (existing) { existing.connected = true; existing.name = clean(data.name, 20) || existing.name; }
    else {
      if (room.phase !== "lobby") return sendError(ws, "اللعبة بدأت بالفعل.");
      if (room.players.length >= room.settings.maxPlayers) return sendError(ws, "الغرفة ممتلئة.");
      const used = room.players.map(p => p.seat);
      const seat = Array.from({length:room.settings.maxPlayers},(_,i)=>i+1).find(n=>!used.includes(n));
      room.players.push({ id: pid, name: clean(data.name, 20) || "لاعب", seat, alive: true, connected: true, ready: true, micOn: false, cameraOn: false, role: null });
    }
    ws.roomId = room.id; ws.playerId = pid; broadcast(room); broadcastWorld(); return;
  }
  if (ws.roomId !== room.id || !player(room, ws.playerId)) return sendError(ws, "انضم للغرفة أولاً.");
  const p = player(room, ws.playerId);
  if (type === "leave_room") {
    room.players = room.players.filter(x => x.id !== p.id);
    delete room.actions[p.id]; delete room.votes[p.id];
    if (room.hostId === p.id && room.players.length) room.hostId = room.players[0].id;
    if (!room.players.length) { clearPhaseTimer(room); rooms.delete(room.id); }
    else { if (room.phase !== "lobby" && room.phase !== "ended" && checkWinner(room)) {} broadcast(room); }
    ws.roomId = null; ws.playerId = null; broadcastWorld(); return;
  }
  if (type === "toggle_mic") { p.micOn = Boolean(data.micOn); broadcast(room); return; }
  if (type === "toggle_camera") { p.cameraOn = Boolean(data.cameraOn); broadcast(room); return; }
  if (type === "chat") {
    if (!p.alive && room.phase !== "lobby" && room.phase !== "ended") return sendError(ws, "المقصيون لا يمكنهم المشاركة في نقاش الأحياء.");
    const message = clean(data.message, MAX_CHAT);
    if (!message) return;
    room.chat.push({ id:id(), playerId:p.id, name:p.name, message, at:Date.now() });
    room.chat = room.chat.slice(-80); broadcast(room); return;
  }
  if (type === "start_game") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع بدء اللعبة.");
    if (room.phase !== "lobby" && room.phase !== "ended") return sendError(ws, "اللعبة جارية بالفعل.");
    try { startGame(room); } catch (e) { return sendError(ws, e.message); }
    broadcast(room); return;
  }
  if (type === "night_action" || type === "vote") {
    action(room, ws, { action: type === "vote" ? "vote" : data.action, targetId: data.targetId }); return;
  }
  if (type === "host_next") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع إنهاء المرحلة.");
    if (room.phase === "night") resolveNight(room);
    else if (room.phase === "day") resolveVote(room);
    else return sendError(ws, "لا توجد مرحلة قابلة للإنهاء.");
    broadcast(room); return;
  }
  if (type === "restart") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع إعادة الجولة.");
    clearPhaseTimer(room);
    room.players.forEach(x => { x.role = null; x.alive = true; });
    room.phase = "lobby"; room.round = 0; room.winner = null; resetRound(room);
    note(room, "تمت إعادة الغرفة إلى الردهة."); broadcast(room); return;
  }
  if (type === "rtc_signal") {
    const target = clean(data.targetId, 40);
    if (!player(room, target) || !data.signal) return;
    sendToPlayer(target, { type: "rtc_signal", from: p.id, signal: data.signal }); return;
  }
}
wss.on("connection", ws => {
  ws.on("message", raw => {
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return sendError(ws, "رسالة غير صالحة."); }
    try { handle(ws, data); } catch (e) { sendError(ws, "حدث خطأ غير متوقع."); }
  });
  ws.on("close", () => {
    const room = roomFor(ws.roomId);
    if (room && ws.playerId) {
      const p = player(room, ws.playerId);
      if (p) { p.connected = false; p.micOn = false; p.cameraOn = false; }
      if (room.hostId === ws.playerId) { const nextHost = room.players.find(x => x.connected); if (nextHost) room.hostId = nextHost.id; }
      if (room.phase !== "lobby" && room.phase !== "ended" && checkWinner(room)) {}
      broadcast(room);
    }
    broadcastWorld();
  });
});
setInterval(() => {
  const now = Date.now();
  for (const [key, room] of rooms) if (now - room.updatedAt > ROOM_TTL) rooms.delete(key);
}, 15 * 60 * 1000).unref();

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Mafia Aqua server listening on " + PORT));
