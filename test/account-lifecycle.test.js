"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{spawn}=require("node:child_process"),{once}=require("node:events"),{randomUUID}=require("node:crypto"),{Pool}=require("pg");
const {OWNER,GRACE_DAYS,redactSummary,redactTeams,purgeOne}=require("../account-lifecycle");
const read=name=>fs.readFileSync(path.join(__dirname,"..",name),"utf8");
test("deletion specifies a seven-day grace and protects founder; archived game keeps other players",async()=>{
 assert.equal(GRACE_DAYS,7);assert.equal(await purgeOne({query(){throw Error("protected owner must never query");}},OWNER),false);
 const source={players:[{name:"Alfred",seat:1},{name:"Bobby",seat:2}],mvp:{name:"Alfred"},events:[{seat:1}]};
 const result=redactSummary(source,"Alfred");assert.equal(result.players[0].name,"لاعب محذوف");assert.equal(result.players[1].name,"Bobby");assert.equal(result.mvp.name,"لاعب محذوف");assert.equal(source.players[0].name,"Alfred");assert.deepEqual(result.events,source.events);
 const teams=[{captain:"A",members:["A","B"],accepted:["A","B"]},{captain:"C",members:["C","D"],accepted:["C"]}];
 assert.deepEqual(redactTeams(teams,"A","scheduled"),[teams[1]]);assert.deepEqual(redactTeams(teams,"A","finished")[0].members,["deleted","B"]);assert.deepEqual(redactTeams(teams,"A","finished")[1],teams[1]);
});
test("deletion is password-confirmed, revokes sessions, restoration is explicit, and active room is checked",()=>{
 const code=read("accounts.js"),html=read("public/index.html"),ui=read("public/social.js");
 assert.match(code,/api\.post\("\/account\/delete"/);assert.match(code,/req\.body\?\.confirm!==true/);assert.match(code,/if\(id===OWNER\)fail/);assert.match(code,/if\(lastRoom\(id\)\)/);assert.match(code,/DELETE FROM aqua_sessions WHERE player_id=\$1 RETURNING token_hash/);assert.match(code,/AND p\.delete_after IS NULL/);assert.match(code,/delete_after>now\(\)/);assert.match(html,/id="restoreAccountBtn" hidden/);assert.match(ui,/request\("account\/restore",\{name,password\}\)/);
});
async function isolated(t){
 const source=new URL(process.env.MAFIA_TEST_DATABASE_URL),admin=new Pool({connectionString:source.toString()}),schema="aqua_life_"+randomUUID().replaceAll("-","");
 await admin.query("CREATE SCHEMA "+schema);source.searchParams.set("options","-c search_path="+schema);
 const db=new Pool({connectionString:source.toString()});
 const child=spawn(process.execPath,["server.js"],{cwd:path.join(__dirname,".."),env:{...process.env,DATABASE_URL:source.toString(),PORT:"0",RENDER:""},stdio:["ignore","pipe","pipe"]});
 t.after(async()=>{if(child.exitCode===null&&!child.signalCode){const stop=once(child,"exit");child.kill("SIGKILL");await stop;}await db.end();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
 const origin=await new Promise((resolve,reject)=>{let buf="",err="";child.stderr.on("data",x=>err+=x);const timer=setTimeout(()=>reject(Error("startup timed out "+err)),15000);child.stdout.on("data",x=>{buf+=x;const m=/listening on (\d+)/.exec(buf);if(m){clearTimeout(timer);resolve("http://127.0.0.1:"+m[1]);}});child.once("exit",()=>{clearTimeout(timer);reject(Error("startup exited "+err));});});
 return {origin,db};
}
async function request(origin,route,body,cookie,status=200){const headers={...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})};const response=await fetch(origin+"/api/"+route,{headers,method:body===undefined?"GET":"POST",body:body===undefined?undefined:JSON.stringify(body)});const raw=await response.text();assert.equal(response.status,status,`${route}: ${raw}`);return {...(raw&&response.headers.get("content-type")?.includes("json")?JSON.parse(raw):{}),cookie:response.headers.get("set-cookie")?.split(";")[0]||cookie};}
test("real database: deletion, all sessions, restore, grace expiry, hard purge and preservation of family and other player's results",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:60000},async t=>{
 const {origin,db}=await isolated(t),password="TestPass123!";
 const a=await request(origin,"register",{name:"LifeAlice",password}),b=await request(origin,"register",{name:"LifeBobby",password}),a2=await request(origin,"login",{name:"LifeAlice",password});
 const aid=a.profile.id,bid=b.profile.id;await db.query("UPDATE aqua_players SET xp=321,wins=3 WHERE id=$1",[aid]);
 await request(origin,"account/delete",{password:"wrong",confirm:true},a.cookie,401);
 await request(origin,"account/delete",{password,confirm:false},a.cookie,400);
 const d=await request(origin,"account/delete",{password,confirm:true},a.cookie);assert.ok(Date.parse(d.deleteAfter)-Date.now()>6.9*86400000);
 assert.equal((await request(origin,"me",undefined,a.cookie)).profile,null);assert.equal((await request(origin,"me",undefined,a2.cookie)).profile,null);
 const pending=await request(origin,"login",{name:"LifeAlice",password});assert.equal(pending.deletionPending,true);assert.equal(pending.profile,undefined);
 await request(origin,"account/restore",{name:"LifeAlice",password:"wrong"},null,401);
 const restored=await request(origin,"account/restore",{name:"LifeAlice",password});assert.equal(restored.profile.id,aid);assert.equal(restored.profile.xp,321);assert.equal(restored.profile.wins,3);
 const clan=randomUUID(),game=randomUUID();await db.query("INSERT INTO aqua_clans(id,name,emblem,owner_id) VALUES($1,'LifeTest','♠',$2)",[clan,aid]);await db.query("INSERT INTO aqua_clan_members(clan_id,player_id) VALUES($1,$2),($1,$3)",[clan,aid,bid]);
 await db.query("INSERT INTO aqua_results(game_id,player_id,won) VALUES($1,$2,true),($1,$3,false)",[game,aid,bid]);await db.query("INSERT INTO aqua_match_archive(game_id,summary,finished_at) VALUES($1,$2,now())",[game,{players:[{name:"LifeAlice"},{name:"LifeBobby"}],mvp:{name:"LifeAlice"},events:[]}]);
 await request(origin,"account/delete",{password,confirm:true},restored.cookie);await db.query("UPDATE aqua_players SET delete_after=now()-interval '1 second' WHERE id=$1",[aid]);
 await request(origin,"account/restore",{name:"LifeAlice",password},null,409);
 const client=await db.connect();try{await client.query("BEGIN");assert.equal(await purgeOne(client,aid),true);await client.query("COMMIT");}catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
 assert.equal((await db.query("SELECT id FROM aqua_players WHERE id=$1",[aid])).rowCount,0);assert.equal((await db.query("SELECT owner_id FROM aqua_clans WHERE id=$1",[clan])).rows[0].owner_id,bid);assert.equal((await db.query("SELECT id FROM aqua_players WHERE id=$1",[bid])).rowCount,1);assert.equal((await db.query("SELECT player_id FROM aqua_results WHERE game_id=$1",[game])).rows[0].player_id,bid);assert.equal((await db.query("SELECT summary FROM aqua_match_archive WHERE game_id=$1",[game])).rows[0].summary.players[0].name,"لاعب محذوف");
});
test("password changes require current credentials and reject reuse of previous password",()=>{
 const src=read("accounts.js"),ui=read("public/social.js");assert.match(src,/api\.post\("\/account\/password"/);assert.match(src,/verifyPassword\(currentPassword,p\?\.password_hash\)/);assert.match(src,/newPassword===currentPassword/);assert.match(src,/expectedPasswordHash&&locked\.rows\[0\]\.password_hash!==expectedPasswordHash/);assert.match(ui,/newPassword!==el\("confirmAccountPassword"\)\.value/);
});
test("real database: change password closes all sessions and the old password no longer works",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{
 const {origin}=await isolated(t),a=await request(origin,"register",{name:"PasswordAlice",password:"Before123!"}),other=await request(origin,"login",{name:"PasswordAlice",password:"Before123!"});
 await request(origin,"account/password",{currentPassword:"incorrect",newPassword:"After123!"},a.cookie,401);
 await request(origin,"account/password",{currentPassword:"Before123!",newPassword:"After123!"},a.cookie);
 assert.equal((await request(origin,"me",undefined,a.cookie)).profile,null);assert.equal((await request(origin,"me",undefined,other.cookie)).profile,null);
 await request(origin,"login",{name:"PasswordAlice",password:"Before123!"},null,401);const fresh=await request(origin,"login",{name:"PasswordAlice",password:"After123!"});assert.equal(fresh.profile.id,a.profile.id);assert.equal(fresh.profile.password_hash,undefined);
});
test("logout all has its own confirmed operation and does not change the password",()=>{
 const s=read("accounts.js");const route=s.slice(s.indexOf('api.post("/account/logout-all"'),s.indexOf('api.post("/account/password"'));assert.match(route,/req\.body\?\.confirm!==true/);assert.match(route,/DELETE FROM aqua_sessions WHERE player_id=\$1 RETURNING token_hash/);assert.doesNotMatch(route,/UPDATE aqua_players/);assert.match(read("public/social.js"),/request\("account\/logout-all",\{confirm:true\}\)/);
});
test("real database: logout from every device, not another player's sessions",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{
 const {origin}=await isolated(t),a=await request(origin,"register",{name:"LogoutAlice",password:"Password123!"}),a2=await request(origin,"login",{name:"LogoutAlice",password:"Password123!"}),b=await request(origin,"register",{name:"LogoutBobby",password:"Password123!"});
 await request(origin,"account/logout-all",{confirm:true},a.cookie);assert.equal((await request(origin,"me",undefined,a.cookie)).profile,null);assert.equal((await request(origin,"me",undefined,a2.cookie)).profile,null);assert.equal((await request(origin,"me",undefined,b.cookie)).profile.id,b.profile.id);assert.equal((await request(origin,"login",{name:"LogoutAlice",password:"Password123!"})).profile.id,a.profile.id);
});
test("new registered users receive a welcome with their own name, returning users are not shown a registration notice",()=>{
 const s=read("public/social.js");assert.match(s,/const wasRegistration=mode==="register"/);assert.match(s,/if\(wasRegistration\)\s*notify\("أهلاً بك "\+result\.profile\.name/);
});

test("first-use tutorial is three short steps, skippable, and replayable in game guide",()=>{const ui=read("public/social.js"),html=read("public/index.html");assert.match(ui,/void promptRecovery\(result,wasRegistration\)/);assert.match(ui,/if\(registration&&safe\(\)\)openFirstRun\(\)/);assert.match(ui,/maybeSetup\(\{registration,safe,after\}\)/);assert.match(html,/id="firstRunSkip"/);assert.match(ui,/firstRunNext/);assert.match(ui,/replayGuide\.onclick=openFirstRun/);});
test("real database: notification preferences persist separately for each account",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{const {origin}=await isolated(t),a=await request(origin,"register",{name:"NotifyAlice",password:"Password123!"}),b=await request(origin,"register",{name:"NotifyBobby",password:"Password123!"});let n=await request(origin,"notifications",undefined,a.cookie);assert.equal(n.preferences.daily,true);await request(origin,"notifications/preferences",{preferences:{daily:false}},a.cookie);n=await request(origin,"notifications",undefined,a.cookie);assert.equal(n.preferences.daily,false);assert.equal(n.pending.some(p=>p.kind==="daily"),false);assert.equal((await request(origin,"notifications",undefined,b.cookie)).preferences.daily,true);});
test("real database: usage stores aggregates only, rejects arbitrary page and protects admin reports",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:30000},async t=>{const {origin,db}=await isolated(t),a=await request(origin,"register",{name:"UsageAlice",password:"Password123!"});await request(origin,"usage",{page:"hubHomePage",event:"view"},a.cookie,204);await request(origin,"usage",{page:"hubHomePage",event:"exit"},a.cookie,204);await request(origin,"usage",{page:"AQ-PRIVATE",event:"view"},a.cookie,400);await request(origin,"admin/usage",undefined,a.cookie,403);const row=(await db.query("SELECT page,views,exits FROM aqua_usage_daily")).rows[0];assert.equal(row.page,"hubHomePage");assert.equal(Number(row.views),1);assert.equal(Number(row.exits),1);});
async function ownerAccount(origin,db){const a=await request(origin,"register",{name:"TestOwner",password:"Password123!"});await db.query("DELETE FROM aqua_sessions WHERE player_id=$1",[a.profile.id]);await db.query("UPDATE aqua_players SET id=$2 WHERE id=$1",[a.profile.id,OWNER]);return request(origin,"login",{name:"TestOwner",password:"Password123!"});}
test("real database: Arabic search, admin export, audit trail and maintenance access are isolated and authorized",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:60000},async t=>{
 const {origin,db}=await isolated(t),a=await request(origin,"register",{name:"SearchAlice",password:"Password123!"}),b=await request(origin,"register",{name:"SearchBobby",password:"Password123!"}),owner=await ownerAccount(origin,db);
 await db.query("UPDATE aqua_players SET name='أسرة أكوا' WHERE id=$1",[b.profile.id]);
 const found=await request(origin,"players/search?q="+encodeURIComponent("اسره اكوا"),undefined,a.cookie);assert.equal(found.players[0].id,b.profile.id);
 const adminSearch=await request(origin,"admin/players?q="+encodeURIComponent("اسره اكوا"),undefined,owner.cookie);assert.equal(adminSearch.players[0].id,b.profile.id);
 await request(origin,"admin/audit",undefined,a.cookie,403);await request(origin,"admin/maintenance",{enabled:true,message:"Test"},a.cookie,403);
 await request(origin,"admin/players/"+b.profile.id+"/moderate",{action:"ban_play"},owner.cookie);const audit=await request(origin,"admin/audit",undefined,owner.cookie);const entry=audit.entries.find(x=>x.action==="ban_play");assert.equal(entry.actor_id,"AQ-SVQPRO");assert.equal(entry.target_ref,b.profile.id);assert.equal(entry.before_state.play_banned,false);assert.equal(entry.after_state.play_banned,true);
 const exp=await fetch(origin+"/api/admin/players-export.csv",{headers:{Cookie:owner.cookie}});assert.equal(exp.status,200);assert.match(exp.headers.get("content-type"),/text\/csv/);assert.match(await exp.text(),/SearchAlice/);
 const state=await request(origin,"admin/maintenance",{enabled:true,message:"اختبار الصيانة"},owner.cookie);assert.equal(state.enabled,true);assert.equal((await (await fetch(origin+"/maintenance-status")).json()).enabled,true);
 const WebSocket=require("ws"),ws=new WebSocket(origin.replace("http:","ws:"),{headers:{Cookie:a.cookie,Origin:origin}});t.after(()=>ws.terminate());await once(ws,"open");const next=new Promise(resolve=>ws.on("message",raw=>{const m=JSON.parse(raw);if(m.type==="error")resolve(m);}));ws.send(JSON.stringify({type:"quick_match",settings:{maxPlayers:6,mode:"classic"}}));assert.equal((await next).code,"MAINTENANCE");
 await request(origin,"admin/maintenance",{enabled:false,message:"Ready"},owner.cookie);assert.equal((await (await fetch(origin+"/maintenance-status")).json()).enabled,false);assert.equal((await request(origin,"admin/audit",undefined,owner.cookie)).entries.some(x=>x.action==="maintenance"),true);
});

