const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { randomUUID, randomBytes, createHash } = require("node:crypto");
const { Pool } = require("pg");
const WebSocket = require("ws");
const path = require("node:path");

async function startServer(databaseUrl) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: "0", RENDER: "", MAFIA_DISCUSSION_SECONDS: "1", MAFIA_NIGHT_STAGE_SECONDS: "3", MAFIA_DEFENSE_SECONDS:"2", MAFIA_RECAP_SECONDS:"1" },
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
  const ws = new WebSocket(origin.replace("http:", "ws:"), { headers: { ...(cookie ? {Cookie:cookie} : {}), Origin: origin } });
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

async function isolatedDatabase(t) {
  const source = new URL(process.env.MAFIA_TEST_DATABASE_URL);
  const admin = new Pool({ connectionString: source.toString() });
  const schema = "aqua_test_" + randomUUID().replaceAll("-", "");
  await admin.query("CREATE SCHEMA " + schema);
  source.searchParams.set("options", "-c search_path=" + schema);
  const server = await startServer(source.toString());
  t.after(async()=>{await server.stop();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
  server.testAdmin=admin;server.testSchema=schema;
  return server;
}

test("Guest and anonymous play are blocked without a database", async t => {
  const server = await startServer("");
  t.after(() => server.stop());
  await api(server.origin, "guest", null, { name: "Visitor1" }, 403);
  await api(server.origin, "register", null, { name: "Visitor1", password:"abc123" }, 503);
  assert.equal((await api(server.origin,"me",null)).profile,null);
  await assert.rejects(connect(server.origin, null),/401/);
});


test("Startup removes legacy guests and only their dependent data", {
  skip: !process.env.MAFIA_TEST_DATABASE_URL, timeout: 30000
}, async t => {
  const source=new URL(process.env.MAFIA_TEST_DATABASE_URL);
  const admin=new Pool({connectionString:source.toString()});
  const schema="aqua_test_"+randomUUID().replaceAll("-","");
  await admin.query("CREATE SCHEMA "+schema);
  source.searchParams.set("options","-c search_path="+schema);
  let server=await startServer(source.toString());
  t.after(async()=>{await server.stop();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
  const normal=await api(server.origin,"register",null,{name:"KeepPlayer",password:"test-pass-123"});
  const friend=await api(server.origin,"register",null,{name:"KeepFriend",password:"test-pass-123"});
  const keep=normal.profile.id, keep2=friend.profile.id;
  const guest="AQ-"+randomBytes(4).toString("hex").toUpperCase();
  const token=randomBytes(32).toString("hex"), tokenHash=createHash("sha256").update(token).digest("hex");
  await admin.query("INSERT INTO "+schema+".aqua_players(id,name,xp) VALUES($1,$2,$3)",[guest,"Old guest",200]);
  await admin.query("UPDATE "+schema+".aqua_players SET xp=321,wins=4,losses=2 WHERE id=$1",[keep]);
  await admin.query("INSERT INTO "+schema+".aqua_sessions(token_hash,player_id,expires_at) VALUES($1,$2,$3)",[tokenHash,guest,new Date(Date.now()+60000)]);
  for(const id of [keep,guest]){
    await admin.query("INSERT INTO "+schema+".aqua_support_threads(player_id) VALUES($1)",[id]);
    await admin.query("INSERT INTO "+schema+".aqua_support_messages(player_id,from_admin,topic,client_id,body) VALUES($1,false,'support',$2,'test')",[id,randomUUID()]);
    await admin.query("INSERT INTO "+schema+".aqua_results(game_id,player_id,won) VALUES($1,$2,true)",[randomUUID(),id]);
  }
  for(const id of [guest,keep2]){
    const [first,second]=[keep,id].sort();
    await admin.query("INSERT INTO "+schema+".aqua_friends(first_id,second_id,requested_by,accepted) VALUES($1,$2,$3,true)",[first,second,keep]);
    await admin.query("INSERT INTO "+schema+".aqua_messages(sender_id,recipient_id,client_id,body) VALUES($1,$2,$3,'test')",[keep,id,randomUUID()]);
    await admin.query("INSERT INTO "+schema+".aqua_admin_actions(actor_id,target_id,action) VALUES($1,$2,'ban_play')",[keep,id]);
  }
  await admin.query("INSERT INTO "+schema+".aqua_rooms(id,revision,updated_at,state) VALUES($1,1,now(),$2)",["OLDG01",{players:[{id:guest}],roster:[{id:keep}]}]);
  await server.stop();server=await startServer(source.toString());
  const rows=(await admin.query("SELECT id,xp,wins,losses FROM "+schema+".aqua_players ORDER BY id")).rows;
  assert.deepEqual(new Set(rows.map(p=>p.id)),new Set([keep,keep2]));
  assert.deepEqual(rows.find(p=>p.id===keep),{id:keep,xp:321,wins:4,losses:2});
  assert.equal((await api(server.origin,"me",normal.cookie)).profile.id,keep);
  assert.equal((await api(server.origin,"me","mafia_session="+token)).profile,null);
  for(const table of ["aqua_support_threads","aqua_support_messages","aqua_results","aqua_friends","aqua_messages","aqua_admin_actions"]){
    const result=await admin.query("SELECT count(*)::int AS count FROM "+schema+"."+table);
    assert.equal(result.rows[0].count,1,table);
  }
  assert.equal((await admin.query("SELECT count(*)::int AS count FROM "+schema+".aqua_rooms")).rows[0].count,0);
  assert.equal((await admin.query("SELECT count(*)::int AS count FROM "+schema+".aqua_sessions WHERE player_id=$1",[guest])).rows[0].count,0);
});

test("Approved level 100 grant affects only the existing registered VIP and preserves higher XP", {
  skip: !process.env.MAFIA_TEST_DATABASE_URL, timeout: 30000
}, async t => {
  const source=new URL(process.env.MAFIA_TEST_DATABASE_URL);
  const admin=new Pool({connectionString:source.toString()});
  const schema="aqua_test_"+randomUUID().replaceAll("-","");
  await admin.query("CREATE SCHEMA "+schema);
  source.searchParams.set("options","-c search_path="+schema);
  let server=await startServer(source.toString());
  t.after(async()=>{await server.stop();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
  const normal=await api(server.origin,"register",null,{name:"LevelControl",password:"test-pass-123"});
  const id="AQ-CED3CC89",xp=require("../public/progression-rules").xpForLevel(100);
  await admin.query("INSERT INTO "+schema+".aqua_players(id,name,login_name,password_hash,xp,wins,losses,royal_vip) SELECT $1,'LevelTarget','leveltarget',password_hash,4400,7,3,true FROM "+schema+".aqua_players WHERE id=$2",[id,normal.profile.id]);
  await server.stop();server=await startServer(source.toString());
  const read=async()=> (await admin.query("SELECT xp,wins,losses,royal_vip FROM "+schema+".aqua_players WHERE id=$1",[id])).rows[0];
  assert.deepEqual(await read(),{xp,wins:7,losses:3,royal_vip:true});
  assert.equal((await api(server.origin,"me",normal.cookie)).profile.xp,0);
  await admin.query("UPDATE "+schema+".aqua_players SET xp=$2 WHERE id=$1",[id,xp+10]);
  await server.stop();server=await startServer(source.toString());
  assert.deepEqual(await read(),{xp:xp+10,wins:7,losses:3,royal_vip:true});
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
  await api(server.origin,"guest",null,{name:"Visitor1"},403);
  const guestId="AQ-"+randomBytes(4).toString("hex").toUpperCase();
  const guestToken=randomBytes(32).toString("hex"),guestCookie="mafia_session="+guestToken;
  await admin.query("INSERT INTO "+schema+".aqua_players(id,name) VALUES($1,$2)",[guestId,"Legacy guest"]);
  await admin.query("INSERT INTO "+schema+".aqua_sessions(token_hash,player_id,expires_at) VALUES($1,$2,$3)",[createHash("sha256").update(guestToken).digest("hex"),guestId,new Date(Date.now()+60000)]);
  assert.equal((await api(server.origin,"me",guestCookie)).profile,null);
  await api(server.origin,"support/me",guestCookie,undefined,401);
  await assert.rejects(connect(server.origin,guestCookie),/401/);
  const a = await api(server.origin, "register", guestCookie, { name: "Anas1", password });
  assert.equal(a.profile.id, guestId);
  assert.equal((await api(server.origin, "me", guestCookie)).profile, null);
  const b = await api(server.origin, "register", null, { name: "Sara1", password });
  accounts.push(a, b);
  for (const name of ["Zaid01", "Noor01", "Layla1", "Taim01"])
    accounts.push(await api(server.origin, "register", null, { name, password }));
  const { id: aid } = a.profile, { id: bid } = b.profile;
  const other = await api(server.origin, "register", null, { name: "Omar1", password: "abc123" });
  await api(server.origin, "login", null, { name: aid, password: randomUUID() }, 401);
  assert.equal((await api(server.origin, "login", null, { name: aid, password })).profile.id, aid);
  const dossier=await api(server.origin,"players/"+bid,a.cookie);
  assert.equal(dossier.name,"Sara1");
  const {pact:dossierPact,city:dossierCity,...oldDossier}=dossier.profile;
  assert.deepEqual(oldDossier,{xp:0,wins:0,losses:0,royalVip:false,avatar:null,frameStyle:"classic",family:null});
  assert.equal(dossierPact.tier,0);
  assert.deepEqual(dossierCity,{equipped:{},reputation:{respect:0,teamwork:0}});
  assert.equal(dossierPact.maxTier,25);
  assert.equal((await api(server.origin,"me",a.cookie)).profile.pact.tier,0);
  assert.ok(!("password_hash" in dossier)&&!("login_name" in dossier)&&!("role" in dossier));
  await api(server.origin,"players/"+bid,null,undefined,401);
  await api(server.origin,"profile/avatar",a.cookie,{avatar:"<script>"},400);
  await api(server.origin,"profile/avatar",null,{avatar:"invalid"},401);
  const jpeg="data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzKiiivWPFP//Z";
  await api(server.origin,"profile/avatar",b.cookie,{avatar:jpeg},204);
  assert.equal((await api(server.origin,"players/"+bid,a.cookie)).profile.avatar,jpeg);
  assert.equal((await api(server.origin,"me",b.cookie)).profile.avatar,jpeg);
  const target = "friends/" + bid;
  await api(server.origin, target + "/request", a.cookie, {}, 204);
  await api(server.origin, target + "/accept", a.cookie, {}, 409);
  assert.equal((await api(server.origin, "friends", b.cookie)).incoming[0].id, aid);
  await api(server.origin, "messages/" + aid, b.cookie, undefined, 403);
  await api(server.origin, "friends/" + aid + "/accept", b.cookie, {}, 204);
  assert.equal((await api(server.origin, "friends", a.cookie)).friends[0].id, bid);
  assert.equal((await api(server.origin,"players/"+bid,a.cookie)).relation,"friend");
  assert.equal((await api(server.origin,"players/"+aid,b.cookie)).relation,"friend");
  const message = { text: "موعد المباراة اليوم", clientId: randomUUID() };
  await api(server.origin, "messages/" + bid, a.cookie, message, 204);
  await api(server.origin, "messages/" + bid, a.cookie, message, 204);
  assert.equal((await api(server.origin, "messages/" + aid, b.cookie)).messages.length, 1);
  await api(server.origin, "messages/" + aid, other.cookie, undefined, 403);
  // Administrative control requires the exact registered owner, never a lookalike or ordinary account.
  await api(server.origin, "admin/players", other.cookie, undefined, 403);
  await api(server.origin, "admin/players", accounts[2].cookie, undefined, 403);
  await admin.query("INSERT INTO " + schema + ".aqua_players(id,name,login_name,password_hash) SELECT $1,$2,$3,password_hash FROM " + schema + ".aqua_players WHERE id=$4", ["AQ-0B4A5585","SVQPRO","svqpro",other.profile.id]);
  const owner = await api(server.origin, "login", null, { name: "AQ-SVQPRO", password: "abc123" });
  // Support conversations are private to the session and the canonical owner.
  await api(server.origin,"support/me",null,undefined,401);
  await api(server.origin,"support/inbox",a.cookie,undefined,403);
  const supportMsg={body:"مشكلة في الصوت",topic:"bug",clientId:randomUUID()};
  await api(server.origin,"support/me",a.cookie,supportMsg,204);
  await api(server.origin,"support/me",a.cookie,supportMsg,204);
  await api(server.origin,"support/me",b.cookie,{body:"رسالة خاصة ثانية",topic:"support",clientId:randomUUID()},204);
  await api(server.origin,"support/me",accounts[2].cookie,{body:"رسالة حساب ثالث",topic:"support",clientId:randomUUID()},204);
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
  assert.equal(directory.counts.registered, 8);
  assert.equal(directory.counts.guests, 0);
  assert.ok(directory.players.some(p=>p.id===other.profile.id));
  assert.ok(directory.players.every(p=>!("password_hash" in p)&&!("session" in p)));
  const targetAdmin = "admin/players/" + other.profile.id + "/moderate";
  await api(server.origin, targetAdmin, a.cookie, {action:"ban_play"}, 403);
  await api(server.origin, "admin/players/AQ-SVQPRO/moderate", owner.cookie, {action:"suspend"}, 403);
  const former = await connect(server.origin, other.cookie);
  t.after(()=>former.ws.terminate());
  former.send("create_room",{roomPassword:"A1B2",settings:{maxPlayers:6}});
  await former.next(state(()=>true));
  await api(server.origin, targetAdmin, owner.cookie, {action:"ban_play"});
  const evicted=await former.next(m=>m.type==="play_moderation");
  assert.equal(evicted.blocked,true);
  former.send("create_room",{roomPassword:"A1B2",settings:{maxPlayers:6}});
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
  sockets[0].send("create_room", { roomPassword:"A1B2", settings: { maxPlayers: 6 } });
  const { room: created } = await sockets[0].next(state(r => r.phase === "lobby"));
  const roomId = created.id;
  for (const socket of sockets.slice(1)) {
    socket.send("join_room", { roomId, roomPassword:"a1b2" });
    await socket.next(state(r => r.id === roomId));
  }
  sockets[0].send("chat", { message: "أهلاً بالطاولة" });
  await sockets[0].next(state(r => r.chat.length === 1));
  sockets[0].send("start_game");await sockets[0].next(m=>m.type==="error");
  for(const socket of sockets)socket.send("set_ready",{ready:true});
  await sockets[0].next(state(r=>r.players.length===sockets.length&&r.players.every(p=>p.ready)));
  sockets[0].send("start_game");
  const night = await Promise.all(sockets.map(s => s.next(state(r => r.phase === "night"))));
  // Six-player tables have the Sheikh (sniper), not the assistant (mafia).
  const mafia = night.findIndex(msg => msg.room.myRole === "sniper");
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
  const doctor=night.findIndex(m=>m.room.myRole==="doctor"), citizenSniper=night.findIndex(m=>m.room.myRole==="citizen_sniper"),elder=night.findIndex(m=>m.room.myRole==="elder");
  await sockets[mafia].next(state(r=>r.nightStep==="kill"));
  sockets[mafia].send("night_action",{action:"kill",targetId:accounts[victim].profile.id});
  await sockets[doctor].next(state(r=>r.nightStep==="protect"));
  sockets[doctor].send("night_action",{action:"protect",targetId:accounts[victim].profile.id});
  await sockets[citizenSniper].next(state(r=>r.nightStep==="citizen_shot"));
  sockets[citizenSniper].send("night_action",{action:"citizen_shot",defer:true});
  const reports=await Promise.all(sockets.map(socket=>socket.next(state(r=>r.phase==="recap"))));
  assert(reports.every(m=>!m.room.canSpeak&&!m.room.canCamera&&!m.room.speakerId&&m.room.myNightAction===null));
  assert(reports.every(m=>JSON.stringify(m.room.nightReport)===JSON.stringify(reports[0].room.nightReport)));
  assert.equal(reports[0].room.nightReport.steps[0].key,"mafia_protected");
  assert.equal(reports[0].room.nightReport.steps[1].key,"doctor_saved");
  assert.equal(reports[0].room.nightReport.steps[2].key,"shot_none");
  assert.equal(reports[0].room.nightReport.steps.at(-1).key,"no_elimination");
  assert(!JSON.stringify(reports[0].room.nightReport).includes(accounts[doctor].profile.id));
  const discussions=await Promise.all(sockets.map(socket=>socket.next(state(r=>r.phase==="discussion"))));
  assert.equal(discussions[citizenSniper].room.shotUsed,false);
  assert.ok(discussions[0].room.players.every(p=>p.alive));
  sockets[elder].send("reveal_elder");
  await sockets[elder].next(state(r=>r.elderRevealed));
  assert.equal(discussions.filter(m=>m.room.canSpeak).length,1);
  await Promise.all(sockets.map(socket=>socket.next(state(r=>r.phase==="day"))));
  sockets[mafia].send("vote",{abstain:true,round:1,phase:"day"});
  const abstained=await sockets[mafia].next(state(r=>r.phase==="day"&&r.myVoteCast));
  assert.equal(abstained.room.myVoteTarget,null);
  sockets[elder].send("vote",{targetId:accounts[mafia].profile.id,round:1,phase:"day"});
  const weighted=(await sockets[elder].next(state(r=>r.phase==="day"&&r.myVoteCast))).room;
  assert.equal(weighted.voteCounts[accounts[mafia].profile.id],3);
  for (const [i, socket] of sockets.entries()) if(i!==mafia&&i!==elder)
    socket.send("vote", { targetId: accounts[mafia].profile.id,round:1,phase:"day" });
  const defense=(await sockets[mafia].next(state(r=>r.phase==="defense"))).room;
  assert.equal(defense.speakerId,accounts[mafia].profile.id);
  assert.equal(defense.canSpeak,true);
  assert.ok(defense.players.find(p=>p.id===accounts[mafia].profile.id).alive);
  assert.equal(defense.defenseCandidates.length,1);
  const revote=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="day"&&r.ballotStage===2))));
  assert.ok(revote.every(m=>!m.room.myVoteCast&&m.room.voteCandidates===null));
  sockets[elder].send("vote",{targetId:accounts[mafia].profile.id,round:1,phase:"day",ballot:1});
  await sockets[elder].next(m=>m.type==="error");
  for(const [i,socket] of sockets.entries())socket.send("vote",i===mafia?{abstain:true,ballot:2}:{targetId:accounts[mafia].profile.id,ballot:2});
  const ballotReveal=await sockets[0].next(state(r=>r.phase==="recap"&&r.nightReport?.kind==="ballot"));
  assert.equal(ballotReveal.room.players.find(p=>p.id===accounts[mafia].profile.id).alive,true);
  const result=await sockets[0].next(state(r => r.phase === "ended" && r.winner === "town"));
  assert.ok(result.room.players.every(p=>p.revealedRole));
  assert.equal(result.room.phaseEndsAt,null);
  sockets[0].send("chat", { message: "نهاية الجولة" });
  await sockets[0].next(state(r => r.chat.length === 2));
  await server.stop();
  server = await startServer(source.toString());
  for (const [i, account] of accounts.entries()) {
    const { profile } = await api(server.origin, "me", account.cookie);
    const {rows:[{event_multiplier:mult}]}=await admin.query("SELECT event_multiplier FROM "+schema+".aqua_results WHERE player_id=$1",[account.profile.id]);
    assert.equal(profile.xp, (i === mafia ? 15 : 50)*mult);
    assert.equal(profile.wins, i === mafia ? 0 : 1);
    assert.equal(profile.losses, i === mafia ? 1 : 0);
    assert.equal(profile.pact.points,(i===mafia?10:15)*mult);
    assert.equal(profile.pact.tier,require("../pact").progress(profile.pact.points).tier);
    assert.equal(profile.city.coins,(i===mafia?8:15)+(result.room.matchSummary?.mvp?.id===account.profile.id?15:0));
  }
  const history=await api(server.origin,"progression",a.cookie);
  assert.ok(history.history[0].archived);
  const archive=await api(server.origin,"progression/history/"+history.history[0].game_id,a.cookie);
  assert.equal(archive.winner,"town");assert.equal(archive.players.length,6);assert.ok(archive.players.every(p=>p.role&&!p.id));
  const outsider=await api(server.origin,"register",null,{name:"ArchiveVisitor",password:"test-pass-123"});
  await api(server.origin,"progression/history/"+history.history[0].game_id,outsider.cookie,undefined,404);
  const pact=await api(server.origin,"pact",a.cookie);
  assert.equal(pact.rewards.length,25);
  assert.ok(pact.tier>=1);
  const beforeXp=(await api(server.origin,"me",a.cookie)).profile.xp;
  const claimed=await api(server.origin,"pact/claim",a.cookie,{season:pact.season,tier:1});
  assert.equal(claimed.reward,25);
  await api(server.origin,"pact/claim",a.cookie,{season:pact.season,tier:1},409);
  assert.equal((await api(server.origin,"me",a.cookie)).profile.xp,beforeXp+25);
  await api(server.origin, "logout", b.cookie, {}, 204);
  assert.equal((await api(server.origin, "me", b.cookie)).profile, null);
});

test("Family chat membership and season query use the real database", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000}, async t=>{
  const server=await isolatedDatabase(t), password="test-password";
  const a=await api(server.origin,"register",null,{name:"ClanOwner",password});
  const b=await api(server.origin,"register",null,{name:"ClanMember",password});
  const other=await api(server.origin,"register",null,{name:"OtherClan",password});
  await api(server.origin,"community/clans",a.cookie,{action:"create",name:"Night Lords",emblem:"♠"});
  const community=await api(server.origin,"community",a.cookie);
  const clanId=community.membership.id, route="community/clan-chat", read=route+"?clanId="+clanId;
  assert.equal(community.myRank,null);assert.deepEqual(community.leaders,[]);
  assert.deepEqual((await api(server.origin,read,a.cookie)).messages,[]);
  await api(server.origin,read,null,undefined,401);
  await api(server.origin,read,b.cookie,undefined,403);
  await api(server.origin,route,a.cookie,{clanId,body:"Earlier message"});
  await api(server.origin,"community/clans",b.cookie,{action:"join",clanId});
  assert.deepEqual((await api(server.origin,read,b.cookie)).messages,[]);
  await api(server.origin,route,b.cookie,{clanId,body:"hello fuck"});
  const received=(await api(server.origin,read,a.cookie)).messages;
  assert.equal(received.length,2);assert.equal(received[1].body,"hello ****");assert.equal(received[1].self,false);
  assert.equal((await api(server.origin,read,b.cookie)).messages[0].self,true);
  await api(server.origin,route,other.cookie,{clanId,body:"not a member"},403);
  await api(server.origin,"community/clans",a.cookie,{action:"kick",target:b.profile.id});
  await api(server.origin,read,b.cookie,undefined,403);
  await api(server.origin,route,b.cookie,{clanId,body:"not allowed"},403);
  await api(server.origin,"community/clans",b.cookie,{action:"join",clanId});
  assert.deepEqual((await api(server.origin,read,b.cookie)).messages,[]);
});

test("Twelve-player roles: rescue, silencing, one-shot citizen sniper, elder and Mafia succession", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:100000}, async t=>{
  const server=await isolatedDatabase(t);
  const accounts=[];for(let i=0;i<12;i++)accounts.push(await api(server.origin,"register",null,{name:"Player"+(i+10),password:"test-pass-123"}));
  const sockets=await Promise.all(accounts.map(p=>connect(server.origin,p.cookie)));
  t.after(()=>sockets.forEach(s=>s.ws.terminate()));
  sockets[0].send("create_room",{roomPassword:"A1B2",settings:{maxPlayers:12}});
  const roomId=(await sockets[0].next(state(r=>r.phase==="lobby"))).room.id;
  for(const socket of sockets.slice(1)){socket.send("join_room",{roomId,roomPassword:"a1b2"});await socket.next(state(r=>r.id===roomId));}
  sockets[0].send("start_game");await sockets[0].next(m=>m.type==="error");
  for(const socket of sockets)socket.send("set_ready",{ready:true});
  await sockets[0].next(state(r=>r.players.length===sockets.length&&r.players.every(p=>p.ready)));
  sockets[0].send("start_game");
  const start=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="night"))));
  const index=role=>start.findIndex(m=>m.room.myRole===role),id=i=>accounts[i].profile.id;
  const mafia=index("mafia"),silencer=index("silencer"),sniper=index("sniper"),doctor=index("doctor"),citizenSniper=index("citizen_sniper"),elder=index("elder");
  assert.ok([mafia,silencer,sniper,doctor,citizenSniper,elder].every(i=>i>=0));
  assert.equal(index("detective"),-1);
  assert.equal(start[mafia].room.mediaIds.length,2);
  assert.equal(start[doctor].room.nightVisible,false);
  assert.equal(start[doctor].room.mediaIds.length,0);
  const citizens=start.map((m,i)=>m.room.myRole==="citizen"?i:-1).filter(i=>i>=0);
  await sockets[silencer].next(state(r=>r.nightStep==="silence"));
  sockets[silencer].send("night_action",{action:"silence",targetId:id(citizens[0])});
  const kill=(await sockets[sniper].next(state(r=>r.nightStep==="kill"))).room;
  assert.equal(kill.mediaIds.length,0);
  sockets[sniper].send("night_action",{action:"kill",targetId:id(citizens[1])});
  await sockets[doctor].next(state(r=>r.nightStep==="protect"));
  sockets[doctor].send("night_action",{action:"protect",targetId:id(citizens[1])});
  await sockets[citizenSniper].next(state(r=>r.nightStep==="citizen_shot"));
  sockets[citizenSniper].send("night_action",{action:"citizen_shot",targetId:id(sniper)});
  const recap=(await sockets[doctor].next(state(r=>r.phase==="recap"))).room;
  assert.equal(recap.players.find(p=>p.id===id(sniper)).alive,true);
  assert.equal(recap.players.find(p=>p.id===id(sniper)).revealedRole,undefined);
  assert.equal(recap.canSpeak,false);
  const discussion=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="discussion"))));
  assert.equal(discussion[citizenSniper].room.shotUsed,true);
  assert.equal(discussion[doctor].room.players.find(p=>p.id===id(citizens[1])).alive,true);
  assert.equal(discussion[doctor].room.players.find(p=>p.id===id(sniper)).revealedRole,"sniper");
  assert.equal(discussion[citizens[0]].room.canSpeak,false);
  assert.equal(discussion[citizens[0]].room.players.find(p=>p.id===id(citizens[0])).silenced,true);
  assert.equal(discussion.filter(m=>m.room.canSpeak&&!m.room.spectator).length,1);
  assert.equal(discussion[sniper].room.spectator,true);
  assert.equal(discussion[sniper].room.mediaIds.length,0);
  sockets[sniper].send("chat",{message:"رسالة خاصة بالمقصيين"});
  const privateChat=await sockets[sniper].next(state(r=>r.spectatorChat?.length===1));
  assert.equal(privateChat.room.spectatorChat[0].message,"رسالة خاصة بالمقصيين");
  const livingUpdate=await sockets[doctor].next(state(r=>r.phase==="discussion"&&r.spectatorChat?.length===0));
  assert.ok(!JSON.stringify(livingUpdate.room).includes("رسالة خاصة بالمقصيين"));
  sockets[silencer].send("reveal_elder");await sockets[silencer].next(m=>m.type==="error");
  sockets[elder].send("reveal_elder");await sockets[elder].next(state(r=>r.elderRevealed));
  await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="day"))));
  sockets[elder].send("vote",{targetId:id(citizens[2])});
  const voted=(await sockets[elder].next(state(r=>r.phase==="day"&&r.myVoteCast))).room;
  assert.equal(voted.voteCounts[id(citizens[2])],3);
  sockets[elder].send("vote",{targetId:id(mafia)});await sockets[elder].next(m=>m.type==="error");
  const tiedVoters=start.map((_,i)=>i).filter(i=>![elder,sniper,citizens[0]].includes(i)).slice(0,3);
  for(const [i,socket] of sockets.entries())if(i!==elder&&i!==sniper)socket.send("vote",tiedVoters.includes(i)?{targetId:id(citizens[0]),ballot:1}:{abstain:true,ballot:1});
  const mutedDefense=(await sockets[citizens[0]].next(state(r=>r.phase==="defense"&&r.speakerId===id(citizens[0])))).room;
  assert.equal(mutedDefense.canSpeak,false);assert.equal(mutedDefense.canDefendText,true);
  assert.deepEqual(new Set(mutedDefense.defenseCandidates),new Set([id(citizens[0]),id(citizens[2])]));
  assert.equal(mutedDefense.voteCounts[id(citizens[0])],3);
  const otherDefense=(await sockets[citizens[2]].next(state(r=>r.phase==="defense"&&r.speakerId===id(citizens[2])))).room;
  assert.equal(otherDefense.canSpeak,true);
  const runoff=await Promise.all(sockets.map(s=>s.next(state(r=>r.phase==="day"&&r.ballotStage===3))));
  assert.deepEqual(new Set(runoff[elder].room.voteCandidates),new Set([id(citizens[0]),id(citizens[2])]));
  sockets[elder].send("vote",{targetId:id(mafia),ballot:3});await sockets[elder].next(m=>m.type==="error");
  for(const [i,socket] of sockets.entries())if(i!==sniper)socket.send("vote",i===elder?{targetId:id(citizens[2]),ballot:3}:{abstain:true,ballot:3});
  await sockets[silencer].next(state(r=>r.round===2&&r.nightStep==="silence"));
  sockets[silencer].send("night_action",{action:"silence",targetId:id(citizens[0])});
  const assistant=(await sockets[mafia].next(state(r=>r.round===2&&r.nightStep==="kill"))).room;
  assert.equal(assistant.myNightAction,"kill");
  sockets[mafia].send("night_action",{action:"kill",defer:true});
  await sockets[doctor].next(state(r=>r.round===2&&r.nightStep==="protect"));
  sockets[doctor].send("night_action",{action:"protect",targetId:id(doctor)});
  const second=(await sockets[citizenSniper].next(state(r=>r.round===2&&r.phase==="discussion"))).room;
  assert.equal(second.shotUsed,true);
});

