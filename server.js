const maskChat = require("./moderation");
const http = require("http");
const crypto = require("crypto");
const express = require("express");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const db = require("./database");
const accounts = require("./accounts");
const security=require("./security");
const upgradeGuard=security.createUpgradeGuard();
const accountMessageAllowed=security.limiter();
const expensiveRoomAllowed=security.limiter();
const roomChatAllowed=security.limiter();
const maintenance=require("./maintenance");
const { cosmeticsFor, bagSelections } = require("./progression");
const app = express();
app.disable("x-powered-by");
if (process.env.RENDER) app.set("trust proxy", 1);
app.use(security.headers(path.join(__dirname,"public")));
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const rooms = new Map();
const voiceWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const watch=require("./watch").createWatch(rooms);
const {equipment}=require("./city");
const {expireTrials}=require("./extra-rewards");
const worldChat = [];
const WORLD_CHAT_LIMIT = 100;
const { ROOM_TTL } = db;
const writes = new Map();
const retired = new WeakSet();
const moderationCache = new Map();
const disconnectTimers = new WeakMap();
const DISCONNECT_GRACE_MS = 90000;
const matchStats=require("./match-stats");
const lobbyRules=require("./lobby-rules");
const modes=require("./game-modes");
const tournament=require("./tournament");
const tournamentRules=require("./tournament-rules");
const pendingAbandons=new Set();
const nextOfficialQueued=new WeakSet();
const roomPassword = require("./room-password");
const passwordAttempts = roomPassword.createLimiter();
const roomInvites=require("./room-invites").createInvites();
// Use direct WebRTC and free STUN only. No external relay or billing keys
// are consumed, even if obsolete TURN environment variables remain.
function iceServersFor(){
  return [{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}];
}
function cancelDisconnect(p){
  const timer=disconnectTimers.get(p);if(timer)clearTimeout(timer);
  disconnectTimers.delete(p);
}

const cityVoice=require("./city-voice").createCityVoice({
  ownerId:require("./account-lifecycle").OWNER,iceServers:iceServersFor,
  maintenance:()=>maintenance.get().enabled,
  canJoin:id=>![...wss.clients].some(s=>s.readyState===WebSocket.OPEN&&s.identity?.id===id&&s.roomId),
  blocked:async(id,others)=>others.length>0&&!!(await db.pool.query("SELECT 1 FROM aqua_blocks WHERE (owner_id=$1 AND target_id=ANY($2::text[])) OR (target_id=$1 AND owner_id=ANY($2::text[])) LIMIT 1",[id,others])).rowCount
});
voiceWss.on("connection",s=>cityVoice.attach(s));
setInterval(()=>cityVoice.heartbeat(),10000).unref();
let expiringTrials=false;
setInterval(async()=>{
 if(!db.pool||expiringTrials)return;expiringTrials=true;
 try{for(const id of await expireTrials(db.pool))notifyPlayer(id,{type:"profile_changed",cityEquipped:await equipment(db.pool,id)});}
 catch(e){monitor.record("trial_expiry");}
 finally{expiringTrials=false;}
},30000).unref();

// All observations are aggregate counters, with no player IDs or request content.
const monitor=require("./server-monitor").createMonitor({
  pool:db.pool,probe:checkDatabase,inspect(){
    const online=new Set();let sockets=0,lobbies=0,matches=0,training=0;
    for(const ws of wss.clients)if(ws.readyState===WebSocket.OPEN&&ws.expires>Date.now()&&ws.identity?.id){online.add(ws.identity.id);sockets++;}
    for(const room of rooms.values()){
      if(room.training){training++;continue;}
      if(room.phase==="lobby"){lobbies++;continue;}
      if(room.phase!=="ended"&&room.players.some(p=>!p.bot))matches++;
    }
    return {online:online.size,sockets,rooms:rooms.size,lobbies,matches,training,
      poolTotal:db.pool?.totalCount||0,poolIdle:db.pool?.idleCount||0,poolWaiting:db.pool?.waitingCount||0,poolMax:db.pool?.options?.max||0,
      uptimeSeconds:Math.floor(process.uptime())};
  }
});
db.pool?.on("error",()=>monitor.record("database_pool"));
app.use((_req,res,next)=>{res.once("finish",()=>{if(res.statusCode>=500)monitor.record("http_5xx");});next();});
accounts.installApi(app, {
  lastRoom(id) {
    let latest = null;
    for (const room of rooms.values()) {
      if (player(room, id) && (!latest || room.updatedAt > latest.updatedAt)) latest = room;
    }
    return latest?.id || null;
  },
  revoke(hash) {
    cityVoice.revoke(hash);
    for (const ws of wss.clients) if (ws.sessionHash === hash) ws.close(4001, "Session ended");
  },
  notify: notifyPlayer,
  moderate: moderatePlayer,watch,monitor,
  adsAllowed:id=>![...rooms.values()].some(r=>r.phase!=="ended"&&r.players.some(p=>p.id===id&&!p.bot)) && !watch.blocked(id)
});
let healthProbe=null,healthProbeAt=0;
function checkDatabase(){
  if(!db.pool)return Promise.resolve({database:"disabled",databaseMs:null});
  if(healthProbe&&Date.now()-healthProbeAt<3000)return healthProbe;
  healthProbeAt=Date.now();
  const started=Date.now();
  healthProbe=db.pool.query("SELECT 1").then(()=>({database:"connected",databaseMs:Date.now()-started}),()=>({database:"unavailable",databaseMs:null}));
  return healthProbe;
}
app.get("/health", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const probe=await checkDatabase(),ok=probe.database!=="unavailable";
  res.status(ok?200:503).json({ok,service:"mafia-aqua",mafiaMeetingSeconds:nightSeconds("meeting"),rooms:rooms.size,...probe,mediaRelayConfigured:false,mediaRelayReady:false,mediaRelayStatus:"disabled",uptimeSeconds:Math.floor(process.uptime())});
});
app.get("/status",(_req,res)=>{res.set("Cache-Control","no-store");res.sendFile(path.join(__dirname,"public","server-status.html"));});
app.get("/maintenance-status",(_req,res)=>{res.set("Cache-Control","no-store").json(maintenance.get());});
// Keep the entry point fresh while caching content-fingerprinted assets.
const publicDir = path.join(__dirname, "public");
const staticAssets = require("./static-assets").createStaticAssets(publicDir);
app.get(["/", "/index.html"], staticAssets.entry);
app.use(express.static(publicDir, { setHeaders: staticAssets.headers }));
app.get("*", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});
const MAX_CHAT = 180;

