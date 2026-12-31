"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs"),crypto=require("node:crypto");
const security=require("../security"),mfa=require("../owner-mfa"),avatar=require("../avatar-format");
const request=(origin,host="mafia-voice-server.onrender.com",site)=>({headers:{origin,host,"sec-fetch-site":site}});
test("origin checks reject foreign/missing WebSocket origins and production downgrade",()=>{
 assert.equal(security.originAllowed(request("https://mafia-voice-server.onrender.com"),{production:true,required:true}),true);
 assert.equal(security.originAllowed(request("http://mafia-voice-server.onrender.com"),{production:true,required:true}),false);
 assert.equal(security.originAllowed(request("https://evil.invalid","evil.invalid"),{production:true,required:true}),false);
 assert.equal(security.originAllowed(request(undefined),{required:true}),false);
 assert.equal(security.originAllowed(request(undefined,undefined,"cross-site")),false);
 assert.equal(security.originAllowed(request("http://localhost:3000","localhost:3000"),{production:false,required:true}),true);
});
test("connection leases bound IP, account and pre-authentication slots; release is idempotent",()=>{
 const reserve=security.createUpgradeGuard({maxTotal:4,maxIp:2,maxPending:2,maxAccount:1});
 const a=reserve("a"),b=reserve("a");assert.ok(a&&b);assert.equal(reserve("a"),null);assert.equal(reserve("b"),null);
 assert.equal(a.authenticate("player"),true);assert.equal(b.authenticate("player"),false);
 b.release();b.release();const c=reserve("b");assert.ok(c);assert.equal(c.authenticate("other"),true);
 a.release();assert.equal(reserve("a").authenticate("player"),true);c.release();
});
test("default connection guard preserves a thousand concurrent game and city voice clients",()=>{
 const reserve=security.createUpgradeGuard(),leases=[];
 for(let n=0;n<1000;n++){
   const ip="network-"+(n%20);
   for(let socket=0;socket<2;socket++){
     const l=reserve(ip);assert.ok(l,"capacity for "+n);assert.ok(l.authenticate("player-"+n));leases.push(l);
   }
 }
 // One abusive source is still capped, and every lease can be released.
 for(let n=0;n<240;n++){const l=reserve("crowded-network");assert.ok(l);assert.ok(l.authenticate("other-"+n));leases.push(l);}
 assert.equal(reserve("crowded-network"),null);
 for(let n=0;n<160;n++){const l=reserve("extra-"+n);assert.ok(l);assert.ok(l.authenticate("extra-user-"+n));leases.push(l);}
 assert.equal(reserve("overflow"),null);
 leases.forEach(l=>l.release());const reuse=reserve("fresh");assert.ok(reuse);reuse.release();
});
test("rate limiter caps memory and resets after the window",()=>{
 let now=0;const allow=security.limiter({maxKeys:2,now:()=>now});
 assert.equal(allow("a",1,1000),true);assert.equal(allow("a",1,1000),false);
 assert.equal(allow("b",1,1000),true);assert.equal(allow("c",1,1000),false);
 now=10001;assert.equal(allow("c",1,1000),true);
});
test("CSP hashes all existing inline scripts without allowing inline script attributes",()=>{
 const pub=path.join(__dirname,"..","public");let result;
 security.headers(pub)({secure:true},{set:value=>{if(typeof value==="object")result=value;}},()=>{});
 assert.match(result["Content-Security-Policy"],/script-src-attr 'none'/);
 const script=result["Content-Security-Policy"].split("; ").find(x=>x.startsWith("script-src "));
 assert.doesNotMatch(script,/unsafe-inline|unsafe-eval/);
 for(const m of fs.readFileSync(path.join(pub,"index.html"),"utf8").matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi))
  if(!/\bsrc\s*=/i.test(m[1]))assert.ok(script.includes(crypto.createHash("sha256").update(m[2].replace(/\r\n?/g,"\n")).digest("base64")));
 assert.equal(result["X-Content-Type-Options"],"nosniff");
});
test("game signaling preserves the repair and attempt protocol, rejects malformed and extra data",()=>{
 assert.deepEqual(security.cleanSignal({repair:true,attempt:"",unexpected:1},{game:true}),{repair:true,attempt:""});
 assert.deepEqual(security.cleanSignal({attempt:"abc",description:{type:"offer",sdp:"v=0",other:true}},{game:true}),{attempt:"abc",description:{type:"offer",sdp:"v=0"}});
 assert.equal(security.cleanSignal({description:{type:"bad",sdp:"a"}},{game:true}),null);
 assert.equal(security.cleanSignal({candidate:{candidate:"a".repeat(2049)}}),null);
 assert.equal(security.cleanSignal({attempt:"a".repeat(101),repair:true},{game:true}),null);
});
test("TOTP matches the RFC 6238 public test vector and fails closed when misconfigured",()=>{
 const example="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // RFC 6238 test vector, not a real secret.
 const config=mfa.configuration(example);
 assert.equal(mfa.codeFor(config.key,1),"287082");
 assert.equal(mfa.verify(config,"287082",59000),1);
 assert.equal(mfa.verify(config,"000000",59000),null);
 assert.equal(mfa.verify(mfa.configuration("bad"),"287082",59000),null);
 assert.equal(mfa.configuration("").enabled,false);
});
test("avatar checks reject a huge or invalid image canvas, not just a MIME string",()=>{
 const valid="data:image/webp;base64,UklGRmAAAABXRUJQVlA4IFQAAACwBgCdASqAAIAAPm02mUmkIyKhIIgAgA2JaW7hdJlwAAFpfntiLxBUc9sReIKjntiLxBUc9sReIKjntiLuwAD+/yCp/9SMMXY//8bzea1YgAAAAAA=";
 const huge="data:image/webp;base64,UklGRlAAAABXRUJQVlA4IEQAAACwBACdASoBAgIAPm02mUmkIyKhIQgAgA2JaQB2AAATzzT3GolXmtr6dOnTp03wAP72vgf+pGGLsf/+N5vNasQAAAAAAA==";
 const fake=Buffer.alloc(30);fake.write("RIFF",0);fake.writeUInt32LE(22,4);fake.write("WEBPVP8X",8);fake.writeUInt32LE(10,16);
 assert.ok(avatar.decode(valid));
 assert.equal(avatar.decode(huge),null);
 assert.equal(avatar.decode("data:image/webp;base64,"+fake.toString("base64")),null);
 assert.equal(avatar.decode("data:image/svg+xml;base64,PHN2Zz4="),null);
});
test("real database: 24h inactivity expiry and founder OTP challenge",{skip:!process.env.MAFIA_TEST_DATABASE_URL,timeout:60000},async t=>{
 const {Pool}=require("pg"),{spawn}=require("node:child_process"),{once}=require("node:events"),{OWNER}=require("../account-lifecycle");
 const source=new URL(process.env.MAFIA_TEST_DATABASE_URL),admin=new Pool({connectionString:source.toString()}),schema="aqua_security_"+crypto.randomUUID().replaceAll("-","");
 await admin.query("CREATE SCHEMA "+schema);source.searchParams.set("options","-c search_path="+schema);
 const db=new Pool({connectionString:source.toString()});
 const example="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
 const child=spawn(process.execPath,["server.js"],{cwd:path.join(__dirname,".."),env:{...process.env,DATABASE_URL:source.toString(),PORT:"0",RENDER:"",OWNER_TOTP_SECRET:example},stdio:["ignore","pipe","pipe"]});
 t.after(async()=>{if(child.exitCode===null&&!child.signalCode){const stop=once(child,"exit");child.kill("SIGKILL");await stop;}await db.end();await admin.query("DROP SCHEMA "+schema+" CASCADE");await admin.end();});
 const origin=await new Promise((resolve,reject)=>{let buf="",err="";child.stderr.on("data",x=>err+=x);const timer=setTimeout(()=>reject(Error("startup timed out "+err)),15000);child.stdout.on("data",x=>{buf+=x;const m=/listening on (\d+)/.exec(buf);if(m){clearTimeout(timer);resolve("http://127.0.0.1:"+m[1]);}});child.once("exit",()=>{clearTimeout(timer);reject(Error("startup exited "+err));});});
 async function api(route,body,cookie,status=200){
  const response=await fetch(origin+"/api/"+route,{method:body===undefined?"GET":"POST",headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal(response.status,status,route);return {data:await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0]};
 }
 const password="TestPassword123!",normal=await api("register",{name:"IdlePlayer",password},null);
 await db.query("UPDATE aqua_sessions SET last_seen_at=now()-interval '23 hours' WHERE player_id=$1",[normal.data.profile.id]);
 assert.equal((await api("me",undefined,normal.cookie)).data.profile.id,normal.data.profile.id);
 await db.query("UPDATE aqua_sessions SET last_seen_at=now()-interval '25 hours' WHERE player_id=$1",[normal.data.profile.id]);
 assert.equal((await api("me",undefined,normal.cookie)).data.profile,null);
 const founder=await api("register",{name:"TestFounder",password});
 await db.query("DELETE FROM aqua_sessions WHERE player_id=$1",[founder.data.profile.id]);
 await db.query("UPDATE aqua_players SET id=$1 WHERE id=$2",[OWNER,founder.data.profile.id]);
 assert.equal((await api("login",{name:"TestFounder",password},null,401)).data.code,"OWNER_MFA_REQUIRED");
 const code=mfa.codeFor(mfa.configuration(example).key,Math.floor(Date.now()/30000));
 const verified=await api("login",{name:"TestFounder",password,ownerCode:code});
 assert.ok(verified.cookie);assert.equal((await api("me",undefined,verified.cookie)).data.profile.id,OWNER);
 assert.equal((await api("login",{name:"TestFounder",password,ownerCode:code},null,401)).data.code,"OWNER_MFA_REQUIRED");
});
