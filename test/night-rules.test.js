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

test("night resolution eliminates both on mistaken shot and preserves doctor protection",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
 const fn=source.slice(source.indexOf("function resolveNight(room)"),source.indexOf("function beginVote(room)"));
 const {isMafia}=require("../night-rules");
 function play(targetId,protectId){
  const players=[sniper,assistant,godfather,town,citizen,doctor,elder].map((p,i)=>({...p,seat:i+1,name:p.id,micOn:true,cameraOn:true}));
  const room={players,actions:{"kill:s":{type:"kill",targetId:"c"},"citizen_shot:t":{type:"citizen_shot",targetId},...(protectId?{"protect:d":{type:"protect",targetId:protectId}}:{})},log:[]};
  const run=vm.runInNewContext(fn+";resolveNight",{clearPhaseTimer(){},player:(r,id)=>r.players.find(p=>p.id===id),isMafia,citizenShotVictims,note:(r,msg)=>r.log.push(msg),checkWinner:()=>false,alive:r=>r.players.filter(p=>p.alive),advanceSpeaker(){}});
  run(room);return room;
 }
 const wrong=play("c","c");assert.equal(wrong.players.find(p=>p.id==="c").alive,false);assert.equal(wrong.players.find(p=>p.id==="t").alive,false);assert.match(wrong.log[0],/أخطأ قناص الصالحين/);assert.match(wrong.log[0],/نجح الطبيب/);
 const right=play("g","c");assert.equal(right.players.find(p=>p.id==="g").alive,false);assert.equal(right.players.find(p=>p.id==="t").alive,true);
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
