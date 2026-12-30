(function(){
"use strict";
const $=id=>document.getElementById(id);
const pages=["lounges","elite","studio","radio"];
const tr=(ar,en,tr= en,fr=en,de=en)=>[ar,en,tr,fr,de][Math.max(0,["ar","en","tr","fr","de"].indexOf(document.documentElement.lang))];
const labels={
 lounges:["غرف المشاهير","Celebrity lounges","Sohbet salonları","Salons vocaux","Sprachsalons"],
 elite:["نادي النخبة","Elite club","Elit kulüp","Club élite","Eliteclub"],
 studio:["استوديو الشخصية","Character studio","Karakter stüdyosu","Studio de personnage","Charakterstudio"],
 radio:["الإذاعة المباشرة","Live radio","Canlı radyo","Radio en direct","Live-Radio"]
};
const title=k=>tr(...labels[k]);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
const button=(txt,fn,cls="aq-social-action")=>{const n=el("button",txt,cls);n.type="button";n.onclick=fn;return n;};
const art={
 lounges:"/cinema/city.webp",elite:"/arena-art/mode-rooms.webp",studio:"/arena-art/mode-training.webp",radio:"/city-art/news.webp",
 night:"/city-art/waterfront.webp",council:"/cinema/office.webp",evening:"/arena-art/mode-rooms.webp",
 vip:"/city-art/shop.webp",legend:"/city-art/competition.webp"
};
const localRoom={
 night:["ليلة المدينة","City night"],council:["مجلس أكوا","Aqua council"],evening:["سهرة المافيا","Mafia evening"],
 elite:["مجلس النخبة","Elite council"],vip:["صالة كبار الشخصيات","VIP lounge"],legend:["مجلس الأساطير","Legends' council"],radio:["إذاعة أكوا","Aqua radio"]
};
let root,status,page,profile,ws,rooms=[],member=null,self=null,ice=[],isOwner=false,stream=null,mic=false,epoch=0,opening=false,studioTab="avatar",bag=null,selection=null,background="classic",busy=false,onlyLive=false,avatarChoice=null,micPending=false,mediaEpoch=0,saveAvatar=null,refreshProfile=null;
const peers=new Map();
const bg={
 classic:["الكلاسيكي","Classic","/cinema/office.webp"],
 city:["ليلة المدينة","City night","/cinema/city.webp"],
 water:["ضفاف أكوا","Aqua waterfront","/city-art/waterfront.webp"],
 club:["مجلس الظلال","Shadow club","/arena-art/mode-rooms.webp"]
};
function savedBackground(p){try{const k=localStorage.getItem("aq-studio-background:"+p?.id);return Object.hasOwn(bg,k)?k:"classic";}catch{return "classic";}}
function applyBackground(p){
 const host=$("eliteProfile");if(!host)return;
 const key=p?.registered?savedBackground(p):"classic";host.dataset.studioBg=key;
 if(key==="classic")host.style.removeProperty("--studio-bg");else host.style.setProperty("--studio-bg","url("+bg[key][2]+")");
}
function updateProfile(p){if(profile?.id!==p?.id&&page)stop();profile=p;applyBackground(p);if(page==="studio"&&root)render();}
function notify(message=""){if(status)status.textContent=message;}
function send(type,data={}){if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({type,...data}));return true;}notify(tr("تعذّر الاتصال، حاول مجدداً.","Connection unavailable. Try again."));return false;}
function cleanupPeer(id){const p=peers.get(id);if(!p)return;peers.delete(id);p.pc.onicecandidate=null;p.pc.ontrack=null;p.pc.close();p.audio.remove();}
function cleanupMedia(){mediaEpoch++;for(const id of [...peers.keys()])cleanupPeer(id);stream?.getTracks().forEach(track=>track.stop());stream=null;mic=false;member=null;self=null;ice=[];opening=false;micPending=false;}
function stop(){epoch++;cleanupMedia();const old=ws;ws=null;if(old){old.onclose=old.onmessage=old.onopen=null;old.close();}root=null;status=null;page=null;rooms=[];bag=null;selection=null;busy=false;onlyLive=false;avatarChoice=null;}
function connect(){
 if(ws&&[WebSocket.OPEN,WebSocket.CONNECTING].includes(ws.readyState))return;
 const token=epoch;notify(tr("جارٍ الاتصال…","Connecting…"));opening=true;
 const socket=new WebSocket((location.protocol==="https:"?"wss:":"ws:")+"//"+location.host+"/city-voice");ws=socket;
 socket.onopen=()=>{if(token===epoch){opening=false;notify();render();}};
 socket.onclose=()=>{if(token===epoch&&ws===socket){ws=null;cleanupMedia();notify(tr("انقطع الاتصال بالغرف.","Voice connection closed."));render();}};
 socket.onerror=()=>{if(token===epoch)notify(tr("تعذّر الاتصال.","Connection unavailable."));};
 socket.onmessage=e=>{
  if(token!==epoch||ws!==socket)return;
  let msg;try{msg=JSON.parse(e.data);}catch{return;}
  if(msg.type==="directory"){rooms=msg.rooms||[];isOwner=!!msg.owner;opening=false;render();}
  if(msg.type==="state"){
   if(member&&member.id!==msg.room.id)cleanupMedia();
   member=msg.room;self=msg.self;ice=msg.iceServers||[];notify();syncPeers();render();
  }
  if(msg.type==="left"){cleanupMedia();notify(msg.reason||tr("تمت المغادرة.","Left the room."));render();}
  if(msg.type==="error"){opening=false;notify(msg.message);render();}
  if(msg.type==="signal"&&member?.id===msg.room)signal(msg.from,msg.signal).catch(()=>notify(tr("تعذّر الاتصال الصوتي بأحد الأعضاء.","A peer audio connection failed.")));
 };
}
function allowedPeer(id){return member?.members.some(p=>p.id===id)&&id!==self&&(member.kind!=="radio"||member.host===self||member.host===id);}
function voiceRelayKey(){return ice.flatMap(s=>Array.isArray(s.urls)?s.urls:[s.urls]).filter(u=>typeof u==="string"&&/^turns?:/i.test(u)).sort().join("|");}
function voiceRelayUser(){return ice.find(s=>s.username&&String(s.urls).includes("turn.cloudflare.com"))?.username;}
function voiceOfferer(id){return member.kind==="radio"?member.host===self:self.localeCompare(id)<0;}
async function restartVoiceRelay(id,p){
 if(!p.relayRestart||peers.get(id)!==p||!allowedPeer(id)||p.pc.signalingState!=="stable")return;
 p.relayRestart=false;
 if(p.pc.connectionState==="connected"||["connected","completed"].includes(p.pc.iceConnectionState))return;
 await p.pc.setLocalDescription(await p.pc.createOffer({iceRestart:true}));
 if(peers.get(id)===p)send("signal",{target:id,signal:{description:p.pc.localDescription.toJSON()}});
}
function updateVoiceRelay(id,p){
 const signature=voiceRelayKey(),username=voiceRelayUser();
 if(!signature||signature===p.relay&&(!username||username===p.relayUser))return;
 const newlyAvailable=signature!==p.relay;
 try{p.pc.setConfiguration({...p.pc.getConfiguration(),iceServers:ice});p.relay=signature;p.relayUser=username;}catch{return;}
 if(newlyAvailable&&voiceOfferer(id)){p.relayRestart=true;p.chain=p.chain.catch(()=>{}).then(()=>restartVoiceRelay(id,p)).catch(()=>{});}
}
function peer(id,initiate=false){
 if(!allowedPeer(id)||!window.RTCPeerConnection)return null;
 if(peers.has(id))return peers.get(id);
 const pc=new RTCPeerConnection({iceServers:ice});
 const audio=el("audio");audio.autoplay=true;audio.playsInline=true;audio.hidden=true;document.body.append(audio);
 const direction=member.kind==="radio"?(member.host===self?"sendonly":"recvonly"):"sendrecv";
 const tx=initiate?pc.addTransceiver("audio",{direction}):null,p={pc,audio,tx,direction,candidates:[],chain:Promise.resolve(),relay:voiceRelayKey(),relayUser:voiceRelayUser(),relayRestart:false};peers.set(id,p);
 if(tx&&stream&&direction!=="recvonly")tx.sender.replaceTrack(stream.getAudioTracks()[0]).catch(()=>{});
 pc.onicecandidate=e=>{if(e.candidate&&peers.get(id)===p)send("signal",{target:id,signal:{candidate:e.candidate.toJSON()}});};
 pc.ontrack=e=>{if(direction==="sendonly"||peers.get(id)!==p)return;audio.srcObject=e.streams[0]||new MediaStream([e.track]);audio.play().catch(()=>notify(tr("اضغط تشغيل الصوت.","Tap enable audio.")));};
 pc.onconnectionstatechange=()=>{if(pc.connectionState==="failed"&&peers.get(id)===p)notify(tr("تعذّر اتصال صوتي. جرّب الخروج والدخول.","Audio connection failed. Rejoin to retry."));};
 return p;
}
function syncPeers(){
 const wanted=(member?.members||[]).map(p=>p.id).filter(allowedPeer);
 for(const id of [...peers.keys()])if(!wanted.includes(id))cleanupPeer(id);
 for(const id of wanted){
  if(peers.has(id)){updateVoiceRelay(id,peers.get(id));continue;}
  const initiate=voiceOfferer(id);
  const p=peer(id,initiate);if(!p)continue;
  if(initiate)p.chain=p.chain.then(async()=>{await p.pc.setLocalDescription(await p.pc.createOffer());if(peers.get(id)===p)send("signal",{target:id,signal:{description:p.pc.localDescription.toJSON()}});}).catch(()=>{});
 }
}
function signal(id,data){
 const p=peer(id);if(!p)return Promise.resolve();
 p.chain=p.chain.catch(()=>{}).then(async()=>{
  if(peers.get(id)!==p||!allowedPeer(id))return;
  if(data.description){
   if(data.description.type==="offer"&&p.pc.signalingState!=="stable")return;
   await p.pc.setRemoteDescription(data.description);
   if(data.description.type==="offer"&&!p.tx){
    p.tx=p.pc.getTransceivers().find(tx=>tx.receiver.track.kind==="audio");if(!p.tx)return;
    p.tx.direction=p.direction;if(stream&&p.direction!=="recvonly")await p.tx.sender.replaceTrack(stream.getAudioTracks()[0]);
   }
   for(const c of p.candidates.splice(0))await p.pc.addIceCandidate(c);
   if(data.description.type==="offer"){await p.pc.setLocalDescription(await p.pc.createAnswer());if(peers.get(id)===p)send("signal",{target:id,signal:{description:p.pc.localDescription.toJSON()}});}
   else await restartVoiceRelay(id,p);
  }else if(data.candidate){if(p.pc.remoteDescription)await p.pc.addIceCandidate(data.candidate);else if(p.candidates.length<64)p.candidates.push(data.candidate);}
 });return p.chain;
}
async function toggleMic(){
 if(!member||micPending||member.kind==="radio"&&member.host!==self)return;
 if(mic){stream?.getTracks().forEach(t=>t.enabled=false);mic=false;render();return;}
 micPending=true;const token=epoch,mediaToken=mediaEpoch,roomId=member.id;
 try{
  if(!stream){
   const captured=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(epoch!==token||mediaEpoch!==mediaToken||member?.id!==roomId||document.hidden){captured.getTracks().forEach(t=>t.stop());return;}captured.getTracks().forEach(t=>t.enabled=false);stream=captured;
   for(const p of peers.values()){if(epoch!==token||mediaEpoch!==mediaToken||member?.id!==roomId||document.hidden)return;if(p.tx&&p.direction!=="recvonly")await p.tx.sender.replaceTrack(captured.getAudioTracks()[0]);}
  }
  if(epoch!==token||mediaEpoch!==mediaToken||member?.id!==roomId||document.hidden||!stream)return;
  stream.getAudioTracks().forEach(t=>t.enabled=true);mic=true;notify();render();
 }catch{if(token===epoch)notify(tr("تعذّر تشغيل الميكروفون. تحقق من الإذن.","Microphone unavailable. Check permissions."));}finally{if(token===epoch&&mediaEpoch===mediaToken)micPending=false;}
}
function roomName(r){return localRoom[r.id]?tr(...localRoom[r.id]):r.name;}
function hero(key){const d=el("header",null,"aq-social-hero");d.style.setProperty("--social-art","url("+art[key]+")");d.append(el("h3",title(key)));return d;}
function panel(){const d=el("section",null,"aq-social-panel");return d;}
function row(r){
 const card=el("article",null,"aq-social-room");
 card.style.setProperty("--room-art","url("+(art[r.id]||art[r.kind]||art.lounges)+")");
 const copy=el("div",null,"aq-social-copy");
 copy.append(el("h4",roomName(r)),el("small",r.count+" / "+r.max+" "+tr("متصل","online")));
 if(r.kind==="elite")copy.append(el("small",tr("المستوى ","Level ")+r.level+"+","aq-social-level"));
 const level=window.MafiaProgressionRules.levelOf(profile?.xp),locked=level<r.level;
 const b=button(locked?"🔒 "+r.level+"+":r.count>=r.max?tr("ممتلئة","Full"):tr("انضم","Join"),()=>send("join",{id:r.id}));b.disabled=locked||r.count>=r.max||!ws||ws.readyState!==1;
 card.append(copy,b);return card;
}
function activeRoom(){
 const d=panel(),heading=el("h3",roomName(member));d.append(heading,el("p",member.members.length+" / "+member.max+" "+tr("في الغرفة","in room")));
 const list=el("div",null,"aq-social-members");
 for(const p of member.members){
  const item=el("div",null,"aq-social-person");item.append(el("span",p.name.slice(0,1).toUpperCase(),"aq-social-avatar"),el("b",p.name));
  if(p.id===member.host)item.append(el("small",tr("المضيف","Host")));
  if(self===member.host&&p.id!==self)item.append(button(tr("إخراج","Remove"),()=>send("kick",{target:p.id}),"aq-social-quiet"));
  list.append(item);
 }
 d.append(list);
 const controls=el("div",null,"aq-social-controls");
 if(member.kind!=="radio"||member.host===self){const b=button(mic?tr("إيقاف المايك","Mute mic"):tr("فتح المايك","Enable mic"),toggleMic);b.setAttribute("aria-pressed",String(mic));controls.append(b);}
 controls.append(button(tr("تشغيل الصوت","Enable audio"),()=>{for(const p of peers.values())p.audio.play().catch(()=>{});}),button(tr("مغادرة","Leave"),()=>send("leave"),"aq-social-quiet"));d.append(controls);return d;
}
function radioPage(){
 const r=rooms.find(x=>x.id==="radio"),d=panel(),live=!!r?.live;
 d.classList.add("aq-radio-station");d.append(el("span","◉","aq-radio-disc"),el("h3",tr("إذاعة أكوا","Aqua Radio")),el("p",live?tr("مباشر الآن","LIVE NOW"):tr("لا يوجد بث حالياً","Off air"),live?"aq-radio-live":""));
 if(live)d.append(el("p",r.count+" / "+r.max+" "+tr("مشارك","participants")));
 const b=button(isOwner&&!live?tr("ابدأ البث","Start broadcast"):tr("استمع الآن","Listen now"),()=>send("join",{id:"radio"}));b.disabled=!r||(!live&&!isOwner)||r.count>=r.max;d.append(b);
 if(isOwner)d.append(el("small",tr("البث الصوتي للإدارة فقط. يبدأ الميكروفون بإذنك.","Only the owner can broadcast. Microphone starts with your permission.")));
 root.append(d);
}
function loungePage(){
 const group=page==="elite"?"elite":"social";
 if(page==="lounges"){
  const tabs=el("div",null,"aq-social-tabs");
  for(const [filter,label] of [[false,tr("كل الغرف","All rooms")],[true,tr("مباشر","Live")]]){const b=button(label,()=>{onlyLive=filter;render();},"aq-social-tab");b.setAttribute("aria-pressed",String(filter===onlyLive));tabs.append(b);}root.append(tabs);
 }
 const filtered=rooms.filter(r=>r.kind===group&&(!onlyLive||r.live));
 for(const r of filtered)root.append(row(r));
 if(!filtered.length&&!opening)root.append(el("p",rooms.length?tr("لا توجد غرف مباشرة حالياً.","No active rooms right now."):tr("لا توجد بيانات الغرف.","Room directory unavailable."),"aq-social-empty"));
 if(page==="lounges"){const b=button(tr("＋ إنشاء غرفة","＋ Create room"),()=>send("create"),"aq-social-action aq-social-wide");b.disabled=!ws||ws.readyState!==1;root.append(b);}
}
async function api(path,body){const r=await fetch(path,body?{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)}:{cache:"no-store",credentials:"same-origin"});if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||tr("تعذّر الحفظ.","Unable to save."));return r.status===204?null:r.json();}
async function getBag(){const token=epoch;try{const data=await api("/api/bag");if(token!==epoch)return;bag=data;selection=data.slots.frame.active;render();}catch(e){if(token===epoch)notify(e.message);}}
function studioPreview(){
 const box=el("div",null,"aq-studio-preview");box.style.setProperty("--studio-art","url("+bg[background][2]+")");
 const photo=el("div",null,"aq-studio-portrait");const img=el("img");img.alt=tr("صورتك الشخصية","Your profile avatar");
 if(profile?.avatar)img.src=profile.avatar;else if($("profileAvatar")?.getAttribute("src"))img.src=$("profileAvatar").src;else photo.textContent=(profile?.name||"M").slice(0,1);
 if(img.getAttribute("src"))photo.append(img);
 if(avatarChoice!==null){photo.replaceChildren();const preset=el("span",null,"aq-studio-preset");preset.style.backgroundPosition=(avatarChoice%3)*50+"% "+Math.floor(avatarChoice/3)*100/3+"%";photo.append(preset);}
 const selected=bag?.slots?.frame?.items.find(i=>i.id===selection);
 const style=selected?.style||bag?.slots?.frame?.autoStyle||profile?.frame_style||"classic";
 const sku=selected?.source==="shop"?selected.sku:bag?null:profile?.city?.equipped?.frame?.id;
 window.AquaCosmetics?.mountFrame(photo,{frameStyle:style,id:profile?.id,shopFrame:sku});
 box.append(photo,el("b",profile?.name||""));return box;
}
async function presetAvatar(index){
 const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error(tr("تعذّر تحميل الشخصية.","Unable to load avatar.")));img.src="/profile-avatars.webp";});
 const w=img.naturalWidth/3,h=img.naturalHeight/4,d=Math.min(w,h),cv=document.createElement("canvas");cv.width=cv.height=128;
 cv.getContext("2d").drawImage(img,index%3*w+(w-d)/2,Math.floor(index/3)*h+(h-d)/2,d,d,0,0,128,128);
 const webp=cv.toDataURL("image/webp",.82);return webp.startsWith("data:image/webp;")?webp:cv.toDataURL("image/jpeg",.82);
}
async function saveStudio(){
 if(busy)return;const token=epoch,id=profile?.id,tab=studioTab,avatarIndex=avatarChoice,frameChoice=selection,bgChoice=background;busy=true;render();
 try{
  if(tab==="avatar"&&avatarIndex!==null){
   const avatar=await presetAvatar(avatarIndex);if(token!==epoch||id!==profile?.id)return;
   if(!saveAvatar)throw Error(tr("تعذّر حفظ الصورة.","Unable to save avatar."));
   await saveAvatar(avatar,id);if(token===epoch)avatarChoice=null;
  }
  if(tab==="frame"&&frameChoice&&bag&&frameChoice!==bag.slots.frame.active){const next=await api("/api/bag/equip",{category:"frame",choice:frameChoice});if(token!==epoch)return;bag=next;await refreshProfile?.();}
  if(token!==epoch||id!==profile?.id)return;
  if(tab==="background"){localStorage.setItem("aq-studio-background:"+id,bgChoice);applyBackground(profile);}
  notify(tr("تم حفظ التصميم.","Design saved."));
 }catch(e){if(token===epoch)notify(e.message);}finally{if(token===epoch){busy=false;render();}}
}
function studioPage(){
 root.append(studioPreview());const tabs=el("div",null,"aq-social-tabs");
 for(const [key,name] of [["avatar",tr("الشخصيات","Characters")],["frame",tr("الإطارات","Frames")],["background",tr("الخلفيات","Backgrounds")]]){const b=button(name,()=>{studioTab=key;render();},"aq-social-tab");b.disabled=busy;b.setAttribute("aria-pressed",String(studioTab===key));tabs.append(b);}root.append(tabs);
 const grid=el("div",null,"aq-studio-grid");grid.dataset.studioTab=studioTab;
 if(studioTab==="avatar"){
  for(let i=0;i<12;i++){const art=el("span",null,"aq-studio-preset");art.style.backgroundPosition=(i%3)*50+"% "+Math.floor(i/3)*100/3+"%";const item=button("",()=>{avatarChoice=i;render();},"aq-studio-item");item.disabled=busy;item.setAttribute("aria-pressed",String(avatarChoice===i));item.append(art,el("b",tr("شخصية ","Character ")+(i+1)));grid.append(item);}
  root.append(grid);const save=button(tr("حفظ صورة الشخصية","Save avatar"),saveStudio,"aq-social-action aq-social-wide");save.disabled=busy||avatarChoice===null;root.append(save);return;
 }
 if(studioTab==="frame"){
  if(!bag){root.append(button(tr("تحميل الإطارات","Load frames"),getBag));return;}
  for(const i of [{id:"auto",style:bag.slots.frame.autoStyle,name:tr("تلقائي حسب المستوى","Automatic by level")},...bag.slots.frame.items]){
   const item=button("",()=>{selection=i.id;render();},"aq-studio-item");item.disabled=busy;item.setAttribute("aria-pressed",String(selection===i.id));
   item.dataset.frameChoice=i.id;
   const visual=el("span",null,"aq-studio-frame-visual");
   visual.append(window.AquaCosmetics.frameImage(document,{style:i.style,id:profile?.id,shopFrame:i.sku}));
   item.append(visual,el("b",i.source==="shop"?(window.AquaCity?.labelItem({...i,id:i.sku})||i.name):i.name));grid.append(item);
  }
 }else{
  for(const [k,[ar,en,url]] of Object.entries(bg)){const item=button("",()=>{background=k;render();},"aq-studio-item");item.disabled=busy;item.setAttribute("aria-pressed",String(background===k));const img=el("img");img.src=url;img.alt="";item.append(img,el("b",tr(ar,en)));grid.append(item);}
  root.append(el("small",tr("الخلفية تخص ملفك على هذا الجهاز.","Background applies to your profile on this device."),"aq-social-empty"));
 }
 root.append(grid);const save=button(tr("حفظ التصميم","Save design"),saveStudio,"aq-social-action aq-social-wide");save.disabled=busy;root.append(save);
}
function render(){
 if(!root||!page)return;root.replaceChildren(hero(page));
 if(page==="studio"){studioPage();return;}
 if(member){root.append(activeRoom());return;}
 if(!ws&&!opening){root.append(button(tr("إعادة الاتصال","Reconnect"),connect));return;}
 if(page==="radio")radioPage();else loungePage();
}
function open(key,host,statusElement,p){
 stop();page=key;root=host;status=statusElement;profile=p;background=savedBackground(p);studioTab="avatar";render();
 if(page==="studio"){getBag();}else connect();
}
document.addEventListener("visibilitychange",()=>{if(document.hidden&&mic){stream?.getTracks().forEach(t=>t.enabled=false);mic=false;render();}});
window.AquaCitySocial={pages,title,open,stop,updateProfile,active:()=>!!page,configure:options=>{saveAvatar=options.saveAvatar;refreshProfile=options.refreshProfile;}};

})();
