const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const WebSocket = require("ws");
const path = require("node:path");

async function startServer(databaseUrl) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: "0", RENDER: "", MAFIA_DISCUSSION_SECONDS: "1", MAFIA_NIGHT_STAGE_SECONDS: "3" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const origin = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("Server readiness timed out")); }, 10000);
    child.stdout.on("data", data => {
      output += data;
      const match = /listening on (\d+)/.exec(output);
      if (match) { clearTimeout(timer); resolve("http://127.0.0.1:" + match[1]); }
    });
    child.once("exit", code => { clearTimeout(timer); reject(new Error("Server exited with " + code)); });
  });
  return { origin, async stop() {
    if (child.exitCode !== null || child.signalCode) return;
    const finished = once(child, "exit"); child.kill("SIGKILL"); await finished;
  } };
}

async function api(origin, route, cookie, body, expected = 200) {
  const headers = cookie ? { Cookie: cookie } : {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(origin + "/api/" + route, { method: body === undefined ? "GET" : "POST", headers, body: JSON.stringify(body) });
  assert.equal(res.status, expected, route);
  const data = res.headers.get("Content-Type")?.includes("application/json") ? await res.json() : {};
  return { ...data, cookie: res.headers.get("set-cookie")?.split(";")[0] || cookie };
}
async function connect(origin, cookie) {
  const ws = new WebSocket(origin.replace("http:", "ws:"), { headers: { Cookie: cookie, Origin: origin } });
  const queued = [];
  const waiting = new Set();
  ws.on("message", raw => {
    const msg = JSON.parse(raw);
    for (const entry of waiting) {
      if (entry.matches(msg)) { waiting.delete(entry); entry.resolve(msg); return; }
    }
    queued.push(msg);
  });
  await once(ws, "open");
  return {
    ws,
    send(type, fields) { ws.send(JSON.stringify({ type, ...fields })); },
    next(matches) {
      const index = queued.findIndex(matches);
      if (index >= 0) return Promise.resolve(queued.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const entry = { matches, resolve: msg => { clearTimeout(timer); resolve(msg); } };
        const timer = setTimeout(() => { waiting.delete(entry); reject(new Error("Room update timed out")); }, 25000);
        waiting.add(entry);
      });
    }
  };
}
const state = filter => event => event.type === "room_state" && filter(event.room);

test("Guests can enter and play locally without PostgreSQL", async t => {
  const server = await startServer("");
  t.after(() => server.stop());
  await api(server.origin, "guest", null, { name: "زائر" }, 400);
  const guest = await api(server.origin, "guest", null, { name: "زائر1" });
  assert.equal(guest.profile.registered, false);
  const socket = await connect(server.origin, guest.cookie);
  t.after(() => socket.ws.terminate());
  socket.send("create_room", { settings: { maxPlayers: 8 } });
  const { room } = await socket.next(state(() => true));
  assert.equal(room.hostId, guest.profile.id);
  assert.equal(room.settings.maxPlayers, 8);
});

