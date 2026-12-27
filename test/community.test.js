const test=require("node:test"),assert=require("node:assert/strict");
const match=require("../match-stats");
const {clanName,ACHIEVEMENTS,install}=require("../community");
const players=[{id:"a",name:"Doctor",role:"doctor",seat:1,alive:true},{id:"b",name:"Sheikh",role:"sniper",seat:2,alive:true},{id:"c",name:"Citizen",role:"citizen",seat:3,alive:true},{id:"d",name:"TownSniper",role:"citizen_sniper",seat:4,alive:true},{id:"e",name:"Bot",role:"citizen",seat:5,alive:true,bot:true}];
test("MVP uses actual night and vote events, excludes bots and players who left",()=>{
 const room={round:1,players:players.map(p=>({...p})),roster:[{id:"a"}],winner:"town",matchStats:match.init(players),ballotStage:2,votes:{a:"b",c:"b"}};
 match.night(room,[["b",{type:"kill",targetId:"c"}],["a",{type:"protect",targetId:"c"}]],"c","c",null);
 match.ballot(room,room.players[1],{b:2},true);
 room.players[1].alive=false;
 let summary=match.finish(room);assert.equal(summary.mvp.id,"a");
 assert.equal(summary.mvp.saves,1);assert.equal(summary.mvp.correctVotes,1);assert.equal(summary.mvp.score,5);assert.equal(summary.events.length,2);
 match.abandon(room,"a");summary=match.finish(room);assert.equal(summary.mvp.id,"c");
});
test("family names reject abusive or invalid content; achievement rewards are bounded",()=>{
 assert.equal(clanName("Night Lords"),"Night Lords");
 assert.equal(clanName("عائلة الظلال"),"عائلة الظلال");
 for(const value of ["","xx","<script>","fuck",null])assert.equal(clanName(value),null);
 assert.equal(new Set(ACHIEVEMENTS.map(x=>x.key)).size,ACHIEVEMENTS.length);
 assert.ok(ACHIEVEMENTS.every(x=>x.required>0&&x.xp>0&&x.xp<=500));
});
test("community admin routes reject a non-owner before reaching database",async()=>{
 const handlers=new Map(),api={get:(p,h)=>handlers.set("GET "+p,h),post:(p,h)=>handlers.set("POST "+p,h)};
 const fail=(status,msg)=>{throw Object.assign(Error(msg),{status})};install(api,{route:f=>f,fail,limited(){},notify(){}});
 for(const name of ["GET /community/admin","POST /community/admin"])
  await assert.rejects(handlers.get(name)({session:{profile:{id:"AQ-12345678",registered:true}},body:{action:"announce",body:"hello"}},{}),e=>e.status===403);
});
test("summary is exposed only when ended, season scoring excludes abandons",()=>{
 const fs=require("node:fs"),server=fs.readFileSync(__dirname+"/../server.js","utf8"),db=fs.readFileSync(__dirname+"/../database.js","utf8");
 assert.match(server,/matchSummary:room.phase==="ended"\?room.matchSummary:null/);
 assert.match(db,/CASE WHEN r.abandoned THEN 0 WHEN r.won THEN 50 ELSE 15 END/);
 assert.match(db,/interval '10 minutes'/);
});
