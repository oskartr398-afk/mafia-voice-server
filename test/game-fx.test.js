const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
test("phase and elimination cues are deduplicated and use actual public seats",async()=>{
 const played=[],elements=new Map();let menuMusic=true;
 const element=()=>({hidden:false,dataset:{},classList:{contains:()=>false},addEventListener(){},offsetWidth:100,textContent:""});
 const document={hidden:false,getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},addEventListener(){}};
 class AudioContext{state="running";destination={};resume(){return Promise.resolve();}decodeAudioData(data){return Promise.resolve({name:data.name,duration:64});}createGain(){return {gain:{value:0},connect(){}};}createBufferSource(){return {connect(){},playbackRate:{value:1},start(_t,offset=0){played.push({name:this.buffer.name,offset,rate:this.playbackRate.value});queueMicrotask(()=>this.onended?.());},stop(){this.onended?.();}};}}
 const window={AudioContext,addEventListener(){}};
 const sandbox={window,document,MutationObserver:class{observe(){}},localStorage:{getItem:key=>key==="mafiaMusic"&&!menuMusic?"off":null,setItem(){}},fetch:async name=>({ok:true,arrayBuffer:async()=>({name})}),setTimeout:()=>1,clearTimeout(){},queueMicrotask};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../public/game-fx.js"),"utf8"),sandbox);
 const fx=window.createMafiaGameFx(),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const state={id:"ABC123",phase:"night",round:1,nightStep:"intro",phaseEndsAt:1234,players:[{id:"a",seat:1,alive:true},{id:"b",seat:2,alive:true}]};
 fx.update(state);await flush();
 assert(played.some(p=>p.name.endsWith("referee-main-v5.mp3")&&p.offset===0));
 assert(played.some(p=>p.name.endsWith("referee-main-v5.mp3")&&p.offset===4));
 fx.update({...state,nightStep:"meeting"});await flush();assert(played.some(p=>p.name.endsWith("referee-main-v5.mp3")&&p.offset===8));
 // The match-opening music replaces the first standalone night cue by default.
 assert.equal(played.filter(p=>p.name.endsWith("/night.mp3")).length,0);
 fx.update(state);await flush();assert.equal(played.filter(p=>p.name.endsWith("/night.mp3")).length,0);
 fx.reset();menuMusic=false;
 fx.update(state);await flush();const nightCount=played.filter(p=>p.name.endsWith("/night.mp3")).length;assert.equal(nightCount,1);
 fx.update(state);await flush();assert.equal(played.filter(p=>p.name.endsWith("/night.mp3")).length,1);
 const day={...state,phase:"discussion",speakerId:"a",phaseEndsAt:2345,players:[state.players[0],{...state.players[1],alive:false}]};
 fx.update(day);await flush();
 assert.equal(played.filter(p=>p.name.endsWith("/stamp.mp3")).length,1);
 assert(played.some(p=>p.name.endsWith("referee-out-v5.mp3")&&p.offset===4));
 fx.update(day);await flush();assert.equal(played.filter(p=>p.name.endsWith("/stamp.mp3")).length,1);
 fx.update({...day,phase:"ended",winner:"town",phaseEndsAt:null});await flush();
 assert(played.some(p=>p.name.endsWith("/win.mp3")));assert(played.some(p=>p.name.endsWith("referee-main-v5.mp3")&&p.offset===32));
 fx.reset(); const training={...state,training:true,phase:"discussion",speakerId:"b",players:[state.players[0],{...state.players[1],bot:true}]};
 fx.update(training);await flush();let before=played.length;
 fx.tick(training,2);fx.tick(training,1);await flush();assert.equal(played.length,before);
 assert(played.some(p=>p.name.endsWith("referee-turn-v5.mp3")&&p.offset===4&&p.rate===1));
 const defense={...training,phase:"defense",speakerId:"a"};fx.update(defense);await flush();
 fx.update({...defense,speakerId:"b"});await flush();
 assert.equal(played.filter(p=>p.name.endsWith("referee-main-v5.mp3")&&p.offset===20).length,1);
 fx.update({...defense,phase:"discussion"});await flush();before=played.length;
 fx.tick(defense,5);await flush();fx.tick(defense,4);await flush();fx.tick(defense,5);await flush();fx.tick({...defense,phaseEndsAt:5678},4);await flush();
 assert.equal(played.length,before,"the referee never reads the countdown");
});

