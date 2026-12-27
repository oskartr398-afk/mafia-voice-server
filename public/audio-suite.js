/* Local sound director. No microphone/RTC tracks, server clocks or private game state are modified. */
(function(root){
"use strict";
const slots={
 click:[0,.24,1,.19], transition:[2,1.55,1,.22], card:[4,.64,1,.28],
 vote:[4,.64,.8,.25], danger:[6,.52,.8,.30], protect:[8,1.04,1.24,.26],
 mute:[10,.28,.78,.22], reward:[8,1.04,1,.30], defeat:[6,.52,.65,.34],
 tick:[10,.28,1.28,.16], notice:[12,1.12,1,.22], turn:[12,.55,1.14,.16],
 join:[8,.72,1.15,.22], leave:[4,.42,.75,.18], error:[6,.38,1.15,.18],
 camera:[0,.24,.8,.17], mic:[0,.2,1.3,.12], confirm:[12,.65,1.17,.20]
};
function createStateDirector(emit){
 let prev=null,lastTick="",lastSecond=Infinity;
 const mafia=new Set(["mafia","sniper","silencer"]);
 const soundForAction={protect:"protect",silence:"mute",kill:"danger",citizen_shot:"danger",joker:"card"};
 function reset(){prev=null;lastTick="";lastSecond=Infinity;}
 function update(room){
  if(!room){reset();return;}
  const fresh=!prev||prev.id!==room.id||room.round<prev.round||room.phase==="lobby"&&prev.phase!=="lobby";
  const old=fresh?null:prev;
  const now={id:room.id,phase:room.phase,round:room.round,step:room.nightVisible?room.nightStep:null,role:room.myRole,speaker:room.speakerId,ballot:room.ballotStage,action:room.myAction?JSON.stringify(room.myAction):null,vote:room.myVoteTarget,reveal:!!room.elderRevealed,ids:new Set(room.players.map(p=>p.id)),chat:room.chat?.at(-1)?.id,canSpeak:room.canSpeak};
  prev=now;
  if(room.phase==="lobby"){
   if(!old)emit("join");
   else if(now.ids.size>old.ids.size)emit("join");
   else if(now.ids.size<old.ids.size)emit("leave");
  }
  if(now.role&&(!old||!old.role)&&room.phase!=="ended")emit("card");
  if(room.phase==="night"&&room.round===1&&(!old||old.phase==="lobby")&&(room.nightIntro||room.nightStep==="intro"))emit("opening");
  if(old&&now.step&&now.step!==old.step&&["meeting","protect","silence","kill","citizen_shot","joker"].includes(now.step))emit(soundForAction[now.step]||"transition");
  if(old&&now.action&&now.action!==old.action)emit(soundForAction[room.myNightAction]||"confirm");
  if(old&&now.vote&&now.vote!==old.vote)emit("vote");
  if(old&&now.reveal&&!old.reveal)emit("reward");
  if(room.phase==="day"&&old&&(old.phase!=="day"||now.ballot!==old.ballot))emit("vote");
  if(room.phase==="defense"&&old&&old.phase!=="defense")emit("transition");
  if(["discussion","defense"].includes(room.phase)&&old&&now.speaker&&(old.speaker!==now.speaker||old.phase!==now.phase))emit("turn");
  if(old&&now.canSpeak&&!old.canSpeak)emit("notice");
  if(old&&now.chat&&old.chat!==now.chat)emit("notice");
  if(room.phase==="ended"&&(!old||old.phase!=="ended")&&room.myRole){
   const won=(room.winner==="mafia")===mafia.has(room.myRole);
   if(!won)emit("defeat");
  }
 }
 function tick(room,seconds){
  if(!room?.phaseEndsAt||seconds<1||seconds>5||room.phase==="night"&&!room.nightVisible)return;
  if(room.training&&["discussion","defense"].includes(room.phase)&&room.players.some(p=>p.id===room.speakerId&&p.bot))return;
  const key=[room.id,room.round,room.phase,room.nightStep,room.speakerId,room.ballotStage,room.phaseEndsAt].join("|");
  if(lastTick!==key){lastTick=key;lastSecond=Infinity;}
  if(seconds>=lastSecond)return;
  lastSecond=seconds;emit("tick");
 }
 return {update,tick,reset};
}
if(typeof module!=="undefined"&&module.exports){module.exports={createStateDirector};return;}
const doc=root.document,base="/cinema/fx/";
let ctx=null,bus=null,voice=false,people=false,localMic=false,lastClick=0,pending=0,epoch=0;
const buffers=new Map(),playing=new Set();
const enabled=()=>localStorage.getItem("mafiaEffects")!=="off";
const musicOn=()=>localStorage.getItem("mafiaMusic")!=="off";
function buffer(file){
 if(!ctx)return Promise.resolve(null);
 if(!buffers.has(file))buffers.set(file,fetch(base+file,{cache:"force-cache"}).then(r=>{if(!r.ok)throw Error("audio");return r.arrayBuffer()}).then(b=>ctx.decodeAudioData(b)).catch(()=>{buffers.delete(file);return null;}));
 return buffers.get(file);
}
function duck(){if(bus&&ctx)bus.gain.setTargetAtTime(localMic ? 0 : people ? .17 : voice ? .36 : 1,ctx.currentTime,.045);}
function unlock(){
 try{if(!ctx){ctx=new(root.AudioContext||root.webkitAudioContext)();bus=ctx.createGain();bus.connect(ctx.destination);duck();}
 if(ctx.state==="suspended")ctx.resume().catch(()=>{});
 buffer("ui-cues-v1.mp3");buffer("match-opening-v1.mp3");
 }catch{}
}
function stop(){epoch++;pending=0;for(const src of playing){try{src.stop()}catch{}}playing.clear();}
function cue(name){
 const opening=name==="opening";
 if(doc.hidden||localMic||!ctx||(!opening&&!enabled())||(opening&&!musicOn()))return;
 if(!opening&&!slots[name])return;
 const now=Date.now(),isClick=name==="click";
 if(isClick&&now-lastClick<90)return;if(isClick)lastClick=now;
 if(playing.size+pending>=4)return;
 const tag=epoch,slot=opening?[0,5,1,.40]:slots[name];pending++;
 buffer(opening?"match-opening-v1.mp3":"ui-cues-v1.mp3").then(b=>{
  if(tag!==epoch)return;pending--;
  if(!b||doc.hidden||ctx.state!=="running"||localMic||(!opening&&!enabled())||(opening&&!musicOn()))return;
  const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=b;src.playbackRate.value=slot[2];g.gain.value=slot[3];src.connect(g);g.connect(bus);playing.add(src);
  src.onended=()=>playing.delete(src);
  try{src.start(0,slot[0],Math.min(slot[1],b.duration-slot[0]));}catch{playing.delete(src);}
 });
}
const director=createStateDirector(cue);
function syncPrefs(){
 for(const id of ["effectsPreference","cinemaEffects"]){const input=doc.getElementById(id);if(input)input.checked=enabled();}
}
for(const id of ["effectsPreference","cinemaEffects"]){const input=doc.getElementById(id);if(input)input.addEventListener("change",()=>{localStorage.setItem("mafiaEffects",input.checked?"on":"off");syncPrefs();if(!enabled())stop();});}
for(const id of ["musicPreference","cinemaMusic"])doc.getElementById(id)?.addEventListener("change",()=>queueMicrotask(()=>{if(!musicOn())stop();}));
syncPrefs();
doc.addEventListener("pointerdown",unlock,{passive:true,capture:true});
doc.addEventListener("keydown",unlock,{capture:true});
doc.addEventListener("click",e=>{
 const el=e.target.closest?.("button,[role=button],summary,.player-card,label.elite-switch");
 if(!el||el.disabled||el.getAttribute("aria-disabled")==="true"||el.id==="pushToTalk")return;
 const type=el.id==="cameraBtn"?"camera":el.dataset.hubPage!==undefined||el.id==="cinemaSkip"?"transition":el.id==="elderRevealBtn"?"card":"click";
 cue(type);
},{capture:true});
doc.addEventListener("change",e=>{if(e.target.matches?.("select,input[type=checkbox]"))cue("confirm")});
doc.addEventListener("visibilitychange",()=>{if(doc.hidden)stop()});
root.addEventListener("pagehide",stop);
root.MafiaAudio={
 cue, update(room){people=!!room?.players?.some(p=>p.micOn);duck();director.update(room);},
 tick:director.tick, level(){return localMic ? 0 : people ? .17 : voice ? .36 : 1;}, reset(){director.reset();people=false;voice=false;localMic=false;stop();duck();},
 voice(on){voice=!!on;duck();}, mic(on){localMic=!!on;if(localMic)stop();duck();}, stop
};
})(typeof window==="undefined"?globalThis:window);
