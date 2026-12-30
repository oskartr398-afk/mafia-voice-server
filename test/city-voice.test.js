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
