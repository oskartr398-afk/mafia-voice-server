const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const client=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
const server=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
const block=client.slice(client.indexOf("  function mediaAllowedHere"),client.indexOf('  const ptt=$("pushToTalk");'));
function harness(id="A"){
  let now=10000, counter=0;const sent=[],elements=new Map();
  const el=()=>{
    const classes=new Set(),listeners=new Map(),children=[];
    return {paused:true,srcObject:null,currentTime:0,readyState:0,videoWidth:0,videoHeight:0,muted:false,hidden:true,
      classList:{contains:n=>classes.has(n),toggle(n,on){if(on)classes.add(n);else classes.delete(n)},add:n=>classes.add(n),remove:n=>classes.delete(n)},
      setAttribute(){},closest(){return this.seat},querySelector(){return {}},querySelectorAll(){return children},replaceChildren(){children.length=0},appendChild(e){children.push(e)},remove(){},addEventListener(n,f){listeners.set(n,f)},emit(n){listeners.get(n)?.()},play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true}};
  };
  class PC{
    constructor(){this.signalingState="stable";this.connectionState="new";this.iceConnectionState="new";this.trans=[];this.candidates=[];}
    addTransceiver(kind){const sender={track:null,async replaceTrack(t){this.track=t}};this.trans.push({sender,receiver:{track:{kind}},mid:null});}
    getTransceivers(){return this.trans}
    async createOffer(){return {type:"offer",sdp:"o"}}
    async createAnswer(){return {type:"answer",sdp:"a"}}
    async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==="offer"?"have-local-offer":"stable"}
    async setRemoteDescription(d){this.remoteDescription=d;this.signalingState=d.type==="offer"?"have-remote-offer":"stable";if(d.type==="offer"){this.addTransceiver("audio");this.addTransceiver("video");}}
    async addIceCandidate(c){assert.ok(this.remoteDescription);this.candidates.push(c)}
    close(){this.signalingState="closed"}
  }
  const tracks=[],getUserMedia=async()=>{const t={kind:"video",readyState:"live",enabled:true,muted:false,stop(){this.readyState="ended"}};tracks.push(t);return {getTracks:()=>[t],getVideoTracks:()=>[t]};};
  const c={console,Date:{now:()=>now},Math,crypto:{randomUUID:()=>String(++counter)},Map,Set,Promise,RTCPeerConnection:PC,window:{RTCPeerConnection:PC,addEventListener(){}},document:{hidden:false,addEventListener(){},createElement:el},navigator:{mediaDevices:{getUserMedia}},setInterval(){},WebSocket:{OPEN:1},ws:{readyState:1},send:(type,data)=>sent.push({type,...data}),render(){},toast(){},$:id=>{if(!elements.has(id)){const e=el();if(id.startsWith("video-"))e.seat=el();elements.set(id,e)}return elements.get(id)},playerId:id,room:{id:"room",phase:"lobby",canSpeak:true,canCamera:true,mediaIds:[id==="A"?"B":"A"],players:[{id,cameraOn:false},{id:id==="A"?"B":"A",cameraOn:true}]},mediaReady:true,mediaEpoch:0,cameraWanted:false,cameraRequest:false,cameraOn:false,cameraRetryAt:0,cameraMutedAt:0,cameraAnnouncedAt:0,localCameraStream:null,localMicStream:null,micOn:false,holdingTalk:false,micRequest:false,voiceContext:null,voiceOutputs:new Map(),currentProfile:{registered:true},localVideoProgress:null,cameraLite:false,remoteMuted:false,peers:new Map(),pendingIce:new Map(),remoteStreams:new Map(),signalChains:new Map(),repairAfter:new Map(),videoProgress:new Map(),voiceProgress:new Map(),retiredAttempts:new Map(),defaultIceServers:[],canSpeak(){return c.mediaReady&&c.room.canSpeak},scheduleReconnect(){}};
  vm.createContext(c);vm.runInContext(block,c);
  return {c,sent,tracks,advance:ms=>now+=ms};
}
test("answerer queues early ICE, then applies it after offer; ignores stale attempts",async()=>{
  const {c,sent}=harness("B");
  const msg=(signal)=>({from:"A",roomId:"room",signal});
  await c.handleRtcSignal(msg({attempt:"first",candidate:{candidate:"early"}}));
  await c.handleRtcSignal(msg({attempt:"first",description:{type:"offer"}}));
  const first=c.peers.get("A");assert.equal(first.candidates.length,1);assert.equal(sent.at(-1).signal.description.type,"answer");
  await c.handleRtcSignal(msg({attempt:"second",candidate:{candidate:"next"}}));
  await c.handleRtcSignal(msg({attempt:"second",description:{type:"offer"}}));
  const second=c.peers.get("A");assert.notEqual(first,second);assert.equal(first.signalingState,"closed");assert.equal(second.candidates.length,1);
  await c.handleRtcSignal(msg({attempt:"first",description:{type:"offer"}}));
  assert.equal(c.peers.get("A"),second);
});
test("offerer replaces failed peer, ignores obsolete answer, and accepts new answer",async()=>{
  const {c,advance}=harness();
  await c.createPeer("B");const first=c.peers.get("B");advance(6000);
  c.requestRepair("B",first);await new Promise(setImmediate);const second=c.peers.get("B");
  assert.notEqual(first,second);
  await c.handleRtcSignal({from:"B",signal:{attempt:first.mafiaAttempt,description:{type:"answer"}}});
  assert.equal(second.remoteDescription,undefined);
  await c.handleRtcSignal({from:"B",signal:{attempt:second.mafiaAttempt,description:{type:"answer"}}});
  assert.equal(second.remoteDescription.type,"answer");
  c.room.mediaIds=[];c.syncPeers();assert.equal(c.peers.size,0);
});
test("camera preference pauses actual capture during forbidden phase and resumes only if wanted",async()=>{
  const {c,tracks}=harness();c.cameraWanted=true;await c.openCamera(true);
  assert.equal(c.cameraOn,true);assert.equal(tracks.length,1);
  c.room.canCamera=false;c.updateCameraPreference();
  assert.equal(c.cameraOn,false);assert.equal(c.cameraWanted,true);assert.equal(tracks[0].readyState,"ended");
  c.room.canCamera=true;c.updateCameraPreference();await new Promise(setImmediate);
  assert.equal(c.cameraOn,true);assert.equal(tracks.length,2);
  c.toggleCamera();c.room.canCamera=false;c.updateCameraPreference();c.room.canCamera=true;c.updateCameraPreference();
  assert.equal(c.cameraWanted,false);assert.equal(c.cameraOn,false);assert.equal(tracks.length,2);
});
test("direct connection ignores any legacy TURN settings and phase media remains private",()=>{
  const c={process:{env:{}},crypto,Date,isMafia:p=>p.role==="mafia",Map,WeakMap};
  vm.createContext(c);
  vm.runInContext(server.slice(server.indexOf("function iceServersFor"),server.indexOf("function cancelDisconnect"))+server.slice(server.indexOf("function canSpeak"),server.indexOf("function eligibleVote")),c);
  assert.equal(c.iceServersFor("A").length,2);
  c.process.env={TURN_URLS:"turn:relay.example:3478,turns:relay.example:5349",TURN_SHARED_SECRET:"test-secret"};
  assert.equal(c.iceServersFor("A").length,2);
  assert.ok(c.iceServersFor("A").every(s=>s.urls.startsWith("stun:")&&!s.username&&!s.credential));
  const a={id:"A",alive:true,connected:true,role:"mafia"},b={id:"B",alive:true,connected:true,role:"citizen"};
  assert.equal(c.mediaAllowed({phase:"night",nightStep:"meeting"},a,b),false);
  assert.equal(c.canCamera({phase:"night",nightStep:"meeting"},b),false);
  a.connected=false;assert.equal(c.canSpeak({phase:"lobby"},a),false);assert.equal(c.canCamera({phase:"lobby"},a),false);
});

