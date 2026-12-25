const maskChat = require("./moderation");
const http = require("http");
const crypto = require("crypto");
const express = require("express");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const db = require("./database");
const accounts = require("./accounts");
const app = express();
app.disable("x-powered-by");
if (process.env.RENDER) app.set("trust proxy", 1);
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const rooms = new Map();
const worldChat = [];
const WORLD_CHAT_LIMIT = 100;
const { ROOM_TTL } = db;
const writes = new Map();
const retired = new WeakSet();
const moderationCache = new Map();

accounts.installApi(app, {
  lastRoom(id) {
    let latest = null;
    for (const room of rooms.values()) {
      if (player(room, id) && (!latest || room.updatedAt > latest.updatedAt)) latest = room;
    }
    return latest?.id || null;
  },
  revoke(hash) {
    for (const ws of wss.clients) if (ws.sessionHash === hash) ws.close(4001, "Session ended");
  },
  notify: notifyPlayer,
  moderate: moderatePlayer
});
app.get("/health", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (db.pool) await db.pool.query("SELECT 1");
    res.json({ ok: true, service: "mafia-aqua", rooms: rooms.size, database: db.pool ? "connected" : "disabled" });
  } catch { res.status(503).json({ ok: false, database: "unavailable" }); }
});
app.use(express.static(path.join(__dirname, "public")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
const MAX_CHAT = 180;

function id() { return crypto.randomBytes(8).toString("hex"); }
function code() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function clean(value, max = 24) { return String(value || "").replace(/[<>]/g, "").trim().slice(0, max); }
function roomFor(codeValue) {
  const key = clean(codeValue, 12).toUpperCase();
  return rooms.get(key);
}
function makeRoom(hostId, settings = {}) {
  let roomCode;
  do { roomCode = code(); } while (rooms.has(roomCode) || writes.has(roomCode));
  const maxPlayers = ([6,8,10,12].includes(Number(settings.maxPlayers)) ? Number(settings.maxPlayers) : 6);
  const room = {
    id: roomCode, hostId, createdAt: Date.now(), updatedAt: Date.now(),
    settings: { maxPlayers, daySeconds: 35, discussionSeconds: Math.max(1, Math.min(180, Number(process.env.MAFIA_DISCUSSION_SECONDS)||45)), nightSeconds: 35, private: settings.private !== false },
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
  if (ws.readyState === WebSocket.OPEN && ws.expires > Date.now()) ws.send(JSON.stringify(payload));
}
function publicRoom(room, viewerId) {
  const me = player(room, viewerId);
  const mafiaIds = me && me.alive && me.role === "mafia"
    ? room.players.filter(p => p.role === "mafia").map(p => p.id) : [];
  return {
    id: room.id, settings: room.settings, phase: room.phase, round: room.round,
    winner: room.winner, hostId: room.hostId, phaseEndsAt: room.phaseEndsAt, referee: { name: "الحكم الإلكتروني", automatic: true, notice: room.refereeNotice || "", living: alive(room).length },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, connected: p.connected,
      role: p.id === viewerId && room.phase !== "lobby" ? p.role : undefined,
      revealedRole: room.phase === "ended" ? p.role : undefined,
      isMafia: mafiaIds.includes(p.id), isHost: p.id === room.hostId,
      ready: p.ready, micOn: p.micOn, cameraOn: p.cameraOn
    })),
    chat: room.chat.slice(-40), log: room.log.slice(-25),
    myRole: me && room.phase !== "lobby" ? me.role : null,
    mafiaTeammates: mafiaIds,
    myAction: room.actions[viewerId] || null, myVoteTarget: room.votes[viewerId] || null,
    myVoteCast: Object.prototype.hasOwnProperty.call(room.votes,viewerId),
    investigations: me?.role === "detective" ? (room.investigations?.[viewerId] || []) : [],
    voteCount: Object.keys(room.votes).length
  };
}
function publish(room) {
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN && ws.roomId === room.id) {
      send(ws, { type: "room_state", room: publicRoom(room, ws.playerId) });
    }
  }
  broadcastWorld();
}
function notifyPlayer(id, payload) {
  for (const ws of wss.clients) if (ws.identity.id === id) send(ws, payload);
}
function restoreRoom(state) {
  const remaining = state.remainingMs ?? (state.phaseEndsAt ? Math.max(0, state.phaseEndsAt - Date.now()) : null);
  const room = { ...state, phaseTimer: null, phaseEndsAt: null, remainingMs: remaining };
  for (const p of room.players) Object.assign(p, { connected: false, micOn: false, cameraOn: false });
  rooms.set(room.id, room);
}
function save(room, remove = false) {
  if (!db.pool) {
    if (room.winner && room.gameId && room.scoredGame !== room.gameId) {
      room.scoredGame = room.gameId;
      for (const p of room.roster) {
        accounts.scoreGuest(p.id, p.side === room.winner);
        notifyPlayer(p.id, { type: "profile_changed" });
      }
    }
    if (!remove) publish(room);
    return;
  }
  const revision = room.revision = (room.revision || 0) + 1;
  const { phaseTimer, ...stored } = room;
  const snapshot = structuredClone(stored);
  snapshot.writeId = crypto.randomUUID();
  const pending = (writes.get(room.id) || Promise.resolve()).then(async () => {
    if (retired.has(room)) return;
    let delay = 150;
    for (;;) {
      try {
        const scored = await db.saveRoom(snapshot, revision, remove);
        for (const id of scored) notifyPlayer(id, { type: "profile_changed" });
        if (!remove && rooms.get(room.id) === room && room.revision === revision) publish(room);
        return;
      } catch (err) {
        if (err.code === "ROOM_CONFLICT") {
          // Another Render instance committed a newer snapshot during a rolling restart.
          retired.add(room);
          if (rooms.get(room.id) === room) rooms.delete(room.id);
          clearPhaseTimer(room);
          const { rows } = await db.pool.query("SELECT state,revision FROM aqua_rooms WHERE id=$1", [room.id]);
          if (rows.length) restoreRoom({ ...rows[0].state, revision: Number(rows[0].revision) });
          for (const ws of wss.clients) if (ws.roomId === room.id) { ws.roomId = null; ws.close(1012, "Room reloaded"); }
          return;
        }
        if (delay === 150) console.error("Room save", err.code || err.name);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 5000);
      }
    }
  }).catch(err => console.error("Room sync", err.code || err.name));
  writes.set(room.id, pending);
  pending.then(() => { if (writes.get(room.id) === pending) writes.delete(room.id); });
}
function broadcast(room, durable = true) {
  if (durable) { room.updatedAt = Date.now(); save(room); }
  else if (!writes.has(room.id)) publish(room);
}
function dropRoom(room) {
  clearPhaseTimer(room);
  rooms.delete(room.id);
  save(room, true);
}
function note(room, text) {
  room.log.push({ text, at: Date.now() });
  room.log = room.log.slice(-60);
}
function sendError(ws, message) { send(ws, { type: "error", message }); }
function moderatePlayer(id, flags) {
  moderationCache.set(id, flags);
  const blocked = flags.play_banned || flags.suspended;
  for (const ws of wss.clients) {
    if (ws.identity?.id !== id) continue;
    Object.assign(ws.identity, flags);
    if (blocked) {
      ws.roomId = null; ws.playerId = null;
      send(ws, { type: "play_moderation", blocked: true, suspended: flags.suspended });
    } else send(ws, { type: "play_moderation", blocked: false, suspended: false });
    if (flags.suspended) ws.close(4001, "Account suspended");
  }
  if (!blocked) return;
  for (const room of rooms.values()) {
    if (!player(room, id)) continue;
    room.players = room.players.filter(p => p.id !== id);
    delete room.actions[id]; delete room.votes[id];
    for (const [actor, action] of Object.entries(room.actions)) if (action.targetId === id) delete room.actions[actor];
    for (const [actor, target] of Object.entries(room.votes)) if (target === id) delete room.votes[actor];
    if (!room.players.length) dropRoom(room);
    else {
      if (room.hostId === id) room.hostId = (room.players.find(p => p.connected) || room.players[0]).id;
      if (["night","discussion","day"].includes(room.phase)) checkWinner(room);
      broadcast(room);
    }
  }
  broadcastWorld();
}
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
function schedulePhase(room, remainingMs) {
  clearPhaseTimer(room);
  const duration = room.phase === "night" ? room.settings.nightSeconds : room.phase === "discussion" ? (room.settings.discussionSeconds || 45) : room.settings.daySeconds;
  const delay = remainingMs ?? duration * 1000;
  room.remainingMs = null;
  room.phaseEndsAt = Date.now() + delay;
  room.phaseTimer = setTimeout(() => {
    if (room.phase === "night") resolveNight(room);
    else if (room.phase === "discussion") beginVote(room);
    else if (room.phase === "day") resolveVote(room);
    broadcast(room);
  }, delay);
  if (room.phaseTimer.unref) room.phaseTimer.unref();
}
function finish(room, winner) {
  clearPhaseTimer(room);
  room.phase = "ended"; room.winner = winner;
  room.players.forEach(p=>p.micOn=false);
  room.refereeNotice = winner === "town" ? "فاز أهل المدينة: لم يبقَ أي لاعب من المافيا." : "فازت المافيا: أصبح عددهم مساوياً لعدد أهل المدينة أو أكثر.";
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
  participants.forEach((p, i) => { p.role = roles[i]; p.alive = true; p.ready = false; p.micOn=false; });
  room.investigations = {}; room.refereeNotice = "تم توزيع الأدوار سراً. اختَر مهمتك الليلية قبل انتهاء الوقت.";
  room.players = participants;
  room.gameId = crypto.randomUUID();
  room.roster = participants.map(p => ({ id: p.id, side: p.role === "mafia" ? "mafia" : "town" }));
  room.round = 1; room.winner = null; room.phase = "night"; resetRound(room);
  note(room, "الحكم الإلكتروني: تم توزيع الأدوار سراً. لا يمكن للمضيف تجاوز المراحل.");
  note(room, "بدأت اللعبة. حلّ الليل على المدينة..."); schedulePhase(room);
}
function resolveNight(room) {
  clearPhaseTimer(room);
  const actions = Object.entries(room.actions).filter(([pid,a])=>player(room,pid)?.alive && player(room,a.targetId)?.alive);
  const counts = {};
  for(const [pid,a] of actions) if(player(room,pid).role==="mafia" && a.type==="kill" && player(room,a.targetId).role!=="mafia") counts[a.targetId]=(counts[a.targetId]||0)+1;
  const ranked=Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  const mafiaTarget=ranked.length && (!ranked[1]||ranked[0][1]!==ranked[1][1]) ? ranked[0][0] : null;
  const doctorTarget=actions.find(([pid,a])=>player(room,pid).role==="doctor"&&a.type==="protect")?.[1].targetId;
  const investigation=actions.find(([pid,a])=>player(room,pid).role==="detective"&&a.type==="inspect");
  let result="مرّ الليل دون إقصاء أي لاعب.";
  if(mafiaTarget && mafiaTarget!==doctorTarget){
    const victim=player(room,mafiaTarget);victim.alive=false;victim.micOn=false;
    result="مع شروق الشمس، خرج "+victim.name+" من اللعبة.";
  }else if(mafiaTarget) result="مرّ الليل دون إقصاء؛ نجح الطبيب في إنقاذ الضحية.";
  else if(ranked.length>1) result="لم تتفق المافيا على هدف؛ لم يخرج أحد.";
  note(room,result);
  if(investigation){
    const [pid,a]=investigation,target=player(room,a.targetId);
    room.investigations ||= {};
    const entry={round:room.round,name:target.name,isMafia:target.role==="mafia"};
    room.investigations[pid]=[...(room.investigations[pid]||[]),entry].slice(-12);
    sendToPlayer(room.id,pid,{type:"private_result",text:target.name+": "+(entry.isMafia?"من المافيا":"ليس من المافيا")});
  }
  room.actions={};room.votes={};
  if(checkWinner(room))return;
  room.phase="discussion";room.refereeNotice=result;
  note(room,"الحكم: بدأ النقاش. ناقشوا الأدلة قبل فتح التصويت.");schedulePhase(room);
}
function beginVote(room) {
  room.phase="day";room.votes={};
  room.refereeNotice="انتهى النقاش. لكل لاعب حي صوت واحد، ويمكن الامتناع عن التصويت.";
  room.players.forEach(p=>p.micOn=false);
  note(room,"الحكم: بدأ التصويت.");schedulePhase(room);
}
function sendToPlayer(roomId, playerId, payload) {
  for (const ws of wss.clients) if (ws.roomId === roomId && ws.playerId === playerId && ws.readyState === WebSocket.OPEN) send(ws, payload);
}
function resolveVote(room) {
  const counts = {};
  for(const [voter,target] of Object.entries(room.votes)) if(player(room,voter)?.alive && target && player(room,target)?.alive && voter!==target) counts[target]=(counts[target]||0)+1;
  const ranked = Object.entries(counts).sort((a,b) => b[1] - a[1]);
  if (!ranked.length || (ranked[1] && ranked[0][1] === ranked[1][1])) {
    room.refereeNotice = ranked.length ? "انتهى التصويت بالتعادل. لم يُطرد أحد." : "لم يُسجّل أي صوت لإقصاء لاعب. لم يُطرد أحد.";
    note(room, room.refereeNotice);
  } else {
    const target = player(room, ranked[0][0]);
    if (target && target.alive) {
      target.alive = false;
      target.micOn=false;
      room.refereeNotice="تم إخراج " + target.name + " من المدينة ("+ranked[0][1]+" صوت).";
      note(room, room.refereeNotice);
    }
  }
  if (checkWinner(room)) return;
  room.phase = "night"; room.round += 1; resetRound(room);
  room.players.forEach(p=>p.micOn=false);
  note(room, "عاد الليل. على أصحاب الأدوار السرية تنفيذ مهامهم."); schedulePhase(room);
}
function action(room, ws, data) {
  const p = player(room, ws.playerId);
  if (!p) return sendError(ws, "اجلس في مقعد أولاً.");
  const target = player(room, clean(data.targetId, 40));
  if (!p.alive) return sendError(ws, "اللاعب المقصي لا يمكنه تنفيذ هذا الإجراء.");
  if ((data.round !== undefined && data.round !== room.round) || (data.phase !== undefined && data.phase !== room.phase)) return sendError(ws,"انتهت هذه المرحلة بالفعل.");
  if (room.phase === "night") {
    if (room.actions[p.id]) return sendError(ws, "لقد أرسلت اختيارك لهذه الليلة بالفعل.");
    const expected = { mafia: "kill", doctor: "protect", detective: "inspect" }[p.role];
    if (!expected || data.action !== expected) return sendError(ws, "هذا الإجراء غير متاح لدورك.");
    if (!target || !target.alive || target.id === p.id && p.role !== "doctor") return sendError(ws, "اختر لاعباً حياً صالحاً.");
    if (p.role === "mafia" && target.role === "mafia") return sendError(ws, "لا يمكنك استهداف زميلك في المافيا.");
    room.actions[p.id] = { type: expected, targetId: target.id };
    // Night selections stay private. No public action log.
    const required = room.players.filter(x => x.alive && ["mafia","doctor","detective"].includes(x.role));
    if (required.every(x => room.actions[x.id])) resolveNight(room);
  } else if (room.phase === "day" && data.action === "vote") {
    if (Object.prototype.hasOwnProperty.call(room.votes, p.id)) return sendError(ws, "لقد صوّت بالفعل في هذه الجولة.");
    if (!data.abstain && (!target || !target.alive || target.id === p.id)) return sendError(ws, "اختر لاعباً حياً آخر أو امتنع عن التصويت.");
    room.votes[p.id] = data.abstain ? null : target.id;
    if (alive(room).every(x => Object.prototype.hasOwnProperty.call(room.votes,x.id))) resolveVote(room);
  } else return sendError(ws, "لا يمكن تنفيذ هذا الإجراء في هذه المرحلة.");
  broadcast(room);
}
function handle(ws, data) {
  const type = data.type;
  const { id: pid, name } = ws.identity;
  const flags = moderationCache.get(pid) || ws.identity;
  if (flags.suspended) return ws.close(4001, "Account suspended");
  if (flags.play_banned && (["create_room","join_room","quick_match"].includes(type) || ws.roomId)) {
    send(ws, { type: "play_moderation", blocked: true, suspended: false });
    return sendError(ws, "تم حظرك من اللعب بواسطة الإدارة.");
  }
  if (ws.roomId && (type === "create_room" || type === "quick_match" || (type === "join_room" && ws.roomId !== clean(data.roomId, 12).toUpperCase())))
    return sendError(ws, "غادر غرفتك الحالية أولاً.");
  if (type === "ping") { send(ws, { type: "pong", clientSentAt: Number(data.clientSentAt) || 0, serverTime: Date.now() }); return; }
  if (type === "create_room") {
    const room = makeRoom(pid, data.settings || {});
    ws.roomId = room.id; ws.playerId = pid; ws.worldPlayerId = pid; ws.worldName = name;
    room.players.push({ id: pid, name: name, seat: 1, alive: true, connected: true, ready: true, micOn: false, cameraOn: false, role: null });
    broadcast(room); return;
  }
  if (type === "world_join") {
    ws.worldPlayerId = pid;
    ws.worldName = name;
    send(ws, { type: "world_state", world: worldSnapshot() });
    broadcastWorld();
    return;
  }
  if (type === "world_list") {
    if (!ws.worldPlayerId) { ws.worldPlayerId = pid; ws.worldName = name; }
    send(ws, { type: "world_state", world: worldSnapshot() });
    return;
  }
  if (type === "world_chat") {
    if (!ws.worldPlayerId) return sendError(ws, "ادخل العالم أولاً.");
    const now = Date.now();
    if (now - (ws.lastWorldChatAt || 0) < 900) return sendError(ws, "تمهّل قليلاً قبل إرسال رسالة أخرى.");
    const message = maskChat(clean(data.message, MAX_CHAT));
    if (!message) return;
    ws.lastWorldChatAt = now;
    worldChat.push({ id:id(), playerId:ws.worldPlayerId, name:ws.worldName || "لاعب", message, at:now });
    if (worldChat.length > WORLD_CHAT_LIMIT) worldChat.splice(0, worldChat.length - WORLD_CHAT_LIMIT);
    broadcastWorld();
    return;
  }
  if (type === "quick_match") {
    ws.worldPlayerId = pid; ws.worldName = name;
    let publicRoom = [...rooms.values()].find(candidate =>
      !candidate.settings.private && candidate.phase === "lobby" &&
      candidate.players.length < candidate.settings.maxPlayers &&
      !candidate.players.some(existing => existing.id === pid)
    );
    if (!publicRoom) publicRoom = makeRoom(pid, { maxPlayers: 10, private: false });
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
  const room = roomFor(type === "join_room" ? data.roomId : ws.roomId);
  if (!room) return sendError(ws, "الغرفة غير موجودة. تحقق من الرمز.");
  if (type === "join_room") {
    const existing = player(room, pid);
    const wasOffline = !room.players.some(p => p.connected);
    if (existing) { existing.connected = true; existing.name = name; }
    else {
      if (room.phase !== "lobby") return sendError(ws, "اللعبة بدأت بالفعل.");
      if (room.players.length >= room.settings.maxPlayers) return sendError(ws, "الغرفة ممتلئة.");
      const used = room.players.map(p => p.seat);
      const seat = Array.from({length:room.settings.maxPlayers},(_,i)=>i+1).find(n=>!used.includes(n));
      room.players.push({ id: pid, name: name, seat, alive: true, connected: true, ready: true, micOn: false, cameraOn: false, role: null });
    }
    if (wasOffline) room.hostId = pid;
    if (!room.phaseTimer && ["night","discussion","day"].includes(room.phase)) schedulePhase(room, room.remainingMs);
    ws.roomId = room.id; ws.playerId = pid; broadcast(room); return;
  }
  if (ws.roomId !== room.id || !player(room, ws.playerId)) return sendError(ws, "انضم للغرفة أولاً.");
  const p = player(room, ws.playerId);
  if (type === "leave_room") {
    room.players = room.players.filter(x => x.id !== p.id);
    delete room.actions[p.id]; delete room.votes[p.id];
    if (room.hostId === p.id && room.players.length) room.hostId = room.players[0].id;
    if (!room.players.length) dropRoom(room);
    else {
      if (["night", "discussion", "day"].includes(room.phase)) checkWinner(room);
      broadcast(room);
    }
    ws.roomId = null; ws.playerId = null; broadcastWorld(); return;
  }
  if (type === "toggle_mic") { if (data.micOn && (room.phase === "ended" || (["night","discussion","day"].includes(room.phase) && (!p.alive || room.phase !== "discussion")))) return sendError(ws, "الحكم: الميكروفون مغلق في هذه المرحلة."); p.micOn = Boolean(data.micOn); broadcast(room, false); return; }
  if (type === "toggle_camera") { p.cameraOn = Boolean(data.cameraOn); broadcast(room, false); return; }
  if (type === "chat") {
    if (!p.alive && room.phase !== "lobby" && room.phase !== "ended") return sendError(ws, "المقصيون لا يمكنهم المشاركة في نقاش الأحياء.");
    if (["night","day"].includes(room.phase)) return sendError(ws,"الحكم: الدردشة متاحة أثناء النقاش فقط.");
    const message = maskChat(clean(data.message, MAX_CHAT));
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
    action(room, ws, { action: type === "vote" ? "vote" : data.action, targetId: data.targetId, abstain:data.abstain===true, round:data.round, phase:data.phase }); return;
  }
  if (type === "host_next") {
    return sendError(ws, "الحكم الإلكتروني وحده ينهي المرحلة عند انتهاء الوقت أو اكتمال الاختيارات.");
  }
  if (type === "restart") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع إعادة الجولة.");
    if (["night","discussion","day"].includes(room.phase)) return sendError(ws, "الحكم: لا يمكن إعادة جولة جارية.");
    clearPhaseTimer(room);
    room.players.forEach(x => { x.role = null; x.alive = true; });
    room.gameId = null; room.roster = []; room.remainingMs = null;
    room.phase = "lobby"; room.round = 0; room.winner = null; room.refereeNotice=""; room.investigations={}; resetRound(room);
    note(room, "تمت إعادة الغرفة إلى الردهة."); broadcast(room); return;
  }
  if (type === "rtc_signal") {
    const target = clean(data.targetId, 40);
    if (!player(room, target) || !data.signal) return;
    sendToPlayer(room.id, target, { type: "rtc_signal", from: p.id, signal: data.signal }); return;
  }
}
server.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => {});
  const reject = status => { if (!socket.destroyed) socket.end("HTTP/1.1 " + status + "\r\nConnection: close\r\n\r\n"); };
  if (!accounts.sameOrigin(req)) return reject("403 Forbidden");
  try {
    const session = await accounts.getSession(req);
    if (!session || moderationCache.get(session.profile.id)?.suspended) return reject("401 Unauthorized");
    if (socket.destroyed) return;
    wss.handleUpgrade(req, socket, head, ws => {
      ws.identity = { ...session.profile, ...moderationCache.get(session.profile.id) };
      ws.sessionHash = session.hash;
      ws.expires = session.expires;
      wss.emit("connection", ws);
    });
  } catch { reject("503 Service Unavailable"); }
});
wss.on("connection", ws => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", raw => {
    if (Date.now() >= ws.expires) return ws.close(4001, "Session expired");
    const now = Date.now();
    if (!ws.windowEnd || now >= ws.windowEnd) { ws.windowEnd = now + 10000; ws.received = 0; }
    if (++ws.received > 250) return ws.close(1008, "Message limit");
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return sendError(ws, "رسالة غير صالحة."); }
    try { handle(ws, data); } catch (e) { sendError(ws, "حدث خطأ غير متوقع."); }
  });
  ws.on("close", () => {
    const room = roomFor(ws.roomId);
    if (room && ws.playerId && ![...wss.clients].some(other => other !== ws && other.readyState === WebSocket.OPEN && other.roomId === room.id && other.playerId === ws.playerId)) {
      room.players = room.players.filter(p => p.id !== ws.playerId);
      delete room.actions[ws.playerId]; delete room.votes[ws.playerId];
      if (!room.players.length) dropRoom(room);
      else {
        if (room.hostId === ws.playerId) room.hostId = (room.players.find(p => p.connected) || room.players[0]).id;
        if (["night", "discussion", "day"].includes(room.phase)) checkWinner(room);
        broadcast(room);
      }
    }
    broadcastWorld();
  });
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000).unref();
setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) if (ws.expires <= now) ws.close(4001, "Session expired");
  for (const room of rooms.values()) {
    if (now - room.updatedAt <= ROOM_TTL) continue;
    if (room.players.some(p => p.connected)) broadcast(room);
    else dropRoom(room);
  }
  db.cleanup().catch(err => console.error("Database cleanup", err.code || err.name));
}, 60000).unref();

async function start() {
  await db.initialize();
  for (const state of await db.readRooms()) {
    restoreRoom(state);
    const room = rooms.get(state.id);
    if (room.phase === "lobby") dropRoom(room);
  }
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log("Mafia Aqua listening on " + server.address().port));
}
start().catch(err => { console.error("Database startup", err.code || err.name); process.exit(1); });
