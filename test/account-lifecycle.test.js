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
