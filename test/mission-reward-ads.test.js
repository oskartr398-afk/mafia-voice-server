"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const ads=require("../daily-ads"),mission=require("../mission-rewards"),{MISSIONS,missionById}=require("../city-rules");
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const ok=()=>true;
const proof=(token,transaction)=>({eligible:true,token,transaction,timestamp:Date.now()});
function fixture(){
 const attempts=new Map(),ledger=new Map(),txs=new Set();
 const progress=new Map(MISSIONS.map(m=>[m.id,m.goal-1]));
 let day="2026-12-30",week="2026-12-28";
 const stamp=key=>missionById(key).period==="day"?day:week;
 const db={async query(sql,args){
  if(sql.startsWith("SELECT id FROM aqua_players"))return {rowCount:1};
  if(sql.includes("AS progress")&&sql.includes("AS pending")){
   const [id,key]=args,m=missionById(key),date=stamp(key);
   assert.equal(id,"player");
   assert.match(sql,/NOT abandoned/);
   if(m.metric==="wins")assert.match(sql,/AND won/);
   else if(m.metric==="mvps")assert.match(sql,/AND mvp/);
   const claimed=ledger.has(mission.ref(key,date)),pending=[...attempts.values()].some(a=>a.mission_id===key&&a.stamp===date&&!a.tx_id&&!a.released_at);
   return {rows:[{stamp:date,progress:progress.get(key),claimed,pending}]};
  }
  if(sql.startsWith("INSERT INTO aqua_ad_attempts")){
   assert.match(sql,/'mission'/);
   const [token_hash,player_id,stamp,mission_id]=args;
   attempts.set(token_hash,{token_hash,player_id,stamp,purpose:"mission",mission_id,step:1,tx_id:null,created_at:new Date(Date.now()-1000),expires_at:new Date(Date.now()+300000)});
   return {rowCount:1};
  }
  if(sql.startsWith("SELECT player_id"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("SELECT *,"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("UPDATE aqua_ad_attempts")){
   if(txs.has(args[1]))return {rowCount:0};txs.add(args[1]);attempts.get(args[0]).tx_id=args[1];return {rowCount:1};
  }
  if(sql.startsWith("WITH marked AS")){
   const [id,date,marker,goal,credit,coins]=args,key=marker.split(":")[1],m=missionById(key);
   assert.equal(id,"player");assert.equal(marker,mission.ref(key,date));assert.equal(credit,mission.adRef(key,date));assert.equal(goal,m.goal);assert.equal(coins,m.coins);
   assert.match(sql,/NOT abandoned/);assert.match(sql,/ON CONFLICT DO NOTHING RETURNING player_id/);
   if(m.metric==="wins")assert.match(sql,/AND won/);if(m.metric==="mvps")assert.match(sql,/AND mvp/);
   if(ledger.has(marker)||progress.get(key)<goal)return {rowCount:0};
   ledger.set(marker,0);ledger.set(credit,coins);return {rowCount:1};
  }
  if(sql.startsWith("INSERT INTO aqua_city_ledger")){
   if(ledger.has(args[1]))return {rowCount:0};ledger.set(args[1],args[2]);return {rowCount:1};
  }
  if(sql.startsWith("SELECT ("))return {rows:[{coins:[...ledger.values()].reduce((a,b)=>a+b,0)}]};
  throw Error(sql);
 }};
 return {db,attempts,ledger,progress,stamp,reset(){day="2026-12-31";week="2027-01-04";},unlock(){for(const m of MISSIONS)progress.set(m.id,m.goal);},get coins(){return [...ledger.values()].reduce((a,b)=>a+b,0);}};
}
test("all five unlocked missions get their exact server-defined coin rewards only after a verified callback",async()=>{
 const f=fixture();
 for(const m of MISSIONS)await assert.rejects(ads.beginMission(f.db,"player",m.id,f.stamp(m.id),fail,ok),e=>e.status===409);
 await assert.rejects(ads.beginMission(f.db,"player","forged","2026-12-30",fail,ok),e=>e.status===400);
 f.unlock();
 await assert.rejects(ads.beginMission(f.db,"player","day-play","2026-12-29",fail,ok),e=>e.status===409);
 await assert.rejects(ads.beginMission(f.db,"player","day-play",f.stamp("day-play"),fail,()=>false),e=>e.status===409);
 for(const m of MISSIONS){
  const count=f.coins,day=f.stamp(m.id);
  const r=await ads.beginMission(f.db,"player",m.id,day,fail,ok);
  assert.equal(r.coins,m.coins);assert.equal(r.day,day);assert.equal(f.coins,count);
  await assert.rejects(ads.beginMission(f.db,"player",m.id,day,fail,ok),e=>e.status===409);
  assert.equal(await ads.grant(f.db,{...proof(r.token,m.id),eligible:false}),null);
  assert.equal(f.coins,count);
  assert.equal(await ads.grant(f.db,proof(r.token,m.id)),"player");
  assert.equal(f.coins,count+m.coins);assert.equal(f.ledger.get(mission.ref(m.id,day)),0);
  assert.equal(f.ledger.get(mission.adRef(m.id,day)),m.coins);
  assert.equal(await ads.grant(f.db,proof(r.token,m.id+"-replay")),null);
  await assert.rejects(ads.beginMission(f.db,"player",m.id,day,fail,ok),e=>e.status===409);
 }
 assert.equal(f.coins,310);
 assert.deepEqual(ads.spendPlan(f.coins,f.coins,20,true),{ok:false,reason:"gift"});
 assert.deepEqual(ads.spendPlan(f.coins,f.coins,20,false),{ok:true,adCoins:20,regularCoins:0});
});
test("previous direct claim and two issued tokens never double-credit the same mission",async()=>{
 const f=fixture();f.unlock();f.ledger.set(mission.ref("day-play",f.stamp("day-play")),20);
 await assert.rejects(ads.beginMission(f.db,"player","day-play",f.stamp("day-play"),fail,ok),e=>e.status===409);
 const a=await ads.beginMission(f.db,"player","day-win",f.stamp("day-win"),fail,ok);
 f.attempts.get(ads.hash(a.token)).released_at=new Date();
 const b=await ads.beginMission(f.db,"player","day-win",f.stamp("day-win"),fail,ok);
 assert.equal(await ads.grant(f.db,proof(a.token,"one")),"player");
 assert.equal(await ads.grant(f.db,proof(b.token,"two")),null);assert.equal(f.coins,45);
});
test("signed late callback binds to old period; new period mission remains independently claimable",async()=>{
 const f=fixture();f.unlock();
 const r=await ads.beginMission(f.db,"player","week-win",f.stamp("week-win"),fail,ok);
 const old=r.day;f.reset();
 const n=await ads.beginMission(f.db,"player","week-win",f.stamp("week-win"),fail,ok);
 assert.equal(await ads.grant(f.db,proof(n.token,"new")),"player");
 assert.equal(await ads.grant(f.db,proof(r.token,"old")),"player");
 assert.equal(f.ledger.get(mission.adRef("week-win",old)),90);assert.equal(f.ledger.get(mission.adRef("week-win",n.day)),90);
 assert.equal(f.coins,180);
});
test("transaction id cannot credit two missions; expired proof cannot credit",async()=>{
 const f=fixture();f.unlock();
 const a=await ads.beginMission(f.db,"player","day-play",f.stamp("day-play"),fail,ok);
 const b=await ads.beginMission(f.db,"player","day-win",f.stamp("day-win"),fail,ok);
 assert.equal(await ads.grant(f.db,{...proof(a.token,"bad"),timestamp:Date.now()-900000}),null);
 assert.equal(await ads.grant(f.db,proof(a.token,"same")),"player");
 assert.equal(await ads.grant(f.db,proof(b.token,"same")),null);assert.equal(f.coins,20);
 assert.equal(await ads.grant(f.db,proof(b.token,"other")),"player");
});
test("city claim route blocks ad bypass in live mode and preserves direct pre-release claims",async()=>{
 const dbpath=require.resolve("../database"),cached=require.cache[dbpath];
 require.cache[dbpath]={id:dbpath,filename:dbpath,loaded:true,exports:{pool:null}};
 let installCity;try{({installCity}=require("../city"));}finally{if(cached)require.cache[dbpath]=cached;else delete require.cache[dbpath];}
 const f=fixture();f.unlock();const posts=new Map();let transactions=0,output;
 installCity({get(){},post(path,fn){posts.set(path,fn);}},{route:f=>f,limited(){},fail,notify(){},database:f.db,transact:async fn=>{transactions++;return fn(f.db);}});
 const old=process.env.AQUA_ADS_LIVE,request={session:{profile:{id:"player"}},body:{id:"day-play",stamp:f.stamp("day-play")}},res={json:x=>{output=x;}};
 try{
  process.env.AQUA_ADS_LIVE="1";await assert.rejects(posts.get("/city/mission")(request,res),e=>e.status===409);
  assert.equal(transactions,0);assert.equal(f.coins,0);
  delete process.env.AQUA_ADS_LIVE;
  await posts.get("/city/mission")(request,res);
  assert.equal(output.reward,20);assert.equal(output.coins,20);assert.equal(f.ledger.get(mission.ref("day-play",f.stamp("day-play"))),20);
  assert.equal(f.ledger.has(mission.adRef("day-play",f.stamp("day-play"))),false);
  await assert.rejects(posts.get("/city/mission")(request,res),e=>e.status===409);
 }finally{if(old===undefined)delete process.env.AQUA_ADS_LIVE;else process.env.AQUA_ADS_LIVE=old;}
});
