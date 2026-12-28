"use strict";
const ACTIVE=new Set(["night","recap","discussion","defense","day"]);
const DELAY=30000;
// A spectator receives only a coarse, delayed board, never the room-state API.
// WeakMap keys disappear when a room is deleted or restored.
function createWatch(rooms,now=()=>Date.now()){
 const histories=new WeakMap();
 const allowed=r=>!r.training&&!r.settings?.private&&ACTIVE.has(r.phase)&&!!r.roster?.length;
 function match(id){return [...rooms.values()].find(r=>allowed(r)&&r.players.some(p=>p.id===id&&!p.bot&&p.connected));}
 function blocked(id){return [...rooms.values()].some(r=>ACTIVE.has(r.phase)&&(r.players.some(p=>p.id===id)||r.roster?.some(p=>p.id===id)));}
 function record(room){
  if(!allowed(room)){histories.delete(room);return;}
  const at=now(),list=histories.get(room)||[];
  // Restrict frequency and memory independent of network traffic.
  const coarse={phase:room.phase,round:room.round,players:room.players.filter(p=>!p.bot).map(p=>({seat:p.seat,name:p.name,alive:!!p.alive}))};
  const signature=JSON.stringify(coarse);
  if(list.at(-1)?.signature===signature)return;
  const frame={at,signature,...coarse};list.push(frame);
  while(list.length>120||list.length>1&&list[1].at<at-120000)list.shift();
  histories.set(room,list);
 }
 function snapshot(id){
  const room=match(id);if(!room)return null;
  const list=histories.get(room)||[];
  const frame=list.findLast(x=>x.at<=now()-DELAY);
  if(!frame)return {pending:true,delaySeconds:30};
  return {pending:false,delaySeconds:30,phase:frame.phase,round:frame.round,players:frame.players,at:frame.at};
 }
 return {record,blocked,snapshot,available:id=>!!match(id)};
}
module.exports={createWatch,DELAY};