test("Solo training fills bots, runs private turns, and does not affect profile", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:100000}, async t=>{
  const server=await isolatedDatabase(t);
  const human=await api(server.origin,"register",null,{name:"Training1",password:"test-pass-123"});
  const other=await api(server.origin,"register",null,{name:"Visitor1",password:"test-pass-123"});
  const socket=await connect(server.origin,human.cookie), outsider=await connect(server.origin,other.cookie);
  t.after(()=>{socket.ws.terminate();outsider.ws.terminate();});
  socket.send("create_training",{settings:{maxPlayers:6},role:"citizen_sniper"});
  const lobby=(await socket.next(state(r=>r.training&&r.phase==="lobby"))).room;
  assert.equal(lobby.players.length,6);assert.equal(lobby.players.filter(p=>p.bot).length,5);assert.equal(lobby.mediaIds.length,0);
  outsider.send("join_room",{roomId:lobby.id});await outsider.next(m=>m.type==="error");
  socket.send("start_game");
  const night=(await socket.next(state(r=>r.phase==="night"))).room;
  assert.equal(night.myRole,"citizen_sniper");
  const shot=(await socket.next(state(r=>r.nightStep==="citizen_shot"))).room;
  socket.send("night_action",{action:"citizen_shot",defer:true,round:1,phase:"night"});
  const morning=(await socket.next(state(r=>r.phase==="discussion"))).room;
  assert.equal(morning.shotUsed,false);
  assert.equal(morning.players.find(p=>p.id===human.profile.id).alive,true);
  if(morning.canSpeak)socket.send("training_end_turn");
  const day=(await socket.next(state(r=>r.phase==="day"))).room;
  const vote=(await socket.next(state(r=>r.phase==="day"&&r.voteCount>0))).room;
  assert.ok(vote.voteCount>=1);
  socket.send("vote",{targetId:day.players.find(p=>p.alive&&p.bot).id});
  for(let stage=1;stage<3;){
    const update=(await socket.next(state(r=>r.phase==="ended"||r.round===2||r.phase==="day"&&r.ballotStage>stage))).room;
    if(update.phase==="ended"||update.round===2)break;
    stage=update.ballotStage;
    const candidate=update.players.find(p=>p.bot&&p.alive&&(!update.voteCandidates||update.voteCandidates.includes(p.id)));
    socket.send("vote",candidate?{targetId:candidate.id,ballot:stage}:{abstain:true,ballot:stage});
    if(stage===3){await socket.next(state(r=>r.phase==="ended"||r.round===2));break;}
  }
  socket.send("training_restart");
  const restarted=(await socket.next(state(r=>r.training&&r.phase==="night"&&r.round===1))).room;
  assert.equal(restarted.myRole,"citizen_sniper");assert.equal(restarted.shotUsed,false);
  assert.ok(restarted.players.every(p=>p.alive));
  assert.equal((await api(server.origin,"me",human.cookie)).profile.xp,0);
  socket.send("leave_room");
  outsider.send("join_room",{roomId:lobby.id});await outsider.next(m=>m.type==="error");
});

