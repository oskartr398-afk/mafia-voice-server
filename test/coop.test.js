const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const s=require("node:fs").readFileSync(__dirname+"/../server.js","utf8");
const part=(a,b)=>s.slice(s.indexOf("function "+a+"("),s.indexOf("function "+b+"("));
const start=vm.runInNewContext(part("rolesFor","nightVisible")+part("resetRound","clearPhaseTimer")+part("fillSeats","setNightStep")+";startWithBots",{crypto:require("node:crypto"),JOKER_ENABLED:true,note(){},schedulePhase(){}});
for(const maxPlayers of [6,8,10,12])test("unranked friends "+maxPlayers,()=>{
 const r={settings:{private:true,maxPlayers},hostId:"a",phase:"lobby",players:[{id:"a",seat:1,connected:true},{id:"b",seat:4,connected:true}]};
 assert.throws(()=>start(r,"b"));
 start(r,"a");assert.equal(r.phase,"night");assert.equal(r.roster.length,0);
 assert.equal(new Set(r.players.map(x=>x.seat)).size,maxPlayers);
 assert.equal(r.players.filter(x=>x.bot).length,maxPlayers-2);
 assert.throws(()=>start(r,"a"));
});
