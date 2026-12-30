const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const client=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
const server=fs.readFileSync(path.join(__dirname,"../server.js"),"utf8");
const block=client.slice(client.indexOf("  function mediaAllowedHere"),client.indexOf('  $("cameraBtn").addEventListener("click",toggleCamera);'));
function harness(id="A"){
  let now=10000, counter=0;const sent=[],elements=new Map();
  const el=()=>{
    const classes=new Set(),listeners=new Map(),children=[];
    return {paused:true,srcObject:null,currentTime:0,readyState:0,videoWidth:0,videoHeight:0,muted:false,hidden:true,
      classList:{contains:n=>classes.has(n),toggle(n,on){if(on)classes.add(n);else classes.delete(n)},add:n=>classes.add(n),remove:n=>classes.delete(n)},
      setAttribute(){},closest(){return this.seat},querySelector(){return {}},querySelectorAll(){return children},replaceChildren(){children.length=0},appendChild(e){children.push(e)},remove(){},addEventListener(n,f){listeners.set(n,f)},emit(n){listeners.get(n)?.()},play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true}};
  };
  class PC{
    constructor(config){this.config=config;this.signalingState="stable";this.connectionState="new";this.iceConnectionState="new";this.trans=[];this.candidates=[];}
    addTransceiver(kind){const sender={track:null,async replaceTrack(t){this.track=t}};this.trans.push({sender,receiver:{track:{kind}},mid:null});}
    getTransceivers(){return this.trans}
    getConfiguration(){return this.config||{}}
    setConfiguration(config){this.config=config}
    async createOffer(){return {type:"offer",sdp:"o"}}
    async createAnswer(){return {type:"answer",sdp:"a"}}
    async setLocalDescription(d){this.localDescription=d;this.signalingState=d.type==="offer"?"have-local-offer":"stable"}
    async setRemoteDescription(d){this.remoteDescription=d;this.signalingState=d.type==="offer"?"have-remote-offer":"stable";if(d.type==="offer"){this.addTransceiver("audio");this.addTransceiver("video");}}
    async addIceCandidate(c){assert.ok(this.remoteDescription);this.candidates.push(c)}
    close(){this.signalingState="closed"}
  }
  const tracks=[],getUserMedia=async()=>{const t={kind:"video",readyState:"live",enabled:true,muted:false,stop(){this.readyState="ended"}};tracks.push(t);return {getTracks:()=>[t],getVideoTracks:()=>[t]};};
  const c={console,Date:{now:()=>now},Math,crypto:{randomUUID:()=>String(++counter)},Map,Set,Promise,RTCPeerConnection:PC,window:{RTCPeerConnection:PC,addEventListener(){}},document:{hidden:false,addEventListener(){},createElement:el},navigator:{mediaDevices:{getUserMedia}},setInterval(){},WebSocket:{OPEN:1},ws:{readyState:1},send:(type,data)=>sent.push({type,...data}),render(){},toast(){},$:id=>{if(!elements.has(id)){const e=el();if(id.startsWith("video-"))e.seat=el();elements.set(id,e)}return elements.get(id)},playerId:id,room:{id:"room",phase:"lobby",canSpeak:true,canCamera:true,mediaIds:[id==="A"?"B":"A"],players:[{id,cameraOn:false},{id:id==="A"?"B":"A",cameraOn:true}]},mediaReady:true,mediaEpoch:0,cameraWanted:false,cameraRequest:false,cameraOn:false,cameraRetryAt:0,cameraMutedAt:0,cameraAnnouncedAt:0,localCameraStream:null,localMicStream:null,micOn:false,holdingTalk:false,micRequest:false,voiceContext:null,voiceOutputs:new Map(),currentProfile:{registered:true},localVideoProgress:null,remoteMuted:false,peers:new Map(),pendingIce:new Map(),remoteStreams:new Map(),signalChains:new Map(),repairAfter:new Map(),videoProgress:new Map(),retiredAttempts:new Map(),defaultIceServers:[],canSpeak(){return c.mediaReady&&c.room.canSpeak},scheduleReconnect(){}};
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
test("TURN optional configuration and phase media authorization",()=>{
  const c={process:{env:{}},managedTurn:{get:()=>[]},crypto,Date,isMafia:p=>p.role==="mafia",Map,WeakMap};
  vm.createContext(c);
  vm.runInContext(server.slice(server.indexOf("function iceServersFor"),server.indexOf("function cancelDisconnect"))+server.slice(server.indexOf("function canSpeak"),server.indexOf("function eligibleVote")),c);
  assert.equal(c.iceServersFor("A").length,2);
  c.process.env={TURN_URLS:"turn:relay.example:3478,turns:relay.example:5349",TURN_SHARED_SECRET:"test-secret"};
  const turn=c.iceServersFor("A")[2];assert.equal(turn.urls.length,2);assert.ok(turn.username.endsWith(":A"));assert.equal(turn.credential,crypto.createHmac("sha1","test-secret").update(turn.username).digest("base64"));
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

test("an arriving TURN relay rebuilds an unconnected peer; connected media is not dropped",async()=>{
 const {c}=harness();await c.createPeer("B");const first=c.peers.get("B");
 c.room.iceServers=[{urls:"turn:turn.cloudflare.com:3478?transport=udp",username:"u",credential:"c"}];
 c.syncPeers();await new Promise(setImmediate);
 const second=c.peers.get("B");assert.notEqual(first,second);assert.equal(second.config.iceServers[0].username,"u");
 second.connectionState="connected";
 c.room.iceServers=[{urls:"turns:turn.cloudflare.com:443?transport=tcp",username:"new",credential:"new-secret"}];
 c.syncPeers();assert.equal(c.peers.get("B"),second);assert.equal(second.config.iceServers[0].username,"new");
});