test("Aqua City real database: durable rewards, cosmetics, gifts, ratings and weekly podium", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{
 const source=new URL(process.env.MAFIA_TEST_DATABASE_URL),admin=new Pool({connectionString:source.toString()}),schema="aqua_test_"+randomUUID().replaceAll("-","");
 await admin.query("CREATE SCHEMA "+schema);source.searchParams.set("options","-c search_path="+schema);
 const server=await startServer(source.toString());
 t.after(async()=>{await server.stop();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
 const db=new Pool({connectionString:source.toString()});t.after(()=>db.end());
 const [a,b,c]=await Promise.all(["CityAlpha","CityBravo","CityCharlie"].map(name=>api(server.origin,"register",null,{name,password:"secret-pass"})));
 const aid=a.profile.id,bid=b.profile.id,cid=c.profile.id;
 await api(server.origin,"city",null,undefined,401);
 for(let i=0;i<25;i++){
  const game=randomUUID();
  await db.query("INSERT INTO aqua_results(game_id,player_id,won,finished_at,mvp) VALUES($1,$2,true,now(),true),($1,$3,false,now(),false)",[game,aid,bid]);
 }
 await db.query("INSERT INTO aqua_results(game_id,player_id,won,finished_at,abandoned) VALUES($1,$2,false,now(),true)",[randomUUID(),aid]);
 const city=await api(server.origin,"city",a.cookie);assert.equal(city.coins,375);
 const mission=city.missions.find(x=>x.id==="day-play");assert.ok(mission.ready);
 const claim=await api(server.origin,"city/mission",a.cookie,{id:mission.id,stamp:mission.stamp});assert.equal(claim.coins,395);
 await api(server.origin,"city/mission",a.cookie,{id:mission.id,stamp:mission.stamp},409);
 await api(server.origin,"city/buy",a.cookie,{sku:"noir-title",giftTo:cid},403);
 await api(server.origin,"friends/"+bid+"/request",a.cookie,{},204);
 await api(server.origin,"friends/"+aid+"/accept",b.cookie,{},204);
 await api(server.origin,"city/equip",a.cookie,{category:"title",sku:"noir-title"},403);
 const bought=await api(server.origin,"city/buy",a.cookie,{sku:"noir-title"});assert.equal(bought.coins,325);
 await api(server.origin,"city/buy",a.cookie,{sku:"noir-title"},409);
 const gift=await api(server.origin,"city/buy",a.cookie,{sku:"aqua-frame",giftTo:bid});assert.equal(gift.coins,175);
 const shop=await api(server.origin,"city/shop",b.cookie);assert.deepEqual(shop.owned,["aqua-frame"]);assert.equal(shop.coins,200);
 await api(server.origin,"city/equip",b.cookie,{category:"frame",sku:"aqua-frame"});
 const visitor=await api(server.origin,"players/"+bid,a.cookie);assert.equal(visitor.profile.city.equipped.frame.id,"aqua-frame");assert.ok(!("coins" in visitor.profile.city));
 // New wardrobe uses the same purchased inventory, permits only earned level tiers,
 // and persists independent ring/entry/title selections without charging coins.
 await api(server.origin,"bag",null,undefined,401);
 const bagBefore=await api(server.origin,"bag",b.cookie);assert.equal(bagBefore.slots.frame.active,"shop:aqua-frame");
 assert.ok(bagBefore.slots.frame.items.some(x=>x.id==="shop:aqua-frame"));
 await api(server.origin,"bag/equip",a.cookie,{category:"frame",choice:"shop:aqua-frame"},403);
 await api(server.origin,"bag/equip",b.cookie,{category:"ring",choice:"level:legendary"},403);
 await api(server.origin,"bag/equip",b.cookie,{category:"ring",choice:"shop:aqua-frame"},400);
 await db.query("UPDATE aqua_players SET xp=$2 WHERE id=$1",[bid,require("../public/progression-rules").xpForLevel(45)]);
 await api(server.origin,"bag/equip",b.cookie,{category:"frame",choice:"level:gold"});
 await api(server.origin,"bag/equip",b.cookie,{category:"ring",choice:"level:aqua"});
 await api(server.origin,"bag/equip",b.cookie,{category:"title",choice:"level:classic"});
 await api(server.origin,"bag/equip",b.cookie,{category:"entry",choice:"level:crimson"});
 const bagProfile=(await api(server.origin,"me",b.cookie)).profile;
 assert.equal(bagProfile.frame_style,"gold");assert.equal(bagProfile.ring_style,"aqua");assert.equal(bagProfile.title_style,"classic");assert.equal(bagProfile.entry_style,"crimson");
 const bagVisitor=(await api(server.origin,"players/"+bid,a.cookie)).profile;
 assert.equal(bagVisitor.ringStyle,"aqua");assert.equal(bagVisitor.entryStyle,"crimson");assert.equal(bagVisitor.titleStyle,"classic");
 assert.ok(!("bag_ring" in bagVisitor));
 const bagAfter=await api(server.origin,"bag",b.cookie);assert.equal(bagAfter.slots.ring.active,"level:aqua");assert.equal(bagAfter.slots.title.active,"level:classic");
 for(const category of ["ring","title","entry"])await api(server.origin,"bag/equip",b.cookie,{category,choice:"auto"});
 await api(server.origin,"bag/equip",b.cookie,{category:"frame",choice:"shop:aqua-frame"});
 await db.query("UPDATE aqua_players SET xp=0 WHERE id=$1",[bid]);
 assert.equal((await api(server.origin,"city/shop",b.cookie)).coins,200);

 await api(server.origin,"city/tournament",a.cookie,{});
 await api(server.origin,"city/tournament",a.cookie,{},409);
 const oldGame=randomUUID();
 await db.query("INSERT INTO aqua_city_tournament_entries(week,player_id,joined_at) VALUES((date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')::date-14),$1,(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')-interval '14 days') AT TIME ZONE 'Asia/Dubai')",[aid]);
 await db.query("INSERT INTO aqua_results(game_id,player_id,won,finished_at) VALUES($1,$2,true,(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')-interval '13 days') AT TIME ZONE 'Asia/Dubai')",[oldGame,aid]);
 const comp=await api(server.origin,"city/competition",a.cookie);assert.equal(comp.joined,true);assert.ok(Array.isArray(comp.clans));
 const after=await api(server.origin,"city",a.cookie);assert.equal(after.coins,540);
 assert.equal((await api(server.origin,"city",a.cookie)).coins,540);
 const newer=await api(server.origin,"city/buy",a.cookie,{sku:"steel-frame"});assert.equal(newer.coins,360);
 await api(server.origin,"city/equip",a.cookie,{category:"frame",sku:"steel-frame"});
 const ownedAfter=(await api(server.origin,"city/shop",a.cookie)).owned;
 assert.ok(ownedAfter.includes("noir-title")&&ownedAfter.includes("steel-frame"));
 assert.equal((await api(server.origin,"me",a.cookie)).profile.city.equipped.frame.id,"steel-frame");
 // New collection cosmetics use the same server-owned inventory, balances, and equipment.
 const catalog=(await api(server.origin,"city/shop",a.cookie)).items;
 for(const type of ["title","frame","entry"])assert.equal(catalog.filter(i=>i.type===type).length,12);
 const newEntry=await api(server.origin,"city/buy",a.cookie,{sku:"alley-entry"});assert.equal(newEntry.coins,300);
 await api(server.origin,"city/equip",a.cookie,{category:"entry",sku:"alley-entry"});
 const newFrame=await api(server.origin,"city/buy",a.cookie,{sku:"bronze-frame"});assert.equal(newFrame.coins,255);
 await api(server.origin,"bag/equip",a.cookie,{category:"frame",choice:"shop:bronze-frame"});
 const expandedProfile=(await api(server.origin,"me",a.cookie)).profile;
 assert.equal(expandedProfile.city.equipped.entry.id,"alley-entry");assert.equal(expandedProfile.city.equipped.frame.id,"bronze-frame");

 const ratings=await api(server.origin,"city/ratings",a.cookie);assert.ok(ratings.players.length);
 const rating=ratings.players.find(x=>x.id===bid);
 await api(server.origin,"city/rating",a.cookie,{gameId:rating.gameId,target:cid,kind:"respect"},409);
 await api(server.origin,"city/rating",a.cookie,{gameId:rating.gameId,target:bid,kind:"respect"});
 await api(server.origin,"city/rating",a.cookie,{gameId:rating.gameId,target:bid,kind:"teamwork"},409);
 assert.equal((await api(server.origin,"players/"+bid,a.cookie)).profile.city.reputation.respect,1);
 assert.equal((await api(server.origin,"city/watch",a.cookie)).peers[0].publicId,bid);
 await api(server.origin,"city/watch/"+bid,a.cookie,undefined,404);
 // Family war results and attendance rewards are durable and idempotent.
 await api(server.origin,"community/clans",a.cookie,{action:"create",name:"Gold Family",emblem:"♠"});
 const family=(await api(server.origin,"community",a.cookie)).membership.id;
 await db.query("INSERT INTO aqua_family_points(game_id,player_id,clan_id,clan_name,emblem,finished_at,points) VALUES($1,$2,$3,'Gold Family','♠',(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')-interval '1 day') AT TIME ZONE 'Asia/Dubai',3)",[randomUUID(),aid,family]);
 const battle=await api(server.origin,"city/competition",a.cookie);
 assert.equal(battle.familyPodium[0].name,"Gold Family");
 await api(server.origin,"city/competition",a.cookie);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM aqua_city_ledger WHERE player_id=$1 AND ref LIKE 'family-war:%'",[aid])).rows[0].n,1);
 const daily=await api(server.origin,"progression/daily",a.cookie,{});assert.equal(daily.coins,5);assert.equal(daily.streak,1);
 await api(server.origin,"progression/daily",a.cookie,{},409);
 await db.query("UPDATE aqua_players SET daily_reward_date=(now() AT TIME ZONE 'Asia/Dubai')::date-1,daily_reward_streak=6 WHERE id=$1",[bid]);
 const streak=await api(server.origin,"progression/daily",b.cookie,{});assert.equal(streak.coins,25);assert.equal(streak.streak,7);
 assert.equal((await api(server.origin,"city/ratings",a.cookie)).conduct.score,100);

 await api(server.origin,"city/watch/"+cid,a.cookie,undefined,403);
 assert.ok((await api(server.origin,"city/news",a.cookie)).event);
});

test("Private room passcode protects new joins and preserves authorized reconnects", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000}, async t=>{
  const server=await isolatedDatabase(t);
  const host=await api(server.origin,"register",null,{name:"RoomHost",password:"test-pass-123"});
  const guest=await api(server.origin,"register",null,{name:"RoomGuest",password:"test-pass-123"});
  const stranger=await api(server.origin,"register",null,{name:"RoomStranger",password:"test-pass-123"});
  const a=await connect(server.origin,host.cookie),b=await connect(server.origin,guest.cookie),c=await connect(server.origin,stranger.cookie);
  t.after(()=>[a,b,c].forEach(s=>s.ws.terminate()));
  a.send("create_room",{settings:{maxPlayers:6}});
  await a.next(m=>m.code==="ROOM_PASSWORD_FORMAT");
  a.send("create_room",{settings:{maxPlayers:6},roomPassword:"١٢٣٤"});
  await a.next(m=>m.code==="ROOM_PASSWORD_FORMAT");
  a.send("create_room",{settings:{maxPlayers:6},roomPassword:"Q7X9"});
  const created=await a.next(state(r=>r.phase==="lobby")),roomId=created.room.id;
  assert.equal(created.room.settings.private,true);
  assert.doesNotMatch(JSON.stringify(created),/Q7X9|passwordGuard|"hash"|"salt"/);
  b.send("world_list");
  assert.ok(!(await b.next(m=>m.type==="world_state")).world.publicRooms.some(r=>r.id===roomId));
  b.send("join_room",{roomId});
  await b.next(m=>m.code==="ROOM_PASSWORD_REQUIRED");
  b.send("join_room",{roomId,roomPassword:"0000"});
  await b.next(m=>m.code==="ROOM_PASSWORD_INVALID");
  b.send("join_room",{roomId,roomPassword:"q7x9"});
  const joined=await b.next(state(r=>r.id===roomId&&r.players.length===2));
  assert.doesNotMatch(JSON.stringify(joined),/Q7X9|q7x9|passwordGuard|"hash"|"salt"/);
  // A second authenticated connection can resume an existing seat without the secret.
  const resumed=await connect(server.origin,guest.cookie);t.after(()=>resumed.ws.terminate());
  resumed.send("join_room",{roomId});
  await resumed.next(state(r=>r.id===roomId&&r.players.length===2));
  resumed.send("leave_room");
  await a.next(state(r=>r.id===roomId&&r.players.length===1));
  b.send("join_room",{roomId});
  await b.next(m=>m.code==="ROOM_PASSWORD_REQUIRED");
  a.send("invite_friend",{targetId:guest.profile.id});await a.next(m=>m.type==="error");
  await api(server.origin,"friends/"+guest.profile.id+"/request",host.cookie,{},204);
  await api(server.origin,"friends/"+host.profile.id+"/accept",guest.cookie,{},204);
  // Wait for the per-sender anti-spam window.
  await new Promise(r=>setTimeout(r,1300));
  a.send("invite_friend",{targetId:guest.profile.id});
  const invite=await b.next(m=>m.type==="room_invite");
  assert.doesNotMatch(JSON.stringify(invite),/Q7X9|passwordGuard/);
  c.send("join_room",{roomId,inviteToken:invite.token});await c.next(m=>m.type==="error");
  b.send("join_room",{roomId,inviteToken:invite.token});await b.next(state(r=>r.id===roomId&&r.players.length===2));
  b.send("leave_room");await a.next(state(r=>r.id===roomId&&r.players.length===1));
  b.send("join_room",{roomId,inviteToken:invite.token});await b.next(m=>m.type==="error");
  for(let i=0;i<5;i++){c.send("join_room",{roomId,roomPassword:"0000"});await c.next(m=>m.code==="ROOM_PASSWORD_INVALID");}
  c.send("join_room",{roomId,roomPassword:"Q7X9"});
  await c.next(m=>m.code==="ROOM_PASSWORD_RATE_LIMIT");
  c.send("quick_match");
  const publicRoom=await c.next(state(r=>!r.settings.private));
  b.send("join_room",{roomId:publicRoom.room.id});
  await b.next(state(r=>r.id===publicRoom.room.id&&r.players.length===2));
});

test("Essential lobby controls, host transfer, language matching and durable player safety", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:60000}, async t=>{
  const server=await isolatedDatabase(t);
  const accounts=[];for(let i=0;i<4;i++)accounts.push(await api(server.origin,"register",null,{name:"Essential"+i,password:"test-pass-123"}));
  const sockets=await Promise.all(accounts.map(p=>connect(server.origin,p.cookie)));
  t.after(()=>sockets.forEach(s=>s.ws.terminate()));
  const [a,b,c,d]=sockets,ids=accounts.map(p=>p.profile.id);
  a.send("quick_match",{settings:{maxPlayers:8,language:"tr",similarLevel:true}});
  const initial=(await a.next(state(r=>r.phase==="lobby"))).room;
  assert.equal(initial.settings.maxPlayers,8);assert.equal(initial.settings.language,"tr");assert.equal(initial.players[0].ready,false);
  for(const socket of [b,c,d]){socket.send("quick_match",{settings:{maxPlayers:8,language:"tr",similarLevel:true}});await socket.next(state(r=>r.id===initial.id));}
  a.send("set_ready",{ready:true});await a.next(state(r=>r.players.find(p=>p.id===ids[0]).ready));
  a.send("lobby_kick_vote",{targetId:ids[3]});await a.next(state(r=>r.lobby.counts[ids[3]]===1));
  b.send("lobby_kick_vote",{targetId:ids[3]});await d.next(m=>m.type==="room_removed");
  d.send("join_room",{roomId:initial.id});await d.next(m=>m.type==="error");
  a.send("leave_room");await b.next(state(r=>r.hostId===ids[1]&&r.players.length===2));
  // The exact same APIs work for private messages and blocks independently of rooms.
  await api(server.origin,"friends/"+ids[1]+"/request",accounts[0].cookie,{},204);
  let inbox=await api(server.origin,"notifications",accounts[1].cookie);
  assert.ok(inbox.pending.some(p=>p.kind==="friends"&&p.count===1));
  await api(server.origin,"friends/"+ids[0]+"/accept",accounts[1].cookie,{},204);
  await api(server.origin,"messages/"+ids[1],accounts[0].cookie,{text:"hello",clientId:randomUUID()},204);
  inbox=await api(server.origin,"notifications",accounts[1].cookie);
  assert.ok(inbox.events.some(e=>e.kind==="message"&&!e.read_at));
  await api(server.origin,"notifications/read",accounts[1].cookie,{});
  assert.equal((await api(server.origin,"notifications",accounts[1].cookie)).unread,0);
  await api(server.origin,"blocks",accounts[1].cookie,{target:ids[0],action:"block"});
  assert.equal((await api(server.origin,"blocks",accounts[1].cookie)).players[0].publicId,ids[0]);
  assert.equal((await api(server.origin,"friends",accounts[0].cookie)).friends.length,0);
  await api(server.origin,"messages/"+ids[1],accounts[0].cookie,{text:"blocked",clientId:randomUUID()},403);
  await api(server.origin,"friends/"+ids[1]+"/request",accounts[0].cookie,{},403);
  await api(server.origin,"blocks",accounts[1].cookie,{target:ids[0],action:"unblock"});
  await api(server.origin,"friends/"+ids[1]+"/request",accounts[0].cookie,{},204);
});