test("night recap rotates all seats, locks to each authoritative victim, and announces without duplicates",async()=>{
 const played=[],elements=new Map(),seats=Array.from({length:6},(_,i)=>({dataset:{seatNumber:String(i+1)}}));let now=10000,interval;
 const el=()=>({hidden:false,dataset:{},classList:{contains:()=>false},addEventListener(){},offsetWidth:100,textContent:""});
 const grid=el();grid.querySelectorAll=q=>q==="[data-seat-number]"?seats:seats.filter(s=>s.dataset.aqRecapLight);
 elements.set("playersGrid",grid);
 const document={hidden:false,documentElement:{lang:"ar"},getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id);},addEventListener(){}};
 class AudioContext{state="running";destination={};resume(){return Promise.resolve();}decodeAudioData(data){return Promise.resolve({name:data.name,duration:64});}createGain(){return {gain:{value:0},connect(){}};}createBufferSource(){return {connect(){},playbackRate:{value:1},start(_t,offset=0){played.push({name:this.buffer.name,offset});queueMicrotask(()=>this.onended?.());},stop(){this.onended?.();}};}}
 const spoken=[];class SpeechSynthesisUtterance{constructor(text){this.text=text;}}
 const window={AudioContext,SpeechSynthesisUtterance,speechSynthesis:{getVoices:()=>[{lang:"ar"}],speak(u){spoken.push(u.text);u.onend?.();},cancel(){}},addEventListener(){}};
 const ctx={window,document,MutationObserver:class{observe(){}},Date:{now:()=>now},localStorage:{getItem:()=>null,setItem(){}},fetch:async name=>({ok:true,arrayBuffer:async()=>({name})}),setTimeout:()=>1,clearTimeout(){},setInterval(cb){interval=cb;return 1;},clearInterval(){},queueMicrotask};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../public/game-fx.js"),"utf8"),ctx);
 const fx=window.createMafiaGameFx(),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const steps=[{key:"shot_miss",text:"أخطأ القناص",seat:5,spinMs:0,durationMs:3000},{key:"elimination",text:"تم إقصاء المقعد رقم اثنين",seat:2,spinMs:1800,durationMs:5000},{key:"elimination",text:"تم إقصاء المقعد رقم خمسة",seat:5,spinMs:1800,durationMs:5000}];
 const state={id:"NIGHT1",round:1,phase:"recap",phaseEndsAt:23000,nightReport:{round:1,steps,durationMs:13000},players:seats.map((s,i)=>({id:String(i+1),seat:i+1,alive:true}))};
 fx.update(state);await flush();assert.equal(spoken.length,0);assert(played.some(p=>p.name.endsWith("referee-recap-v5.mp3")&&p.offset===40));
 fx.update(state);await flush();assert.equal(spoken.length,0);assert.equal(played.filter(p=>p.name.endsWith("referee-recap-v5.mp3")&&p.offset===40).length,1);
 now=13100;interval();assert.equal(grid.dataset.recapMode,"spin");assert.equal(seats.filter(s=>s.dataset.aqRecapLight==="scan").length,1);
 now=14900;interval();await flush();assert.equal(grid.dataset.recapMode,"locked");assert.equal(seats[1].dataset.aqRecapLight,"hit");assert(played.some(p=>p.name.endsWith("referee-out-v5.mp3")&&p.offset===4));
 now=18100;fx.update({...state,players:state.players.map(p=>p.seat===2?{...p,alive:false}:p)});await flush();interval();assert.equal(grid.dataset.recapMode,"spin");
 now=19900;interval();await flush();assert.equal(seats[4].dataset.aqRecapLight,"hit");assert(played.some(p=>p.name.endsWith("referee-out-v5.mp3")&&p.offset===16));
 fx.tick(state,2);await flush();assert.equal(played.filter(p=>p.name.endsWith("stamp.mp3")).length,2);
 fx.update({...state,phase:"discussion",nightReport:null,speakerId:"1",players:state.players.map(p=>[2,5].includes(p.seat)?{...p,alive:false}:p)});await flush();assert.equal(played.filter(p=>p.name.endsWith("referee-out-v5.mp3")).length,2);assert.equal(played.filter(p=>p.name.endsWith("stamp.mp3")).length,2);assert.equal(grid.dataset.recapMode,undefined);assert(!seats.some(s=>s.dataset.aqRecapLight));assert.equal(elements.get("aqNightRecapLine").hidden,true);
 now=25000;fx.update({...state,phase:"discussion",round:2,nightReport:null,speakerId:"16",players:[{id:"16",seat:16,alive:true}]});await flush();
 assert(played.some(p=>p.name.endsWith("referee-turn-v5.mp3")&&p.offset===60),"seat 16 uses the same recorded actor");assert.equal(spoken.length,0);
 now=30000;const ballot={...state,round:2,phaseEndsAt:36200,nightReport:{kind:"ballot",steps:[{key:"elimination",text:"تم إقصاء المقعد رقم ستة",seat:6,spinMs:1800,durationMs:6200,votes:4}],durationMs:6200}};
 fx.update(ballot);await flush();assert.equal(elements.get("aqRoundTitle").textContent,"نتيجة التصويت الحاسم");
 now=31900;interval();await flush();assert.equal(seats[5].dataset.aqRecapLight,"hit");assert.match(elements.get("aqNightRecapLine").textContent,/4 صوت/);

});

