"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {REWARDS,progress,installPact,PACT_QUERY}=require("../pact");
test("25 unique tiers, strictly rising requirements, and five permanent profile milestones",()=>{
 assert.equal(REWARDS.length,25);
 assert.deepEqual(REWARDS.filter(r=>r.mark).map(r=>r.tier),[5,10,15,20,25]);
 assert.equal(progress(0).tier,0);
 for(const r of REWARDS){assert.equal(progress(r.points).tier,r.tier);assert.equal(progress(r.points-1).tier,r.tier-1);assert.ok(r.xp>0&&r.xp<=200);}
 assert.equal(progress(100000).tier,25);assert.equal(progress(625).percent,100);
 assert.match(PACT_QUERY,/NOT r.abandoned/);
 assert.match(PACT_QUERY,/WHEN r.won THEN 15 ELSE 10 END/);
 assert.match(PACT_QUERY,/Asia\/Dubai/);
 assert.match(PACT_QUERY,/r.finished_at </);
});
function harness(){
 const routes=new Map(),notices=[],claims=new Set();
 let points=100,xp=0,season="2026-12-01",permanent=[];
 const c={query:async(sql,args)=>{
  if(sql.includes("FOR UPDATE"))return {rows:[{id:"AQ-00000001"}],rowCount:1};
  if(sql===PACT_QUERY){assert.deepEqual(args,["AQ-00000001"]);return {rows:[{points,matches:7,season,ends:"2027-01-01",claimed:[...claims].sort((a,b)=>a-b),collection:permanent}]};}
  if(sql.includes("INSERT INTO aqua_pact_claims")){
   assert.equal(args[0],"AQ-00000001");assert.equal(args[1],season);const added=[];
   for(const tier of args[2])if(!claims.has(tier)){claims.add(tier);added.push({tier});if(tier%5===0){permanent=[...new Set([...permanent,tier])].sort((a,b)=>a-b);}}
   return {rows:added,rowCount:added.length};
  }
  if(sql.includes("UPDATE aqua_players SET xp")){xp+=args[1];return {rows:[{xp}]};}
  throw Error(sql);
 }};
 const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
 installPact({get:(p,h)=>routes.set("GET "+p,h),post:(p,h)=>routes.set("POST "+p,h)},{route:f=>f,fail,limited(){},notify:(id,p)=>notices.push([id,p]),database:c,transact:async f=>f(c)});
 return {notices,claims,rollover(){season="2027-01-01";points=0;claims.clear();},async call(method,path,body){let result;await routes.get(method+" "+path)({session:{profile:{id:"AQ-00000001"}},body},{json:r=>result=r});return result;}};
}
test("claim only server-earned rewards, reject repeats, ignore arbitrary XP and preserve collectibles after reset",async()=>{
 const h=harness();
 const current=await h.call("GET","/pact");assert.equal(current.tier,6);
 await assert.rejects(h.call("POST","/pact/claim",{season:current.season,tier:25}),e=>e.status===409);
 await assert.rejects(h.call("POST","/pact/claim",{season:"2026-11-01",tier:1}),e=>e.status===409);
 await assert.rejects(h.call("POST","/pact/claim",{season:current.season,tier:"25"}),e=>e.status===400);
 const one=await h.call("POST","/pact/claim",{season:current.season,tier:5,xp:999999,playerId:"fake"});
 assert.equal(one.reward,60);assert.equal(one.state.markTier,5);
 await assert.rejects(h.call("POST","/pact/claim",{season:current.season,tier:5}),e=>e.status===409);
 const all=await h.call("POST","/pact/claim",{season:current.season,tier:"all"});
 assert.equal(all.xp,REWARDS.slice(0,6).reduce((n,r)=>n+r.xp,0));assert.equal(all.state.claimed.length,6);
 await assert.rejects(h.call("POST","/pact/claim",{season:current.season,tier:"all"}),e=>e.status===409);
 h.rollover();const newSeason=await h.call("GET","/pact");assert.equal(newSeason.tier,0);assert.equal(newSeason.markTier,5);assert.deepEqual(newSeason.claimed,[]);
 assert.equal(h.notices.length,2);
});
