"use strict";
const MAFIA_ROLES=new Set(["mafia","silencer","sniper"]);
const isMafia=p=>MAFIA_ROLES.has(p?.role);
function nightActors(room,stage=room.nightStep){
  const living=room.players.filter(p=>p.alive), eligible=living.filter(p=>p.id!==room.blockedId);
  if(["intro","meeting"].includes(stage))return living.filter(isMafia);
  if(stage==="joker")return room.jokerUsed?[]:living.filter(p=>p.role==="joker");
  if(stage==="silence")return eligible.filter(p=>p.role==="silencer");
  if(stage==="kill"){if(room.settings?.mode==="chaos"&&room.chaosEvent==="ceasefire")return [];const snipers=living.filter(p=>p.role==="sniper");const candidates=snipers.length?snipers.filter(p=>p.id!==room.blockedId):eligible.filter(p=>p.role==="mafia");return candidates.sort((a,b)=>(a.seat||0)-(b.seat||0)).slice(0,1);}
  if(stage==="protect")return eligible.filter(p=>p.role==="doctor");
  if(stage==="citizen_shot")return eligible.filter(p=>p.role==="citizen_sniper"&&!room.shotsUsed?.[p.id]);
  return [];
}
// One successful shot has priority over the Mafia attack. A mistaken town shot eliminates both the shooter and the target.
function citizenShotVictims(shooter,target){
  if(shooter?.role!=="citizen_sniper"||!target)return [];
  return isMafia(target)?[target]:[shooter,target];
}
// Public dawn report only contains resolved outcomes and seat numbers, never living role owners.
const recapLines={
 mafia_success:"نجحت المافيا في اغتيال",
 mafia_protected:"فشل اغتيال المافيا، فقد حمى الطبيب",
 mafia_overridden:"لم ينفذ اغتيال المافيا بسبب أولوية طلقة القناص. وكان الهدف",
 mafia_none:"لم تنفذ المافيا اغتيالاً هذه الليلة.",
 mafia_tie:"لم تتفق المافيا على هدف هذه الليلة.",
 doctor_saved:"نجح الطبيب في حماية هدف المافيا.",
 doctor_missed:"حاول الطبيب الحماية، لكنه لم يحم الهدف الصحيح.",
 doctor_noattack:"اختار الطبيب الحماية، ولم تقع محاولة اغتيال.",
 doctor_none:"لم ينفذ الطبيب حماية هذه الليلة.",
 shot_hit:"أصاب قناص الصالحين أحد أفراد المافيا في",
 shot_miss:"أخطأ قناص الصالحين وأصاب أحد الصالحين في",
 shot_none:"لم يستخدم قناص الصالحين طلقته هذه الليلة.",
 no_elimination:"مر الليل دون إقصاء أي لاعب.",
 elimination:"تم إقصاء اللاعب في"
};
const recapWords=["","واحد","اثنين","ثلاثة","أربعة","خمسة","ستة","سبعة","ثمانية","تسعة","عشرة","أحد عشر","اثني عشر","ثلاثة عشر","أربعة عشر","خمسة عشر","ستة عشر"];
function buildNightReport(round,{mafia,mafiaSeat,doctor,shot,shotSeat,victims=[]}){
 const steps=[];
 function add(key,seat=null,spinMs=0){
  const valid=Number.isInteger(seat)&&seat>=1&&seat<=16;
  const spoken=recapLines[key]+(valid?" المقعد رقم "+recapWords[seat]+".":"");
  // Time for a full sentence, its pause and (when relevant) the seat roulette.
  const speechMs=Math.max(2600,Math.ceil(spoken.length/10.5*1000)+350);
  steps.push({key,text:spoken,seat:valid?seat:null,spinMs,durationMs:spinMs+speechMs});
 }
 add(mafia,mafiaSeat);add(doctor);add(shot,shotSeat);
 if(victims.length)for(const seat of victims)add("elimination",seat,1800);
 else add("no_elimination");
 return {round,steps,durationMs:steps.reduce((sum,step)=>sum+step.durationMs,0)};
}
function buildBallotReport(round,seat,votes){
 const text="تم إقصاء اللاعب في المقعد رقم "+recapWords[seat]+".";
 const step={key:"elimination",text,seat,spinMs:1800,durationMs:6200,votes};
 return {round,kind:"ballot",steps:[step],durationMs:step.durationMs};
}
module.exports={isMafia,nightActors,citizenShotVictims,buildNightReport,buildBallotReport};
