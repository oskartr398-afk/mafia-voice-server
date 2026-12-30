"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const {createCityVoice}=require("../city-voice");
const {xpForLevel}=require("../public/progression-rules");
class Client extends EventEmitter{
 constructor(id,level=1){super();this.identity={id,name:id,xp:xpForLevel(level)};this.readyState=1;this.expires=Date.now()+60000;this.sessionHash="hash-"+id;this.messages=[];}
 send(raw){this.messages.push(JSON.parse(raw));}
 close(){this.readyState=3;this.emit("close");}
 terminate(){this.close();}
 ping(){this.emit("pong");}
 last(type){return this.messages.filter(m=>m.type===type).at(-1);}
}
function setup(options={}){const voice=createCityVoice({ownerId:"owner",...options}),client=(id,level=1)=>{const c=new Client(id,level);voice.attach(c);return c;};return {voice,client,join:(c,id)=>voice.handle(c,{type:"join",id})};}
test("private elite thresholds are enforced by server, never client input",async()=>{
 const {voice,client,join}=setup(),low=client("low",44),high=client("high",45);
 await voice.handle(low,{type:"join",id:"elite",level:120});assert.equal(low.last("error").type,"error");
 await join(high,"elite");assert.equal(high.last("state").room.id,"elite");assert.equal(voice.summaries().find(r=>r.id==="elite").count,1);
 await join(high,"vip");assert.equal(high.last("state").room.id,"elite");
});
test("radio only starts with owner; signals are host/listener only and host exit ends broadcast",async()=>{
 const {voice,client,join}=setup(),owner=client("owner"),a=client("a"),b=client("b");
 await join(a,"radio");assert.ok(a.last("error"));
 await join(owner,"radio");await join(a,"radio");await join(b,"radio");
 const signal={candidate:{candidate:"candidate"}};
 voice.handle(a,{type:"signal",target:"b",signal});assert.equal(b.last("signal"),undefined);
 voice.handle(owner,{type:"signal",target:"b",signal});assert.equal(b.last("signal").from,"owner");
 voice.handle(owner,{type:"leave"});assert.ok(a.last("left"));assert.equal(voice.summaries().find(r=>r.id==="radio").live,false);
});
test("real bounded membership, no cross-room signaling or fake participant count",async()=>{
 const {voice,client,join}=setup(),a=client("a"),b=client("b");
 await join(a,"night");await join(b,"council");voice.handle(a,{type:"signal",target:"b",signal:{candidate:{candidate:"candidate"}}});assert.equal(b.last("signal"),undefined);
 await Promise.all(Array.from({length:10},(_,i)=>join(client("p"+i),"night")));
 assert.equal(voice.summaries().find(r=>r.id==="night").count,8);
 a.close();assert.equal(voice.summaries().find(r=>r.id==="night").count,7);
});
test("custom room is temporary; kick, logout, blocked membership and moderation correctly isolate players",async()=>{
 const {voice,client,join}=setup({blocked:async(id,others)=>id==="blocked"&&others.includes("host")});
 const host=client("host"),other=client("other"),blocked=client("blocked");
 await voice.handle(host,{type:"create"});const id=host.last("state").room.id;
 await join(blocked,id);assert.ok(blocked.last("error"));
 await join(other,id);voice.handle(other,{type:"kick",target:"host"});assert.equal(host.last("left"),undefined);
 voice.handle(host,{type:"kick",target:"other"});assert.ok(other.last("left"));
 voice.revoke(host.sessionHash);assert.equal(voice.summaries().some(r=>r.id===id),false);
 await join(other,"night");voice.moderate("other",{play_banned:true});assert.equal(other.readyState,3);assert.equal(voice.summaries().find(r=>r.id==="night").count,0);
});
test("voice cannot join while playing or in maintenance; duplicate socket is replaced",async()=>{
 let playing=true,maint=false;const {voice,client,join}=setup({canJoin:()=>!playing,maintenance:()=>maint});
 let a=client("a");await join(a,"night");assert.ok(a.last("error"));playing=false;maint=true;await join(a,"night");assert.equal(a.last("state"),undefined);
 maint=false;await join(a,"night");assert.ok(a.last("state"));const old=a;a=client("a");
 assert.equal(old.readyState,3);assert.equal(voice.summaries().find(r=>r.id==="night").count,0);
 await join(a,"night");voice.heartbeat();assert.equal(a.readyState,1);
});
test("radio host cannot be replaced by a listener during an asynchronous join",async()=>{
 let release,entered;
 const {voice,client,join}=setup({blocked:async(id)=>{if(id!=="listener")return false;return new Promise(resolve=>{release=resolve;entered?.();});}});
 const owner=client("owner"),listener=client("listener");await join(owner,"radio");
 const gate=new Promise(resolve=>entered=resolve),pending=join(listener,"radio");await gate;voice.handle(owner,{type:"leave"});release(false);await pending;
 assert.equal(listener.last("state"),undefined);assert.equal(voice.summaries().find(r=>r.id==="radio").live,false);
});
test("block changes and explicit leave cancel a pending membership",async()=>{
 let release,entered;
 const {voice,client,join}=setup({blocked:async(id)=>{if(id!=="listener")return false;return new Promise(resolve=>{release=resolve;entered?.();});}});
 const host=client("host"),listener=client("listener");await join(host,"night");
 let gate=new Promise(resolve=>entered=resolve),pending=join(listener,"night");await gate;voice.notify("listener",{type:"blocks_changed",peer:"host"});release(false);await pending;assert.equal(listener.last("state"),undefined);
 gate=new Promise(resolve=>entered=resolve);pending=join(listener,"night");await gate;voice.handle(listener,{type:"leave"});release(false);await pending;assert.equal(listener.last("state"),undefined);
});
test("deep or malformed signaling is contained and forwarded fields are normalized",async()=>{
 const {voice,client,join}=setup(),a=client("a"),b=client("b");await join(a,"night");await join(b,"night");
 const deep='{"type":"signal","target":"b","signal":{"junk":'+'['.repeat(7500)+'0'+']'.repeat(7500)+'}}';
 assert.doesNotThrow(()=>a.emit("message",Buffer.from(deep)));assert.equal(b.last("signal"),undefined);
 voice.handle(a,{type:"signal",target:"b",signal:{candidate:{candidate:"ok",junk:{secret:1}}}});assert.deepEqual(b.last("signal").signal,{candidate:{candidate:"ok"}});
});
test("managed relay credentials are prepared on join and refreshed only for their own member",async()=>{
 const prepared=[],issued=new Map();
 const {voice,client,join}=setup({prepareIce:async id=>{prepared.push(id);issued.set(id,[{urls:"turn:turn.cloudflare.com:3478",username:id,credential:"credential-"+id}]);},iceServers:id=>issued.get(id)||[]});
 const a=client("a"),b=client("b");assert.deepEqual(prepared,[]);
 await join(a,"night");await join(b,"night");
 assert.equal(a.last("state").iceServers[0].credential,"credential-a");
 assert.equal(b.last("state").iceServers[0].credential,"credential-b");
 const oldB=b.messages.length;issued.set("a",[{urls:"turns:turn.cloudflare.com:443",username:"a",credential:"renewed"}]);
 voice.refreshIce("a");assert.equal(a.last("state").iceServers[0].credential,"renewed");assert.equal(b.messages.length,oldB);
 voice.handle(a,{type:"leave"});const oldA=a.messages.length;voice.refreshIce("a");assert.equal(a.messages.length,oldA);
});