test("recovery secrets are high-entropy, typed, hashed and comparable without plaintext storage",()=>{
 const rec=require("../account-recovery");
 for(const kind of ["key","receipt","token"]){
  const first=rec.make(kind),second=rec.make(kind);
  assert.notEqual(first,second);assert.equal(rec.valid(kind,first),true);assert.equal(rec.matches(kind,first,rec.digest(first)),true);
  assert.equal(rec.matches(kind,second,rec.digest(first)),false);assert.equal(rec.matches(kind,"bad",rec.digest(first)),false);assert.equal(rec.matches(kind,first,null),false);assert.notEqual(rec.digest(first),first);
 }
 assert.equal(rec.valid("key",rec.make("receipt")),false);
 assert.equal(rec.eligible({id:OWNER,login_name:"owner",suspended:false}),false);
 assert.equal(rec.state({status:"approved",expires_at:new Date(Date.now()-1000)}),"expired");
 assert.equal(rec.state({status:"used",expires_at:new Date(0)}),"used");
 const api=read("accounts.js"),ui=read("public/recovery-ui.js"),html=read("public/index.html");
 assert.ok(api.indexOf("recovery.installPublic")<api.indexOf('api.use((req, res, next) => req.session?.profile.registered'));
 assert.ok(api.indexOf('require("./admin")(api')<api.indexOf("recovery.installPrivate"));
 assert.match(html,/id="forgotPasswordBtn"/);assert.match(html,/id="recoveryKeySection"/);assert.match(ui,/recovery\/reset/);const storage=ui.split("\n").filter(line=>/localStorage|sessionStorage/.test(line));
 assert.equal(storage.length,2);
 assert.ok(storage.some(line=>line.includes("localStorage.getItem(reminderKey(id))")));
 assert.ok(storage.some(line=>line.includes("localStorage.setItem(reminderKey(id),String(Date.now()))")));
 assert.ok(storage.every(line=>!line.includes("sessionStorage")));
});