test("Mode eligibility and official two-leg roster, winner awards and private champions lounge", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:90000}, async t=>{
 const server=await isolatedDatabase(t),schema=server.testSchema,db=server.testAdmin;
 const users=[];for(let i=0;i<7;i++)users.push(await api(server.origin,"register",null,{name:"ModePlayer"+i,password:"test-pass-123"}));
 const ids=users.map(x=>x.profile.id),ownerId="AQ-0B4A5585";
 await db.query("INSERT INTO "+schema+".aqua_players(id,name,login_name,password_hash) SELECT $1,'SVQPRO','svqpro',password_hash FROM "+schema+".aqua_players WHERE id=$2",[ownerId,ids[6]]);
 const owner=await api(server.origin,"login",null,{name:"AQ-SVQPRO",password:"test-pass-123"});
 await db.query("UPDATE "+schema+".aqua_players SET xp=$1 WHERE id=$2",[require("../public/progression-rules").xpForLevel(45),ids[5]]);
 const sockets=await Promise.all(users.map(u=>connect(server.origin,u.cookie)));t.after(()=>sockets.forEach(s=>s.ws.terminate()));
 sockets[0].send("quick_match",{settings:{mode:"pro",maxPlayers:6}});await sockets[0].next(m=>m.type==="error");
 sockets[0].send("quick_match",{settings:{mode:"chaos",maxPlayers:6}});await sockets[0].next(m=>m.type==="error");
 sockets[5].send("quick_match",{settings:{mode:"pro",maxPlayers:6}});const pro=(await sockets[5].next(state(r=>r.settings.mode==="pro"))).room;
 sockets[0].send("join_room",{roomId:pro.id});await sockets[0].next(m=>m.type==="error");sockets[5].send("leave_room");
 sockets[5].send("quick_match",{settings:{mode:"chaos",maxPlayers:6}});const chaos=(await sockets[5].next(state(r=>r.settings.mode==="chaos"))).room;assert.ok(chaos.lobby.capacityPreview.includes("joker"));sockets[5].send("leave_room");
 const now=Date.now(),setup={action:"create",name:"Official Cup",rewardTitle:"Aqua Champion",seats:6,opens:new Date(now-1000).toISOString(),closes:new Date(now+3600000).toISOString(),starts:new Date(now+7200000).toISOString()};
 await api(server.origin,"official/admin",users[0].cookie,setup,403);
 const {id}=await api(server.origin,"official/admin",owner.cookie,setup);
 for(let side=0;side<2;side++){const members=ids.slice(side*3,side*3+3);await api(server.origin,"official/team",users[side*3].cookie,{id,action:"register",name:"Team "+side,members});for(let i=1;i<3;i++)await api(server.origin,"official/team",users[side*3+i].cookie,{id,action:"confirm"});}
 await api(server.origin,"official/admin",owner.cookie,{id,action:"close"});
 await api(server.origin,"official/admin",owner.cookie,{id,action:"launch"},409);
 await db.query("UPDATE "+schema+".aqua_official_tournaments SET registration_opens=now()-interval '3 hours',registration_closes=now()-interval '2 hours',starts_at=now()-interval '1 hour' WHERE id=$1",[id]);
 await api(server.origin,"official/admin",owner.cookie,{id,action:"launch"});
 sockets[6].send("join_official",{tournamentId:id});await sockets[6].next(m=>m.type==="error");
 for(let i=0;i<6;i++){sockets[i].send("join_official",{tournamentId:id});await sockets[i].next(state(r=>r.official?.id===id&&r.phase==="lobby"));}
 const room=(await sockets[0].next(state(r=>r.official?.id===id&&r.players.length===6))).room;
 sockets[6].send("join_room",{roomId:room.id});await sockets[6].next(m=>m.type==="error");
 for(let i=0;i<6;i++)sockets[i].send("set_ready",{ready:true});
 const firstHost=ids.indexOf(room.hostId);await sockets[firstHost].next(state(r=>r.official?.leg===1&&r.players.every(p=>p.ready)));
 sockets[firstHost].send("start_game");
 const first=await Promise.all(sockets.slice(0,6).map(s=>s.next(state(r=>r.official?.leg===1&&r.phase==="night"))));
 const mafiaRole=role=>["sniper","mafia","silencer"].includes(role);
 first.forEach((m,i)=>assert.equal(mafiaRole(m.room.myRole),i<3));
 for(let i=0;i<3;i++)sockets[i].send("leave_room");
 const firstEnd=(await sockets[3].next(state(r=>r.official?.leg===1&&r.phase==="ended"))).room;
 assert.equal(firstEnd.winner,"town");assert.deepEqual(firstEnd.official.score,[0,3]);
 const host2=ids.indexOf(firstEnd.hostId);sockets[host2].send("restart");await sockets[host2].next(state(r=>r.official?.leg===2&&r.phase==="lobby"));
 for(let i=0;i<3;i++){sockets[i].send("join_official",{tournamentId:id});await sockets[i].next(state(r=>r.official?.leg===2&&r.phase==="lobby"));}
 for(let i=0;i<6;i++)sockets[i].send("set_ready",{ready:true});
 await sockets[host2].next(state(r=>r.official?.leg===2&&r.players.length===6&&r.players.every(p=>p.ready)));
 sockets[host2].send("start_game");
 const second=await Promise.all(sockets.slice(0,6).map(s=>s.next(state(r=>r.official?.leg===2&&r.phase==="night"))));
 second.forEach((m,i)=>assert.equal(mafiaRole(m.room.myRole),i>=3));
 for(let i=0;i<3;i++)sockets[i].send("leave_room");
 const result=(await sockets[3].next(state(r=>r.official?.leg===2&&r.phase==="ended"))).room;
 assert.equal(result.official.finished,true);assert.equal(result.official.winner,1);
 for(let i=3;i<6;i++){const d=await api(server.origin,"official",users[i].cookie);assert.equal(d.award.title,"Aqua Champion");assert.ok(Date.parse(d.award.expiresAt)>Date.now()+6*86400000);}
 assert.equal((await api(server.origin,"official",users[0].cookie)).award,null);
 assert.equal((await api(server.origin,"players/"+ids[3],users[0].cookie)).profile.tournamentAward.title,"Aqua Champion");
 assert.ok(!("tournamentAward" in (await api(server.origin,"players/"+ids[0],users[3].cookie)).profile));
 sockets[3].send("leave_room");sockets[3].send("join_champions",{tournamentId:id});
 const lounge=(await sockets[3].next(state(r=>r.championLounge))).room;
 sockets[0].send("join_room",{roomId:lounge.id});await sockets[0].next(m=>m.type==="error");
});