test("remote camera shows avatar until decoded; mute does not detach media; revoked access hides video",()=>{
  const {c}=harness(),video=c.$("video-B"),track={readyState:"live",muted:false},stream={getVideoTracks:()=>[track]};
  c.updateSeatVideo("B");assert.equal(video.classList.contains("visible"),false);
  c.remoteStreams.set("B",stream);c.updateSeatVideo("B");
  assert.equal(video.srcObject,stream);assert.equal(video.classList.contains("visible"),false);
  video.readyState=2;video.videoWidth=640;video.videoHeight=480;c.updateSeatVideo("B");
  assert.equal(video.classList.contains("visible"),true);assert.equal(video.seat.classList.contains("camera-live"),true);
  track.muted=true;c.updateSeatVideo("B");assert.equal(video.srcObject,stream);assert.equal(video.classList.contains("visible"),false);
  track.muted=false;c.updateSeatVideo("B");assert.equal(video.classList.contains("visible"),true);
  c.room.mediaIds=[];c.updateSeatVideo("B");assert.equal(video.srcObject,null);assert.equal(video.seat.classList.contains("camera-live"),false);
});
test("remote audio uses one output and obeys mute and phase permissions",()=>{
  const {c}=harness(),audio=c.$("audio-B");audio.id="audio-B";audio.srcObject={};c.$("remoteAudio").appendChild(audio);
  c.voiceContext={state:"running",destination:{},createMediaStreamSource(){return {connect(){},disconnect(){}}},createGain(){return {gain:{value:0},connect(){},disconnect(){}}}};
  c.refreshRemoteAudio();const output=c.voiceOutputs.get("B");assert.equal(output.gain.gain.value,1);assert.equal(audio.muted,true);
  c.remoteMuted=true;c.refreshRemoteAudio();assert.equal(output.gain.gain.value,0);
  c.remoteMuted=false;c.room.phase="night";c.room.nightStep="kill";c.refreshRemoteAudio();assert.equal(output.gain.gain.value,0);
  c.room.phase="lobby";c.refreshRemoteAudio();assert.equal(output.gain.gain.value,1);
  c.room.mediaIds=[];c.refreshRemoteAudio();assert.equal(output.gain.gain.value,0);
  c.disconnectVoice("B");assert.equal(c.voiceOutputs.size,0);
});
test("blocked audio exposes a retry button, hidden when listening not permitted",async()=>{
  const {c}=harness(),audio=c.$("audio-B");audio.id="audio-B";audio.srcObject={};audio.play=()=>Promise.reject(new Error("not allowed"));c.$("remoteAudio").appendChild(audio);
  c.refreshRemoteAudio();await new Promise(setImmediate);assert.equal(c.$("voiceUnlockBtn").hidden,false);
  c.room.mediaIds=[];c.refreshRemoteAudio();assert.equal(c.$("voiceUnlockBtn").hidden,true);
});

