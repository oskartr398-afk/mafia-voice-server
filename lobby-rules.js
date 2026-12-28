"use strict";
const modes=require("./game-modes");
const LANGUAGES=["ar","en","tr","fr","de"];
const language=value=>LANGUAGES.includes(value)?value:"ar";
const {levelOf}=require("./public/progression-rules");
const band=xp=>Math.floor((levelOf(xp)-1)/20);
function electHost(room){
  const humans=room.players.filter(p=>!p.bot).sort((a,b)=>a.seat-b.seat);
  if(humans.some(p=>p.id===room.hostId&&p.connected))return false;
  const next=humans.find(p=>p.connected)||humans.find(p=>p.id===room.hostId)||humans[0];
  if(!next||next.id===room.hostId)return false;
  room.hostId=next.id;return true;
}
function kickStatus(room,viewer){
  const humans=room.players.filter(p=>p.connected&&!p.bot),ids=new Set(humans.map(p=>p.id)),counts={};
  const threshold=Math.max(2,Math.floor((humans.length-1)/2)+1);
  for(const [v,t] of Object.entries(room.kickVotes||{}))if(v!==t&&ids.has(v)&&ids.has(t))counts[t]=(counts[t]||0)+1;
  return {counts,threshold,mine:room.kickVotes?.[viewer]||null};
}
function blocked(room,id,now=Date.now()){return (room.kickedUntil?.[id]||0)>now;}
function matchFits(room,settings,id){return !room.settings.private&&room.phase==="lobby"&&room.settings.maxPlayers===settings.maxPlayers&&modes.mode(room.settings.mode)===modes.mode(settings.mode)&&language(room.settings.language)===settings.language&&(room.settings.matchBand??null)===(settings.matchBand??null)&&room.players.length<room.settings.maxPlayers&&!room.players.some(p=>p.id===id)&&!blocked(room,id);}
module.exports={language,band,electHost,kickStatus,blocked,matchFits};
