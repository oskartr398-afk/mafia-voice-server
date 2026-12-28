"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {seasonTier,conductScore,archiveSummary,FAMILY_PRIZES}=require("../competition-extras");
const {createInvites,TTL}=require("../room-invites");
test("season ranks use explicit point thresholds and step progress",()=>{
 for(const [points,tier] of [[0,"bronze"],[14,"bronze"],[15,"silver"],[40,"gold"],[80,"platinum"],[150,"diamond"],[250,"legend"]])assert.equal(seasonTier(points).id,tier);
 assert.equal(seasonTier(250).remaining,0);assert.equal(seasonTier(249).remaining,1);
 assert.ok(FAMILY_PRIZES[0]>FAMILY_PRIZES[1]&&FAMILY_PRIZES[1]>FAMILY_PRIZES[2]);
});
test("conduct penalizes verified abandonment, recovers through completed play",()=>{
 assert.equal(conductScore(0,0),100);assert.equal(conductScore(3,0),55);assert.equal(conductScore(3,5),65);
 assert.equal(conductScore(200,0),0);assert.ok(conductScore(2,100)<100);assert.equal(conductScore(0,100),100);
});
test("friend invitation token is recipient & room bound, one-use, expiring and spam limited",()=>{
 let time=0;const invites=createInvites(()=>time),grant={roomId:"ROOM",senderId:"a",recipientId:"b"};
 const a=invites.issue(grant);assert.ok(a.token);assert.equal(a.expiresAt,TTL);assert.equal(invites.issue(grant),null);
 assert.equal(invites.inspect(a.token,{roomId:"ROOM",recipientId:"c"}),null);
 assert.equal(invites.inspect(a.token,{roomId:"OTHER",recipientId:"b"}),null);
 assert.equal(invites.inspect(a.token,grant).senderId,"a");
 invites.consume(a.token);assert.equal(invites.inspect(a.token,grant),null);
 time+=31000;const next=invites.issue(grant);time+=TTL;assert.equal(invites.inspect(next.token,grant),null);
});
test("archives are ranked-only and omit internal account identifiers",()=>{
 const p={id:"SECRET",name:"Player",seat:4,role:"doctor",score:4,alive:true};
 const input={ranked:true,winner:"town",rounds:2,players:[p],mvp:p,events:[{type:"recap",seat:4,text:"انتهت الجولة"}]};
 assert.equal(archiveSummary({...input,ranked:false}),null);
 const a=archiveSummary(input);assert.doesNotMatch(JSON.stringify(a),/SECRET/);assert.equal(a.mvp.seat,4);assert.equal(a.players[0].role,"doctor");
});
test("new sections integrate with existing navigation, archive authorization and server grants",()=>{
 const read=f=>fs.readFileSync(require("node:path").join(__dirname,"..",f),"utf8");
 const html=read("public/index.html"),server=read("server.js"),db=read("database.js"),progress=read("progression.js");
 for(const id of ["inviteFriendsDialog","incomingInviteDialog","archiveMatchDialog","roomReconnectNotice","inviteFriendsBtn"])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 assert.match(server,/f\.accepted/);assert.match(server,/roomInvites\.inspect\(data\.inviteToken,\{recipientId:pid,roomId:room\.id\}/);
 assert.match(progress,/JOIN aqua_results r ON r\.game_id=a\.game_id AND r\.player_id=\$1/);
 assert.match(db,/INSERT INTO aqua_match_archive/);assert.match(db,/recordFamilyPoints\(client,snapshot\.gameId\)/);
 assert.match(progress,/WITH claimed AS/);assert.match(progress,/daily-login:/);
});
