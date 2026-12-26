"use strict";
const MAFIA_ROLES=new Set(["mafia","silencer","sniper"]);
const isMafia=p=>MAFIA_ROLES.has(p?.role);
function nightActors(room,stage=room.nightStep){
  const living=room.players.filter(p=>p.alive), eligible=living.filter(p=>p.id!==room.blockedId);
  if(["intro","meeting"].includes(stage))return living.filter(isMafia);
  if(stage==="joker")return room.jokerUsed?[]:living.filter(p=>p.role==="joker");
  if(stage==="silence")return eligible.filter(p=>p.role==="silencer");
  if(stage==="kill"){const snipers=living.filter(p=>p.role==="sniper");const candidates=snipers.length?snipers.filter(p=>p.id!==room.blockedId):eligible.filter(p=>p.role==="mafia");return candidates;}
  if(stage==="protect")return eligible.filter(p=>p.role==="doctor");
  if(stage==="citizen_shot")return eligible.filter(p=>p.role==="citizen_sniper"&&!room.shotsUsed?.[p.id]);
  return [];
}
// A town sniper's mistaken shot eliminates the shooter instead of the target.
function citizenShotVictim(shooter,target){
  if(shooter?.role!=="citizen_sniper"||!target)return null;
  return isMafia(target)?target:shooter;
}
module.exports={isMafia,nightActors,citizenShotVictim};
