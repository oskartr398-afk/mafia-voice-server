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
 const s=read("public/social.js");assert.match(s,/const wasRegistration=mode==="register"/);assert.match(s,/if\(wasRegistration\)\{notify\("أهلاً بك "\+result\.profile\.name/);
});

test("first-use tutorial is three short steps, skippable, and replayable in game guide",()=>{const ui=read("public/social.js"),html=read("public/index.html");assert.match(ui,/if\(wasRegistration\)\{notify[^;]+;openFirstRun\(\);\}/);assert.match(html,/id="firstRunSkip"/);assert.match(ui,/firstRunNext/);assert.match(ui,/replayGuide\.onclick=openFirstRun/);});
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