test("Accounts, private conversations, room recovery and exactly-once scores", {
  skip: !process.env.MAFIA_TEST_DATABASE_URL, timeout: 140000
}, async t => {
  const source = new URL(process.env.MAFIA_TEST_DATABASE_URL);
  const admin = new Pool({ connectionString: source.toString() });
  const schema = "aqua_test_" + randomUUID().replaceAll("-", "");
  await admin.query("CREATE SCHEMA " + schema);
  source.searchParams.set("options", "-c search_path=" + schema);
  let server = await startServer(source.toString());
  t.after(async () => {
    await server.stop(); await admin.query("DROP SCHEMA " + schema + " CASCADE"); await admin.end();
  });
  const accounts = [];
  const password = randomUUID();
  await api(server.origin, "register", null, { name: "Anas", password }, 400);
  await api(server.origin, "register", null, { name: "SVQPRO1", password }, 409);
  const guest = await api(server.origin, "guest", null, { name: "أنس123" });
  const a = await api(server.origin, "register", guest.cookie, { name: "Anas1", password });
  assert.equal(a.profile.id, guest.profile.id);
  assert.equal((await api(server.origin, "me", guest.cookie)).profile, null);
  const b = await api(server.origin, "register", null, { name: "Sara1", password });
  accounts.push(a, b);
  for (const name of ["زيد01", "نور01", "ليلى1", "تيم01"])
    accounts.push(await api(server.origin, "guest", null, { name }));
  const { id: aid } = a.profile, { id: bid } = b.profile;
  const other = await api(server.origin, "register", null, { name: "Omar1", password: "abc123" });
  await api(server.origin, "login", null, { name: aid, password: randomUUID() }, 401);
  assert.equal((await api(server.origin, "login", null, { name: aid, password })).profile.id, aid);
  assert.equal((await api(server.origin, "players/" + bid, a.cookie)).name, "Sara1");
  const target = "friends/" + bid;
  await api(server.origin, target + "/request", a.cookie, {}, 204);
  await api(server.origin, target + "/accept", a.cookie, {}, 409);
  assert.equal((await api(server.origin, "friends", b.cookie)).incoming[0].id, aid);
  await api(server.origin, "messages/" + aid, b.cookie, undefined, 403);
  await api(server.origin, "friends/" + aid + "/accept", b.cookie, {}, 204);
  assert.equal((await api(server.origin, "friends", a.cookie)).friends[0].id, bid);
  const message = { text: "موعد المباراة اليوم", clientId: randomUUID() };
  await api(server.origin, "messages/" + bid, a.cookie, message, 204);
  await api(server.origin, "messages/" + bid, a.cookie, message, 204);
  assert.equal((await api(server.origin, "messages/" + aid, b.cookie)).messages.length, 1);
  await api(server.origin, "messages/" + aid, other.cookie, undefined, 403);
  // Administrative control requires the exact registered owner, never a lookalike or ordinary account.
  await api(server.origin, "admin/players", other.cookie, undefined, 403);
  await api(server.origin, "admin/players", accounts[2].cookie, undefined, 401);
  await admin.query("INSERT INTO " + schema + ".aqua_players(id,name,login_name,password_hash) SELECT $1,$2,$3,password_hash FROM " + schema + ".aqua_players WHERE id=$4", ["AQ-0B4A5585","SVQPRO","svqpro",other.profile.id]);
  const owner = await api(server.origin, "login", null, { name: "AQ-SVQPRO", password: "abc123" });
  // Support conversations are private to the session and the canonical owner.
  await api(server.origin,"support/me",null,undefined,401);
  await api(server.origin,"support/inbox",a.cookie,undefined,403);
  const supportMsg={body:"مشكلة في الصوت",topic:"bug",clientId:randomUUID()};
  await api(server.origin,"support/me",a.cookie,supportMsg,204);
  await api(server.origin,"support/me",a.cookie,supportMsg,204);
  await api(server.origin,"support/me",b.cookie,{body:"رسالة خاصة ثانية",topic:"support",clientId:randomUUID()},204);
  await api(server.origin,"support/me",accounts[2].cookie,{body:"رسالة ضيف",topic:"support",clientId:randomUUID()},204);
  assert.equal((await api(server.origin,"support/me",a.cookie)).messages.length,1);
  assert.equal((await api(server.origin,"support/me",b.cookie)).messages[0].body,"رسالة خاصة ثانية");
  assert.equal((await api(server.origin,"support/unread",owner.cookie)).unread,3);
  assert.equal((await api(server.origin,"support/inbox",owner.cookie)).threads.length,3);
  const supportTarget="support/inbox/"+a.profile.id;
  await api(server.origin,supportTarget,b.cookie,undefined,403);
  await api(server.origin,supportTarget,b.cookie,supportMsg,403);
  assert.equal((await api(server.origin,supportTarget,owner.cookie)).messages[0].body,supportMsg.body);
  await api(server.origin,supportTarget,owner.cookie,{body:"تم الاستلام",topic:"bug",clientId:randomUUID()},204);
  assert.equal((await api(server.origin,"support/unread",a.cookie)).unread,1);
  assert.equal((await api(server.origin,"support/me",a.cookie)).messages[1].body,"تم الاستلام");
  assert.equal((await api(server.origin,"support/unread",a.cookie)).unread,0);
  assert.equal((await api(server.origin,"support/me",b.cookie)).messages.length,1);
  const directory = await api(server.origin, "admin/players", owner.cookie);
  assert.equal(directory.counts.registered, 4);
  assert.equal(directory.counts.guests, 4);
  assert.ok(directory.players.some(p=>p.id===other.profile.id));
  assert.ok(directory.players.every(p=>!("password_hash" in p)&&!("session" in p)));
  const targetAdmin = "admin/players/" + other.profile.id + "/moderate";
  await api(server.origin, targetAdmin, a.cookie, {action:"ban_play"}, 403);
  await api(server.origin, "admin/players/AQ-SVQPRO/moderate", owner.cookie, {action:"suspend"}, 403);
  const former = await connect(server.origin, other.cookie);
  t.after(()=>former.ws.terminate());
  former.send("create_room",{settings:{maxPlayers:6}});
  await former.next(state(()=>true));
  await api(server.origin, targetAdmin, owner.cookie, {action:"ban_play"});
  const evicted=await former.next(m=>m.type==="play_moderation");
  assert.equal(evicted.blocked,true);
  former.send("create_room",{settings:{maxPlayers:6}});
  await former.next(m=>m.type==="error");
  assert.equal((await api(server.origin,"me",other.cookie)).profile.play_banned,true);
  await api(server.origin, targetAdmin, owner.cookie, {action:"unban_play"});
  assert.equal((await api(server.origin,"me",other.cookie)).profile.play_banned,false);
  await api(server.origin, targetAdmin, owner.cookie, {action:"suspend"});
  assert.equal((await api(server.origin,"me",other.cookie)).profile,null);
  await api(server.origin,"login",null,{name:"Omar1",password:"abc123"},403);
  await api(server.origin, targetAdmin, owner.cookie, {action:"restore"});
  assert.equal((await api(server.origin,"login",null,{name:"Omar1",password:"abc123"})).profile.id,other.profile.id);

  let sockets = await Promise.all(accounts.map(p => connect(server.origin, p.cookie)));
  sockets[0].send("create_room", { settings: { maxPlayers: 6 } });
  const { room: created } = await sockets[0].next(state(r => r.phase === "lobby"));
  const roomId = created.id;
  for (const socket of sockets.slice(1)) {
    socket.send("join_room", { roomId });
    await socket.next(state(r => r.id === roomId));
  }
  sockets[0].send("chat", { message: "أهلاً بالطاولة" });
  await sockets[0].next(state(r => r.chat.length === 1));
  sockets[0].send("start_game");
  const night = await Promise.all(sockets.map(s => s.next(state(r => r.phase === "night"))));
  const mafia = night.findIndex(msg => msg.room.myRole === "mafia");
  assert.ok(mafia >= 0);
  for(const [i,msg] of night.entries()){
    assert.equal(msg.room.referee.automatic,true);
    assert.ok(msg.room.players.every(p=>p.id===accounts[i].profile.id||p.role===undefined));
    assert.ok(msg.room.players.every(p=>p.revealedRole===undefined));
  }
  await server.stop();
  server = await startServer(source.toString());
  assert.equal((await api(server.origin, "me", b.cookie)).roomId, roomId);
  assert.equal((await api(server.origin, "messages/" + aid, b.cookie)).messages[0].body, message.text);
  sockets = [];
  for (const [i, account] of accounts.entries()) {
    const socket = await connect(server.origin, account.cookie);
    sockets.push(socket); socket.send("join_room", { roomId });
    const restored = (await socket.next(state(r => r.phase === "night"))).room;
    assert.equal(restored.myRole, night[i].room.myRole);
    assert.equal(restored.chat[0].message, "أهلاً بالطاولة");
    assert.ok(restored.nightVisible ? restored.phaseEndsAt > 0 : restored.phaseEndsAt===null);
  }
  sockets[0].send("host_next");
  await sockets[0].next(msg => msg.type === "error");
  const victim=(mafia+1)%accounts.length;
  const doctor=night.findIndex(m=>m.room.myRole==="doctor"), detective=night.findIndex(m=>m.room.myRole==="detective");
  await sockets[mafia].next(state(r=>r.nightStep==="kill"));
  sockets[mafia].send("night_action",{action:"kill",targetId:accounts[victim].profile.id});
  await sockets[doctor].next(state(r=>r.nightStep==="protect"));
  sockets[doctor].send("night_action",{action:"protect",targetId:accounts[victim].profile.id});
  await sockets[detective].next(state(r=>r.nightStep==="inspect"));
  sockets[detective].send("night_action",{action:"inspect",targetId:accounts[mafia].profile.id});
  const discussions=await Promise.all(sockets.map(socket=>socket.next(state(r=>r.phase==="discussion"))));
  assert.equal(discussions[detective].room.investigations[0].isMafia,true);
  assert.ok(discussions.every((m,i)=>i===detective||m.room.investigations.length===0));
  assert.equal(discussions.filter(m=>m.room.canSpeak).length,1);
  await Promise.all(sockets.map(socket=>socket.next(state(r=>r.phase==="day"))));
  sockets[mafia].send("vote",{abstain:true,round:1,phase:"day"});
  const abstained=await sockets[mafia].next(state(r=>r.phase==="day"&&r.myVoteCast));
  assert.equal(abstained.room.myVoteTarget,null);
  for (const [i, socket] of sockets.entries()) if(i!==mafia)
    socket.send("vote", { targetId: accounts[mafia].profile.id,round:1,phase:"day" });
  const result=await sockets[0].next(state(r => r.phase === "ended" && r.winner === "town"));
  assert.ok(result.room.players.every(p=>p.revealedRole));
  assert.equal(result.room.phaseEndsAt,null);
  sockets[0].send("chat", { message: "نهاية الجولة" });
  await sockets[0].next(state(r => r.chat.length === 2));
  await server.stop();
  server = await startServer(source.toString());
  for (const [i, account] of accounts.entries()) {
    const { profile } = await api(server.origin, "me", account.cookie);
    assert.equal(profile.xp, i === mafia ? 15 : 50);
    assert.equal(profile.wins, i === mafia ? 0 : 1);
    assert.equal(profile.losses, i === mafia ? 1 : 0);
  }
  await api(server.origin, "logout", b.cookie, {}, 204);
  assert.equal((await api(server.origin, "me", b.cookie)).profile, null);
});