function id() { return crypto.randomBytes(8).toString("hex"); }
function code() { return crypto.randomBytes(3).toString("hex").toUpperCase(); }
function clean(value, max = 24) { return String(value || "").replace(/[<>]/g, "").trim().slice(0, max); }
function roomFor(codeValue) {
  const key = clean(codeValue, 12).toUpperCase();
  return rooms.get(key);
}
function validCapacity(value) {
  const count=Number(value);
  return Number.isInteger(count)&&count>=6&&count<=16?count:6;
}
function makeRoom(hostId, settings = {}, forcedCode=null) {
  let roomCode;
  if(forcedCode)roomCode=forcedCode;else do { roomCode = code(); } while (rooms.has(roomCode) || writes.has(roomCode));
  const maxPlayers = settings.mode==="champions"?Math.max(1,Math.min(8,Number(settings.maxPlayers)||6)):validCapacity(settings.maxPlayers);
  const mode=modes.mode(settings.mode),cfg=modes.MODES[mode];
  const room = {
    id: roomCode, hostId, createdAt: Date.now(), updatedAt: Date.now(),
    settings: { mode,maxPlayers, daySeconds: cfg.vote||35, discussionSeconds: Math.max(1, Math.min(180, Number(process.env.MAFIA_DISCUSSION_SECONDS)||cfg.discussion||60)), defenseSeconds:cfg.defense||30,nightSeconds: 35, private: settings.private !== false, language:lobbyRules.language(settings.language), matchBand:Number.isInteger(settings.matchBand)?settings.matchBand:null },
    phaseEndsAt: null, phaseTimer: null,
    phase: "lobby", round: 0, winner: null, players: [], actions: {},
    votes: {}, chat: [], spectatorChat:[], kickVotes:{}, kickedUntil:{}, log: [{ text: "أهلاً بك في مافيا أكوا. استعدوا للجولة!", at: Date.now() }]
  };
  rooms.set(roomCode, room);
  return room;
}
function player(room, playerId) { return room.players.find(p => p.id === playerId); }
function alive(room) { return room.players.filter(p => p.alive); }
const {isMafia,nightActors,citizenShotVictims,buildNightReport,buildBallotReport}=require("./night-rules");
const JOKER_ENABLED=false;
const nightStages=["intro","meeting","joker","silence","kill","protect","citizen_shot"];
const nightSeconds=stage=>stage==="meeting"?10:Math.max(1,Math.min(120,Number(process.env.MAFIA_NIGHT_STAGE_SECONDS)||({intro:10,joker:25,silence:25,kill:30,protect:25,citizen_shot:25}[stage]||25)));
function rolesFor(count,mode="classic") {
  if(mode==="champions")return [];
  if(mode==="official"){
    const half=Math.floor(count/2);
    return ["sniper","silencer",...Array(Math.max(0,half-2)).fill("mafia"),"doctor","citizen_sniper","elder",...Array(Math.max(0,half-3)).fill("citizen")];
  }
  const roles=["sniper","doctor","citizen_sniper","elder"];
  if(count>=7)roles.push("mafia");
  if(count>=10)roles.push("silencer");
  if(count>=13)roles.push("mafia");
  if(mode==="chaos"||count===12&&JOKER_ENABLED)roles.push("joker");
  while(roles.length<count)roles.push("citizen");
  return roles;
}
function nightVisible(room,p){return room.phase!=="night"||nightActors(room).some(a=>a.id===p?.id);}
function canEndTurn(room,p){
  return !!(p?.alive&&p.connected&&!p.bot&&["discussion","defense"].includes(room.phase)&&room.speakerId===p.id&&Number.isFinite(room.phaseEndsAt));
}
function endSpeakerTurn(room,p,request){
  if(!canEndTurn(room,p)||request.round!==room.round||request.phase!==room.phase||request.phaseEndsAt!==room.phaseEndsAt)return false;
  if(room.phase==="defense")advanceDefense(room);else advanceSpeaker(room);
  return true;
}
function canSpeak(room,p){
  if(!p?.connected)return false;
  if(!p.alive)return !["lobby","ended"].includes(room.phase);
  if(room.phase==="lobby")return true;
  if(room.phase==="night")return ["intro","meeting"].includes(room.nightStep)&&isMafia(p);
  return ["discussion","defense"].includes(room.phase)&&room.speakerId===p.id&&room.silencedId!==p.id;
}
function canCamera(room,p){return !!p?.alive&&!!p.connected&&(room.phase==="lobby"||["discussion","defense"].includes(room.phase)||room.phase==="night"&&["intro","meeting"].includes(room.nightStep)&&isMafia(p));}
function mediaAllowed(room,a,b){
  if(!a||!b||a.bot||b.bot||a.id===b.id||!a.connected||!b.connected)return false;
  if(room.phase==="lobby")return true;
  if(a.alive!==b.alive)return false;
  if(!a.alive&&!b.alive)return room.phase!=="ended";
  if(room.phase==="night")return ["intro","meeting"].includes(room.nightStep)&&a.alive&&b.alive&&isMafia(a)&&isMafia(b);
  if(!["discussion","defense"].includes(room.phase))return false;
  return true;
}
function eligibleVote(room,target){return !!target?.alive&&(!Array.isArray(room.voteCandidates)||room.voteCandidates.includes(target.id));}
function countVotes(room){
  const counts={};
  for(const [voter,target] of Object.entries(room.votes||{}))if(player(room,voter)?.alive&&target&&eligibleVote(room,player(room,target))&&voter!==target)counts[target]=(counts[target]||0)+(player(room,voter).role==="elder"&&room.elderRevealed===voter?3:1);
  return counts;
}
// Slow clients must not accumulate unbounded queued snapshots in server memory.
const MAX_SOCKET_BUFFER = 1024 * 1024;
function sendRaw(ws, data) {
  if (ws.readyState !== WebSocket.OPEN || ws.expires <= Date.now()) return;
  if (ws.bufferedAmount > MAX_SOCKET_BUFFER) { ws.terminate(); return; }
  ws.send(data);
}
function send(ws, payload) { sendRaw(ws, JSON.stringify(payload)); }
function publicRoom(room, viewerId) {
  const me = player(room, viewerId);
  const mafiaIds = me && me.alive && isMafia(me) ? room.players.filter(isMafia).map(p=>p.id) : [];
  const visible=nightVisible(room,me), mediaIds=room.players.filter(p=>mediaAllowed(room,me,p)).map(p=>p.id), votes=countVotes(room);
  return {
    id: room.id, settings: room.settings, training:!!room.training, trainingRole:room.training?room.trainingRole:null, phase: room.phase, round: room.round,
    winner: room.winner, gameId:room.gameId||null, chaos:room.settings?.mode==="chaos"&&room.chaosEvent?{key:room.chaosEvent,...modes.EVENTS[room.chaosEvent]}:null,
    official:room.official?{id:room.official.id,name:room.official.name,leg:room.official.leg,teamNames:room.official.teams.map(t=>t.name),myTeam:tournamentRules.teamIndex(room.official,viewerId),myTeamIds:room.official.teams[tournamentRules.teamIndex(room.official,viewerId)]?.members||[],...tournamentRules.standings(room.official.results||[])}:null,
    championLounge:!!room.champions, matchSummary:room.phase==="ended"?room.matchSummary:null, spectator:!!me&&!me.alive&&room.phase!=="ended", hostId: room.hostId, phaseEndsAt: room.phase==="night"&&!visible?null:room.phaseEndsAt,
    nightReport:room.phase==="recap"?room.nightReport:null,
    nightStep: room.phase==="night"?(visible?room.nightStep:"hidden"):null, nightVisible:visible, nightIntro: room.phase==="night"&&room.nightStep==="intro",
    jokerUsed:me?.role==="joker"?!!room.jokerUsed:undefined,
    shotUsed:me?.role==="citizen_sniper"?!!room.shotsUsed?.[me.id]:false, canDefer:room.phase==="night"&&visible&&(room.nightStep==="citizen_shot"||room.nightStep==="kill"), canReveal:me?.alive&&me.role==="elder"&&["discussion","day"].includes(room.phase)&&!room.elderRevealed&&!Object.prototype.hasOwnProperty.call(room.votes,viewerId), elderRevealed:room.elderRevealed===viewerId,
    myNightAction: room.phase==="night"&&visible&&["joker","silence","kill","protect","citizen_shot"].includes(room.nightStep)?room.nightStep:null,
    canSpeak:canSpeak(room,me), canEndTurn:canEndTurn(room,me), canCamera:canCamera(room,me), mediaIds, iceServers:iceServersFor(me?.id), speakerId:["discussion","defense"].includes(room.phase)?room.speakerId:null,
    ballotStage:room.ballotStage||1, voteCandidates:room.phase==="day"&&Array.isArray(room.voteCandidates)?room.voteCandidates.filter(id=>player(room,id)?.alive):null,
    defenseCandidates:room.phase==="defense"?(room.defenseCandidates||[]):[], canDefendText:room.phase==="defense"&&me?.alive&&room.speakerId===viewerId,
    voteCounts:room.phase==="day"?votes:room.phase==="defense"?room.defenseCounts||{}:{}, referee: { name: "الحكم الإلكتروني", automatic: true, notice: room.refereeNotice || "", living: alive(room).length },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, connected: p.connected, bot:!!p.bot, frameStyle:p.frameStyle||"classic", ringStyle:p.ringStyle||p.frameStyle||"classic", titleStyle:p.titleStyle||null, entryStyle:p.entryStyle||"classic", tournamentAward:p.tournamentAward&&Date.parse(p.tournamentAward.expiresAt)>Date.now()?p.tournamentAward:null, cityEquipped:p.cityEquipped||{},
      role: p.id === viewerId && room.phase !== "lobby" ? p.role : undefined,
      revealedRole: room.phase==="ended"||(!p.alive&&room.phase!=="lobby")||room.elderRevealed===p.id ? p.role : undefined,
      teammateRole: mafiaIds.includes(p.id)?p.role:undefined, silenced:["discussion","defense","day"].includes(room.phase)&&room.silencedId===p.id,
      isMafia: mafiaIds.includes(p.id), isHost: p.id === room.hostId,
      ready: p.ready, micOn: (p.id===viewerId||mediaIds.includes(p.id))&&p.micOn&&canSpeak(room,p), cameraOn: (p.id===viewerId||mediaIds.includes(p.id))&&p.cameraOn&&canCamera(room,p)
    })),
    chat: room.chat.slice(-40), spectatorChat:me&&!me.alive?(room.spectatorChat||[]).slice(-40):[], missedTurns:me?.missedTurns||0,
    lobby:room.phase==="lobby"?{...lobbyRules.kickStatus(room,viewerId),rolePreview:rolesFor(room.official?room.settings.maxPlayers:Math.max(6,room.players.length),room.settings.mode),capacityPreview:rolesFor(room.settings.maxPlayers,room.settings.mode)}:null, log: room.log.slice(-25),
    myRole: me && room.phase !== "lobby" ? me.role : null,
    mafiaTeammates: mafiaIds,
    myAction: room.actions[room.nightStep+":"+viewerId]||null, myVoteTarget: room.votes[viewerId] || null,
    myVoteCast: Object.prototype.hasOwnProperty.call(room.votes,viewerId),
    investigations: [],
    voteCount: Object.keys(room.votes).length
  };
}
function publish(room) {
  watch.record(room);
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN && ws.roomId === room.id && player(room, ws.playerId)) {
      send(ws, { type: "room_state", room: publicRoom(room, ws.playerId) });
    }
  }
  broadcastWorld();
}
function notifyPlayer(id, payload) {
  cityVoice.notify(id,payload);
  if(payload.type==="blocks_changed"&&payload.peer)roomInvites.revokePair(id,payload.peer);
  if(Number.isFinite(payload.xp)){
    // XP only increases. Protect against overlapping match and reward notifications.
    for(const ws of wss.clients)if(ws.identity?.id===id)payload.xp=Math.max(payload.xp,Number(ws.identity.xp)||0);
    const identity=[...wss.clients].find(ws=>ws.identity?.id===id)?.identity;
    const seated=[...rooms.values()].map(room=>player(room,id)).find(Boolean);
    payload.cosmetics=cosmeticsFor({...bagSelections({...identity||seated,xp:payload.xp}),xp:payload.xp});
  }
  for (const ws of wss.clients) if (ws.identity?.id === id) {
    if(Number.isFinite(payload.xp))ws.identity.xp=payload.xp;
    if(payload.ranked_until!==undefined)ws.identity.ranked_until=payload.ranked_until;
    if(payload.cityEquipped)ws.identity.cityEquipped=payload.cityEquipped;
    if(payload.tournamentAward!==undefined)ws.identity.tournamentAward=payload.tournamentAward;
    if(payload.bagSelection)Object.assign(ws.identity,payload.bagSelection);
    if(payload.cosmetics)Object.assign(ws.identity,{frame_style:payload.cosmetics.frameStyle,card_style:payload.cosmetics.cardStyle,entry_style:payload.cosmetics.entryStyle,ring_style:payload.cosmetics.ringStyle,title_style:payload.cosmetics.titleStyle});
    send(ws, payload);
  }
  if(payload.tournamentAward!==undefined)for(const room of rooms.values()){const p=player(room,id);if(p&&JSON.stringify(p.tournamentAward||null)!==JSON.stringify(payload.tournamentAward||null)){p.tournamentAward=payload.tournamentAward;broadcast(room);}}
  if(payload.cityEquipped)for(const room of rooms.values()){const p=player(room,id);if(p){p.cityEquipped=payload.cityEquipped;broadcast(room);}}
  if(payload.cosmetics)for(const room of rooms.values()){
    const p=player(room,id);if(!p)continue;
    if(payload.bagSelection)Object.assign(p,payload.bagSelection);
    if(Object.keys(payload.cosmetics).some(key=>p[key]!==payload.cosmetics[key])){
      Object.assign(p,payload.cosmetics);broadcast(room);
    }
  }
}
function restoreRoom(state) {
  const remaining = state.remainingMs ?? (state.phaseEndsAt ? Math.max(0, state.phaseEndsAt - Date.now()) : null);
  const room = { ...state, phaseTimer: null, phaseEndsAt: null, remainingMs: remaining };
  if(room.phase==="night"&&!room.nightStep){room.nightStep="meeting";room.actions={};room.remainingMs=null;}
  if(room.phase==="discussion"&&!room.speakers){room.speakers=alive(room).sort((a,b)=>a.seat-b.seat).map(p=>p.id);room.speakerId=room.speakers.shift();room.remainingMs=null;}
  for (const p of room.players) {if(p.role==="detective")p.role="citizen";if(p.role==="joker"&&!JOKER_ENABLED&&room.settings?.mode!=="chaos")p.role="citizen";Object.assign(p, { connected: !!p.bot, micOn: false, cameraOn: false });}
  room.shotsUsed ||= {}; if(room.nightStep==="inspect"||room.nightStep==="joker"&&!JOKER_ENABLED&&room.settings?.mode!=="chaos"){room.nightStep="meeting";room.actions={};room.remainingMs=null;}
  rooms.set(room.id, room);
}
function save(room, remove = false) {
  // Solo practice is ephemeral, and never writes simulated accounts or scores.
  if(room.training){if(!remove)publish(room);return;}
  if (!db.pool) { if (!remove) publish(room); return; }
  const revision = room.revision = (room.revision || 0) + 1;
  const { phaseTimer, botTimer, ...stored } = room;
  const snapshot = structuredClone(stored);
  snapshot.writeId = crypto.randomUUID();
  const pending = (writes.get(room.id) || Promise.resolve()).then(async () => {
    if (retired.has(room)) return;
    let delay = 150;
    for (;;) {
      try {
        const scored = await db.saveRoom(snapshot, revision, remove);
        if(scored.length){
          const {rows}=await db.pool.query(`SELECT p.id,p.xp,a.tournament_id,a.title,a.expires_at
            FROM aqua_players p LEFT JOIN LATERAL (SELECT tournament_id,title,expires_at FROM aqua_tournament_awards
            WHERE player_id=p.id AND expires_at>now() ORDER BY expires_at DESC LIMIT 1) a ON true
            WHERE p.id=ANY($1::text[])`,[scored]);
          for(const p of rows)notifyPlayer(p.id,{type:"profile_changed",xp:p.xp,tournamentAward:p.tournament_id?{tournamentId:p.tournament_id,title:p.title,expiresAt:p.expires_at}:null});
        }
        if (!remove && rooms.get(room.id) === room && room.revision === revision){
          publish(room);
          if(room.official&&room.phase==="ended"&&room.official.leg===1&&!nextOfficialQueued.has(room)){
            nextOfficialQueued.add(room);
            setTimeout(()=>{if(rooms.get(room.id)===room&&room.phase==="ended"&&room.official.leg===1){room.official.leg=2;resetLobby(room);broadcast(room);}},15000).unref();
          }
        }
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
        if (delay === 150) {monitor.record("room_save");console.error("Room save", err.code || err.name);}
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 5000);
      }
    }
  }).catch(err => {monitor.record("room_sync");console.error("Room sync", err.code || err.name);});
  writes.set(room.id, pending);
  pending.then(() => { if (writes.get(room.id) === pending) writes.delete(room.id); });
}
function broadcast(room, durable = true) {
  if (durable) { room.updatedAt = Date.now(); save(room); }
  else if (!writes.has(room.id)) publish(room);
}
function dropRoom(room) {
  clearPhaseTimer(room);
  room.players.forEach(cancelDisconnect);
  rooms.delete(room.id);
  save(room, true);
}
function note(room, text) {
  room.log.push({ text, at: Date.now() });
  room.log = room.log.slice(-60);
}
function sendError(ws, message, details = {}) { send(ws, { type: "error", message, ...details }); }
function moderatePlayer(id, flags) {
  cityVoice.moderate(id,flags);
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
    if(room.training){dropRoom(room);continue;}
    room.players = room.players.filter(p => p.id !== id);
    for(const key of Object.keys(room.actions))if(key===id||key.endsWith(":"+id))delete room.actions[key]; delete room.votes[id];
    for (const [actor, action] of Object.entries(room.actions)) if (action.targetId === id) delete room.actions[actor];
    for (const [actor, target] of Object.entries(room.votes)) if (target === id) delete room.votes[actor];
    if (!room.players.some(x=>!x.bot)){if(room.official&&["night","recap","discussion","defense","day"].includes(room.phase)){finish(room,"draw");broadcast(room);}else dropRoom(room);}
    else {
      transferHost(room);
      if (["night","discussion","defense","day"].includes(room.phase)) checkWinner(room);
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
    .map(room => ({ id: room.id, players: room.players.length, maxPlayers: room.settings.maxPlayers, language:room.settings.language||"ar", matchBand:room.settings.matchBand??null,mode:room.settings.mode||"classic" }));
  return { onlineCount: online.size, onlinePlayers: [...online.values()].slice(0, 40), messages: worldChat.slice(-50), publicRooms };
}
// Old app releases default to full snapshots. New ones request only the
// currently visible world data. Batch rapid joins/leaves and serialize once
// per subscription rather than once for every connected player.
const WORLD_SUBSCRIPTIONS = new Set(["full","summary","rooms","chat"]);
function worldSubscription(value){return WORLD_SUBSCRIPTIONS.has(value)?value:"full";}
function worldPayload(world, subscription){
  if(subscription==="summary")return {onlineCount:world.onlineCount};
  if(subscription==="rooms")return {onlineCount:world.onlineCount,publicRooms:world.publicRooms};
  if(subscription==="chat")return {onlineCount:world.onlineCount,messages:world.messages};
  return world;
}
function sendWorld(client,subscription=client.worldSubscription||"full"){
  const data=JSON.stringify({type:"world_state",world:worldPayload(worldSnapshot(),subscription)});
  sendRaw(client,data);
  if(subscription===(client.worldSubscription||"full"))client.lastWorldPayload=data;
}
let worldBroadcastTimer=null;
function broadcastWorld() {
  if(worldBroadcastTimer)return;
  worldBroadcastTimer=setTimeout(()=>{
    worldBroadcastTimer=null;
    const world=worldSnapshot(),serialized=new Map();
    for(const client of wss.clients){
      if(client.readyState!==WebSocket.OPEN||!client.worldPlayerId)continue;
      const subscription=client.worldSubscription||"full";
      if(!serialized.has(subscription))serialized.set(subscription,JSON.stringify({type:"world_state",world:worldPayload(world,subscription)}));
      const data=serialized.get(subscription);
      if(client.lastWorldPayload===data)continue;
      sendRaw(client,data);client.lastWorldPayload=data;
    }
  },250);
  worldBroadcastTimer.unref();
}
function resetRound(room) {
  room.actions = {};
  room.votes = {};
}
function clearPhaseTimer(room) { if (room.phaseTimer) clearTimeout(room.phaseTimer); if(room.botTimer)clearTimeout(room.botTimer);room.botTimer=null; room.phaseTimer = null; room.phaseEndsAt = null; }
function schedulePhase(room, remainingMs) {
  clearPhaseTimer(room);
  const duration = room.settings?.mode&&room.settings.mode!=="classic"?modes.seconds(room,nightSeconds(room.nightStep)):room.phase === "night" ? nightSeconds(room.nightStep) : room.phase === "discussion" ? (Math.max(1,Math.min(180,Number(process.env.MAFIA_DISCUSSION_SECONDS)||60))) : room.phase==="defense"?Math.max(1,Math.min(30,Number(process.env.MAFIA_DEFENSE_SECONDS)||30)):room.settings?.daySeconds||30;
  let delay = remainingMs ?? (room.phase==="recap" ? (Number(process.env.MAFIA_RECAP_SECONDS)>0?Math.max(1000,Number(process.env.MAFIA_RECAP_SECONDS)*1000):Math.max(1000,room.nightReport?.durationMs||12000)) : duration * 1000);
  if(room.players.some(p=>p.bot)){if(["discussion","defense"].includes(room.phase)&&player(room,room.speakerId)?.bot)delay=Math.min(delay,2800);}

  room.remainingMs = null;
  room.phaseEndsAt = Date.now() + delay;
  if(room.phase==="recap"&&Number.isInteger(room.nightRecapCursor)){
    room.nightRecapDurationMs ??= delay;
    room.nightReport.timelineDurationMs=room.nightRecapDurationMs;
    scheduleNightRecap(room);
    return;
  }
  room.phaseTimer = setTimeout(() => {
    noteMissedTurns(room);
    if (room.phase === "night") advanceNight(room);
    else if (room.phase === "recap") finishNightRecap(room);
    else if (room.phase === "discussion") advanceSpeaker(room);
    else if (room.phase === "defense") advanceDefense(room);
    else if (room.phase === "day") resolveVote(room);
    broadcast(room);
  }, delay);
  if (room.phaseTimer.unref) room.phaseTimer.unref();
  if(room.players.some(p=>p.bot))scheduleBots(room);
}
// Keep one authoritative deadline for the whole report. Each victim remains
// alive until their own seat reveal and announcement have both finished.
function scheduleNightRecap(room){
  const report=room.nightReport,deadline=room.phaseEndsAt,round=room.round;
  const duration=room.nightRecapDurationMs;
  const dueAt=index=>{
    const elapsed=report.steps.slice(0,index+1).reduce((sum,step)=>sum+step.durationMs,0);
    return deadline-Math.round((report.durationMs-elapsed)*duration/report.durationMs);
  };
  const tick=()=>{
    if(room.phase!=="recap"||room.phaseEndsAt!==deadline||room.round!==round)return;
    let changed=false;
    while(room.nightRecapCursor<report.steps.length&&Date.now()>=dueAt(room.nightRecapCursor)){
      applyNightRecapStep(room,report.steps[room.nightRecapCursor]);
      room.nightRecapCursor++;changed=true;
    }
    if(room.nightRecapCursor>=report.steps.length){finishNightRecap(room);broadcast(room);return;}
    room.phaseTimer=setTimeout(tick,Math.max(0,dueAt(room.nightRecapCursor)-Date.now()));
    room.phaseTimer.unref?.();
    if(changed)broadcast(room);
  };
  room.phaseTimer=setTimeout(tick,Math.max(0,dueAt(room.nightRecapCursor)-Date.now()));
  room.phaseTimer.unref?.();
}
function botPick(list){return list.length?list[crypto.randomInt(list.length)]:null;}
function scheduleBots(room) {
  const phase=room.phase,step=room.nightStep,round=room.round,speaker=room.speakerId;
  const timer=setTimeout(()=>{
    if(rooms.get(room.id)!==room||room.phase!==phase||room.nightStep!==step||room.round!==round||room.speakerId!==speaker)return;
    room.botTimer=null;
    if(phase==="night"&&["joker","silence","kill","protect","citizen_shot"].includes(step)){
      const actors=nightActors(room);
      for(const bot of actors.filter(p=>p.bot)){
        const key=step+":"+bot.id;
        if(room.actions[key])continue;
        let candidates=alive(room).filter(p=>(p.id!==bot.id||["protect","silence"].includes(step))&&(step!=="kill"||!isMafia(p)));
        // A first-night practice kill leaves the human a chance to use daytime controls.
        if(["kill","citizen_shot"].includes(step)&&round===1&&candidates.some(p=>p.bot))candidates=candidates.filter(p=>p.bot);
        const target=botPick(candidates);
        if(target){room.actions[key]={type:step,targetId:target.id};if(step==="joker"){room.jokerUsed=true;room.blockedId=target.id;}if(step==="citizen_shot"){room.shotsUsed ||= {};room.shotsUsed[bot.id]=true;}}
      }
      if(actors.every(p=>room.actions[step+":"+p.id]))advanceNight(room);
      broadcast(room);
    }else if(["discussion","defense"].includes(phase)){
      const p=player(room,speaker);
      if(!p?.bot)return;
      const suspect=botPick(alive(room).filter(x=>x.id!==p.id&&(!isMafia(p)||!isMafia(x))));
      const lines=phase==="defense"?["أنا لست متأكداً لماذا اخترتموني. أعيدوا النظر في الأدلة.","لا تستعجلوا بإقصائي، راجعوا النقاش والتصويت السابق.","أطلب منكم إعادة التفكير قبل الإقصاء."]:["أراقب التصويت قبل أن أقرر.","دعونا ننتبه لمن يغيّر رأيه.","أحتاج لسماع بقية اللاعبين.",suspect?"عندي شك بالمقعد "+suspect.seat+"، لكن لا يوجد دليل قاطع.":"أنتظر الأدلة."];
      room.chat.push({id:id(),playerId:p.id,name:p.name,message:botPick(lines),at:Date.now()});room.chat=room.chat.slice(-80);
      broadcast(room);
    }else if(phase==="day"){
      for(const bot of alive(room).filter(p=>p.bot)){
        if(Object.prototype.hasOwnProperty.call(room.votes,bot.id))continue;
        let candidates=alive(room).filter(p=>eligibleVote(room,p)&&p.id!==bot.id&&(!isMafia(bot)||!isMafia(p)));
        if(bot.role==="elder"&&!room.elderRevealed)room.elderRevealed=bot.id;
        room.votes[bot.id]=botPick(candidates)?.id||null;
      }
      if(alive(room).every(p=>Object.prototype.hasOwnProperty.call(room.votes,p.id)))resolveVote(room);
      broadcast(room);
    }
  },Math.min(850,Math.max(50,(room.phaseEndsAt-Date.now())/2)));
  room.botTimer=timer;timer.unref?.();
}
function makeTraining(pid,name,settings,requestedRole){
  const role=typeof requestedRole==="string"?requestedRole:"random";
  if(!["random","mafia","silencer","sniper","doctor","citizen_sniper","elder","citizen",...(JOKER_ENABLED?["joker"]:[])].includes(role))throw Error("اختر دوراً صالحاً للتدريب.");
  const min={mafia:7,silencer:10,sniper:6,joker:12}[role]||6;
  const count=Math.max(min,validCapacity(settings?.maxPlayers));
  const room=makeRoom(pid,{maxPlayers:count,private:true});
  room.training=true;room.trainingRole=role;
  room.players.push({id:pid,name,seat:1,alive:true,connected:true,ready:true,micOn:false,cameraOn:false,role:null});
  fillSeats(room);
  note(room,"تدريب خاص: اللاعبون الآخرون آليون، ولا تُحتسب نتائج المباراة.");
  return room;
}
function finish(room, winner) {
  clearPhaseTimer(room);
  room.phase = "ended"; room.winner = winner;
  if(room.official){room.official.results||=[];if(!room.official.results.some(x=>x.leg===room.official.leg))room.official.results.push(tournamentRules.legResult(room));}
  if(room.matchStats)room.matchSummary=matchStats.finish(room);
  room.players.forEach(p=>p.micOn=false);
  room.refereeNotice = winner==="draw"?"تعادل الفريقان.":room.official?"انتهت جولة البطولة.":winner === "town" ? "فاز أهل المدينة: لم يبقَ أي لاعب من المافيا." : "فازت المافيا: أصبح عددهم مساوياً لعدد أهل المدينة أو أكثر.";
  note(room, winner==="draw"?"انتهت الجولة بالتعادل.":winner === "town" ? "فاز أهل المدينة! تمت تصفية المافيا." : "فازت المافيا وسيطرت على المدينة.");
}
function checkWinner(room,atLimit=false) {
  if(room.official){const winner=tournamentRules.decideLeg(room.players,atLimit);if(winner)finish(room,winner);return room.phase==="ended";}
  const living = alive(room);
  const mafia = living.filter(isMafia).length;
  if (!mafia) finish(room, "town");
  else if (mafia >= living.length - mafia) finish(room, "mafia");
  return room.phase === "ended";
}
function fillSeats(room){
  const names=["آدم","ليان","ريان","نور","سامر","جنى","كريم","تالا","يزن","ريم","مالك","سليم","هنا","عمر","سارة"];
  let i=0;
  for(let seat=1;seat<=room.settings.maxPlayers;seat++)if(!room.players.some(p=>p.seat===seat))room.players.push({id:"BOT-"+crypto.randomBytes(6).toString("hex"),name:names[i++]+" · آلي",seat,bot:true,alive:true,connected:true,ready:true,micOn:false,cameraOn:false,role:null});
}
function startWithBots(room,pid){
  if(room.hostId!==pid||room.phase!=="lobby"||!room.settings.private||room.training||["pro","official","champions"].includes(room.settings.mode))
    throw Error("التجربة متاحة للمضيف في ردهة خاصة فقط.");
  if(room.players.length<2||room.players.length>=room.settings.maxPlayers||room.players.some(p=>!p.connected||p.bot))
    throw Error("انتظر اتصال صديقك وتأكد من وجود مقاعد فارغة.");
  if(room.players.some(p=>!p.ready))throw Error("يجب أن يؤكد جميع اللاعبين الجاهزية.");
  fillSeats(room);
  note(room,"تجربة مع لاعبين آليين بلا نقاط.");
  startGame(room);
}
function startGame(room) {
  const participants = room.players.filter(p => p.connected);
  if(room.champions)throw Error("مجلس الأبطال للدردشة الخاصة فقط.");
  if(["pro","official"].includes(room.settings.mode)&&participants.length!==room.settings.maxPlayers)throw Error("هذا الوضع يتطلب امتلاء جميع المقاعد.");
  if(room.official&&(room.official.leg>2||participants.some(p=>tournamentRules.teamIndex(room.official,p.id)<0)))throw Error("لاعب غير مسجل في البطولة.");
  if(!room.training&&(participants.length!==room.players.length||participants.some(p=>!p.ready)))throw Error("يجب اتصال جميع اللاعبين وتأكيد جاهزيتهم أولاً.");
  room.spectatorChat=[];room.kickVotes={};
  if (participants.length < 6) throw new Error("تحتاجون 6 لاعبين على الأقل لبدء اللعبة.");
  if (participants.length > room.settings.maxPlayers) throw new Error("عدد اللاعبين أكبر من سعة الغرفة.");
  let roles = rolesFor(participants.length,room.settings.mode);
  for (let i = roles.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [roles[i], roles[j]] = [roles[j], roles[i]]; }
  if(room.official)roles=tournamentRules.assignRoles(participants,room.official,crypto.randomInt);
  if(room.training&&room.trainingRole!=="random"){const human=participants.findIndex(p=>!p.bot),roleIndex=roles.indexOf(room.trainingRole);if(human>=0&&roleIndex>=0)[roles[human],roles[roleIndex]]=[roles[roleIndex],roles[human]];}
  participants.forEach((p, i) => { p.role = roles[i]; p.alive = true; p.ready = false; p.missedTurns=0; p.micOn=false; });
  room.investigations = {}; room.refereeNotice = "تم توزيع الأدوار سراً. اختَر مهمتك الليلية قبل انتهاء الوقت.";
  room.players = participants;
  room.gameId = crypto.randomUUID();
  room.roster = room.official||participants.some(p=>p.bot)?[]:participants.map(p => ({ id: p.id, side: isMafia(p) ? "mafia" : "town" }));
  room.matchStats=matchStats.init(participants);room.matchSummary=null;
  room.round = 1; room.winner = null; room.nightReport=null;delete room.nightRecapCursor;delete room.nightRecapVictims;delete room.nightRecapDurationMs; room.phase = "night"; room.nightStep="intro"; room.jokerUsed=false;room.shotsUsed={};room.elderRevealed=null;room.blockedId=null;room.silencedId=null; room.speakerId=null; room.speakers=[];room.ballotStage=1;room.voteCandidates=null;room.defenseCandidates=[];room.defenseQueue=[];room.defenseCounts={};room.nextBallotStage=null; resetRound(room);
  if(room.settings.mode==="chaos")pickChaos(room);
  note(room, "الحكم الإلكتروني: تم توزيع الأدوار سراً. لا يمكن للمضيف تجاوز المراحل.");
  note(room, "بدأت اللعبة. حلّ الليل على المدينة..."); schedulePhase(room);
}
function setNightStep(room,stage){
  const keepMedia=room.nightStep==="intro"&&stage==="meeting";room.nightStep=stage;if(!keepMedia)room.players.forEach(p=>{p.micOn=false;p.cameraOn=false;});
  schedulePhase(room);
}
function advanceNight(room){
  const index=nightStages.indexOf(room.nightStep);
  if(index<0){resolveNight(room);return;}
  for(let i=index+1;i<nightStages.length;i++){const step=nightStages[i];if(nightActors(room,step).length){setNightStep(room,step);return;}}
  resolveNight(room);
}
function advanceSpeaker(room){
  room.players.forEach(p=>p.micOn=false);
  while(room.speakers?.length){
    const id=room.speakers.shift(),p=player(room,id);
    if(p?.alive&&p.connected&&id!==room.silencedId){room.speakerId=id;room.refereeNotice="دور الحديث الآن للمقعد "+p.seat+" · "+p.name;schedulePhase(room);return;}
  }
  room.speakerId=null;beginVote(room);
}
function resolveNight(room) {
  clearPhaseTimer(room);
  const actions = Object.entries(room.actions).map(([key,a])=>[key.includes(":")?key.split(":").pop():key,a]).filter(([pid,a])=>player(room,pid)?.alive && player(room,a.targetId)?.alive);
  const counts = {};
  for(const [pid,a] of actions) if(isMafia(player(room,pid)) && a.type==="kill" && !isMafia(player(room,a.targetId))) counts[a.targetId]=(counts[a.targetId]||0)+1;
  const ranked=Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  const mafiaTarget=ranked.length && (!ranked[1]||ranked[0][1]!==ranked[1][1]) ? ranked[0][0] : null;
  const doctorTarget=actions.find(([pid,a])=>player(room,pid).role==="doctor"&&a.type==="protect")?.[1].targetId;
  const citizenShot=actions.find(([pid,a])=>player(room,pid).role==="citizen_sniper"&&a.type==="citizen_shot");
  // The town sniper's single-use shot takes priority; a friendly-fire shot
  // eliminates both the mistaken sniper and the innocent target.
  const shooter=citizenShot?player(room,citizenShot[0]):null;
  const shotTarget=citizenShot?player(room,citizenShot[1].targetId):null;
  const shotVictims=citizenShotVictims(shooter,shotTarget);
  const saved=!!mafiaTarget&&mafiaTarget===doctorTarget;
  const mafiaVictim=!shotVictims.length&&mafiaTarget&&!saved?player(room,mafiaTarget):null;
  const victims=shotVictims.length?shotVictims:mafiaVictim?[mafiaVictim]:[];
  if(room.matchStats)matchStats.night(room,actions,(saved||mafiaVictim)?mafiaTarget:null,doctorTarget,shotVictims.length?citizenShot:null);
  room.nightReport=buildNightReport(room.round,{
    mafia:mafiaVictim?"mafia_success":saved?"mafia_protected":mafiaTarget?"mafia_overridden":ranked.length>1?"mafia_tie":"mafia_none",
    mafiaSeat:player(room,mafiaTarget)?.seat,
    doctor:saved?"doctor_saved":doctorTarget?(mafiaTarget?"doctor_missed":"doctor_noattack"):"doctor_none",
    shot:shotVictims.length?(isMafia(shotTarget)?"shot_hit":"shot_miss"):"shot_none",
    shotSeat:shotTarget?.seat,
    victims:victims.map(p=>p.seat)
  });
  room.nightRecapCursor=0;
  room.nightRecapVictims=victims.map(p=>({id:p.id,seat:p.seat}));
  room.nightRecapDurationMs=null;
  room.silencedId=actions.find(([pid,a])=>player(room,pid).role==="silencer"&&a.type==="silence")?.[1].targetId||null;
  room.actions={};room.votes={};room.nightStep=null;
  room.players.forEach(p=>{p.micOn=false;p.cameraOn=false;});
  // Hold a public, silent dawn phase until the synchronized referee report and
  // seat animation finish; no speaking, voting, chat or camera during the reveal.
  room.phase="recap";room.speakerId=null;room.speakers=[];
  room.refereeNotice="الحكم يعلن نتائج الليلة.";
  schedulePhase(room);
}
function applyNightRecapStep(room,step){
  if(step.key==="elimination"){
    const pending=room.nightRecapVictims.find(v=>v.seat===step.seat);
    const victim=pending?player(room,pending.id):null;
    if(victim?.alive){victim.alive=false;victim.micOn=false;victim.cameraOn=false;}
  }
  if(room.matchStats)matchStats.recap(room,step);
  note(room,step.text);
}
function finishNightRecap(room){
  clearPhaseTimer(room);
  const ballot=room.nightReport?.kind==="ballot";
  room.nightReport=null;
  delete room.nightRecapCursor;delete room.nightRecapVictims;delete room.nightRecapDurationMs;
  if(ballot){beginNextNight(room);return;}
  if(checkWinner(room))return;
  room.phase="discussion";room.refereeNotice="انتهى إعلان نتائج الليلة.";
  room.speakers=alive(room).sort((a,b)=>a.seat-b.seat).map(p=>p.id);
  note(room,"الحكم: بدأ النقاش. لكل مقعد حي وقت حديث خاص؛ المقعد المسكّت لا يتحدث هذا النهار.");advanceSpeaker(room);
}
function beginVote(room) {
  room.phase="day";room.votes={};room.speakerId=null;room.ballotStage=1;room.voteCandidates=null;room.defenseCandidates=[];room.defenseCounts={};
  room.refereeNotice="انتهى النقاش. لكل لاعب اختيار واحد، وعمدة الصالحين بعد الكشف له ثلاثة أصوات.";
  room.players.forEach(p=>p.micOn=false);
  note(room,"الحكم: بدأ التصويت.");schedulePhase(room);
}
function sendToPlayer(roomId, playerId, payload) {
  for (const ws of wss.clients) if (ws.roomId === roomId && ws.playerId === playerId && ws.readyState === WebSocket.OPEN) send(ws, payload);
}
function beginDefense(room,ids,counts,nextStage){
  room.phase="defense";room.defenseCandidates=ids.slice();room.defenseQueue=ids.slice().sort((a,b)=>player(room,a).seat-player(room,b).seat);
  room.defenseCounts=counts;room.nextBallotStage=nextStage;room.speakerId=null;
  note(room,"الحكم: فرصة دفاع لكل لاعب حصل على أعلى الأصوات.");
  advanceDefense(room);
}
function advanceDefense(room){
  room.players.forEach(p=>p.micOn=false);
  while(room.defenseQueue?.length){
    const id=room.defenseQueue.shift(),p=player(room,id);
    if(p?.alive&&p.connected){
      room.speakerId=id;room.refereeNotice="دور التبرير للمقعد "+p.seat+" · "+p.name+(room.silencedId===id?" (دفاع كتابي بسبب التسكيت)":"");
      schedulePhase(room);return;
    }
  }
  room.speakerId=null;
  const restricted=room.nextBallotStage===3;
  room.voteCandidates=restricted?(room.defenseCandidates||[]).filter(id=>player(room,id)?.alive):null;
  if(restricted&&!room.voteCandidates.length){finishBallot(room,null,0,"غادر جميع مرشحي التصويت النهائي.");return;}
  room.phase="day";room.ballotStage=room.nextBallotStage||2;room.votes={};
  room.refereeNotice=restricted?"تصويت حاسم بين المتعادلين فقط.":"انتهى الدفاع. أعد التصويت، ويمكنك تغيير اختيارك.";
  note(room,"الحكم: "+room.refereeNotice);schedulePhase(room);
}
function finishBallot(room,target,count,message){
  if(room.matchStats)matchStats.ballot(room,target,countVotes(room),true);
  room.defenseCandidates=[];room.defenseQueue=[];room.voteCandidates=null;room.defenseCounts={};room.nextBallotStage=null;
  if(target?.alive){
    room.nightReport=buildBallotReport(room.round,target.seat,count);
    room.nightRecapCursor=0;room.nightRecapVictims=[{id:target.id,seat:target.seat}];room.nightRecapDurationMs=null;
    room.phase="recap";room.speakerId=null;room.speakers=[];
    room.refereeNotice="الحكم يعلن نتيجة التصويت الحاسم.";
    room.players.forEach(p=>{p.micOn=false;p.cameraOn=false;});
    schedulePhase(room);return;
  }
  room.refereeNotice=message||"لم يُطرد أحد.";note(room,room.refereeNotice);
  beginNextNight(room);
}
function beginNextNight(room){
  if(checkWinner(room,!!room.official&&room.round>=8))return;
  room.phase="night";room.round+=1;room.nightReport=null;room.nightStep="meeting";room.blockedId=null;room.silencedId=null;room.speakerId=null;room.ballotStage=1;resetRound(room);
  room.players.forEach(p=>{p.micOn=false;p.cameraOn=false;});
  if(room.settings?.mode==="chaos")pickChaos(room);
  note(room,"عاد الليل. على أصحاب الأدوار السرية تنفيذ مهامهم.");schedulePhase(room);
}
function resolveVote(room) {
  const counts=countVotes(room),ranked=Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  if(!ranked.length){finishBallot(room,null,0,"لم يُسجّل أي صوت لإقصاء لاعب. لم يُطرد أحد.");return;}
  const top=ranked.filter(x=>x[1]===ranked[0][1]).map(x=>x[0]),stage=room.ballotStage||1;
  if(stage===1){if(room.matchStats)matchStats.ballot(room,null,counts,false);beginDefense(room,top,counts,top.length>1?3:2);return;}
  if(stage===2&&top.length>1){if(room.matchStats)matchStats.ballot(room,null,counts,false);beginDefense(room,top,counts,3);return;}
  if(top.length>1){finishBallot(room,null,0,"استمر التعادل في التصويت الحاسم. لم يُطرد أحد.");return;}
  finishBallot(room,player(room,top[0]),ranked[0][1]);
}
function action(room, ws, data) {
  const p = player(room, ws.playerId);
  if (!p) return sendError(ws, "اجلس في مقعد أولاً.");
  const target = player(room, clean(data.targetId, 40));
  if (!p.alive) return sendError(ws, "اللاعب المقصي لا يمكنه تنفيذ هذا الإجراء.");
  if ((data.round !== undefined && data.round !== room.round) || (data.phase !== undefined && data.phase !== room.phase)) return sendError(ws,"انتهت هذه المرحلة بالفعل.");
  if (room.phase === "night") {
    if (room.actions[room.nightStep+":"+p.id]) return sendError(ws, "لقد أرسلت اختيارك لهذه المرحلة بالفعل.");
    const expected=room.nightStep, actors=nightActors(room);
    if(!["joker","silence","kill","protect","citizen_shot"].includes(expected)||data.action!==expected||!nightActors(room).some(x=>x.id===p.id))return sendError(ws,"ليس دورك الآن.");
    if(data.defer&&["citizen_shot","kill"].includes(expected)){p.missedTurns=0;room.actions[expected+":"+p.id]={type:expected,targetId:null};if(actors.every(x=>room.actions[expected+":"+x.id]))advanceNight(room);broadcast(room);return;}
    if(!target||!target.alive||(target.id===p.id&&!["protect","silence"].includes(expected)))return sendError(ws,"اختر مقعداً حياً صالحاً.");
    if(expected==="kill"&&isMafia(target))return sendError(ws,"لا يمكنك استهداف زميلك في المافيا.");
    p.missedTurns=0;room.actions[expected+":"+p.id]={type:expected,targetId:target.id};
    if(expected==="citizen_shot"){room.shotsUsed ||= {};room.shotsUsed[p.id]=true;}
    if(expected==="joker"){room.jokerUsed=true;room.blockedId=target.id;advanceNight(room);broadcast(room);return;}
    if(nightActors(room).every(x=>room.actions[expected+":"+x.id]))advanceNight(room);
  } else if (room.phase === "day" && data.action === "vote") {
    if((data.ballot!==undefined&&data.ballot!==(room.ballotStage||1))||(data.ballot===undefined&&(room.ballotStage||1)!==1))return sendError(ws,"انتهى هذا التصويت. اختر في التصويت الجديد.");
    if (Object.prototype.hasOwnProperty.call(room.votes, p.id)) return sendError(ws, "لقد صوّت بالفعل في هذه الجولة.");
    if (!data.abstain && (!eligibleVote(room,target) || target.id === p.id)) return sendError(ws, "اختر مقعداً مرشحاً صالحاً أو امتنع عن التصويت.");
    if(room.official&&!data.abstain&&tournamentRules.teamIndex(room.official,p.id)===tournamentRules.teamIndex(room.official,target.id))return sendError(ws,"صوّت لفرد من الفريق المنافس فقط.");
    p.missedTurns=0;room.votes[p.id] = data.abstain ? null : target.id;
    if (alive(room).every(x => Object.prototype.hasOwnProperty.call(room.votes,x.id))) resolveVote(room);
  } else return sendError(ws, "لا يمكن تنفيذ هذا الإجراء في هذه المرحلة.");
  broadcast(room);
}
function abandonRated(room,p){
  if(!["night","recap","discussion","defense","day"].includes(room.phase))return;
  if(room.matchStats&&p.alive&&!(room.phase==="recap"&&room.nightRecapVictims?.some(v=>v.id===p.id)))matchStats.abandon(room,p.id);
  const member=room.roster?.find(r=>r.id===p.id);
  if(!p.alive||room.phase==="recap"&&room.nightRecapVictims?.some(v=>v.id===p.id)||!member||member.abandoned||!room.gameId)return;
  member.abandoned=true;
  pendingAbandons.add(p.id);
  db.recordAbandon(room.gameId,p.id,room.settings?.mode==="pro").then(until=>notifyPlayer(p.id,{type:"ranked_cooldown",ranked_until:until})).catch(err=>{monitor.record("abandon_ledger");console.error("Abandon ledger",err.code||err.name);}).finally(()=>pendingAbandons.delete(p.id));
}
async function inviteFriend(ws,target){
 const room=roomFor(ws.roomId),sender=ws.identity;
 if(!room||room.phase!=="lobby"||room.training||room.official||room.champions||!player(room,sender.id)?.connected||(room.settings.private&&room.hostId!==sender.id))return sendError(ws,"الدعوات متاحة في الردهة؛ في الغرفة الخاصة للمضيف فقط.");
 if(room.players.length>=room.settings.maxPlayers)return sendError(ws,"الغرفة ممتلئة.");
 if(typeof target!=="string"||!/^AQ-[0-9A-F]{8}$/.test(target)||target===sender.id)return sendError(ws,"اختر صديقاً صالحاً.");
 if(Date.now()-(ws.lastRoomInvite||0)<1200)return sendError(ws,"تمهّل قبل إرسال دعوة أخرى.");
 ws.lastRoomInvite=Date.now();
 const q=await db.pool.query(`SELECT 1 FROM aqua_friends f JOIN aqua_players p ON p.id=$2 AND NOT p.suspended AND NOT p.play_banned
  WHERE f.first_id=least($1::text,$2::text) AND f.second_id=greatest($1::text,$2::text) AND f.accepted AND NOT EXISTS(SELECT 1 FROM aqua_blocks b WHERE (b.owner_id=$1 AND b.target_id=$2) OR (b.owner_id=$2 AND b.target_id=$1))`,[sender.id,target]);
 if(!q.rowCount)return sendError(ws,"الدعوات للأصدقاء المقبولين فقط.");
 if(ws.readyState!==WebSocket.OPEN||roomFor(ws.roomId)!==room||room.phase!=="lobby"||!player(room,sender.id)?.connected||(room.settings.private&&room.hostId!==sender.id))return;
 const peers=[...wss.clients].filter(peer=>peer.readyState===WebSocket.OPEN&&peer.identity?.id===target&&!peer.roomId);
 if(!peers.length||[...rooms.values()].some(r=>player(r,target)))return sendError(ws,"صديقك غير متصل أو موجود في غرفة.");
 const invite=roomInvites.issue({roomId:room.id,senderId:sender.id,recipientId:target});
 if(!invite)return sendError(ws,"أرسلت دعوة لهذا الصديق مؤخراً.");
 require("./player-services").record(target,"invite",sender.id).catch(()=>{});
 for(const peer of peers)send(peer,{type:"room_invite",roomId:room.id,from:sender.name,senderId:sender.id,private:!!room.settings.private,...invite});
 send(ws,{type:"room_invite_sent",target});
}
function transferHost(room){if(lobbyRules.electHost(room))note(room,"انتقلت إدارة الغرفة إلى "+player(room,room.hostId).name+".");}
function clearKickVotes(room,id){if(room.kickVotes)for(const [v,t] of Object.entries(room.kickVotes))if(v===id||t===id)delete room.kickVotes[v];}
function removeLobbyPlayer(room,p,reason,kicked=false){
  if(room.phase!=="lobby"||!player(room,p.id))return;
  cancelDisconnect(p);clearKickVotes(room,p.id);
  if(kicked){room.kickedUntil||={};room.kickedUntil[p.id]=Date.now()+120000;}
  room.players=room.players.filter(x=>x.id!==p.id);
  for(const ws of wss.clients)if(ws.roomId===room.id&&ws.playerId===p.id){ws.roomId=null;ws.playerId=null;send(ws,{type:"room_removed",reason});}
  transferHost(room);
  if(!room.players.some(x=>!x.bot))dropRoom(room);else broadcast(room);
  broadcastWorld();
}
function noteMissedTurns(room){
  const active=room.phase==="day"?room.players.filter(p=>p.alive):room.phase==="night"&&["joker","silence","kill","protect","citizen_shot"].includes(room.nightStep)?nightActors(room):[];
  for(const p of active)if(!p.bot&&p.connected){
    const acted=room.phase==="day"?Object.hasOwn(room.votes,p.id):Object.hasOwn(room.actions,room.nightStep+":"+p.id);
    if(!acted)p.missedTurns=(p.missedTurns||0)+1;
  }
}
function pickChaos(room){
 room.chaosEvent=modes.chooseEvent(room.chaosEvent,crypto.randomInt);const event=modes.EVENTS[room.chaosEvent];note(room,"حدث الفوضى: "+event.label+" — "+event.description);
}
async function joinSpecial(ws,type,id){
 if(ws.specialJoining)return;ws.specialJoining=true;
 try{
  const pid=ws.identity.id;
  if(ws.roomId)return sendError(ws,"غادر غرفتك الحالية أولاً.");
  if(!db.pool)return sendError(ws,"البطولة غير متاحة الآن.");
  let room;
  if(type==="join_official"){
   const t=await tournament.getEvent(db.pool,id);
   if(!t||t.status!=="released"||!tournament.full(t)||!t.teams.some(t=>t.members.includes(pid)&&t.accepted.includes(pid)))return sendError(ws,"الدخول متاح لأعضاء الفريقين المؤكدين بعد تفعيل البطولة.");
   if(ws.readyState!==WebSocket.OPEN||ws.roomId||moderationCache.get(pid)?.play_banned||moderationCache.get(pid)?.suspended)return;
   room=roomFor(t.room_id);
   if(room&&room.phase==="ended"&&room.players.length===0&&t.results.length===1){
    const revision=room.revision,createdAt=room.createdAt;const replacement=makeRoom(pid,{maxPlayers:t.seats,private:true,mode:"official"},t.room_id);
    replacement.revision=revision;replacement.createdAt=createdAt;replacement.official={id:t.id,name:t.name,teams:t.teams.map(t=>({name:t.name,members:t.members})),leg:2,results:t.results};room=replacement;
   }
   if(!room){room=makeRoom(pid,{maxPlayers:t.seats,private:true,mode:"official"},t.room_id);room.official={id:t.id,name:t.name,teams:t.teams.map(t=>({name:t.name,members:t.members})),leg:t.results.length+1,results:t.results};}
  }else{
   const access=await tournament.championAccess(db.pool,pid,id);
   if(!access)return sendError(ws,"مجلس الأبطال متاح لأعضاء الفريق الفائز خلال أسبوع الجائزة فقط.");
   if(ws.readyState!==WebSocket.OPEN||ws.roomId||moderationCache.get(pid)?.play_banned||moderationCache.get(pid)?.suspended)return;
   room=roomFor(access.roomId);
   if(!room){room=makeRoom(pid,{maxPlayers:access.members.length,private:true,mode:"champions"},access.roomId);room.champions=access;}
  }
  handle(ws,{type:"join_room",roomId:room.id});
 }catch(e){monitor.record("official_join");console.error("Official join",e.code||e.name);sendError(ws,"تعذر دخول الغرفة الرسمية.");}finally{ws.specialJoining=false;}
}
function resetLobby(room){
    clearPhaseTimer(room);
    if(!room.training)room.players=room.players.filter(x=>!x.bot);
    room.players.forEach(x => { x.role = null; x.alive = true; x.ready=!!x.bot||!!room.training; x.lastLobbyActivity=Date.now(); });room.spectatorChat=[];room.kickVotes={};
    room.gameId = null; room.roster = [];room.chaosEvent=null;room.matchStats=null;room.matchSummary=null; room.remainingMs = null;
    room.phase = "lobby"; room.round = 0; room.nightReport=null;delete room.nightRecapCursor;delete room.nightRecapVictims;delete room.nightRecapDurationMs; room.winner = null; room.refereeNotice=""; room.investigations={};room.shotsUsed={};room.elderRevealed=null;room.nightStep=null;room.silencedId=null;room.speakerId=null;room.ballotStage=1;room.voteCandidates=null;room.defenseCandidates=[];room.defenseQueue=[];room.defenseCounts={};room.nextBallotStage=null; resetRound(room);
    note(room,room.official?"الجولة الثانية: تبديل المافيا والصالحين بعد تأكيد الجاهزية.":"تمت إعادة الغرفة إلى الردهة.");
}
function handle(ws, data) {
  if(!data||typeof data!=="object"||Array.isArray(data)||typeof data.type!=="string"||data.type.length>40)return sendError(ws,"رسالة غير صالحة.");
  const type = data.type;
  if(!ws.identity?.registered)return ws.close(4001,"Registered account required");
  const { id: pid, name } = ws.identity;
  const cosmetics={...bagSelections(ws.identity),...cosmeticsFor(ws.identity),cityEquipped:ws.identity.cityEquipped||{},tournamentAward:ws.identity.tournamentAward||null};
  const flags = moderationCache.get(pid) || ws.identity;
  if (flags.suspended) return ws.close(4001, "Account suspended");
  const reconnect=type==="join_room"&&!!player(roomFor(data.roomId)||{players:[]},pid);
  if(maintenance.blocks(type,reconnect))return sendError(ws,maintenance.get().message,{code:"MAINTENANCE"});
  if (flags.play_banned && (["create_room","create_training","join_room","quick_match","join_official","join_champions"].includes(type) || ws.roomId)) {
    send(ws, { type: "play_moderation", blocked: true, suspended: false });
    return sendError(ws, "تم حظرك من اللعب بواسطة الإدارة.");
  }
  if(["create_room","quick_match","join_room"].includes(type)&&!(type==="join_room"&&(roomFor(data.roomId)?.champions||player(roomFor(data.roomId)||{players:[]},pid)))){
    if(pendingAbandons.has(pid))return sendError(ws,"انتظر تسجيل نتيجة المغادرة.");
    if(Date.parse(ws.identity.ranked_until)>Date.now())return sendError(ws,"تم إيقاف دخول المباريات مؤقتاً بسبب تكرار الانسحاب. التدريب الفردي متاح.");
  }
  if (ws.roomId && (type === "create_room" || type === "create_training" || type === "quick_match" || (type === "join_room" && ws.roomId !== clean(data.roomId, 12).toUpperCase())))
    return sendError(ws, "غادر غرفتك الحالية أولاً.");
  if(["create_room","create_training","quick_match","join_room","join_official","join_champions"].includes(type)){
    const occupied=[...rooms.values()].find(r=>player(r,pid)&&!r.training);
    if(occupied&&occupied.id!==ws.roomId&&!(type==="join_room"&&roomFor(data.roomId)===occupied))
      return sendError(ws,"لديك مقعد في غرفة أخرى. عُد إليها أو غادرها أولاً.");
    // Limit CPU-heavy password hashing and repeated room allocation across sockets.
    if(["create_room","join_room","quick_match","create_training"].includes(type)&&!reconnect&&!expensiveRoomAllowed(pid,type==="create_room"?6:25,60000))
      return sendError(ws,"تمهّل قبل إنشاء الغرف أو الانضمام إليها.");
    cityVoice.close(pid);
  }
  if(type==="join_official"||type==="join_champions"){if(type==="join_official"&&(pendingAbandons.has(pid)||Date.parse(ws.identity.ranked_until)>Date.now()))return sendError(ws,"الدخول التنافسي موقوف مؤقتاً.");joinSpecial(ws,type,data.tournamentId);return;}
  if(type==="invite_friend"){inviteFriend(ws,data.targetId).catch(()=>sendError(ws,"تعذّر إرسال الدعوة."));return;}
  if (type === "ping") { send(ws, { type: "pong", clientSentAt: Number(data.clientSentAt) || 0, serverTime: Date.now() }); return; }
  if(type==="create_training"){
    // Each authenticated user may have at most one practice room.
    for(const existing of rooms.values())if(existing.training&&existing.hostId===pid)dropRoom(existing);
    let room;try{room=makeTraining(pid,name,data.settings,data.role);}catch(e){return sendError(ws,e.message);}
    Object.assign(player(room,pid),cosmetics);
    ws.roomId=room.id;ws.playerId=pid;broadcast(room);return;
  }
  if (type === "create_room") {
    const settings = data.settings || {};
    const mode=settings.mode??"classic";
    if(!modes.allowed(mode,ws.identity.xp))return sendError(ws,"هذا الوضع غير متاح لمستواك.");
    if(mode==="pro"&&settings.private!==false)return sendError(ws,"وضع المحترفين عبر المطابقة العامة فقط.");
    const privateRoom = settings.private !== false;
    const normalized = roomPassword.normalize(data.roomPassword);
    if (privateRoom && !normalized) return sendError(ws, "كلمة مرور الغرفة: 4 حروف إنجليزية أو أرقام.", {code:"ROOM_PASSWORD_FORMAT"});
    // Hash before creating the room; never place the password in public settings.
    const guard = privateRoom ? roomPassword.seal(normalized) : null;
    const room = makeRoom(pid, {...settings,mode,matchBand:null});
    if (guard) room.passwordGuard = guard;
    ws.roomId = room.id; ws.playerId = pid; ws.worldPlayerId = pid; ws.worldName = name;
    room.players.push({ id: pid, name: name, ...cosmetics, seat: 1, alive: true, connected: true, ready: false, lastLobbyActivity:Date.now(), micOn: false, cameraOn: false, role: null });
    broadcast(room); return;
  }
  if (type === "world_join") {
    ws.worldPlayerId = pid;
    ws.worldName = name;
    ws.worldSubscription=worldSubscription(data.subscription);
    sendWorld(ws);
    broadcastWorld();
    return;
  }
  if(type==="world_subscribe"){
    if(!ws.worldPlayerId){ws.worldPlayerId=pid;ws.worldName=name;broadcastWorld();}
    ws.worldSubscription=worldSubscription(data.subscription);
    sendWorld(ws);
    return;
  }
  if (type === "world_list") {
    if (!ws.worldPlayerId) { ws.worldPlayerId = pid; ws.worldName = name; }
    sendWorld(ws,"full");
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
    const mode=data.settings?.mode??"classic";if(!modes.allowed(mode,ws.identity.xp))return sendError(ws,"هذا الوضع غير متاح لمستواك.");
    const settings={mode,maxPlayers:validCapacity(data.settings?.maxPlayers||10),private:false,language:lobbyRules.language(data.settings?.language),matchBand:data.settings?.similarLevel===true?lobbyRules.band(ws.identity.xp):null};
    let publicRoom=[...rooms.values()].find(candidate=>lobbyRules.matchFits(candidate,settings,pid));
    if(!publicRoom)publicRoom=makeRoom(pid,settings);
    if (!player(publicRoom, pid)) {
      const used = publicRoom.players.map(existing => existing.seat);
      const seat = Array.from({length:publicRoom.settings.maxPlayers},(_,i)=>i+1).find(n=>!used.includes(n));
      publicRoom.players.push({ id:pid, name, ...cosmetics, seat, alive:true, connected:true, ready:false, lastLobbyActivity:Date.now(), micOn:false, cameraOn:false, role:null });
    } else {
      const existing = player(publicRoom, pid); existing.connected = true; existing.name = name; Object.assign(existing,cosmetics);
    }
    ws.roomId = publicRoom.id; ws.playerId = pid;
    broadcast(publicRoom);
    return;
  }
  const room = roomFor(type === "join_room" ? data.roomId : ws.roomId);
  if (!room) return sendError(ws, "الغرفة غير موجودة. تحقق من الرمز.");
  if (type === "join_room") {
    if(room.training&&room.hostId!==pid)return sendError(ws,"هذه غرفة تدريب خاصة.");
    if(room.official&&tournamentRules.teamIndex(room.official,pid)<0)return sendError(ws,"هذه غرفة البطولة للأعضاء المسجلين فقط.");
    if(room.champions&&(!room.champions.members.includes(pid)||Date.parse(room.champions.expiresAt)<=Date.now()))return sendError(ws,"مجلس الأبطال خاص بالفريق الفائز خلال مدة الجائزة.");
    if(!room.official&&!room.champions&&!room.training&&!modes.allowed(room.settings.mode||"classic",ws.identity.xp))return sendError(ws,"هذا الوضع غير متاح لمستواك.");
    const existing = player(room, pid);
    if(!existing&&lobbyRules.blocked(room,pid))return sendError(ws,"لا يمكنك العودة إلى هذه الغرفة مؤقتاً.");
    if(!existing&&room.settings.matchBand!=null&&room.settings.matchBand!==lobbyRules.band(ws.identity.xp))return sendError(ws,"هذه الغرفة مخصصة لمستوى آخر.");
    if (existing) { cancelDisconnect(existing); existing.connected = true; existing.lastLobbyActivity=Date.now(); existing.name = name; Object.assign(existing,cosmetics); }
    else {
      const invite=roomInvites.inspect(data.inviteToken,{recipientId:pid,roomId:room.id});
      const invited=!!invite&&room.phase==="lobby"&&!!player(room,invite.senderId)?.connected&&(!room.settings.private||room.hostId===invite.senderId);
      if(data.inviteToken&&!invited)return sendError(ws,"انتهت صلاحية الدعوة. اطلب دعوة جديدة.");
      if(room.settings.private&&!room.training&&!room.official&&!room.champions&&!invited&&!room.passwordGuard)
        return sendError(ws,"هذه الغرفة الخاصة غير متاحة. اطلب من صاحبها إنشاء غرفة جديدة.",{code:"ROOM_PASSWORD_REQUIRED"});
      if (room.settings.private && room.passwordGuard && !invited) {
        const details = {roomId:room.id};
        if (!roomPassword.normalize(data.roomPassword)) return sendError(ws, "أدخل كلمة مرور الغرفة من 4 خانات.", {...details,code:"ROOM_PASSWORD_REQUIRED"});
        if (passwordAttempts.blocked(pid, room.id)) return sendError(ws, "محاولات كثيرة. انتظر دقيقة ثم حاول مجدداً.", {...details,code:"ROOM_PASSWORD_RATE_LIMIT"});
        if (!roomPassword.matches(room.passwordGuard, data.roomPassword)) {
          passwordAttempts.fail(pid, room.id);
          return sendError(ws, "كلمة مرور الغرفة غير صحيحة.", {...details,code:"ROOM_PASSWORD_INVALID"});
        }
      }
      if (room.phase !== "lobby") return sendError(ws, "اللعبة بدأت بالفعل.");
      if (room.players.length >= room.settings.maxPlayers) return sendError(ws, "الغرفة ممتلئة.");
      const used = room.players.map(p => p.seat);
      const seat = Array.from({length:room.settings.maxPlayers},(_,i)=>i+1).find(n=>!used.includes(n));
      room.players.push({ id: pid, name: name, ...cosmetics, seat, alive: true, connected: true, ready: false, lastLobbyActivity:Date.now(), micOn: false, cameraOn: false, role: null });
      if(invited)roomInvites.consume(data.inviteToken);
    }
    transferHost(room);
    if (!room.phaseTimer && ["night","recap","discussion","defense","day"].includes(room.phase)) schedulePhase(room, room.remainingMs);
    ws.roomId = room.id; ws.playerId = pid; broadcast(room); return;
  }
  if (ws.roomId !== room.id || !player(room, ws.playerId)) return sendError(ws, "انضم للغرفة أولاً.");
  const p = player(room, ws.playerId);
  if(room.phase==="lobby"&&["set_ready","chat","lobby_keepalive","lobby_kick_vote","toggle_mic","toggle_camera"].includes(type))p.lastLobbyActivity=Date.now();
  if(type==="lobby_keepalive")return;
  if(type==="set_ready"){
    if(room.phase!=="lobby"||p.bot)return sendError(ws,"الجاهزية متاحة في الردهة فقط.");
    const ready=data.ready===true;if(p.ready===ready)return;p.ready=ready;broadcast(room);return;
  }
  if(type==="lobby_kick_vote"){
    if(room.phase!=="lobby"||room.training||room.official||room.champions||room.settings.mode==="pro"||p.bot||!p.connected)return sendError(ws,"التصويت لإخراج لاعب متاح في الردهة فقط.");
    const target=player(room,data.targetId);
    if(!target||target.bot||!target.connected||target.id===p.id)return sendError(ws,"اختر لاعباً آخر متصلاً.");
    room.kickVotes||={};
    if(room.kickVotes[p.id]===target.id)delete room.kickVotes[p.id];else room.kickVotes[p.id]=target.id;
    const status=lobbyRules.kickStatus(room,p.id);
    if((status.counts[target.id]||0)>=status.threshold)removeLobbyPlayer(room,target,"صوّتت أغلبية الردهة على إخراجك.",true);
    else broadcast(room);
    return;
  }
  if (type === "leave_room") {
    cancelDisconnect(p);
    if(room.training){dropRoom(room);ws.roomId=null;ws.playerId=null;broadcastWorld();return;}
    abandonRated(room,p);
    room.players = room.players.filter(x => x.id !== p.id);
    for(const key of Object.keys(room.actions))if(key===p.id||key.endsWith(":"+p.id))delete room.actions[key]; delete room.votes[p.id];
    clearKickVotes(room,p.id);transferHost(room);
    if (!room.players.some(x=>!x.bot)){if(room.official&&["night","recap","discussion","defense","day"].includes(room.phase)){finish(room,"draw");broadcast(room);}else dropRoom(room);}
    else {
      if (["night", "discussion", "defense", "day"].includes(room.phase)) checkWinner(room);
      broadcast(room);
    }
    for (const other of wss.clients) if (other.roomId === room.id && other.playerId === pid) {other.roomId = null; other.playerId = null;}
    broadcastWorld(); return;
  }
  if (type === "toggle_mic") { if (data.micOn && !canSpeak(room,p)) return sendError(ws, "الحكم: الميكروفون مغلق في هذه المرحلة."); p.micOn = Boolean(data.micOn); broadcast(room, false); return; }
  if (type === "toggle_camera") { if(data.cameraOn&&!canCamera(room,p))return sendError(ws,"الكاميرا محجوبة في هذه المرحلة."); p.cameraOn = Boolean(data.cameraOn); broadcast(room, false); return; }
  if (type === "chat") {
    if(!roomChatAllowed(pid,20,10000))return sendError(ws,"تمهّل قبل إرسال رسالة أخرى.");
    if(!p.alive&&!["lobby","ended"].includes(room.phase)){
      const message=maskChat(clean(data.message,MAX_CHAT));if(!message)return;
      room.spectatorChat||=[];room.spectatorChat.push({id:id(),playerId:p.id,name:p.name,message,at:Date.now()});room.spectatorChat=room.spectatorChat.slice(-80);broadcast(room);return;
    }
    if (["night","recap","day"].includes(room.phase)||room.phase==="discussion"&&!canSpeak(room,p)||room.phase==="defense"&&room.speakerId!==p.id) return sendError(ws,"الحكم: الدردشة متاحة لصاحب دور الحديث فقط.");
    const message = maskChat(clean(data.message, MAX_CHAT));
    if (!message) return;
    room.chat.push({ id:id(), playerId:p.id, name:p.name, message, at:Date.now() });
    room.chat = room.chat.slice(-80); broadcast(room); return;
  }
  if(type==="start_with_bots"){
    try{startWithBots(room,pid);}catch(e){return sendError(ws,e.message);}
    broadcast(room);return;
  }
  if (type === "start_game") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع بدء اللعبة.");
    if (room.phase !== "lobby") return sendError(ws, "ابدأ من الردهة بعد تأكيد الجاهزية.");
    try { startGame(room); } catch (e) { return sendError(ws, e.message); }
    broadcast(room); return;
  }
  if(type==="reveal_elder"){
    if(p.role!=="elder"||!p.alive||!["discussion","day"].includes(room.phase)||room.elderRevealed||Object.prototype.hasOwnProperty.call(room.votes,p.id))return sendError(ws,"الكشف متاح لعمدة الصالحين قبل التصويت فقط.");
    room.elderRevealed=p.id;note(room,"كشف عمدة الصالحين بطاقته: "+p.name+". تصويته من الآن بثلاثة أصوات.");broadcast(room);return;
  }
  if (type === "night_action" || type === "vote") {
    action(room, ws, { action: type === "vote" ? "vote" : data.action, targetId: data.targetId, abstain:data.abstain===true, defer:data.defer===true, round:data.round, phase:data.phase, ballot:data.ballot }); return;
  }
  if (type === "host_next") {
    return sendError(ws, "الحكم الإلكتروني وحده ينهي المرحلة عند انتهاء الوقت أو اكتمال الاختيارات.");
  }
  if(type==="end_turn"||type==="training_end_turn"){
    // Keep old practice clients compatible; all new requests must identify the exact turn.
    if(type==="training_end_turn"&&(!room.training||p.id!==room.hostId))return sendError(ws,"إنهاء الحديث متاح لصاحب الدور فقط.");
    const request=type==="training_end_turn"?{round:room.round,phase:room.phase,phaseEndsAt:room.phaseEndsAt}:data;
    if(!endSpeakerTurn(room,p,request))return sendError(ws,"انتهى هذا الدور أو ليس دورك في الحديث.");
    broadcast(room);return;
  }
  if(type==="training_restart"){
    if(!room.training||p.id!==room.hostId)return sendError(ws,"هذا الخيار خاص بالتدريب.");
    clearPhaseTimer(room);room.chat=[];room.log=[];startGame(room);broadcast(room);return;
  }
  if (type === "restart") {
    if (p.id !== room.hostId) return sendError(ws, "المضيف فقط يستطيع إعادة الجولة.");
    if (["night","recap","discussion","defense","day"].includes(room.phase)) return sendError(ws, "الحكم: لا يمكن إعادة جولة جارية.");
    if(room.champions)return sendError(ws,"مجلس الأبطال للدردشة فقط.");
    if(room.official){if(room.phase!=="ended"||room.official.leg!==1)return sendError(ws,"انتهت البطولة أو لم تنته الجولة الأولى.");room.official.leg=2;}
    resetLobby(room);broadcast(room);return;
  }
  if (type === "rtc_signal") {
    const target = clean(data.targetId, 40);
    if (!mediaAllowed(room,p,player(room,target))) return;
    const signal=security.cleanSignal(data.signal,{game:true});if(!signal)return;
    sendToPlayer(room.id, target, { type: "rtc_signal", roomId:room.id, from: p.id, signal }); return;
  }
}
server.on("upgrade", async (req, socket, head) => {
  socket.on("error", () => {});
  const reject = status => { monitor.record(status.startsWith("503")?"ws_unavailable":"ws_rejected");if (!socket.destroyed) socket.end("HTTP/1.1 " + status + "\r\nConnection: close\r\n\r\n"); };
  if (!accounts.sameOrigin(req,{required:true})) return reject("403 Forbidden");
  if(req.url!=="/"&&req.url!=="/city-voice")return reject("404 Not Found");
  const lease=upgradeGuard(security.socketIp(req,socket));
  if(!lease)return reject("429 Too Many Requests");
  socket.once("close",()=>lease.release());
  const authDeadline=setTimeout(()=>{socket.destroy();},8000);authDeadline.unref();
  try {
    const session = await accounts.getSession(req);
    if (!session?.profile.registered || moderationCache.get(session.profile.id)?.suspended) return reject("401 Unauthorized");
    if(!lease.authenticate(session.profile.id))return reject("429 Too Many Requests");
    if(req.url==="/city-voice"){
      const flags=moderationCache.get(session.profile.id)||session.profile;
      if(flags.play_banned||flags.suspended)return reject("403 Forbidden");
      if(socket.destroyed)return;
      voiceWss.handleUpgrade(req,socket,head,ws=>{
        ws.identity={...session.profile,...flags};ws.sessionHash=session.hash;ws.expires=session.expires;
        voiceWss.emit("connection",ws);
      });return;
    }
    const cityEquipped=await equipment(db.pool,session.profile.id);
    if (socket.destroyed) return;
    wss.handleUpgrade(req, socket, head, ws => {
      ws.identity = { ...session.profile, ...moderationCache.get(session.profile.id),cityEquipped };
      ws.sessionHash = session.hash;
      ws.expires = session.expires;
      wss.emit("connection", ws);
    });
  } catch { reject("503 Service Unavailable"); } finally {clearTimeout(authDeadline);}
});
wss.on("connection", ws => {
  ws.isAlive = true;
  ws.on("error",()=>monitor.record("ws_transport"));
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", raw => {
    if (Date.now() >= ws.expires) return ws.close(4001, "Session expired");
    const now = Date.now();
    if (!ws.windowEnd || now >= ws.windowEnd) { ws.windowEnd = now + 10000; ws.received = 0; }
    if (++ws.received > 250) return ws.close(1008, "Message limit");
    let data;
    try { data = JSON.parse(raw.toString()); } catch { return sendError(ws, "رسالة غير صالحة."); }
    if(!accountMessageAllowed(ws.identity.id,600,10000))return ws.close(1008,"Message limit");
    if(data&&typeof data.type==="string"&&!["ping","lobby_keepalive","world_list","world_subscribe"].includes(data.type))ws.sessionActivity=true;
    try { handle(ws, data); } catch (e) { monitor.record("ws_handler");sendError(ws, "حدث خطأ غير متوقع."); }
  });
  ws.on("close", (code) => {
    if(code===1006)monitor.record("ws_abnormal_close");
    const room=roomFor(ws.roomId),pid=ws.playerId,p=room&&player(room,pid);
    if(p&&![...wss.clients].some(other=>other!==ws&&other.readyState===WebSocket.OPEN&&other.roomId===room.id&&other.playerId===pid)){
      cancelDisconnect(p);
      p.connected=false;p.micOn=false;p.cameraOn=false;if(room.phase==="lobby"&&!room.training)p.ready=false;clearKickVotes(room,p.id);transferHost(room);
      const remove=()=>{
        disconnectTimers.delete(p);
        if(rooms.get(room.id)!==room||player(room,pid)!==p||p.connected)return;
        if(room.training){dropRoom(room);broadcastWorld();return;}
        abandonRated(room,p);
        room.players=room.players.filter(x=>x!==p);
        for(const key of Object.keys(room.actions))if(key===pid||key.endsWith(":"+pid))delete room.actions[key];
        delete room.votes[pid];
        if(!room.players.some(x=>!x.bot)){if(room.official&&["night","recap","discussion","defense","day"].includes(room.phase)){finish(room,"draw");broadcast(room);}else dropRoom(room);}
        else{
          transferHost(room);
          if(["night","discussion","defense","day"].includes(room.phase))checkWinner(room);
          broadcast(room);
        }
        broadcastWorld();
      };
      if(code===4001||code===1008){remove();return;}
      disconnectTimers.set(p,setTimeout(remove,DISCONNECT_GRACE_MS));
      // Inform remaining players immediately so their broken peer is released.
      publish(room);broadcast(room);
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
async function revalidateSockets(){
  const sockets=[...wss.clients,...voiceWss.clients].filter(ws=>ws.readyState===WebSocket.OPEN);
  const groups=new Map();
  for(const ws of sockets){
    const group=groups.get(ws.sessionHash)||[];group.push(ws);groups.set(ws.sessionHash,group);
  }
  for(const group of groups.values()){
    const touched=group.some(ws=>ws.sessionActivity);
    for(const ws of group)ws.sessionActivity=false;
    try{
      const valid=await accounts.refreshSession(group[0].sessionHash,touched);
      for(const ws of group){
        if(!valid)ws.close(4001,"Session expired or revoked");
        else ws.expires=valid.expires;
      }
    }catch{
      monitor.record("session_recheck");
      for(const ws of group)if(touched)ws.sessionActivity=true;
    }
  }
}
let rechecking=false;
setInterval(()=>{
  if(rechecking)return;
  rechecking=true;revalidateSockets().finally(()=>{rechecking=false;});
},security.TOUCH_MS).unref();
let cleanupRunning=false;
setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) if (ws.expires <= now) ws.close(4001, "Session expired");
  for (const room of rooms.values()) {
    if(room.champions&&Date.parse(room.champions.expiresAt)<=now){for(const p of [...room.players])removeLobbyPlayer(room,p,"انتهت مدة مجلس الأبطال.");if(rooms.has(room.id))dropRoom(room);continue;}
    if(room.phase==="lobby"&&!room.training&&!room.champions){
      for(const p of [...room.players])if(p.connected&&!p.bot&&!p.ready&&now-(p.lastLobbyActivity||room.createdAt)>300000)removeLobbyPlayer(room,p,"أُخلي مقعدك بسبب عدم النشاط في الردهة.");
      if(!rooms.has(room.id))continue;
      if(room.kickedUntil)for(const [id,until] of Object.entries(room.kickedUntil))if(until<=now)delete room.kickedUntil[id];
    }
    if (now - room.updatedAt <= ROOM_TTL) continue;
    if (room.players.some(p => p.connected&&!p.bot)) broadcast(room);
    else dropRoom(room);
  }
  if(!cleanupRunning){
    cleanupRunning=true;
    db.cleanup(id=>![...rooms.values()].some(r=>r.players.some(p=>p.id===id)||r.roster?.some(p=>p.id===id))).catch(err => {monitor.record("database_cleanup");console.error("Database cleanup", err.code || err.name);}).finally(()=>{cleanupRunning=false;});
  }
}, 60000).unref();

async function start() {
  await db.initialize();
  await maintenance.load(db.pool);
  const savedRooms=await db.readRooms();
  const savedPlayers=[...new Set(savedRooms.flatMap(state=>state.players.map(p=>p.id)))];
  const registeredPlayers=new Map(db.pool&&savedPlayers.length?(await db.pool.query("SELECT id,xp,bag_frame,bag_ring,bag_title,bag_entry FROM aqua_players WHERE login_name IS NOT NULL AND id=ANY($1::text[])",[savedPlayers])).rows.map(p=>[p.id,p]):[]);
  for (const state of savedRooms) {
    restoreRoom(state);
    const room = rooms.get(state.id);
    // Do not restore a running match that contains a guest who can no longer reconnect.
    if (room.phase === "lobby"&&!room.official&&!room.champions || room.players.some(p=>!registeredPlayers.has(p.id))) dropRoom(room);
    else for(const p of room.players)Object.assign(p,bagSelections(registeredPlayers.get(p.id)),cosmeticsFor(registeredPlayers.get(p.id)));
  }
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => {monitor.start();console.log("Mafia Aqua listening on " + server.address().port);});
}
start().catch(err => { console.error("Database startup", err.code || err.name); process.exit(1); });



