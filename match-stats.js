"use strict";
const {isMafia}=require("./night-rules");
const side=p=>isMafia(p)?"mafia":"town";
function init(players){
 return {players:players.map(p=>({id:p.id,seat:p.seat,name:p.name,role:p.role,bot:!!p.bot,score:0,correctVotes:0,saves:0,eliminations:0,left:false})),events:[]};
}
function add(room,event){room.matchStats.events.push({round:room.round,...event});if(room.matchStats.events.length>200)room.matchStats.events.shift();}
function entry(room,id){return room.matchStats.players.find(p=>p.id===id);}
function night(room,actions,mafiaTarget,doctorTarget,citizenShot){
 const target=room.players.find(p=>p.id===mafiaTarget);
 if(mafiaTarget&&mafiaTarget===doctorTarget){const a=actions.find(([id,a])=>a.type==="protect"&&a.targetId===doctorTarget);const p=a&&entry(room,a[0]);if(p){p.score+=3;p.saves++;}add(room,{type:"save",seat:target?.seat});}
 else if(target){const a=actions.find(([id,a])=>a.type==="kill"&&a.targetId===mafiaTarget),p=a&&entry(room,a[0]);if(p){p.score+=2;p.eliminations++;}add(room,{type:"night",seat:target.seat});}
 if(citizenShot){const p=entry(room,citizenShot[0]),t=room.players.find(p=>p.id===citizenShot[1].targetId);if(p&&t){if(isMafia(t)){p.score+=3;p.eliminations++;}else{p.score=Math.max(0,p.score-2);}add(room,{type:isMafia(t)?"shot":"mistake",seat:isMafia(t)?t.seat:p.seat,actor:p.seat,...(!isMafia(t)?{targetSeat:t.seat}:{})});}}
}
function ballot(room,target,counts,final){
 const votes=Object.entries(room.votes||{}).map(([id,t])=>({seat:entry(room,id)?.seat,target:entry(room,t)?.seat||null})).filter(x=>x.seat);
 add(room,{type:"vote",ballot:room.ballotStage||1,votes,seat:target?.seat||null,final:!!final,counts:Object.entries(counts||{}).map(([id,n])=>({seat:entry(room,id)?.seat,count:n})).filter(x=>x.seat)});
 if(final&&target)for(const [id,t] of Object.entries(room.votes||{})){if(t!==target.id)continue;const p=entry(room,id);if(p&&side(p)!==side(target)){p.score++;p.correctVotes++;}}
}
function recap(room,step){add(room,{type:"recap",key:step.key,seat:step.seat||null,text:step.text});}
function abandon(room,id){const p=entry(room,id);if(p)p.left=true;}
function finish(room){
 const entries=room.matchStats.players.map(p=>({...p,alive:!!room.players.find(x=>x.id===p.id)?.alive&&!p.left,score:p.score+(room.players.find(x=>x.id===p.id)?.alive&&!p.left?1:0)}));
 const mvp=entries.filter(p=>!p.bot&&!p.left&&side(p)===room.winner).sort((a,b)=>b.score-a.score||b.correctVotes-a.correctVotes||a.seat-b.seat)[0]||null;
 return {mvp,players:entries,events:room.matchStats.events,rounds:room.round,ranked:!!room.roster?.length,winner:room.winner};
}
module.exports={init,night,ballot,recap,abandon,finish};
