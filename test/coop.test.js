const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const s=require("node:fs").readFileSync(__dirname+"/../server.js","utf8");
const part=(a,b)=>s.slice(s.indexOf("function "+a+"("),s.indexOf("function "+b+"("));
const start=vm.runInNewContext(part("rolesFor","nightVisible")+part("resetRound","clearPhaseTimer")+part("fillSeats","setNightStep")+";startWithBots",{crypto:require("node:crypto"),JOKER_ENABLED:true,matchStats:require("../match-stats"),note(){},schedulePhase(){}});
for(const maxPlayers of Array.from({length:11},(_,i)=>i+6))test("unranked friends "+maxPlayers,()=>{
 const r={settings:{private:true,maxPlayers},hostId:"a",phase:"lobby",players:[{id:"a",seat:1,connected:true,ready:true},{id:"b",seat:4,connected:true,ready:true}]};
 assert.throws(()=>start(r,"b"));
 r.players[1].ready=false;assert.throws(()=>start(r,"a"),/الجاهزية/);assert.equal(r.players.length,2);r.players[1].ready=true;
 start(r,"a");assert.equal(r.phase,"night");assert.equal(r.roster.length,0);
 assert.equal(new Set(r.players.map(x=>x.seat)).size,maxPlayers);
 assert.equal(r.players.filter(x=>x.bot).length,maxPlayers-2);
 assert.ok(r.players.every(x=>!x.name?.includes("undefined")));
 assert.ok(r.players.every(x=>x.role));
 assert.throws(()=>start(r,"a"));
});
test("all eleven capacities are accepted, invalid and fractional sizes fall back to six",()=>{
 const valid=vm.runInNewContext(part("validCapacity","makeRoom")+";validCapacity");
 for(let n=6;n<=16;n++){assert.equal(valid(n),n);assert.equal(valid(String(n)),n);}
 for(const invalid of [5,17,NaN,8.5,"bad",undefined,null])assert.equal(valid(invalid),6);
});
test("solo training fills every seat with a unique named bot and balanced roles",()=>{
 const roles=vm.runInNewContext(part("rolesFor","nightVisible")+";rolesFor",{JOKER_ENABLED:false});
 const create=vm.runInNewContext(part("validCapacity","makeRoom")+part("makeTraining","finish")+part("fillSeats","startWithBots")+";makeTraining",{JOKER_ENABLED:false,crypto:require("node:crypto"),makeRoom:(id,settings)=>({hostId:id,settings,players:[]}),note(){}});
 for(let n=6;n<=16;n++){
  const r=create("human","Test",{maxPlayers:n},"random");
  assert.equal(r.players.length,n);assert.equal(new Set(r.players.map(p=>p.name)).size,n);
  assert.ok(r.players.every(p=>!p.name.includes("undefined")));
  const list=roles(n);
  assert.equal(list.length,n);
  assert.equal(list.filter(r=>r==="silencer").length,n>=10?1:0);
  assert.equal(list.filter(r=>r==="mafia").length,n>=13?2:n>=7?1:0);
  assert.equal(list.filter(r=>["mafia","silencer","sniper"].includes(r)).length,n===6?1:n<=9?2:n<=12?3:4);
  for(const role of ["doctor","elder","citizen_sniper","sniper"])assert.equal(list.filter(r=>r===role).length,1);
 }
 assert.equal(create("human","Test",{maxPlayers:6},"silencer").settings.maxPlayers,10);
 assert.equal(create("human","Test",{maxPlayers:6},"sniper").settings.maxPlayers,6);
});
test("picker contains all eleven capacities and its accessible options match",()=>{
 const html=require("node:fs").readFileSync(__dirname+"/../public/index.html","utf8");
 const expected=Array.from({length:11},(_,i)=>i+6);
 for(const id of ["seatPicker","arenaSeatPicker"]){const start=html.indexOf('id="'+id+'"'),end=html.indexOf("</div>",start);assert.ok(start>=0&&end>start);const options=[...html.slice(start,end).matchAll(/data-seats="(\d+)"/g)].map(m=>Number(m[1]));assert.deepEqual(options,expected);}
 assert.equal((html.match(/data-seats="\d+"/g)||[]).length,22);
});