test("Twelve-player role sequence, hidden media, Joker and silencer", {timeout:90000}, async t=>{
  const server=await startServer("");t.after(()=>server.stop());
  const accounts=await Promise.all(Array.from({length:12},(_,i)=>api(server.origin,"guest",null,{name:"Player"+(i+10)})));
  const sockets=await Promise.all(accounts.map(p=>connect(server.origin,p.cookie)));
  t.after(()=>sockets.forEach(s=>s.ws.terminate()));
  sockets[0].send("create_room",{settings:{maxPlayers:12}});
  const roomId=(await sockets[0].next(state(r=>r.phase==="lobby"))).room.id;
  for(const socket of sockets.slice(1)){socket.send("join_room",{roomId});await socket.next(state(r=>r.id===roomId));}
  sockets[0].send("start_game");
  const start=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="night"))));
  const index=role=>start.findIndex(m=>m.room.myRole===role);
  const mafia=index("mafia"),silencer=index("silencer"),sniper=index("sniper"),joker=index("joker"),doctor=index("doctor"),detective=index("detective");
  assert.ok([mafia,silencer,sniper,joker,doctor,detective].every(i=>i>=0));
  assert.equal(start[mafia].room.mediaIds.length,2);
  assert.equal(start[doctor].room.nightVisible,false);
  assert.equal(start[doctor].room.mediaIds.length,0);
  sockets[doctor].send("toggle_mic",{micOn:true});await sockets[doctor].next(m=>m.type==="error");
  const citizens=start.map((m,i)=>m.room.myRole==="citizen"?i:-1).filter(i=>i>=0);
  const id=i=>accounts[i].profile.id;
  await sockets[joker].next(state(r=>r.nightStep==="joker"));
  sockets[joker].send("night_action",{action:"joker",targetId:id(doctor)});
  await sockets[silencer].next(state(r=>r.nightStep==="silence"));
  sockets[silencer].send("night_action",{action:"silence",targetId:id(citizens[0])});
  const kill=(await sockets[sniper].next(state(r=>r.nightStep==="kill"))).room;
  assert.equal(kill.mediaIds.length,0);
  sockets[sniper].send("night_action",{action:"kill",targetId:id(citizens[1])});
  await sockets[detective].next(state(r=>r.nightStep==="inspect"));
  sockets[detective].send("night_action",{action:"inspect",targetId:id(sniper)});
  const discussion=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="discussion"))));
  assert.equal(discussion[joker].room.jokerUsed,true);
  assert.equal(discussion[doctor].room.players.find(p=>p.id===id(citizens[1])).revealedRole,"citizen");
  assert.equal(discussion[citizens[0]].room.canSpeak,false);
  assert.equal(discussion[citizens[0]].room.players.find(p=>p.id===id(citizens[0])).silenced,true);
  assert.equal(discussion.filter(m=>m.room.canSpeak).length,1);
  sockets[citizens[0]].send("toggle_mic",{micOn:true});await sockets[citizens[0]].next(m=>m.type==="error");
  await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="day"))));
  sockets[citizens[0]].send("vote",{targetId:id(sniper)});
  const voted=(await sockets[citizens[0]].next(state(r=>r.phase==="day"&&r.myVoteCast))).room;
  assert.equal(voted.voteCounts[id(sniper)],1);
  sockets[citizens[0]].send("vote",{targetId:id(mafia)});await sockets[citizens[0]].next(m=>m.type==="error");
});

