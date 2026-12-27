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
test("announcement and family badge return distinct database records",async()=>{
 const handlers=new Map(),api={get:(p,h)=>handlers.set("GET "+p,h),post:(p,h)=>handlers.set("POST "+p,h)};
 const calls=[],database={query:async(sql,args)=>{calls.push([sql,args]);return {rows:[sql.includes("aqua_announcements")?{id:1,body:"أهلاً بكم"}:{name:"Night Lords",emblem:"♠"}]}}};
 install(api,{route:f=>f,fail(){},limited(){},notify(){},database});
 let result;await handlers.get("GET /community/announcement")({session:{profile:{id:"AQ-12345678"}}},{json:d=>result=d});
 assert.deepEqual(result,{announcement:{id:1,body:"أهلاً بكم"},family:{name:"Night Lords",emblem:"♠"}});
 assert.equal(calls.length,2);assert.deepEqual(calls[1][1],["AQ-12345678"]);
});
test("podium snapshot freezes ranking even when the later leaderboard changes",async()=>{
 const {seasonPodium}=require("../community");let closed=false,ranking=[{id:"a",points:20,wins:5},{id:"b",points:10,wins:2}],stored=[];
 const transact=async f=>f({query:async(sql,args)=>{
  if(sql.includes("to_char"))return {rows:[{season:"2026-11-01",start:new Date("2026-11-30T20:00:00Z")}]};
  if(sql.includes("pg_advisory"))return {rows:[]};
  if(sql.includes("INSERT INTO aqua_closed_seasons")){const existing=closed;closed=true;return {rowCount:existing?0:1};}
  if(sql.includes("FROM aqua_results"))return {rows:ranking};
  if(sql.includes("INSERT INTO aqua_season_podium")){stored.push({rank:args[1],id:args[2],points:args[3],wins:args[4]});return {rowCount:1};}
  if(sql.includes("FROM aqua_season_podium"))return {rows:stored};
  throw Error(sql);
 }});
 const first=await seasonPodium(transact);ranking=[{id:"c",points:50,wins:10}];const second=await seasonPodium(transact);
 assert.deepEqual(first.rows,second.rows);assert.equal(second.rows[0].id,"a");
});
test("ordinary member cannot edit, remove or transfer a clan",async()=>{
 const handlers=new Map(),api={get:(p,h)=>handlers.set("GET "+p,h),post:(p,h)=>handlers.set("POST "+p,h)};
 const fail=(status,msg)=>{throw Object.assign(Error(msg),{status})};
 const transact=async f=>f({query:async(sql)=>{if(sql.includes("pg_advisory"))return {rows:[]};if(sql.includes("owner_id"))return {rows:[{clan_id:"clan",owner_id:"AQ-87654321"}]};throw Error("unauthorized SQL: "+sql);}});
 install(api,{route:f=>f,fail,limited(){},notify(){},transact});
 for(const action of ["edit","kick","transfer"])await assert.rejects(handlers.get("POST /community/clans")({session:{profile:{id:"AQ-12345678"}},body:{action}},{}),e=>e.status===403);
});
