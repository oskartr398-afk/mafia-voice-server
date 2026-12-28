const test=require("node:test");
const assert=require("node:assert/strict");
const {nightActors,citizenShotVictims}=require("../night-rules");
const sniper={id:"s",role:"sniper",alive:true},assistant={id:"m",role:"mafia",alive:true},godfather={id:"g",role:"silencer",alive:true},town={id:"t",role:"citizen_sniper",alive:true},citizen={id:"c",role:"citizen",alive:true},doctor={id:"d",role:"doctor",alive:true},elder={id:"e",role:"elder",alive:true};
test("mafia can shoot on every night, even with a previous shot flag",()=>{
 const room={players:[sniper,assistant,town],nightStep:"kill",round:1,shotsUsed:{s:true}};
 assert.deepEqual(nightActors(room),[sniper]);room.round=2;assert.deepEqual(nightActors(room),[sniper]);
 room.players=[{...sniper,alive:false},assistant,town];room.shotsUsed.m=true;assert.deepEqual(nightActors(room),[assistant]);
 room.blockedId="m";assert.deepEqual(nightActors(room),[]);
});
test("citizen sniper keeps one shot per match and all three mafia roles are valid targets",()=>{
 const room={players:[town],nightStep:"citizen_shot",shotsUsed:{}};assert.deepEqual(nightActors(room),[town]);room.shotsUsed.t=true;assert.deepEqual(nightActors(room),[]);
 for(const target of [sniper,assistant,godfather])assert.deepEqual(citizenShotVictims(town,target),[target]);
 for(const target of [citizen,doctor,elder,{role:"joker"}])assert.deepEqual(citizenShotVictims(town,target),[town,target]);
});

test("6 to 16 players: town shot has priority; friendly fire eliminates sniper and victim",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
 const fn=source.slice(source.indexOf("function resolveNight(room)"),source.indexOf("function beginVote(room)"));
 const {isMafia,buildNightReport}=require("../night-rules"),matchStats=require("../match-stats");
 function play(count,{mafiaTarget="c",shotTarget=null,protectId=null}={}){
  const players=[sniper,town,citizen,doctor,elder,{id:"c2",role:"citizen",alive:true}];
  for(let i=players.length;i<count;i++)players.push({id:"extra"+i,role:i===6||i===12?"mafia":i===9?"silencer":"citizen",alive:true});
  const live=players.map((p,i)=>({...p,seat:i+1,name:p.id,micOn:true,cameraOn:true}));
  const room={round:1,players:live,actions:{"kill:s":{type:"kill",targetId:mafiaTarget},...(shotTarget?{"citizen_shot:t":{type:"citizen_shot",targetId:shotTarget}}:{}),...(protectId?{"protect:d":{type:"protect",targetId:protectId}}:{})},log:[],matchStats:matchStats.init(live)};
  const run=vm.runInNewContext(fn+";({resolveNight,applyNightRecapStep})",{clearPhaseTimer(){},player:(r,id)=>r.players.find(p=>p.id===id),isMafia,citizenShotVictims,buildNightReport,matchStats,schedulePhase(){},note:(r,msg)=>r.log.push(msg),checkWinner:()=>false,alive:r=>r.players.filter(p=>p.alive),advanceSpeaker(){}});
  run.resolveNight(room);
  assert.equal(room.phase,"recap");
  assert.ok(room.players.every(p=>p.alive),"no player is eliminated before the judge's report");
  assert.ok(room.players.every(p=>!p.micOn&&!p.cameraOn));
  assert.deepEqual(room.log,[],"elimination log must not announce future victims");
  const seen=[];
  for(const step of room.nightReport.steps){
    // On the spinning/speaking step, the victim remains alive.
    if(step.key==="elimination")assert.equal(room.players.find(p=>p.seat===step.seat).alive,true);
    run.applyNightRecapStep(room,step);
    if(step.key==="elimination")seen.push(step.seat);
    assert.deepEqual(room.players.filter(p=>!p.alive).map(p=>p.seat).sort((a,b)=>a-b),seen.slice().sort((a,b)=>a-b));
  }
  return room;
 }
 const dead=r=>r.players.filter(p=>!p.alive).map(p=>p.id);
 for(let count=6;count<=16;count++){
  const right=play(count,{shotTarget:"s"});assert.deepEqual(dead(right),["s"]);assert.equal(right.phase,"recap");assert.equal(right.nightReport.steps[0].key,"mafia_overridden");assert.equal(right.matchStats.events.filter(e=>e.type==="night").length,0);assert.equal(right.matchStats.events.filter(e=>e.type==="shot").length,1);
  const wrong=play(count,{shotTarget:"c2"});assert.deepEqual(dead(wrong),["t","c2"]);assert.match(wrong.log.join(" "),/أخطأ قناص الصالحين/);assert.deepEqual(wrong.nightReport.steps.filter(x=>x.key==="elimination").map(x=>x.seat),[2,6]);assert.equal(wrong.nightReport.steps[2].seat,6);assert.equal(wrong.matchStats.events.find(e=>e.type==="mistake").seat,wrong.players.find(p=>p.id==="t").seat);
  const protectedWrong=play(count,{shotTarget:"c",protectId:"c"});assert.deepEqual(dead(protectedWrong),["t","c"]);assert.match(protectedWrong.log.join(" "),/نجح الطبيب/);assert.equal(protectedWrong.nightReport.steps[0].key,"mafia_protected");assert.equal(protectedWrong.nightReport.steps[1].key,"doctor_saved");assert.equal(protectedWrong.matchStats.events.filter(e=>e.type==="save").length,1);
  const mafiaOnly=play(count);assert.deepEqual(dead(mafiaOnly),["c"]);assert.equal(mafiaOnly.nightReport.steps[0].key,"mafia_success");assert.equal(mafiaOnly.nightReport.steps[1].key,"doctor_none");assert.equal(mafiaOnly.matchStats.events.filter(e=>e.type==="night").length,1);
  const rescued=play(count,{protectId:"c"});assert.deepEqual(dead(rescued),[]);assert.equal(rescued.nightReport.steps.at(-1).key,"no_elimination");assert.equal(rescued.nightReport.steps[1].key,"doctor_saved");
  const quiet=play(count,{mafiaTarget:null});assert.deepEqual(dead(quiet),[]);assert.equal(quiet.nightReport.steps[0].key,"mafia_none");assert.equal(quiet.nightReport.steps[2].key,"shot_none");
  for(const r of [right,wrong,protectedWrong,mafiaOnly])for(const p of r.players.filter(p=>!p.alive)){assert.equal(p.micOn,false);assert.equal(p.cameraOn,false);}
 }
});

