"use strict";
const {isMafia}=require("./night-rules");
const validSeats=n=>Number.isInteger(n)&&n>=6&&n<=16&&n%2===0;
function teamIndex(official,id){return official.teams.findIndex(t=>t.members.includes(id));}
function mafiaTeam(leg){return leg===1?0:1;}
function cards(size,side){
 if(side==="mafia")return ["sniper",...(size>=3?["silencer"]:[]),...Array(Math.max(0,size-(size>=3?2:1))).fill("mafia")];
 return ["doctor","citizen_sniper",...(size>=3?["elder"]:[]),...Array(Math.max(0,size-(size>=3?3:2))).fill("citizen")];
}
function assignRoles(players,official,random){
 const result=new Map();
 for(let team=0;team<2;team++){
  const members=players.filter(p=>teamIndex(official,p.id)===team);
  const roles=cards(members.length,team===mafiaTeam(official.leg)?"mafia":"town");
  for(let i=roles.length-1;i>0;i--){const j=random(i+1);[roles[i],roles[j]]=[roles[j],roles[i]];}
  members.forEach((p,i)=>result.set(p.id,roles[i]));
 }
 return players.map(p=>result.get(p.id));
}
function decideLeg(players,atLimit=false){
 const alive=players.filter(p=>p.alive),mafia=alive.filter(isMafia).length,town=alive.length-mafia;
 if(!mafia&&!town)return "draw";if(!mafia)return "town";if(!town)return "mafia";
 if(atLimit)return mafia===town?"draw":mafia>town?"mafia":"town";
 return null;
}
function legResult(room){
 const mafia=room.players.filter(p=>p.alive&&isMafia(p)).length,town=room.players.filter(p=>p.alive&&!isMafia(p)).length;
 const m=mafiaTeam(room.official.leg),winner=room.winner==="draw"?null:room.winner==="mafia"?m:1-m;
 const survivors=m===0?[mafia,town]:[town,mafia];
 return {leg:room.official.leg,winner,survivors,side:room.winner,gameId:room.gameId};
}
function standings(results){
 const score=[0,0],survivors=[0,0];
 for(const r of results){if(r.winner===null){score[0]++;score[1]++;}else score[r.winner]+=3;survivors[0]+=r.survivors[0];survivors[1]+=r.survivors[1];}
 const finished=results.length===2;
 const winner=!finished?null:score[0]!==score[1]?(score[0]>score[1]?0:1):survivors[0]!==survivors[1]?(survivors[0]>survivors[1]?0:1):null;
 return {score,survivors,finished,winner};
}
module.exports={validSeats,teamIndex,mafiaTeam,cards,assignRoles,decideLeg,legResult,standings};