test("Solo training fills bots, runs private turns, and does not affect profile", {timeout:100000}, async t=>{
  const server=await startServer("");t.after(()=>server.stop());
  const human=await api(server.origin,"guest",null,{name:"Training1"});
  const other=await api(server.origin,"guest",null,{name:"Visitor1"});
  const socket=await connect(server.origin,human.cookie), outsider=await connect(server.origin,other.cookie);
  t.after(()=>{socket.ws.terminate();outsider.ws.terminate();});
  socket.send("create_training",{settings:{maxPlayers:6},role:"joker"});
  const lobby=(await socket.next(state(r=>r.training&&r.phase==="lobby"))).room;
  assert.equal(lobby.players.length,12);assert.equal(lobby.players.filter(p=>p.bot).length,11);assert.equal(lobby.mediaIds.length,0);
  outsider.send("join_room",{roomId:lobby.id});await outsider.next(m=>m.type==="error");
  socket.send("start_game");
  const night=(await socket.next(state(r=>r.phase==="night"))).room;
  assert.equal(night.myRole,"joker");
  const joker=(await socket.next(state(r=>r.nightStep==="joker"))).room;
  const target=joker.players.find(p=>p.bot);
  socket.send("night_action",{action:"joker",targetId:target.id,round:1,phase:"night"});
  const morning=(await socket.next(state(r=>r.phase==="discussion"))).room;
  assert.equal(morning.jokerUsed,true);
  assert.equal(morning.players.find(p=>p.id===human.profile.id).alive,true);
  if(morning.canSpeak)socket.send("training_end_turn");
  const day=(await socket.next(state(r=>r.phase==="day"))).room;
  const vote=(await socket.next(state(r=>r.phase==="day"&&r.voteCount>0))).room;
  assert.ok(vote.voteCount>=1);
  socket.send("vote",{targetId:day.players.find(p=>p.alive&&p.bot).id});
  await socket.next(state(r=>r.phase==="ended"||r.round===2));
  socket.send("training_restart");
  const restarted=(await socket.next(state(r=>r.training&&r.phase==="night"&&r.round===1))).room;
  assert.equal(restarted.myRole,"joker");assert.equal(restarted.jokerUsed,false);
  assert.ok(restarted.players.every(p=>p.alive));
  assert.equal((await api(server.origin,"me",human.cookie)).profile.xp,0);
  socket.send("leave_room");
  outsider.send("join_room",{roomId:lobby.id});await outsider.next(m=>m.type==="error");
});