test("approved pronunciation recording is selected for all nine requested announcements",async()=>{
 const played=[],elements=new Map();
 const el=()=>({hidden:false,dataset:{},classList:{contains:()=>false},addEventListener(){},offsetWidth:100,textContent:""});
 const document={hidden:false,getElementById(id){if(!elements.has(id))elements.set(id,el());return elements.get(id);},addEventListener(){}};
 class AudioContext{state="running";destination={};resume(){return Promise.resolve();}decodeAudioData(data){return Promise.resolve({name:data.name,duration:64});}createGain(){return {gain:{value:0},connect(){}};}createBufferSource(){return {connect(){},playbackRate:{value:1},start(_t,offset=0,duration=0){played.push({name:this.buffer.name,offset,duration,rate:this.playbackRate.value});queueMicrotask(()=>this.onended?.());},stop(){this.onended?.();}};}}
 const window={AudioContext,addEventListener(){},speechSynthesis:{speak(){assert.fail("never invoke device TTS");}}};
 const sandbox={window,document,MutationObserver:class{observe(){}},localStorage:{getItem:()=>null,setItem(){}},fetch:async name=>({ok:true,arrayBuffer:async()=>({name})}),setTimeout:()=>1,clearTimeout(){},queueMicrotask};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../public/game-fx.js"),"utf8"),sandbox);
 const fx=window.createMafiaGameFx(),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const players=[{id:"a",seat:1,alive:true},{id:"b",seat:2,alive:true},{id:"c",seat:3,alive:true}];
 const room={id:"APPROVED",phase:"night",round:1,nightIntro:true,nightStep:"intro",players};
 const change=async next=>{fx.update(next);await flush();};
 await change(room);await change({...room,nightIntro:false,nightStep:"meeting"});
 await change({...room,phase:"discussion",nightIntro:false,speakerId:"a"});
 await change({...room,phase:"day",nightIntro:false,ballotStage:1});
 await change({...room,phase:"defense",nightIntro:false,speakerId:"b"});
 await change({...room,phase:"day",nightIntro:false,ballotStage:2,players:players.map(p=>p.seat===3?{...p,alive:false}:p)});
 await change({...room,phase:"ended",winner:"mafia",players:players.map(p=>p.seat===3?{...p,alive:false}:p)});
 fx.reset();await change({...room,phase:"ended",winner:"town"});
 const primary=played.filter(p=>p.name.endsWith("referee-main-v5.mp3"));
 assert.deepEqual([...new Set(primary.map(p=>p.offset))].sort((a,b)=>a-b),[0,4,8,12,16,20,24,28,32]);
 assert(primary.every(p=>p.rate===1&&p.duration>0&&p.duration<=3),"natural playback without stretching");
 assert(played.some(p=>p.name.endsWith("referee-recap-v5.mp3")&&p.offset===52),"revote uses the same actor");
 assert(!played.some(p=>p.name.includes("v4.mp3")),"no older referee audio");
});
