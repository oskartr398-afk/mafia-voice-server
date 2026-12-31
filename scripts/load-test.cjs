// Deliberately targets only a disposable local PostgreSQL instance + child server.
// No existing player credentials or production URL accepted.
"use strict";
const {spawn}=require("node:child_process"),{randomBytes,randomUUID,createHash}=require("node:crypto"),{once}=require("node:events"),{performance}=require("node:perf_hooks"),{readFileSync}=require("node:fs"),path=require("node:path"),{Pool}=require("pg"),WebSocket=require("ws");
const target=new URL(process.env.LOAD_TEST_DATABASE_URL||"postgres://aqua_ci@127.0.0.1:5432/aqua_ci");
if(!["127.0.0.1","localhost","[::1]"].includes(target.hostname)||target.pathname!=="/aqua_ci")throw Error("Refusing non-isolated DB. Use local aqua_ci.");
const root=path.resolve(process.env.LOAD_TEST_SERVER_DIR||path.join(__dirname,".."));
const total=1000, schema="load_"+randomUUID().replaceAll("-","");
const admin=new Pool({connectionString:target.toString(),max:2});
target.searchParams.set("options","-c search_path="+schema);
const database=new Pool({connectionString:target.toString(),max:3}),sockets=[];
let child,origin,bytes=0,messages=0,childErrors=0;
const hash=s=>createHash("sha256").update(s).digest("hex");
const stats=values=>{const a=[...values].sort((a,b)=>a-b);return {count:a.length,p50Ms:a.length?Math.round(a[Math.floor(.5*(a.length-1))]*10)/10:null,p95Ms:a.length?Math.round(a[Math.floor(.95*(a.length-1))]*10)/10:null,p99Ms:a.length?Math.round(a[Math.floor(.99*(a.length-1))]*10)/10:null,maxMs:a.length?Math.round(a.at(-1)*10)/10:null};};
const cookie=token=>"mafia_session="+token;
const users=Array.from({length:total},(_,i)=>({id:"AQ-"+(0x10000000+i).toString(16).toUpperCase(),name:"LoadPlayer"+String(i).padStart(4,"0"),localAddress:"127.0.0."+(2+i%20),token:randomBytes(32).toString("hex")}));
function rss(){try{return Math.round(Number(/VmRSS:\s+(\d+)/.exec(readFileSync("/proc/"+child.pid+"/status","utf8"))?.[1])/1024);}catch{return null;}}
function report(label,data){console.log("LOAD_RESULT "+JSON.stringify({label,...data}));}
function open(u){
 return new Promise(resolve=>{
   const start=performance.now(),ws=new WebSocket(origin.replace("http:","ws:"),{headers:{Cookie:cookie(u.token),Origin:origin},handshakeTimeout:15000,localAddress:u.localAddress});sockets.push(ws);let done=false;
   const finish=(ok,reason)=>{if(done)return;done=true;clearTimeout(timer);resolve({ok,reason,ms:performance.now()-start,ws,u});};
   const timer=setTimeout(()=>{ws.terminate();finish(false,"timeout");},20000);
   ws.on("error",e=>finish(false,e.message.slice(0,100)));
   ws.on("close",()=>finish(false,"closed"));
   ws.on("message",data=>{
     bytes+=data.length;messages++;
     if(!done&&data.subarray(0,50).toString().includes("world_state"))finish(true);
   });
   ws.once("open",()=>ws.send(JSON.stringify({type:"world_join",subscription:"summary"})));
 });
}
function ping(ws){
 return new Promise(resolve=>{
  const t=performance.now(),tag=Math.floor(Math.random()*1e9),timer=setTimeout(()=>{ws.off("message",read);resolve(null);},5000);
  function read(data){if(!data.subarray(0,40).toString().includes('"pong"'))return;try{if(JSON.parse(data).clientSentAt!==tag)return;}catch{return;}clearTimeout(timer);ws.off("message",read);resolve(performance.now()-t);}
  if(ws.readyState!==WebSocket.OPEN){clearTimeout(timer);resolve(null);return;}
  ws.on("message",read);ws.send(JSON.stringify({type:"ping",clientSentAt:tag}));
 });
}
async function httpWave(users,route,parallel=100){
 const results=[],started=performance.now();let next=0;
 await Promise.all(Array.from({length:Math.min(parallel,users.length)},async()=>{while(next<users.length){const u=users[next++],t=performance.now();try{const r=await fetch(origin+route,{headers:{Cookie:cookie(u.token)},signal:AbortSignal.timeout(10000)});await r.arrayBuffer();results.push({status:r.status,ms:performance.now()-t});}catch(e){results.push({status:"error",ms:performance.now()-t});}}}));
 const codes={};for(const r of results)codes[r.status]=(codes[r.status]||0)+1;
 return {attempted:results.length,codes,latency:stats(results.filter(x=>x.status===200).map(x=>x.ms)),elapsedMs:Math.round(performance.now()-started),parallel,rssMB:rss()};
}
// Optional realistic lobby/game pressure after the identical connection test.
function awaitRoom(ws,predicate,send){
 return new Promise(resolve=>{
  const started=performance.now();
  if(ws.readyState!==WebSocket.OPEN){resolve({ok:false,reason:"closed"});return;}
  let timer;
  const finish=(result)=>{clearTimeout(timer);ws.off("message",read);ws.off("close",closed);resolve({...result,ms:performance.now()-started});};
  function closed(){finish({ok:false,reason:"closed"});}
  function read(data){
    if(!data.subarray(0,50).toString().includes('"room_state"')&&!data.subarray(0,50).toString().includes('"error"'))return;
    try{const msg=JSON.parse(data);if(msg.type==="error")finish({ok:false,reason:msg.code||msg.message});else if(msg.type==="room_state"&&predicate(msg.room))finish({ok:true,roomId:msg.room.id});}catch{}
  }
  ws.on("message",read);ws.once("close",closed);
  timer=setTimeout(()=>finish({ok:false,reason:"timeout"}),25000);
  if(send)ws.send(JSON.stringify(send));
 });
}
async function matchPressure(active){
 const groups=Array.from({length:Math.floor(active.length/6)},(_,i)=>active.slice(i*6,i*6+6));
 const runStage=async(label,items,work)=>{
   const began=performance.now(),before=messages,oldBytes=bytes;
   const results=await Promise.all(items.map(work));
   report(label,{attempted:items.length,ok:results.filter(x=>x.ok).length,failed:results.filter(x=>!x.ok).length,errors:[...new Set(results.filter(x=>!x.ok).map(x=>x.reason))].slice(0,4),latency:stats(results.filter(x=>x.ok).map(x=>x.ms)),elapsedMs:Math.round(performance.now()-began),messages:messages-before,receivedMiB:Math.round((bytes-oldBytes)/1048576*100)/100,rssMB:rss()});
   return results;
 };
 const made=await runStage("match-create-rooms",groups,g=>awaitRoom(g[0].ws,r=>r.phase==="lobby"&&r.players.length===1,{type:"create_room",settings:{maxPlayers:6,private:false,mode:"classic"}}));
 const lobbies=groups.flatMap((g,i)=>made[i].ok?[{g,id:made[i].roomId}]:[]);
 const filled=await runStage("match-fill-rooms",lobbies,async({g,id})=>{
   const result=awaitRoom(g[0].ws,r=>r.id===id&&r.players.length===6);
   for(const x of g.slice(1))x.ws.send(JSON.stringify({type:"join_room",roomId:id}));
   return result;
 });
 const ready=lobbies.filter((_,i)=>filled[i].ok);
 const confirmed=await runStage("match-ready",ready,async({g,id})=>{
   const result=awaitRoom(g[0].ws,r=>r.id===id&&r.players.length===6&&r.players.every(p=>p.ready));
   for(const x of g)x.ws.send(JSON.stringify({type:"set_ready",ready:true}));
   return result;
 });
 const startable=ready.filter((_,i)=>confirmed[i].ok);
 await runStage("match-start",startable,({g,id})=>awaitRoom(g[0].ws,r=>r.id===id&&r.phase!=="lobby",{type:"start_game"}));
 const pings=await Promise.all(active.map(x=>ping(x.ws)));
 report("match-active-ping",{active:active.filter(x=>x.ws.readyState===WebSocket.OPEN).length,pongLatency:stats(pings.filter(x=>x!==null)),timeouts:pings.filter(x=>x===null).length,rssMB:rss()});
}
(async()=>{
 await admin.query("CREATE SCHEMA "+schema);
 child=spawn(process.execPath,[path.join(root,"server.js")],{cwd:root,env:{...process.env,DATABASE_URL:target.toString(),PORT:"0",RENDER:"",NODE_PATH:path.join(__dirname,"../node_modules"),NODE_ENV:"production"},stdio:["ignore","pipe","pipe"]});
 child.stderr.on("data",x=>{childErrors++;if(childErrors<=6)console.error("child:",String(x).trim().slice(0,300));});
 origin=await new Promise((resolve,reject)=>{let buf="";const timeout=setTimeout(()=>reject(Error("server startup timeout")),25000);child.stdout.on("data",x=>{buf+=x;const m=/listening on (\d+)/.exec(buf);if(m){clearTimeout(timeout);resolve("http://127.0.0.1:"+m[1]);}});child.once("exit",()=>{clearTimeout(timeout);reject(Error("server exited"));});});
 await database.query("INSERT INTO aqua_players(id,name,login_name,password_hash,xp) SELECT id,name,lower(name),'load-test-no-login',100 FROM unnest($1::text[],$2::text[]) AS t(id,name)",[users.map(x=>x.id),users.map(x=>x.name)]);
 await database.query("INSERT INTO aqua_sessions(token_hash,player_id,expires_at) SELECT token,id,now()+interval '1 hour' FROM unnest($1::text[],$2::text[]) AS t(token,id)",[users.map(x=>hash(x.token)),users.map(x=>x.id)]);
 let connected=[];
 for(const stage of [100,500,1000]){
  const start=performance.now(),before=messages,oldBytes=bytes,from=stage===100?0:stage===500?100:500;
  // Model distributed players, in bounded batches, without weakening production admission limits.
  const results=[];for(let i=from;i<stage;i+=50)results.push(...await Promise.all(users.slice(i,Math.min(i+50,stage)).map(open)));
  connected.push(...results.filter(x=>x.ok));
  const active=connected.filter(x=>x.ws.readyState===WebSocket.OPEN);
  const pings=await Promise.all(active.map(x=>ping(x.ws)));
  report("connections-"+stage,{attempted:stage,active:active.length,newConnections:stats(results.filter(x=>x.ok).map(x=>x.ms)),failedNew:results.filter(x=>!x.ok).length,errors:[...new Set(results.filter(x=>!x.ok).map(x=>x.reason))].slice(0,4),pongLatency:stats(pings.filter(x=>x!==null)),pongTimeouts:pings.filter(x=>x===null).length,messages:messages-before,receivedMiB:Math.round((bytes-oldBytes)/1048576*100)/100,rssMB:rss(),elapsedMs:Math.round(performance.now()-start)});
  if(stage===100||stage===1000)report("http-me-"+stage,await httpWave(users.slice(0,stage),"/api/me",100));
 }
 report("http-notifications-1000",await httpWave(users,"/api/notifications",100));
 report("final",{active:sockets.filter(x=>x.readyState===WebSocket.OPEN).length,receivedMiB:Math.round(bytes/1048576*100)/100,messages,serverRssMB:rss(),childErrors});
 if(connected.filter(x=>x.ws.readyState===WebSocket.OPEN).length!==total)throw Error("Load regression: expected "+total+" connected clients");
 if(process.env.LOAD_TEST_MATCHES==="1")await matchPressure(connected.filter(x=>x.ws.readyState===WebSocket.OPEN));
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(async()=>{
 for(const ws of sockets)ws.terminate();
 if(child&&child.exitCode===null&&!child.signalCode){const stop=once(child,"exit");child.kill("SIGKILL");await stop;}
 await database.end();await admin.query("DROP SCHEMA IF EXISTS "+schema+" CASCADE").catch(()=>{});await admin.end();
});