test("camera waits for new frame; a stale frame callback cannot show a new or muted stream",()=>{
  const {c}=harness(),video=c.$("video-B"),callbacks=[];
  video.requestVideoFrameCallback=fn=>{callbacks.push(fn);return callbacks.length;};video.cancelVideoFrameCallback=()=>{};
  const track={readyState:"live",muted:false},stream={getVideoTracks:()=>[track]};
  c.remoteStreams.set("B",stream);c.updateSeatVideo("B");
  video.readyState=2;video.videoWidth=640;video.videoHeight=480;video.emit("loadeddata");
  assert.equal(video.classList.contains("visible"),false);
  callbacks[0]();assert.equal(video.classList.contains("visible"),true);
  track.muted=true;c.updateSeatVideo("B");assert.equal(video.classList.contains("visible"),false);
  track.muted=false;c.updateSeatVideo("B");assert.equal(video.classList.contains("visible"),false);
  callbacks[0]();assert.equal(video.classList.contains("visible"),false);
  callbacks[1]();assert.equal(video.classList.contains("visible"),true);
  c.room.mediaIds=[];c.updateSeatVideo("B");callbacks[1]();assert.equal(video.srcObject,null);assert.equal(video.classList.contains("visible"),false);
});
test("camera retries with lighter supported constraints after device capture error",async()=>{
  const {c,tracks}=harness(),original=c.navigator.mediaDevices.getUserMedia,calls=[];
  c.navigator.mediaDevices.getUserMedia=async opts=>{calls.push(opts);if(calls.length===1){const err=new Error("device capture error");err.name="OverconstrainedError";throw err;}return original(opts);};
  c.cameraWanted=true;await c.openCamera(true);
  assert.equal(calls.length,2);assert.equal(calls[0].video.width.ideal,640);assert.equal(calls[1].video.width.ideal,480);assert.equal(c.cameraLite,true);assert.equal(c.cameraOn,true);assert.equal(tracks.length,1);
});
test("release and re-press during permission prompt only transmits for latest active press",async()=>{
  const {c,sent}=harness();let release;
  const track={kind:"audio",readyState:"live",enabled:true,muted:false,stop(){this.readyState="ended"}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  c.navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>release=resolve);
  const first=c.startTalking();c.stopTalking();await c.startTalking();assert.equal(c.holdingTalk,true);assert.equal(c.micOn,false);
  release(stream);await first;
  assert.equal(c.micOn,true);assert.equal(track.enabled,true);assert.equal(sent.at(-1).micOn,true);
  track.muted=true;track.onmute();assert.equal(c.micOn,false);assert.equal(track.enabled,false);assert.equal(sent.at(-1).micOn,false);
});
test("voice recovery detects stale RTP only while current peer is speaking",async()=>{
  const {c,advance}=harness();await c.createPeer("B");
  const pc=c.peers.get("B");pc.connectionState="connected";pc.iceConnectionState="connected";let packets=10;
  pc.getStats=async()=>new Map([["audio",{type:"inbound-rtp",kind:"audio",packetsReceived:packets,bytesReceived:packets*50}]]);
  c.room.players.find(p=>p.id==="B").micOn=true;
  const check=async()=>{c.checkVoiceHealth("B",pc);await new Promise(setImmediate);};
  await check();advance(9000);packets++;await check();advance(12000);await check();assert.equal(c.peers.get("B"),pc);
  advance(4000);await check();assert.notEqual(c.peers.get("B"),pc);
  const next=c.peers.get("B");c.room.players.find(p=>p.id==="B").micOn=false;next.getStats=()=>{throw new Error("not expected")};
  c.checkVoiceHealth("B",next);assert.equal(next.mafiaVoiceStatsPending,undefined);
});
