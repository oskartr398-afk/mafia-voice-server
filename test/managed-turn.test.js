"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createManagedTurn}=require("../managed-turn");
const env={TURN_KEY_ID:"key-id",TURN_KEY_API_TOKEN:"server-only-secret"};
const fixture=id=>({ok:true,json:async()=>({iceServers:[{urls:["stun:stun.cloudflare.com:3478"]},{urls:["turn:turn.cloudflare.com:3478?transport=udp","turns:turn.cloudflare.com:443?transport=tcp","turn:evil.invalid:3478"],username:"user-"+id,credential:"credential-"+id,extra:"server-only-secret"}]})});
test("missing provider settings cause no outbound call",async()=>{
 const manager=createManagedTurn({env:{TURN_KEY_ID:"id"},fetchFn(){throw new Error("unexpected call")}});
 assert.deepEqual(manager.get("A"),[]);assert.deepEqual(await manager.prepare("A"),[]);assert.equal(manager.status().configured,false);
});
test("per-account cache deduplicates requests, validates URLs, never exposes API secret",async()=>{
 let calls=0,t=100000,notified=[];
 const manager=createManagedTurn({env,now:()=>t,onReady:id=>notified.push(id),fetchFn:async(url,opts)=>{
  assert.equal(url,"https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers");
  assert.equal(opts.headers.Authorization,"Bearer server-only-secret");assert.equal(opts.redirect,"error");assert.equal(JSON.parse(opts.body).ttl,86400);
  return fixture(++calls);
 }});
 assert.deepEqual(manager.get("A"),[]);
 const [a,b]=await Promise.all([manager.prepare("A"),manager.prepare("A")]);
 assert.equal(calls,1);assert.deepEqual(a,b);assert.equal(a[0].urls.length,2);assert.equal(a[0].username,"user-1");
 assert.ok(!JSON.stringify(a).includes("server-only-secret"));assert.ok(!JSON.stringify(manager.status()).includes("server-only-secret"));
 assert.equal(manager.status().ready,true);assert.deepEqual(manager.get("A"),a);
 const other=await manager.prepare("B");assert.notEqual(other[0].username,a[0].username);assert.equal(calls,2);assert.deepEqual(notified,["A","B"]);
});
test("provider failure falls back, retries after backoff and renews before expiry",async()=>{
 let t=100000,calls=0,fail=true;
 const manager=createManagedTurn({env,now:()=>t,fetchFn:async()=>{calls++;if(fail)throw new Error("outage");return fixture(calls);}});
 assert.deepEqual(await manager.prepare("A"),[]);assert.equal(manager.status().state,"degraded");
 assert.deepEqual(await manager.prepare("A"),[]);assert.equal(calls,1);
 fail=false;t+=31000;const a=await manager.prepare("A");assert.equal(manager.status().ready,true);
 t+=23.5*3600000;const b=await manager.prepare("A");assert.notEqual(a[0].username,b[0].username);
 fail=true;t+=25*3600000;assert.deepEqual(await manager.prepare("A"),[]);assert.equal(manager.status().ready,false);
});
test("malformed provider response never becomes a usable relay",async()=>{
 const manager=createManagedTurn({env,fetchFn:async()=>({ok:true,json:async()=>({iceServers:[{urls:["turn:other.example:3478"],username:"x",credential:"y"}]})})});
 assert.deepEqual(await manager.prepare("A"),[]);assert.equal(manager.status().ready,false);
});
