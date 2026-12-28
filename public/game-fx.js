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
 let recapRoom=null,recapKey="",recapTimer=0,recapSpoken=-1,recapStamped=-1,recapStep=-1,dynamicVoice=false,voiceDone=null;
 const recapLine=document.getElementById("aqNightRecapLine"),grid=document.getElementById("playersGrid");
 let nativePlugin=null;
 const nativeReferee=()=>{const cap=window.Capacitor;if(!cap?.isPluginAvailable?.("AquaReferee"))return null;return nativePlugin||(nativePlugin=cap.Plugins?.AquaReferee||cap.registerPlugin?.("AquaReferee"));};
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
   voiceEpoch++;voicePriority=0;window.MafiaAudio?.voice(false);
   if(dynamicVoice){dynamicVoice=false;try{window.speechSynthesis?.cancel();nativeReferee()?.stop()?.catch(()=>{});}catch{}const done=voiceDone;voiceDone=null;done?.();}if(voiceSource){try{voiceSource.stop();}catch{}voiceSource=null;}
   // Only cancel our own prerecorded voice. No microphone or peer audio is touched.
 }
 function stopEffects(){effectEpoch++;for(const src of fxSources){try{src.stop();}catch{}}fxSources.clear();}
 function reset(){clearRecap();active=false;previous=null;window.MafiaAudio?.reset();contextKey="";countKey="";countLast=null;stopVoice();stopEffects();clearTimeout(bannerTimer);banner.hidden=true;}
 const observer=new MutationObserver(()=>{if(view.classList.contains("hidden"))reset();});
 observer.observe(view,{attributes:true,attributeFilter:["class"]});
 document.addEventListener("visibilitychange",()=>{if(document.hidden){stopVoice();stopEffects();}else if(recapRoom)recapFrame();});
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
 function cueText(key){
   const phase={night:"حل الليل على المدينة.",day:"أشرقت الشمس.",vote:"بدأ التصويت.",revote:"بدأت إعادة التصويت.",defense:"حان وقت الدفاع.",town:"انتصر أهل المدينة.",mafia:"انتصرت المافيا.",elimination:"تم إقصاء اللاعب.",five:"خمسة",four:"أربعة",three:"ثلاثة",two:"اثنان",one:"واحد"};
   if(Object.hasOwn(phase,key))return phase[key];
   const m=/^(turn|out)([1-9]|1[0-6])$/.exec(key);
   const words=["","واحد","اثنين","ثلاثة","أربعة","خمسة","ستة","سبعة","ثمانية","تسعة","عشرة","أحد عشر","اثني عشر","ثلاثة عشر","أربعة عشر","خمسة عشر","ستة عشر"];
   return m?(m[1]==="turn"?"دور الحديث للمقعد رقم ":"تم إقصاء المقعد رقم ")+words[Number(m[2])]+".":null;
 }
 async function say(keys,priority=1){
   if(!visible()||!voiceOn()||!ctx||voicePriority>priority)return;
   stopVoice();voicePriority=priority;window.MafiaAudio?.voice(true);const epoch=voiceEpoch;
   for(const key of keys){
     const info=cue(key);
     if(!info){const line=cueText(key);if(line)await speakText(line,epoch);if(epoch!==voiceEpoch)return;continue;}
     const [name,slot]=info,b=await getBuffer(name);
     if(epoch!==voiceEpoch||!visible()||!voiceOn()||ctx.state!=="running"){if(epoch===voiceEpoch){voicePriority=0;window.MafiaAudio?.voice(false);}return;}
     if(!b){const line=cueText(key);if(line)await speakText(line,epoch);if(epoch!==voiceEpoch)return;continue;}
     const start=slot*4, duration=Math.min(durations[name][slot],b.duration-start);
     if(duration<=0)continue;
     await new Promise(resolve=>{try{
       const src=ctx.createBufferSource(),g=ctx.createGain();src.buffer=b;src.playbackRate.value=1;g.gain.value=.78;src.connect(g);g.connect(ctx.destination);voiceSource=src;src.onended=()=>{if(voiceSource===src)voiceSource=null;resolve();};src.start(0,start,duration);
     }catch{resolve();}});
   }
   if(epoch===voiceEpoch){voicePriority=0;window.MafiaAudio?.voice(false);}
 }
 // The report uses the server deadline so everybody sees the same sequence.
 function clearRecapLights(){
   if(!grid)return;delete grid.dataset.recapMode;
   for(const seat of grid.querySelectorAll?.("[data-aq-recap-light]")||[])delete seat.dataset.aqRecapLight;
 }
 function clearRecap(){
   if(recapTimer){clearInterval(recapTimer);recapTimer=0;}
   if(recapRoom)stopVoice();
   recapRoom=null;recapKey="";recapSpoken=-1;recapStamped=-1;recapStep=-1;clearRecapLights();
   if(recapLine){recapLine.hidden=true;recapLine.textContent="";delete recapLine.dataset.recapText;delete recapLine.dataset.outcome;}if(grid)delete grid.dataset.recapOutcome;
 }
 function speakText(text,epoch){
   return new Promise(resolve=>{
     dynamicVoice=true;
     const current=()=>epoch===voiceEpoch&&visible()&&voiceOn();
     const finish=()=>{if(voiceDone===finish){voiceDone=null;dynamicVoice=false;}resolve();};voiceDone=finish;
     function browserSpeak(){
       if(!current()){finish();return;}
       const synth=window.speechSynthesis,Utterance=window.SpeechSynthesisUtterance;
       if(!synth||!Utterance){finish();return;}
       try{
         const utterance=new Utterance(text);utterance.lang="ar";utterance.rate=.98;utterance.pitch=.92;utterance.volume=.93;
         const voices=synth.getVoices?.()||[],arabic=voices.find(v=>/^ar(?:[-_]|$)/i.test(v.lang));
         if(voices.length&&!arabic){finish();return;}if(arabic)utterance.voice=arabic;
         utterance.onend=finish;utterance.onerror=finish;synth.speak(utterance);
       }catch{finish();}
     }
     const native=nativeReferee();
     if(native?.speak)native.speak({text}).then(result=>{if(!current()){finish();return;}if(!result?.spoken)browserSpeak();else finish();}).catch(browserSpeak);
     else browserSpeak();
   });
 }
 function announceReport(step){
   if(!visible()||!voiceOn())return;
   if(step.key==="elimination"&&step.seat>=1&&step.seat<=12){say(["out"+step.seat],4);return;}
   stopVoice();const epoch=voiceEpoch;voicePriority=4;window.MafiaAudio?.voice(true);
   speakText(step.text,epoch).then(()=>{if(epoch===voiceEpoch){voicePriority=0;window.MafiaAudio?.voice(false);}});
 }
 function paintRecap(step,within){
   if(!grid)return;
   if(!step?.spinMs){clearRecapLights();return;}
   const all=Array.from(grid.querySelectorAll?.("[data-seat-number]")||[]).sort((a,b)=>Number(a.dataset.seatNumber)-Number(b.dataset.seatNumber));
   if(!all.length)return;
   const target=all.findIndex(el=>Number(el.dataset.seatNumber)===step.seat);
   if(target<0){clearRecapLights();return;}
   const locked=within>=step.spinMs;
   const ratio=Math.max(0,Math.min(1,within/step.spinMs));
   const remaining=Math.ceil((1-ratio)*(1-ratio)*all.length*2);
   const scan=(target-remaining%all.length+all.length)%all.length;
   grid.dataset.recapMode=locked?"locked":"spin";
   for(const [i,el] of all.entries()){
     const light=locked?(i===target?"hit":null):(i===scan?"scan":null);
     if(light){if(el.dataset.aqRecapLight!==light)el.dataset.aqRecapLight=light;}else delete el.dataset.aqRecapLight;
   }
 }
 const recapKeys=["mafia_success","mafia_protected","mafia_overridden","mafia_none","mafia_tie","doctor_saved","doctor_missed","doctor_noattack","doctor_none","shot_hit","shot_miss","shot_none","no_elimination","elimination"],recapLabels={"en":["The Mafia successfully assassinated seat {n}.","The Mafia attack failed: the doctor protected seat {n}.","The Mafia attack on seat {n} was overridden by the town sniper’s shot.","The Mafia did not carry out an assassination tonight.","The Mafia did not agree on a target.","The doctor protected the Mafia’s target successfully.","The doctor tried to protect a player, but missed the correct target.","The doctor chose a protection, but there was no assassination attempt.","The doctor did not carry out a protection tonight.","The town sniper hit a Mafia member in seat {n}.","The town sniper hit a townsplayer in seat {n}.","The town sniper did not use their shot tonight.","No one was eliminated tonight.","Seat {n} was eliminated."],"tr":["Mafya {n}. koltuğu başarıyla eledi.","Mafya saldırısı başarısız: doktor {n}. koltuğu korudu.","Mafya {n}. koltuğu hedefledi, ancak vatandaş nişancısının atışı öncelikliydi.","Mafya bu gece suikast yapmadı.","Mafya bir hedefte anlaşamadı.","Doktor mafyanın hedefini başarıyla korudu.","Doktor korumaya çalıştı fakat doğru hedefi seçmedi.","Doktor koruma seçti, ancak suikast girişimi olmadı.","Doktor bu gece koruma yapmadı.","Vatandaş nişancısı {n}. koltuktaki mafyayı vurdu.","Vatandaş nişancısı {n}. koltuktaki masumu vurdu.","Vatandaş nişancısı bu gece atış kullanmadı.","Bu gece kimse elenmedi.","{n}. koltuk elendi."],"fr":["La mafia a assassiné le siège {n}.","L’attaque de la mafia a échoué : le médecin a protégé le siège {n}.","Le tir citoyen a pris la priorité sur l’attaque visant le siège {n}.","La mafia n’a pas tenté d’assassinat cette nuit.","La mafia ne s’est pas accordée sur une cible.","Le médecin a protégé la cible de la mafia.","Le médecin a tenté une protection, sans viser la bonne cible.","Le médecin a protégé un joueur, mais il n’y a pas eu de tentative d’assassinat.","Le médecin n’a pas effectué de protection cette nuit.","Le tireur citoyen a touché un mafieux au siège {n}.","Le tireur citoyen a touché un innocent au siège {n}.","Le tireur citoyen n’a pas utilisé son tir cette nuit.","Personne n’a été éliminé cette nuit.","Le siège {n} a été éliminé."],"de":["Die Mafia hat Sitz {n} erfolgreich ausgeschaltet.","Der Mafia-Angriff scheiterte: Der Arzt schützte Sitz {n}.","Der Schuss des Bürger-Schützen hatte Vorrang vor dem Mafia-Angriff auf Sitz {n}.","Die Mafia hat in dieser Nacht keinen Anschlag ausgeführt.","Die Mafia konnte sich auf kein Ziel einigen.","Der Arzt hat das Mafia-Ziel erfolgreich geschützt.","Der Arzt versuchte zu schützen, verfehlte aber das richtige Ziel.","Der Arzt wählte einen Schutz, doch es gab keinen Angriffsversuch.","Der Arzt hat in dieser Nacht niemanden geschützt.","Der Bürger-Schütze traf ein Mafia-Mitglied auf Sitz {n}.","Der Bürger-Schütze traf einen Bürger auf Sitz {n}.","Der Bürger-Schütze hat in dieser Nacht nicht geschossen.","In dieser Nacht schied niemand aus.","Sitz {n} ist ausgeschieden."]};
 function recapText(step){const labels=recapLabels[document.documentElement?.lang];return labels?.[recapKeys.indexOf(step.key)]?.replace("{n}",String(step.seat))||step.text;}
 function recapFrame(){
   if(!recapRoom||!visible())return;
   const report=recapRoom.nightReport;if(!report?.steps?.length)return;
   const timeline=report.timelineDurationMs||report.durationMs;
   const elapsed=Math.max(0,report.durationMs-Math.max(0,recapRoom.phaseEndsAt-Date.now())*report.durationMs/timeline);
   let cursor=0,index=0;
   for(;index<report.steps.length-1&&elapsed>=cursor+report.steps[index].durationMs;index++)cursor+=report.steps[index].durationMs;
   const step=report.steps[index],within=elapsed-cursor,ready=within>=(step.spinMs||0);
   if(index!==recapStep){recapStep=index;stopVoice();if(grid)grid.dataset.recapOutcome=step.key;if(recapLine)recapLine.dataset.outcome=step.key;}
   paintRecap(step,within);
   const lineText=step.spinMs&&!ready?"جاري كشف المقعد المُقصى…":recapText(step)+(step.votes?" · "+step.votes+" صوت":"");
   if(recapLine){recapLine.hidden=false;if(recapLine.dataset.recapText!==lineText){recapLine.dataset.recapText=lineText;recapLine.textContent=lineText;}}
   if(step.spinMs&&ready&&recapStamped!==index){recapStamped=index;playFx("stamp",.35);}
   if(ready&&recapSpoken!==index){recapSpoken=index;if(within<step.durationMs-900)announceReport(step);}
 }
 function startRecap(room){
   const key=room.id+"|"+room.round+"|"+room.phaseEndsAt;
   if(key!==recapKey){clearRecap();recapKey=key;recapRoom=room;if(room.nightReport?.kind==="ballot")show("vote","نتيجة التصويت الحاسم","إعلان المقعد","⚖",1100);else{show("day","أشرقت الشمس","نتائج الليلة","☀",1100);playFx("day",.25);}recapTimer=setInterval(recapFrame,70);}
   recapRoom=room;queueMicrotask(recapFrame);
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
   if(room.phase==="recap"){startRecap(room);return;}
   if(recapRoom)clearRecap();
   if(room.phase==="lobby"){if(old&&old.phase!=="lobby")stopVoice();return;}
   if(room.phase==="night"&&(!old||old.phase!=="night"||old.round!==room.round)){
     show("night","حلّ الليل","الجولة "+room.round,"☾");if(room.round!==1||localStorage.getItem("mafiaMusic")==="off")playFx("night",.25);speech.push("night");
   }
   if(room.phase==="discussion"&&(!old||old.phase==="night")){
     show("day","أشرقت الشمس","الجولة "+room.round,"☀");playFx("day",.25);speech.push("day");
   }
   // Only authoritative, newly public eliminations are announced, never predicted targets.
   // The recap already announced these victims before the server marked them out.
   const eliminated=old&&old.phase!=="recap"?room.players.filter(p=>!p.alive&&!old.dead.has(p.id)):[];
   if(eliminated.length){playFx("stamp",.35);for(const p of eliminated)speech.push(p.seat>=1&&p.seat<=16?"out"+p.seat:"elimination");}
   if(room.phase==="discussion"&&room.speakerId&&(!old||old.speaker!==room.speakerId||old.phase!=="discussion")){
     const p=room.players.find(p=>p.id===room.speakerId);
     if(p?.seat>=1&&p.seat<=16)speech.push("turn"+p.seat);
   }
   if(room.phase==="defense"&&(!old||old.phase!=="defense"||old.speaker!==room.speakerId)){
     if(!old||old.phase!=="defense")speech.push("defense");const p=room.players.find(p=>p.id===room.speakerId);if(p?.seat>=1&&p.seat<=16&&!(room.training&&p.bot&&speech.includes("defense")))speech.push("turn"+p.seat);
   }
   if(room.phase==="day"&&(!old||old.phase!=="day"||old.ballot!==room.ballotStage)){
     speech.push(room.ballotStage>1?"revote":"vote");
   }
   if(room.phase==="ended"&&(!old||old.phase!=="ended")){
     const town=room.winner==="town";
     if(room.winner==="draw"){show("town","تعادل الفريقين","انتهت الجولة دون فائز","⚖",4300);}else {
     show(town?"town":"mafia",town?"انتصار أهل المدينة":"انتصار المافيا",town?"نجت المدينة من المافيا":"سيطرت المافيا على المدينة",town?"♚":"♠",4300);
     const myMafia=["mafia","sniper","silencer"].includes(room.myRole);if(town!==myMafia)playFx("win",.29);speech.push(town?"town":"mafia");}
   }
   const key=[room.id,room.round,room.phase,room.phase==="night"?room.nightStep:room.speakerId,room.ballotStage].join("|");
   if(key!==contextKey){contextKey=key;countKey="";countLast=null;if(!speech.length&&old&&old.phase!==room.phase)stopVoice();}
   if(speech.length)say(speech,eliminated.length||room.phase==="ended"||speech.includes("night")||speech.includes("day")?3:room.phase==="day"||room.phase==="defense"?2:1);
 }
 function tick(room,seconds){
   window.MafiaAudio?.tick(room,seconds);
   if(!visible()||!room||room.phase==="recap"||!room.phaseEndsAt||!voiceOn()||seconds<1||seconds>5)return;
   if(room.phase==="night"&&!room.nightVisible)return;
   if(room.training&&["discussion","defense"].includes(room.phase)&&room.players.some(p=>p.id===room.speakerId&&p.bot))return;
   const key=[room.id,room.phase,room.round,room.phase==="night"?room.nightStep:room.speakerId,room.ballotStage].join("|");
   if(countKey!==key){countKey=key;countLast=null;}
   if(countLast!==null&&seconds>=countLast)return;countLast=seconds;say([["","one","two","three","four","five"][seconds]]);
 }
 return {update,tick,reset};
};
})();