test("real database: verified recovery requires owner approval, time-limited token, and revokes only target sessions",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:90000},async t=>{
 const {origin,db}=await isolated(t);
 const old="BeforeRecovery!123",fresh="AfterRecovery!123";
 const a=await request(origin,"register",{name:"RecoveryAlice",password:old}),a2=await request(origin,"login",{name:"RecoveryAlice",password:old}),b=await request(origin,"register",{name:"RecoveryBobby",password:"Password123!"}),owner=await ownerAccount(origin,db);
 const aid=a.profile.id;await db.query("UPDATE aqua_players SET xp=999,wins=4,losses=2 WHERE id=$1",[aid]);
 await request(origin,"account/recovery-key",{password:"wrong"},a.cookie,401);
 await request(origin,"account/recovery-key",{password:"Password123!"},owner.cookie,403);
 const before=await request(origin,"account/recovery-key",undefined,a.cookie);assert.equal(before.configured,false);
 const {key}=await request(origin,"account/recovery-key",{password:old},a.cookie);
 assert.equal((await request(origin,"account/recovery-key",undefined,a.cookie)).configured,true);
 const stored=(await db.query("SELECT recovery_key_hash FROM aqua_players WHERE id=$1",[aid])).rows[0].recovery_key_hash;
 assert.notEqual(stored,key);assert.equal(stored,require("../account-recovery").digest(key));
 const unknown={name:"RecoveryAlice",id:aid,key:require("../account-recovery").make("key")};
 await request(origin,"recovery/request",unknown,null,401);
 await request(origin,"recovery/request",{name:"RecoveryBobby",id:aid,key},null,401);
 await request(origin,"recovery/request",{name:"RecoveryAlice",id:b.profile.id,key},null,401);
 const opened=await request(origin,"recovery/request",{name:"RecoveryAlice",id:aid,key});assert.equal(opened.status,"pending");assert.ok(opened.receipt);
 const saved=(await db.query("SELECT receipt_hash,token_hash FROM aqua_recovery_requests WHERE player_id=$1",[aid])).rows[0];assert.notEqual(saved.receipt_hash,opened.receipt);assert.equal(saved.token_hash,null);
 await request(origin,"recovery/token",{receipt:opened.receipt,key},null,409);
 await request(origin,"admin/recovery",undefined,b.cookie,403);
 const list=await request(origin,"admin/recovery",undefined,owner.cookie);assert.equal(list.requests.length,1);
 const r=list.requests[0];assert.equal(r.verified,true);assert.equal(r.playerId,aid);assert.equal(r.status,"pending");
 assert.doesNotMatch(JSON.stringify(list),/receipt_hash|token_hash|password_hash|recovery_key_hash|AQ-RK-|AQ-RQ-/);
 await request(origin,"admin/recovery/"+r.id,{action:"approve",password:"Password123!"},b.cookie,403);
 await request(origin,"admin/recovery/"+r.id,{action:"approve",password:"wrong"},owner.cookie,401);
 await request(origin,"admin/recovery/"+r.id,{action:"approve",password:"Password123!"},owner.cookie);
 assert.equal((await request(origin,"recovery/status",{receipt:opened.receipt})).status,"approved");
 await request(origin,"recovery/token",{receipt:opened.receipt,key:unknown.key},null,401);
 const first=await request(origin,"recovery/token",{receipt:opened.receipt,key});assert.ok(Date.parse(first.expiresAt)-Date.now()<=15*60000);
 await db.query("UPDATE aqua_recovery_requests SET token_expires_at=now()-interval '1 second' WHERE id=$1",[r.id]);
 await request(origin,"recovery/reset",{receipt:opened.receipt,token:first.token,newPassword:fresh},null,401);
 const second=await request(origin,"recovery/token",{receipt:opened.receipt,key});
 await request(origin,"recovery/reset",{receipt:opened.receipt,token:first.token,newPassword:fresh},null,401);
 await request(origin,"recovery/reset",{receipt:opened.receipt,token:second.token,newPassword:old},null,400);
 const body={receipt:opened.receipt,token:second.token,newPassword:fresh};
 const responses=await Promise.all([1,2].map(()=>fetch(origin+"/api/recovery/reset",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})));
 assert.deepEqual(responses.map(x=>x.status).sort(),[200,401]);await Promise.all(responses.map(x=>x.text()));
 assert.equal((await request(origin,"me",undefined,a.cookie)).profile,null);assert.equal((await request(origin,"me",undefined,a2.cookie)).profile,null);
 assert.equal((await request(origin,"me",undefined,b.cookie)).profile.id,b.profile.id);
 assert.equal((await request(origin,"recovery/status",{receipt:opened.receipt})).status,"used");
 await request(origin,"login",{name:"RecoveryAlice",password:old},null,401);
 const login=await request(origin,"login",{name:"RecoveryAlice",password:fresh});
 assert.equal(login.profile.id,aid);assert.equal(login.profile.xp,999);assert.equal(login.profile.wins,4);assert.equal(login.profile.losses,2);
 assert.equal((await request(origin,"account/recovery-key",undefined,login.cookie)).configured,false);
 const audit=await request(origin,"admin/audit",undefined,owner.cookie);
 assert.ok(audit.entries.some(e=>e.action==="recovery_approve"&&e.target_ref===aid));assert.ok(audit.entries.some(e=>e.action==="recovery_completed"&&e.target_ref===aid));
 assert.doesNotMatch(JSON.stringify(audit),/AQ-RK-|AQ-RQ-|AQ-RESET-|BeforeRecovery|AfterRecovery/);
});

