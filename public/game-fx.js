(function(){
"use strict";
const base="/cinema/fx/";
const paths={night:"night.mp3",day:"day.mp3",stamp:"stamp.mp3",win:"win.mp3",phase:"referee-phase-v3.mp3",turn:"referee-turn-v3.mp3",out:"referee-out-v3.mp3"};
const durations={"phase":[2.3,2.16,2.42,2.38,2.18,2.24,2.3,2.06,0.7,0.74,0.8,0.94,0.7],"turn":[2.1,2.06,2.12,2.08,2.12,2.08,2.16,2.06,2.16,2.24,2.18,2.52],"out":[2.58,2.54,2.58,2.58,2.62,2.62,2.64,2.6,2.62,2.58,2.76,2.72]};
const phaseNames=["night","day","vote","revote","defense","town","mafia","elimination","five","four","three","two","one"];
window.createMafiaGameFx=function(){
 const view=document.getElementById("roomView"),banner=document.getElementById("aqRoundBanner"),pref=document.getElementById("refereeVoicePreference");
 let ctx=null,previous=null,bannerTimer=0,voiceEpoch=0,voiceSource=null,active=false,countKey="",countLast=null,contextKey="",effectEpoch=0,voicePriority=0;
 const cache=new Map(),fxSources=new Set();
 const musicOn=()=>localStorage.getItem("mafiaEffects")!=="off";
 const voiceOn=()=>localStorage.getItem("mafiaRefereeVoice")!=="off";
 const visible=()=>active&&!document.hidden&&!view.classList.contains("hidden");
 function getBuffer(name){
   if(!ctx||!Object.hasOwn(paths,name))return Promise.resolve(null);
   if(!cache.has(name))cache.set(name,fetch(base+paths[name],{cache:"force-cache"}).then(r=>{if(!r.ok)throw Error("Sound unavailable");return r.arrayBuffer();}).then(b=>ctx.decodeAudioData(b)).catch(()=>{cache.delete(name);return null;}));
   return cache.get(name);
 }
 function unlock(){
   try{
     if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();
     if(ctx.state==="suspended")ctx.resume().catch(()=>{});
     if(active)for(const name of Object.keys(paths))getBuffer(name);
   }catch{}
 }
 document.addEventListener("pointerdown",unlock,{passive:true});
 document.addEventListener("keydown",unlock);
 function stopVoice(){
   voiceEpoch++;voicePriority=0;window.MafiaAudio?.voice(false);if(voiceSource){try{voiceSource.stop();}catch{}voiceSource=null;}
   // Only cancel our own prerecorded voice. No microphone or peer audio is touched.
 }
 function stopEffects(){effectEpoch++;for(const src of fxSources){try{src.stop();}catch{}}fxSources.clear();}
 function reset(){active=false;previous=null;window.MafiaAudio?.reset();contextKey="";countKey="";countLast=null;stopVoice();stopEffects();clearTimeout(bannerTimer);banner.hidden=true;}
 const observer=new MutationObserver(()=>{if(view.classList.contains("hidden"))reset();});
 observer.observe(view,{attributes:true,attributeFilter:["class"]});
 document.addEventListener("visibilitychange",()=>{if(document.hidden){stopVoice();stopEffects();}});
 window.addEventListener("pagehide",reset);
 if(pref){pref.checked=voiceOn();pref.addEventListener("change",()=>{localStorage.setItem("mafiaRefereeVoice",pref.checked?"on":"off");if(!pref.checked)stopVoice();});}
 document.getElementById("effectsPreference")?.addEventListener("change",()=>queueMicrotask(()=>{if(!musicOn())stopEffects();}));
 function playFx(name,volume=.24){
   if(!visible()||!musicOn()||!ctx)return;const epoch=effectEpoch;
   getBuffer(name).then(b=>{if(!b||epoch!==effectEpoch||!visible()||!musicOn()||ctx.state!=="running")return;
     const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=b;g.gain.value=volume*(window.MafiaAudio?.level()??1);src.connect(g);g.connect(ctx.destination);fxSources.add(src);src.onended=()=>fxSources.delete(src);src.start();});
 }
 function cue(key){
   if(phaseNames.includes(key))return ["phase",phaseNames.indexOf(key)];
   const m=/^(turn|out)([1-9]|1[0-2])$/.exec(key);
   return m?[m[1],Number(m[2])-1]:null;
 }
 async function say(keys,priority=1){
   if(!visible()||!voiceOn()||!ctx||voicePriority>priority)return;
   stopVoice();voicePriority=priority;window.MafiaAudio?.voice(true);const epoch=voiceEpoch;
   for(const key of keys){
     const info=cue(key);if(!info)continue;
     const [name,slot]=info,b=await getBuffer(name);
     if(epoch!==voiceEpoch||!visible()||!voiceOn()||ctx.state!=="running"){if(epoch===voiceEpoch){voicePriority=0;window.MafiaAudio?.voice(false);}return;}
     if(!b)continue;
     const start=slot*4, duration=Math.min(durations[name][slot],b.duration-start);
     if(duration<=0)continue;
     await new Promise(resolve=>{try{
       const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=b;src.playbackRate.value=1;g.gain.value=.78;src.connect(g);g.connect(ctx.destination);voiceSource=src;src.onended=()=>{if(voiceSource===src)voiceSource=null;resolve();};src.start(0,start,duration);
     }catch{resolve();}});
   }
   if(epoch===voiceEpoch){voicePriority=0;window.MafiaAudio?.voice(false);}
 }
 function show(kind,title,subtitle="",icon="♠",duration=2100){
   if(!visible())return;clearTimeout(bannerTimer);banner.hidden=true;banner.dataset.kind=kind;
   document.getElementById("aqRoundIcon").textContent=icon;document.getElementById("aqRoundTitle").textContent=title;document.getElementById("aqRoundSubtitle").textContent=subtitle;
   void banner.offsetWidth;banner.hidden=false;bannerTimer=setTimeout(()=>{banner.hidden=true;},duration);
 }
 function update(room){
   if(!room)return reset();
   const fresh=!previous||previous.id!==room.id||room.phase==="lobby"&&previous.phase!=="lobby"||room.round<previous.round||previous.phase==="ended"&&room.phase!=="ended";
   active=true;unlock();window.MafiaAudio?.update(room);
   const now={id:room.id,training:room.training,phase:room.phase,round:room.round,ballot:room.ballotStage,speaker:room.speakerId,nightStep:room.nightStep,dead:new Set(room.players.filter(p=>!p.alive).map(p=>p.id))};
   const old=fresh?null:previous;previous=now;
   const speech=[];
   if(room.phase==="lobby"){if(old&&old.phase!=="lobby")stopVoice();return;}
   if(room.phase==="night"&&(!old||old.phase!=="night"||old.round!==room.round)){
     show("night","حلّ الليل","الجولة "+room.round,"☾");if(room.round!==1||localStorage.getItem("mafiaMusic")==="off")playFx("night",.25);speech.push("night");
   }
   if(room.phase==="discussion"&&(!old||old.phase==="night")){
     show("day","أشرقت الشمس","الجولة "+room.round,"☀");playFx("day",.25);speech.push("day");
   }
   // Only authoritative, newly public eliminations are announced, never predicted targets.
   const eliminated=old?room.players.filter(p=>!p.alive&&!old.dead.has(p.id)):[];
   if(eliminated.length){playFx("stamp",.35);for(const p of eliminated)speech.push(p.seat>=1&&p.seat<=12?"out"+p.seat:"elimination");}
   if(room.phase==="discussion"&&room.speakerId&&(!old||old.speaker!==room.speakerId||old.phase!=="discussion")){
     const p=room.players.find(p=>p.id===room.speakerId);
     if(p?.seat>=1&&p.seat<=12)speech.push("turn"+p.seat);
   }
   if(room.phase==="defense"&&(!old||old.phase!=="defense"||old.speaker!==room.speakerId)){
     if(!old||old.phase!=="defense")speech.push("defense");const p=room.players.find(p=>p.id===room.speakerId);if(p?.seat>=1&&p.seat<=12&&!(room.training&&p.bot&&speech.includes("defense")))speech.push("turn"+p.seat);
   }
   if(room.phase==="day"&&(!old||old.phase!=="day"||old.ballot!==room.ballotStage)){
     speech.push(room.ballotStage>1?"revote":"vote");
   }
   if(room.phase==="ended"&&(!old||old.phase!=="ended")){
     const town=room.winner==="town";
     show(town?"town":"mafia",town?"انتصار أهل المدينة":"انتصار المافيا",town?"نجت المدينة من المافيا":"سيطرت المافيا على المدينة",town?"♚":"♠",4300);
     const myMafia=["mafia","sniper","silencer"].includes(room.myRole);if(town!==myMafia)playFx("win",.29);speech.push(town?"town":"mafia");
   }
   const key=[room.id,room.round,room.phase,room.phase==="night"?room.nightStep:room.speakerId,room.ballotStage].join("|");
   if(key!==contextKey){contextKey=key;countKey="";countLast=null;if(!speech.length&&old&&old.phase!==room.phase)stopVoice();}
   if(speech.length)say(speech,eliminated.length||room.phase==="ended"||speech.includes("night")||speech.includes("day")?3:room.phase==="day"||room.phase==="defense"?2:1);
 }
 function tick(room,seconds){
   window.MafiaAudio?.tick(room,seconds);
   if(!visible()||!room||!room.phaseEndsAt||!voiceOn()||seconds<1||seconds>5)return;
   if(room.phase==="night"&&!room.nightVisible)return;
   if(room.training&&["discussion","defense"].includes(room.phase)&&room.players.some(p=>p.id===room.speakerId&&p.bot))return;
   const key=[room.id,room.phase,room.round,room.phase==="night"?room.nightStep:room.speakerId,room.ballotStage].join("|");
   if(countKey!==key){countKey=key;countLast=null;}
   if(countLast!==null&&seconds>=countLast)return;countLast=seconds;say([["","one","two","three","four","five"][seconds]]);
 }
 return {update,tick,reset};
};
})();