test("World subscription sends only visible data and preserves legacy clients", {skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{
  const server=await isolatedDatabase(t);
  const a=await api(server.origin,"register",null,{name:"LoadSummary",password:"test-pass-123"});
  const b=await api(server.origin,"register",null,{name:"LoadLegacy",password:"test-pass-123"});
  const left=await connect(server.origin,a.cookie),right=await connect(server.origin,b.cookie);
  t.after(()=>{left.ws.terminate();right.ws.terminate();});
  left.send("world_join",{subscription:"summary"});
  const first=await left.next(m=>m.type==="world_state");
  assert.deepEqual(Object.keys(first.world),["onlineCount"]);
  right.send("world_join",{});
  const legacy=await right.next(m=>m.type==="world_state");
  assert.ok(Array.isArray(legacy.world.messages));assert.ok(Array.isArray(legacy.world.publicRooms));
  const count=await left.next(m=>m.type==="world_state"&&m.world.onlineCount===2);
  assert.deepEqual(Object.keys(count.world),["onlineCount"]);
  left.send("world_subscribe",{subscription:"chat"});
  const chat=await left.next(m=>m.type==="world_state"&&Array.isArray(m.world.messages));
  assert.equal(chat.world.publicRooms,undefined);
  right.send("world_chat",{message:"Load test hello"});
  await left.next(m=>m.type==="world_state"&&m.world.messages?.some(x=>x.message==="Load test hello"));
  left.send("world_list");
  const full=await left.next(m=>m.type==="world_state"&&Array.isArray(m.world.publicRooms));
  assert.ok(Array.isArray(full.world.messages));
});

test("Server monitoring is owner-only, deduplicates online sockets and survives a server restart",{
 skip:!process.env.MAFIA_TEST_DATABASE_URL, timeout:30000
},async t=>{
 const source=new URL(process.env.MAFIA_TEST_DATABASE_URL),admin=new Pool({connectionString:source.toString()});
 const schema="aqua_test_"+randomUUID().replaceAll("-","");
 await admin.query("CREATE SCHEMA "+schema);
 source.searchParams.set("options","-c search_path="+schema);
 let server=await startServer(source.toString());
 t.after(async()=>{await server.stop();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
 const normal=await api(server.origin,"register",null,{name:"MonitorPlayer",password:"test-pass-123"});
 await api(server.origin,"admin/server-monitor",null,undefined,401);
 await api(server.origin,"admin/server-monitor",normal.cookie,undefined,403);
 await admin.query("INSERT INTO "+schema+".aqua_players(id,name,login_name,password_hash) SELECT $1,'SVQPRO','svqpro',password_hash FROM "+schema+".aqua_players WHERE id=$2",["AQ-0B4A5585",normal.profile.id]);
 const owner=await api(server.origin,"login",null,{name:"AQ-SVQPRO",password:"test-pass-123"});
 const c1=await connect(server.origin,normal.cookie),c2=await connect(server.origin,normal.cookie);
 t.after(()=>{c1.ws.terminate();c2.ws.terminate();});
 c1.send("create_room",{settings:{maxPlayers:6,private:false}});
 await c1.next(state(r=>r.phase==="lobby"));
 const d=await api(server.origin,"admin/server-monitor",owner.cookie);
 assert.equal(d.live.online,1);assert.equal(d.live.sockets,2);assert.equal(d.live.lobbies,1);
 assert.ok(d.events.some(e=>e.kind==="server_started"));assert.equal(d.live.database,"connected");
 assert.ok(d.history.length>0);assert.doesNotMatch(JSON.stringify(d),new RegExp(normal.profile.id));
 const publicResult=await (await fetch(server.origin+"/health")).json();assert.equal(publicResult.ok,true);assert.equal(publicResult.live,undefined);assert.equal(publicResult.history,undefined);
 const saved=await admin.query("SELECT count(*)::int AS n FROM "+schema+".aqua_monitor_samples");
 assert.ok(saved.rows[0].n>=1);
 c1.ws.terminate();c2.ws.terminate();await server.stop();server=await startServer(source.toString());
 const result=await api(server.origin,"admin/server-monitor",owner.cookie);
 assert.ok(result.events.filter(e=>e.kind==="server_started").length>=2);
 assert.ok(result.history.reduce((n,p)=>n+p.samples,0)>=2);
});