test("a final daytime ballot independently removes at most one player",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
 const fn=source.slice(source.indexOf("function finishBallot(room"),source.indexOf("function action(room"));
 const reveal=source.slice(source.indexOf("function applyNightRecapStep(room"),source.indexOf("function beginVote(room"));
 const matchStats=require("../match-stats");
 for(let count=6;count<=16;count++){
  for(const tied of [false,true]){
   const players=Array.from({length:count},(_,i)=>({id:"p"+i,name:"P"+i,seat:i+1,role:"citizen",alive:i!==0,micOn:true,cameraOn:true}));
   const room={players,round:1,phase:"day",ballotStage:3,votes:{},matchStats:matchStats.init(players),log:[]};
   const counts=tied?{p1:3,p2:3}:{p1:3,p2:2};
   const run=vm.runInNewContext(fn+reveal+";({resolveVote,applyNightRecapStep,finishNightRecap})",{matchStats,buildBallotReport:require("../night-rules").buildBallotReport,player:(r,id)=>r.players.find(p=>p.id===id),countVotes:()=>counts,note:(r,msg)=>r.log.push(msg),checkWinner:()=>false,resetRound(){},schedulePhase(){},clearPhaseTimer(){}});
   run.resolveVote(room);
   if(!tied){assert.equal(room.phase,"recap");assert.equal(room.nightReport.kind,"ballot");assert.equal(players[1].alive,true);assert.equal(room.log.length,0);run.applyNightRecapStep(room,room.nightReport.steps[0]);run.finishNightRecap(room);}
   assert.deepEqual(players.filter(p=>!p.alive).map(p=>p.id),tied?["p0"]:["p0","p1"]);
   assert.equal(room.round,2);
   if(!tied){assert.equal(players[1].micOn,false);assert.equal(players[1].cameraOn,false);}
  }
 }
});

