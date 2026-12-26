const test=require("node:test");
const assert=require("node:assert/strict");
const {nightActors,citizenShotVictim}=require("../night-rules");
const sniper={id:"s",role:"sniper",alive:true},assistant={id:"m",role:"mafia",alive:true},godfather={id:"g",role:"silencer",alive:true},town={id:"t",role:"citizen_sniper",alive:true},citizen={id:"c",role:"citizen",alive:true},doctor={id:"d",role:"doctor",alive:true},elder={id:"e",role:"elder",alive:true};
test("mafia can shoot on every night, even with a previous shot flag",()=>{
 const room={players:[sniper,assistant,town],nightStep:"kill",round:1,shotsUsed:{s:true}};
 assert.deepEqual(nightActors(room),[sniper]);room.round=2;assert.deepEqual(nightActors(room),[sniper]);
 room.players=[{...sniper,alive:false},assistant,town];room.shotsUsed.m=true;assert.deepEqual(nightActors(room),[assistant]);
 room.blockedId="m";assert.deepEqual(nightActors(room),[]);
});
test("citizen sniper keeps one shot per match and all three mafia roles are valid targets",()=>{
 const room={players:[town],nightStep:"citizen_shot",shotsUsed:{}};assert.deepEqual(nightActors(room),[town]);room.shotsUsed.t=true;assert.deepEqual(nightActors(room),[]);
 for(const target of [sniper,assistant,godfather])assert.equal(citizenShotVictim(town,target),target);
 for(const target of [citizen,doctor,elder,{role:"joker"}])assert.equal(citizenShotVictim(town,target),town);
});

test("night resolution keeps wrongly targeted civilians alive and preserves doctor protection",()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const source=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
 const fn=source.slice(source.indexOf("function resolveNight(room)"),source.indexOf("function beginVote(room)"));
 const {isMafia}=require("../night-rules");
 function play(targetId,protectId){
  const players=[sniper,assistant,godfather,town,citizen,doctor,elder].map((p,i)=>({...p,seat:i+1,name:p.id,micOn:true,cameraOn:true}));
  const room={players,actions:{"kill:s":{type:"kill",targetId:"c"},"citizen_shot:t":{type:"citizen_shot",targetId},...(protectId?{"protect:d":{type:"protect",targetId:protectId}}:{})},log:[]};
  const run=vm.runInNewContext(fn+";resolveNight",{clearPhaseTimer(){},player:(r,id)=>r.players.find(p=>p.id===id),isMafia,citizenShotVictim,note:(r,msg)=>r.log.push(msg),checkWinner:()=>false,alive:r=>r.players.filter(p=>p.alive),advanceSpeaker(){}});
  run(room);return room;
 }
 const wrong=play("c","c");assert.equal(wrong.players.find(p=>p.id==="c").alive,true);assert.equal(wrong.players.find(p=>p.id==="t").alive,false);assert.match(wrong.log[0],/أخطأ قناص المواطنين/);assert.match(wrong.log[0],/نجح الطبيب/);
 const right=play("g","c");assert.equal(right.players.find(p=>p.id==="g").alive,false);assert.equal(right.players.find(p=>p.id==="t").alive,true);
});
