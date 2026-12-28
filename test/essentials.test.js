"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const rules=require("../lobby-rules");
const source=fs.readFileSync(require("node:path").join(__dirname,"../server.js"),"utf8");
const part=(a,b)=>source.slice(source.indexOf("function "+a+"("),source.indexOf("function "+b+"("));
test("host succession skips offline players/bots and does not steal the new host",()=>{
 const r={hostId:"a",players:[{id:"bot",bot:true,seat:1,connected:true},{id:"a",seat:2,connected:false},{id:"b",seat:3,connected:true}]};
 assert.equal(rules.electHost(r),true);assert.equal(r.hostId,"b");r.players[1].connected=true;assert.equal(rules.electHost(r),false);
});
test("lobby removal requires majority of other connected humans and counts no bot/self vote",()=>{
 const players=["a","b","c","d","e"].map((id,i)=>({id,seat:i+1,connected:id!=="e"}));
 players.push({id:"bot",bot:true,connected:true});
 const r={players,kickVotes:{a:"d",b:"d",c:"c",e:"d",bot:"d"}};
 assert.deepEqual(rules.kickStatus(r,"a"),{counts:{d:2},threshold:2,mine:"d"});
 r.players[1].connected=false;assert.equal(rules.kickStatus(r,"a").counts.d,1);
});
test("matchmaking uses language, capacity, real XP-derived bands and kick cooldown",()=>{
 const r={phase:"lobby",settings:{private:false,maxPlayers:10,language:"ar",matchBand:0},players:[],kickedUntil:{}};
 const s={maxPlayers:10,language:"ar",matchBand:rules.band(0)};
 assert.equal(rules.matchFits(r,s,"a"),true);
 assert.equal(rules.matchFits(r,{...s,language:"en"},"a"),false);
 assert.equal(rules.matchFits(r,{...s,maxPlayers:12},"a"),false);
 assert.equal(rules.matchFits(r,{...s,matchBand:1},"a"),false);
 r.kickedUntil.a=Date.now()+10000;assert.equal(rules.matchFits(r,s,"a"),false);
});
test("isolated eliminated voice is bidirectionally blocked from alive players",()=>{
 const c=vm.runInNewContext(part("canSpeak","eligibleVote")+";({canSpeak,canCamera,mediaAllowed})",{isMafia:p=>p.role==="sniper"});
 const a={id:"a",alive:false,connected:true},b={id:"b",alive:false,connected:true},live={id:"c",alive:true,connected:true};
 for(const phase of ["night","recap","discussion","defense","day"]){
  const r={phase,nightStep:"meeting",speakerId:live.id};
  assert.equal(c.canSpeak(r,a),true);assert.equal(c.canCamera(r,a),false);
  assert.equal(c.mediaAllowed(r,a,b),true);assert.equal(c.mediaAllowed(r,a,live),false);assert.equal(c.mediaAllowed(r,live,a),false);
 }
 assert.equal(c.canSpeak({phase:"ended"},a),false);
});
test("spectator private chat is not serialized for a living account and preview contains no role assignments",()=>{
 const c=vm.runInNewContext(part("player","alive")+part("rolesFor","nightVisible")+part("publicRoom","publish")+";publicRoom",{
  lobbyRules:rules,JOKER_ENABLED:false,nightVisible:()=>false,mediaAllowed:()=>false,countVotes:()=>({}),isMafia:p=>p.role==="sniper",canSpeak:()=>false,canEndTurn:()=>false,canCamera:()=>false,iceServersFor:()=>[],alive:r=>r.players.filter(p=>p.alive)
 });
 const r={id:"test",phase:"day",settings:{maxPlayers:16},players:[{id:"a",alive:true,role:"citizen"},{id:"b",alive:false,role:"doctor"}],chat:[],spectatorChat:[{message:"private"}],log:[],actions:{},votes:{}};
 assert.equal(c(r,"a").spectatorChat.length,0);assert.equal(c(r,"b").spectatorChat[0].message,"private");
 r.phase="lobby";r.players.forEach(p=>p.alive=true);const preview=c(r,"a");
 assert.equal(preview.myRole,null);assert.equal(preview.players[0].role,undefined);assert.equal(preview.lobby.capacityPreview.length,16);
 assert.equal(preview.lobby.capacityPreview.filter(x=>["sniper","mafia","silencer"].includes(x)).length,4);
});
test("blocking revokes outstanding invitation tokens",()=>{
 const invites=require("../room-invites").createInvites();
 const token=invites.issue({senderId:"a",recipientId:"b",roomId:"r"}).token;
 assert.ok(invites.inspect(token,{recipientId:"b",roomId:"r"}));invites.revokePair("b","a");
 assert.equal(invites.inspect(token,{recipientId:"b",roomId:"r"}),null);
});
