const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
test("phase and elimination cues are deduplicated and use actual public seats",async()=>{
 const played=[],elements=new Map();
 const element=()=>({hidden:false,dataset:{},classList:{contains:()=>false},addEventListener(){},offsetWidth:100,textContent:""});
 const document={hidden:false,getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},addEventListener(){}};
 class AudioContext{state="running";destination={};resume(){return Promise.resolve();}decodeAudioData(data){return Promise.resolve({name:data.name,duration:60});}createGain(){return {gain:{value:0},connect(){}};}createBufferSource(){return {connect(){},playbackRate:{value:1},start(_t,offset=0){played.push({name:this.buffer.name,offset});queueMicrotask(()=>this.onended?.());},stop(){this.onended?.();}};}}
 const window={AudioContext,addEventListener(){}};
 const sandbox={window,document,MutationObserver:class{observe(){}},localStorage:{getItem:()=>null,setItem(){}},fetch:async name=>({ok:true,arrayBuffer:async()=>({name})}),setTimeout:()=>1,clearTimeout(){},queueMicrotask};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../public/game-fx.js"),"utf8"),sandbox);
 const fx=window.createMafiaGameFx(),flush=()=>new Promise(resolve=>setImmediate(resolve));
 const state={id:"ABC123",phase:"night",round:1,nightStep:"intro",phaseEndsAt:1234,players:[{id:"a",seat:1,alive:true},{id:"b",seat:2,alive:true}]};
 fx.update(state);await flush();const nightCount=played.filter(p=>p.name.endsWith("/night.mp3")).length;assert.equal(nightCount,1);
 fx.update(state);await flush();assert.equal(played.filter(p=>p.name.endsWith("/night.mp3")).length,1);
 const day={...state,phase:"discussion",speakerId:"a",phaseEndsAt:2345,players:[state.players[0],{...state.players[1],alive:false}]};
 fx.update(day);await flush();
 assert.equal(played.filter(p=>p.name.endsWith("/stamp.mp3")).length,1);
 assert(played.some(p=>p.name.endsWith("referee-out.mp3")&&p.offset===4));
 fx.update(day);await flush();assert.equal(played.filter(p=>p.name.endsWith("/stamp.mp3")).length,1);
 fx.update({...day,phase:"ended",winner:"town",phaseEndsAt:null});await flush();
 assert(played.some(p=>p.name.endsWith("/win.mp3")));
});
