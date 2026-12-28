"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const modes=require("../game-modes"),rules=require("../tournament-rules"),night=require("../night-rules"),level=require("../public/progression-rules"),tournament=require("../tournament");
const source=fs.readFileSync(require("node:path").join(__dirname,"../server.js"),"utf8");
test("mode locks derive from real XP, not client mode or level",()=>{
 assert.equal(modes.allowed("pro",level.xpForLevel(14)),false);assert.equal(modes.allowed("pro",level.xpForLevel(15)),true);
 assert.equal(modes.allowed("chaos",level.xpForLevel(44)),false);assert.equal(modes.allowed("chaos",level.xpForLevel(45)),true);
 assert.equal(modes.allowed("official",Infinity),false);assert.equal(modes.allowed("champions",Infinity),false);assert.equal(modes.allowed("quick",0),true);
});
test("quick mode uses shorter authoritative durations; chaos events do not repeat",()=>{
 const room={settings:{mode:"quick",daySeconds:15}};
 assert.equal(modes.seconds({...room,phase:"discussion"},30,{}),25);
 assert.equal(modes.seconds({...room,phase:"day"},30,{}),15);
 assert.equal(modes.seconds({...room,phase:"defense"},30,{}),15);
 assert.equal(modes.seconds({...room,phase:"night",nightStep:"meeting"},10,{}),10);
 const c={settings:{mode:"chaos"},chaosEvent:"extra_night",phase:"night",nightStep:"protect"};
 assert.equal(modes.seconds(c,25,{}),33);assert.notEqual(modes.chooseEvent("ceasefire",()=>0),"ceasefire");
});
test("classical distribution unchanged, chaos adds exactly one joker without adding mafia",()=>{
 const roles=vm.runInNewContext(source.slice(source.indexOf("function rolesFor("),source.indexOf("function nightVisible("))+";rolesFor",{JOKER_ENABLED:false});
 for(let n=6;n<=16;n++){const a=roles(n),b=roles(n,"chaos");assert.equal(a.length,n);assert.equal(b.length,n);assert.equal(a.filter(x=>x==="joker").length,0);assert.equal(b.filter(x=>x==="joker").length,1);assert.equal(a.filter(x=>night.isMafia({role:x})).length,b.filter(x=>night.isMafia({role:x})).length);}
 const room={players:[{id:"m",role:"sniper",alive:true}],settings:{mode:"chaos"},chaosEvent:"ceasefire",nightStep:"kill"};assert.equal(night.nightActors(room).length,0);
});
test("official teams have equal numbers, zero instant parity wins, and swap sides in leg two",()=>{
 for(const n of [6,8,10,12,14,16]){
  const players=Array.from({length:n},(_,i)=>({id:String(i),alive:true})),teams=[{members:players.slice(0,n/2).map(p=>p.id)},{members:players.slice(n/2).map(p=>p.id)}];
  for(let leg=1;leg<=2;leg++){const official={teams,leg},cards=rules.assignRoles(players,official,x=>x-1);players.forEach((p,i)=>p.role=cards[i]);assert.equal(players.filter(night.isMafia).length,n/2);assert.ok(players.filter(night.isMafia).every(p=>rules.teamIndex(official,p.id)===rules.mafiaTeam(leg)));assert.equal(rules.decideLeg(players),null);assert.equal(rules.decideLeg(players,true),"draw");}
  assert.equal(rules.validSeats(n),true);
 }assert.equal(rules.validSeats(7),false);
});
test("official two-leg scoring uses win points then survivor totals, exact draw grants no winner",()=>{
 const a={leg:1,winner:0,survivors:[3,0]},b={leg:2,winner:1,survivors:[0,2]};
 assert.equal(rules.standings([a]).finished,false);assert.equal(rules.standings([a,b]).winner,0);
 assert.equal(rules.standings([a,{...b,survivors:[0,3]}]).winner,null);
});
test("registration window, full confirmation and roster privacy are enforced",()=>{
 const t={id:"x",status:"scheduled",registration_opens:new Date(Date.now()-1000),registration_closes:new Date(Date.now()+100000),seats:6,teams:[{name:"A",captain:"AQ-AAAA0000",members:["AQ-AAAA0000","AQ-AAAA0001","AQ-AAAA0002"],accepted:["AQ-AAAA0000","AQ-AAAA0001","AQ-AAAA0002"]},{name:"B",captain:"AQ-BBBB0000",members:["AQ-BBBB0000","AQ-BBBB0001","AQ-BBBB0002"],accepted:["AQ-BBBB0000"]}],results:[]};
 assert.equal(tournament.signupOpen(t),true);assert.equal(tournament.full(t),false);
 const p=tournament.toPublic(t,"AQ-AAAA0000",false);assert.equal(p.teams[0].members.length,3);assert.equal(p.teams[1].members,undefined);
 t.teams[1].accepted=[...t.teams[1].members];assert.equal(tournament.full(t),true);t.registration_closed=true;assert.equal(tournament.signupOpen(t),false);
});