test("real database: rotating a key cancels approvals; password change invalidates key; rejected requests cannot reset",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:60000},async t=>{
 const {origin,db}=await isolated(t),password="RotationPwd123!",a=await request(origin,"register",{name:"RotationAlice",password}),owner=await ownerAccount(origin,db);
 const id=a.profile.id;
 const first=await request(origin,"account/recovery-key",{password},a.cookie);
 const open=await request(origin,"recovery/request",{name:"RotationAlice",id,key:first.key});
 const r=(await request(origin,"admin/recovery",undefined,owner.cookie)).requests[0];
 await request(origin,"admin/recovery/"+r.id,{action:"approve",password:"Password123!"},owner.cookie);
 const token=await request(origin,"recovery/token",{receipt:open.receipt,key:first.key});
 const second=await request(origin,"account/recovery-key",{password},a.cookie);assert.notEqual(first.key,second.key);
 assert.equal((await request(origin,"recovery/status",{receipt:open.receipt})).status,"cancelled");
 await request(origin,"recovery/reset",{receipt:open.receipt,token:token.token,newPassword:"NewPass123!"},null,401);
 await request(origin,"recovery/request",{name:"RotationAlice",id,key:first.key},null,401);
 const another=await request(origin,"recovery/request",{name:"RotationAlice",id,key:second.key});
 const pending=(await request(origin,"admin/recovery",undefined,owner.cookie)).requests.find(x=>x.status==="pending");
 await request(origin,"admin/recovery/"+pending.id,{action:"reject",password:"Password123!"},owner.cookie);
 assert.equal((await request(origin,"recovery/status",{receipt:another.receipt})).status,"rejected");
 await request(origin,"recovery/token",{receipt:another.receipt,key:second.key},null,409);
 await request(origin,"account/password",{currentPassword:password,newPassword:"NewPass123!"},a.cookie);
 assert.equal((await db.query("SELECT recovery_key_hash FROM aqua_players WHERE id=$1",[id])).rows[0].recovery_key_hash,null);
 await request(origin,"recovery/request",{name:"RotationAlice",id,key:second.key},null,401);
});
