"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const ads=require("../daily-ads"),periods=require("../period-rewards");
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
const locked=()=>true;
function fixture(){
 const attempts=new Map(),claimed=new Set(),txs=new Set(),coins=new Map();
 let xp=100,weekly=4,monthly=19,period="2026-12-28",month="2026-12-01";
 let latest={weekly:null,monthly:null};
 const db={async query(sql,args){
  if(sql.startsWith("SELECT id FROM aqua_players"))return {rowCount:1};
  if(sql.includes("AS played")&&sql.includes("FROM aqua_players p")){
   const kind=sql.includes("aa.purpose='weekly'")?"weekly":"monthly",day=kind==="weekly"?period:month;
   const pending=[...attempts.values()].some(a=>a.purpose===kind&&a.stamp===day&&!a.tx_id&&!a.released_at&&a.expires_at>Date.now());
   return {rows:[{day,reset:"2027-01-04",played:kind==="weekly"?weekly:monthly,claimed:claimed.has(kind+":"+day)||latest[kind]===day,pending}]};
  }
  if(sql.startsWith("INSERT INTO aqua_ad_attempts")){
   const [token_hash,player_id,stamp,purpose]=args;
   attempts.set(token_hash,{token_hash,player_id,stamp,purpose,step:1,tx_id:null,created_at:new Date(Date.now()-1000),expires_at:new Date(Date.now()+300000)});
   return {rowCount:1};
  }
  if(sql.startsWith("SELECT player_id"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("SELECT *,"))return {rows:[attempts.get(args[0])].filter(Boolean)};
  if(sql.startsWith("UPDATE aqua_ad_attempts")){
   if(txs.has(args[1]))return {rowCount:0};txs.add(args[1]);attempts.get(args[0]).tx_id=args[1];return {rowCount:1};
  }
  if(sql.startsWith("WITH claimed AS")){
   assert.match(sql,/ON CONFLICT DO NOTHING/);assert.match(sql,/NOT abandoned/);assert.match(sql,/GREATEST/);
   const [id,date,key,required,amount]=args;
   assert.equal(id,"player");assert.equal(required,periods.REWARDS[key].required);assert.equal(amount,periods.REWARDS[key].xp);
   if(claimed.has(key+":"+date)||latest[key]===date||(key==="weekly"?weekly:monthly)<required)return {rows:[]};
   claimed.add(key+":"+date);latest[key]=[latest[key],date].filter(Boolean).sort().at(-1);xp+=amount;return {rows:[{xp,day:date}]};
  }
  if(sql.startsWith("INSERT INTO aqua_city_ledger")){if(coins.has(args[1]))return {rowCount:0};coins.set(args[1],args[2]);return {rowCount:1};}
  throw Error(sql);
 }};
 return {db,attempts,claimed,coins,get xp(){return xp},unlock(){weekly=5;monthly=20;},setWeek(day){period=day;},get latest(){return latest}};
}
const proof=(token,transaction)=>({eligible:true,token,transaction,timestamp:Date.now()});
test("weekly and monthly ads require their own completed real-match threshold, then credit exactly their server XP",async()=>{
 const f=fixture(),begin=(key,day)=>ads.beginPeriod(f.db,"player",key,day,fail,locked);
 await assert.rejects(begin("weekly","2026-12-28"),e=>e.status===409);
 await assert.rejects(begin("monthly","2026-12-01"),e=>e.status===409);
 f.unlock();await assert.rejects(begin("weekly","2026-12-21"),e=>e.status===409);
 await assert.rejects(ads.beginPeriod(f.db,"player","weekly","2026-12-28",fail,()=>false),e=>e.status===409);
 const w=await begin("weekly","2026-12-28");
 assert.equal(w.xp,150);assert.equal(w.key,"weekly");assert.equal(f.xp,100);
 await assert.rejects(begin("weekly","2026-12-28"),e=>e.status===409);
 const m=await begin("monthly","2026-12-01");
 assert.equal(m.xp,500);
 assert.equal(await ads.grant(f.db,{...proof(w.token,"one"),eligible:false}),null);assert.equal(f.xp,100);
 assert.equal(await ads.grant(f.db,proof(w.token,"one")),"player");assert.equal(f.xp,250);
 assert.equal(await ads.grant(f.db,proof(w.token,"two")),null);
 assert.equal(await ads.grant(f.db,proof(m.token,"one")),null);
 assert.equal(await ads.grant(f.db,proof(m.token,"two")),"player");assert.equal(f.xp,750);
 assert.deepEqual([...f.claimed],["weekly:2026-12-28","monthly:2026-12-01"]);
 assert.equal(f.coins.size,0);
 await assert.rejects(begin("weekly","2026-12-28"),e=>e.status===409);
});
test("delayed reward crossing Dubai reset credits its original period without moving a newer claim backward",async()=>{
 const f=fixture();f.unlock();
 const old=await ads.beginPeriod(f.db,"player","weekly","2026-12-28",fail,locked);
 f.setWeek("2027-01-04");const next=await ads.beginPeriod(f.db,"player","weekly","2027-01-04",fail,locked);
 assert.equal(await ads.grant(f.db,proof(next.token,"new")),"player");
 assert.equal(await ads.grant(f.db,proof(old.token,"old")),"player");
 assert.equal(f.latest.weekly,"2027-01-04");assert.equal(f.xp,400);
 assert.equal(await ads.grant(f.db,proof(old.token,"again")),null);
});
test("duplicate issued attempts cannot duplicate a period award",async()=>{
 const f=fixture();f.unlock();
 const w=await ads.beginPeriod(f.db,"player","weekly","2026-12-28",fail,locked);
 f.attempts.get(ads.hash(w.token)).released_at=new Date();
 const w2=await ads.beginPeriod(f.db,"player","weekly","2026-12-28",fail,locked);
 assert.equal(await ads.grant(f.db,proof(w.token,"one")),"player");
 assert.equal(await ads.grant(f.db,proof(w2.token,"two")),null);
 assert.equal(f.xp,250);
});
test("live progression route rejects direct weekly/monthly claims; daily remains independent",async()=>{
 const dbpath=require.resolve("../database"),cached=require.cache[dbpath];
 // Route is exercised with its injected database and transaction, never a real account.
 require.cache[dbpath]={id:dbpath,filename:dbpath,loaded:true,exports:{pool:null}};
 let installProgression;
 try{({installProgression}=require("../progression"));}finally{if(cached)require.cache[dbpath]=cached;else delete require.cache[dbpath];}
 const posts=new Map();let queries=0,tx=0;
 const api={get(){},post(path,fn){posts.set(path,fn);}};
 installProgression(api,{route:f=>f,limited(){},fail,notify(){},database:{async query(){queries++;return {rowCount:1,rows:[{xp:125,day:"2026-12-30",streak:1,coins:5}]};}},transact:async()=>{tx++;throw Error("must not enter transaction");}});
 const previous=process.env.AQUA_ADS_LIVE;process.env.AQUA_ADS_LIVE="1";
 try{
  const req={session:{profile:{id:"player"}}},res={json:v=>v};
  for(const k of ["weekly","monthly"])await assert.rejects(posts.get("/progression/"+k)(req,res),e=>e.status===409);
  assert.equal(queries,0);assert.equal(tx,0);
  await posts.get("/progression/daily")(req,res);
  assert.equal(queries,1);assert.equal(tx,0);
 }finally{if(previous===undefined)delete process.env.AQUA_ADS_LIVE;else process.env.AQUA_ADS_LIVE=previous;}
});