test("only one assistant inherits the kill, while silencer and doctor have their own stages",()=>{
 const other={...assistant,id:"m2",seat:9}, first={...assistant,seat:2};
 const room={players:[other,first,sniper,godfather,doctor],nightStep:"kill"};
 assert.deepEqual(nightActors(room),[sniper]);
 room.players=room.players.map(p=>p.id==="s"?{...p,alive:false}:p);
 assert.deepEqual(nightActors(room),[first]);
 assert.deepEqual(nightActors(room,"silence"),[godfather]);
 assert.deepEqual(nightActors(room,"protect"),[doctor]);
});

test("mafia meeting lasts ten seconds every night, in human and bot rooms",()=>{
 const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"../server.js"),"utf8");
 const duration=source.match(/^const nightSeconds=.*$/m)[0];
 const schedule=source.slice(source.indexOf("function schedulePhase("),source.indexOf("function botPick("));
 for(const override of [undefined,"45","2"]){
  let delay;
  const run=require("node:vm").runInNewContext(duration+"\n"+schedule+"\n;({nightSeconds,schedulePhase})",{
   process:{env:{MAFIA_NIGHT_STAGE_SECONDS:override}},Date:{now:()=>5000},
   clearPhaseTimer(){},setTimeout:(cb,ms)=>{delay=ms;return {unref(){}};},scheduleBots(){}
  });
  for(const round of [1,2,5])for(const bot of [false,true]){
   const room={phase:"night",nightStep:"meeting",round,players:[{bot}]};
   run.schedulePhase(room);assert.equal(delay,10000);assert.equal(room.phaseEndsAt,15000);
  }
  assert.equal(run.nightSeconds("kill"),Number(override)||30);
 }
});

test("referee completes each announcement before marking that seat eliminated, even after reload",()=>{
 const source=require("node:fs").readFileSync(require("node:path").join(__dirname,"../server.js"),"utf8");
 const scheduler=source.slice(source.indexOf("function schedulePhase("),source.indexOf("function botPick("));
 const apply=source.slice(source.indexOf("function applyNightRecapStep("),source.indexOf("function finishNightRecap("));
 const build=require("../night-rules").buildNightReport;
 let now=1000,callback,delay;const updates=[];
 const room={phase:"recap",round:2,players:[{id:"a",seat:2,alive:true},{id:"b",seat:16,alive:true}],nightRecapCursor:0,nightRecapVictims:[{id:"a",seat:2},{id:"b",seat:16}],nightRecapDurationMs:null,log:[],
 nightReport:build(2,{mafia:"mafia_none",doctor:"doctor_none",shot:"shot_miss",shotSeat:16,victims:[2,16]})};
 const run=require("node:vm").runInNewContext(scheduler+"\n"+apply+"\n;schedulePhase",{
  process:{env:{}},Date:{now:()=>now},nightSeconds:()=>1,clearPhaseTimer:r=>{r.phaseTimer=null;r.phaseEndsAt=null;},
  setTimeout:(cb,ms)=>{callback=cb;delay=ms;return {unref(){}};},scheduleBots(){},
  note:(r,msg)=>r.log.push(msg),player:(r,id)=>r.players.find(p=>p.id===id),
  finishNightRecap:r=>{assert.ok(r.players.every(p=>!p.alive));r.phase="discussion";},
  broadcast:r=>updates.push({phase:r.phase,dead:r.players.filter(p=>!p.alive).map(p=>p.seat)})
 });
 const fire=()=>{now+=delay;callback();};
 run(room);const deadline=room.phaseEndsAt;
 for(let i=0;i<3;i++){fire();assert.ok(room.players.every(p=>p.alive));assert.equal(room.phaseEndsAt,deadline);}
 const firstDue=now+delay;now=firstDue-1;callback();assert.ok(room.players.every(p=>p.alive));
 fire();assert.equal(room.players[0].alive,false);assert.equal(room.players[1].alive,true);assert.equal(room.phaseEndsAt,deadline);
 // Resume the saved cursor with the same remaining time.
 const remaining=deadline-now;room.phaseTimer=null;run(room,remaining);
 assert.equal(room.phaseEndsAt,deadline);assert.equal(room.nightRecapCursor,4);
 now=deadline-1;callback();assert.equal(room.players[1].alive,true);
 fire();assert.equal(room.phase,"discussion");assert.deepEqual(updates.at(-1),{phase:"discussion",dead:[2,16]});
 assert.equal(room.log.filter(x=>x.startsWith("تم إقصاء")).length,2);
});
