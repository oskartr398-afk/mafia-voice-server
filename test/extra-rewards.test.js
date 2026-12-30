"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const extra=require("../extra-rewards"),ads=require("../daily-ads"),{ITEMS}=require("../city-rules");
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const can=()=>true;
const day="2026-12-30",title=ITEMS.find(x=>x.type==="title"),frame=ITEMS.find(x=>x.type==="frame");
const proof=(a,transaction=crypto.randomUUID())=>({token:a.token,eligible:true,timestamp:Date.now(),transaction});
function fixture(){
 const awards=[],ledger=new Map(),attempts=new Map(),txs=new Set(),games=Array.from({length:5},(_,i)=>({reference:crypto.randomUUID(),coins:i%2?8:15,abandoned:i===4}));
 const owned=new Set(),equipped=[{category:"title",sku:title.id}];
 let xp=0,stamp=day;
 const find=(kind,ref)=>awards.find(a=>a.kind===kind&&a.ref===ref);
 const active=()=>awards.find(a=>a.kind==="trial"&&!a.ended&&a.expiresAt>Date.now());
 const row=(x)=>({rows:x?[x]:[],rowCount:x?1:0});
 const db={async query(sql,args=[]){
  if(sql.startsWith("SELECT to_char"))return row({day:stamp});
  if(sql.startsWith("SELECT id FROM aqua_players"))return row({id:"p"});
  if(sql.startsWith("SELECT count(*)::int AS used"))return row({used:awards.filter(a=>a.kind===args[1]&&a.day===args[2]).length});
  if(sql.startsWith("SELECT EXISTS"))return row({pending:[...attempts.values()].some(a=>a.extra_kind===args[1]&&!a.tx_id&&!a.released_at)});
  if(sql.includes("FROM aqua_results r WHERE")){assert.match(sql,/NOT r.abandoned/);assert.match(sql,/Asia\/Dubai/);const g=games.filter(g=>!g.abandoned&&(!args[2]||g.reference===args[2])).sort((a,b)=>Number(!!find("match",a.reference))-Number(!!find("match",b.reference)))[0];return row(g&&{...g,claimed:!!find("match",g.reference)});}
  if(sql.startsWith("SELECT delta"))return row(ledger.has(args[1])?{delta:ledger.get(args[1])}:null);
  if(sql.startsWith("SELECT sku,category,expires_at"))return row(active());
  if(sql.startsWith("SELECT 1 FROM aqua_city_inventory"))return row(owned.has(args[1])?{yes:1}:null);
  if(sql.startsWith("SELECT category,sku"))return {rows:equipped};
  if(sql.startsWith("INSERT INTO aqua_ad_attempts")){const [token_hash,player_id,stamp,extra_kind,extra_ref]=args;attempts.set(token_hash,{token_hash,player_id,stamp,extra_kind,extra_ref,purpose:"extra",created_at:new Date(Date.now()-1000),expires_at:new Date(Date.now()+300000)});return row({});}
  if(sql.startsWith("SELECT player_id FROM aqua_ad_attempts"))return row(attempts.get(args[0]));
  if(sql.startsWith("SELECT *,"))return row(attempts.get(args[0]));
  if(sql.startsWith("UPDATE aqua_ad_attempts")){if(txs.has(args[1]))return row(null);txs.add(args[1]);attempts.get(args[0]).tx_id=args[1];return row({});}
  if(sql.startsWith("INSERT INTO aqua_extra_ad_awards")){const [id,kind,ref,day,coins,xp,points,sku,category]=args;if(find(kind,ref))return row(null);assert.match(sql,/interval '24 hours'/);awards.push({kind,ref,day,coins,xp,points,sku,category,expiresAt:Date.now()+86400000});return row({ref});}
  if(sql.startsWith("INSERT INTO aqua_city_ledger")){assert.ok(!ledger.has(args[1]));ledger.set(args[1],args[2]);return row({});}
  if(sql.startsWith("UPDATE aqua_players SET xp")){xp+=args[1];return row({xp});}
  if(sql.startsWith("UPDATE aqua_extra_ad_awards SET ended_at")){for(const a of awards.filter(a=>a.kind==="trial"&&!a.ended&&(args.length?a.category===args[1]:a.expiresAt<=Date.now())))a.ended=true;return {rows:[]};}
  throw Error(sql);
 }};
 return {db,awards,ledger,attempts,games,owned,equipped,reset(){stamp="2026-12-31";},state:(kind,ref)=>extra.status(db,"p",kind,ref),begin:(kind,ref,allowed=can)=>ads.beginExtra(db,"p",kind,ref,stamp,fail,allowed),grant:(a,tx)=>ads.grant(db,proof(a,tx)),get xp(){return xp;}};
}
test("match amount is server-side, real completions only, once per match and at most three per Dubai day",async()=>{
 const f=fixture();const g=f.games[0];await assert.rejects(f.begin("match",f.games[4].reference),e=>e.status===409);await assert.rejects(f.begin("match",g.reference,()=>false),e=>e.status===409);
 for(const game of f.games.slice(0,3)){const state=await f.state("match",game.reference);assert.equal(state.ready,true);assert.equal(state.coins,game.coins);const token=await f.begin("match",game.reference);await assert.rejects(f.begin("match",game.reference),e=>e.status===409);assert.equal(f.ledger.size,f.awards.length);assert.equal(await ads.grant(f.db,{...proof(token),eligible:false}),null);assert.deepEqual(await f.grant(token),{id:"p"});assert.equal(f.ledger.get("reward-ad:extra:match:"+game.reference),game.coins);assert.equal(await f.grant(token),null);}
 assert.equal((await f.state("match",f.games[3].reference)).ready,false);await assert.rejects(f.begin("match",f.games[3].reference),e=>e.status===409);
});
test("daily attendance must first be claimed; doubles exact XP/coins including streak",async()=>{
 const f=fixture();await assert.rejects(f.begin("attendance",day),e=>e.status===409);f.ledger.set("daily-login:"+day,25);
 const a=await f.begin("attendance",day);assert.equal(a.coins,25);assert.equal(a.xp,25);assert.equal(f.xp,0);assert.deepEqual(await f.grant(a),{id:"p",xp:25});
 assert.equal(f.ledger.get("reward-ad:extra:attendance:"+day),25);assert.equal(f.xp,25);await assert.rejects(f.begin("attendance",day),e=>e.status===409);
});
test("pact awards only ten points once per day; next Dubai date can claim again",async()=>{
 const f=fixture();const a=await f.begin("pact",day);assert.equal(a.points,10);assert.equal(f.awards.length,0);await f.grant(a);assert.equal(f.awards[0].points,10);assert.equal(f.ledger.size,0);await assert.rejects(f.begin("pact",day),e=>e.status===409);f.reset();await f.grant(await f.begin("pact","2026-12-31"));assert.equal(f.awards.reduce((s,a)=>s+a.points,0),20);
});
test("24-hour trial does not grant permanent ownership and restores permanent equipment on expiration",async()=>{
 const f=fixture();f.owned.add(title.id);await assert.rejects(f.begin("trial",title.id),e=>e.status===409);const a=await f.begin("trial",frame.id);assert.equal((await f.grant(a)).cityEquipped.frame.trial,true);assert.equal(f.owned.has(frame.id),false);assert.equal(f.equipped.length,1);assert.equal(f.awards[0].category,"frame");assert.ok(f.awards[0].expiresAt>Date.now()+86300000);await assert.rejects(f.begin("trial",frame.id),e=>e.status===409);
 f.reset();assert.equal((await f.state("trial",frame.id)).ready,false);f.awards[0].expiresAt=Date.now()-1;assert.equal((await extra.effectiveEquipment(f.db,"p")).frame,undefined);assert.equal((await extra.effectiveEquipment(f.db,"p")).title.id,title.id);assert.equal((await f.state("trial",frame.id)).ready,true);
});
