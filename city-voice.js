"use strict";
// Separate, bounded voice lounges. No game seats, votes, media, or rewards are modified.
const {randomUUID}=require("node:crypto");
const {levelOf}=require("./public/progression-rules");
const BASE=Object.freeze([
 {id:"night",name:"ليلة المدينة",kind:"social",level:1,max:8},
 {id:"council",name:"مجلس أكوا",kind:"social",level:1,max:8},
 {id:"evening",name:"سهرة المافيا",kind:"social",level:1,max:8},
 {id:"elite",name:"مجلس النخبة",kind:"elite",level:45,max:8},
 {id:"vip",name:"صالة كبار الشخصيات",kind:"elite",level:80,max:8},
 {id:"legend",name:"مجلس الأساطير",kind:"elite",level:120,max:8},
 {id:"radio",name:"إذاعة أكوا",kind:"radio",level:1,max:12}
]);
function createCityVoice({ownerId,iceServers=()=>[],prepareIce=async()=>{},blocked=async()=>false,maintenance=()=>false,canJoin=()=>true,now=Date.now}={}){
 const rooms=new Map(BASE.map(r=>[r.id,{...r,members:new Map(),host:null}]));
 const clients=new Map(),kicked=new Map();let queue=Promise.resolve(),blockVersion=0;
 const send=(s,data)=>{if(s?.readyState===1)try{s.send(JSON.stringify(data));}catch{}};
 const error=(s,message)=>send(s,{type:"error",message});
 const roomOf=s=>rooms.get(s.cityRoom);
 const summaries=()=>[...rooms.values()].map(r=>({id:r.id,name:r.name,kind:r.kind,level:r.level,max:r.max,count:r.members.size,live:r.kind==="radio"?!!r.host:r.members.size>0}));
 const directory=s=>send(s,{type:"directory",rooms:summaries(),level:levelOf(s.identity.xp),owner:s.identity.id===ownerId});
 const announce=()=>{for(const s of clients.values())directory(s);};
 const sendState=(r,s)=>send(s,{type:"state",room:{id:r.id,name:r.name,kind:r.kind,max:r.max,host:r.host,members:[...r.members.values()].map(v=>({id:v.identity.id,name:v.identity.name}))},self:s.identity.id,iceServers:iceServers(s.identity.id)});
 const state=r=>{for(const s of r.members.values())sendState(r,s);};
 function refreshIce(id){const s=clients.get(id),r=s&&roomOf(s);if(s&&r&&valid(s))sendState(r,s);}
 function prepareActive(){for(const s of clients.values())if(roomOf(s)&&valid(s))void prepareIce(s.identity.id);}
 function leave(s,reason){
  const r=roomOf(s);s.cityRoom=null;s.cityJoinVersion=(s.cityJoinVersion||0)+1;if(!r)return;
  if(r.members.get(s.identity.id)!==s)return;
  r.members.delete(s.identity.id);send(s,{type:"left",reason:reason||""});
  if(r.kind==="radio"&&r.host===s.identity.id){
   r.host=null;for(const v of r.members.values()){v.cityRoom=null;send(v,{type:"left",reason:"انتهى البث المباشر."});}r.members.clear();
  }else if(r.host===s.identity.id)r.host=r.members.keys().next().value||null;
  if(r.custom&&!r.members.size)rooms.delete(r.id);else state(r);
  announce();
 }
 const valid=s=>s.readyState===1&&clients.get(s.identity.id)===s&&s.expires>now()&&!s.identity.suspended&&!s.identity.play_banned;
 async function join(s,id){
  if(!valid(s))return;
  if(maintenance())return error(s,"المدينة تحت الصيانة.");
  if(!canJoin(s.identity.id))return error(s,"غادر المباراة الحالية أولاً.");
  const r=rooms.get(id);
  if(!r)return error(s,"الغرفة غير متاحة.");
  if((kicked.get(id+":"+s.identity.id)||0)>now())return error(s,"انتظر دقيقة قبل العودة إلى الغرفة.");
  if(levelOf(s.identity.xp)<r.level)return error(s,"لم تصل إلى المستوى المطلوب.");
  if(r.members.get(s.identity.id)===s)return state(r);
  if(r.members.size>=r.max)return error(s,"الغرفة ممتلئة.");
  if(r.kind==="radio"&&!r.host&&s.identity.id!==ownerId)return error(s,"لا يوجد بث مباشر حالياً.");
  const version=blockVersion,attempt=s.cityJoinVersion||0;
  if(await blocked(s.identity.id,[...r.members.keys()]))return error(s,"لا يمكن الانضمام لهذه الغرفة.");
  // Fetch only when a user actually joins voice. If the provider is unavailable,
  // prepareIce resolves promptly and the direct connection remains available.
  await prepareIce(s.identity.id);
  if(!valid(s)||!canJoin(s.identity.id)||maintenance()||rooms.get(id)!==r||(s.cityJoinVersion||0)!==attempt)return;
  if(version!==blockVersion)return error(s,"تغيرت حالة الحظر. حاول مجدداً.");
  if(r.kind==="radio"&&r.host!==ownerId&&s.identity.id!==ownerId)return error(s,"انتهى البث المباشر.");
  leave(s);
  if(!r.host)r.host=s.identity.id;
  r.members.set(s.identity.id,s);s.cityRoom=id;state(r);announce();
 }
 function handle(s,data){
  if(!valid(s))return s.close(4001,"Session ended");
  if(!data||typeof data!=="object")return;
  switch(data.type){
   case "list":return directory(s);
   case "leave":return leave(s);
   case "join":
   case "create":{
    // Serialize joins: capacity, blocks and ownership cannot race across clients.
    if(s.cityPending)return error(s,"انتظر قليلاً.");
    s.cityPending=true;const queuedVersion=s.cityJoinVersion||0;
    queue=queue.then(async()=>{
     if(!valid(s)||(s.cityJoinVersion||0)!==queuedVersion)return;
     if(data.type==="join")return join(s,typeof data.id==="string"?data.id:"");
     if(maintenance()||!canJoin(s.identity.id))return error(s,"لا يمكنك إنشاء غرفة حالياً.");
     if(roomOf(s))return error(s,"غادر غرفتك أولاً.");
     if(rooms.size>=BASE.length+24)return error(s,"عدد الغرف المخصصة ممتلئ.");
     if([...rooms.values()].some(r=>r.custom&&r.host===s.identity.id))return error(s,"لديك غرفة بالفعل.");
     const id=randomUUID(),r={id,name:"مجلس "+s.identity.name,kind:"social",level:1,max:8,members:new Map(),host:null,custom:true};
     rooms.set(id,r);await join(s,id);if(!r.members.size)rooms.delete(id);
    }).catch(()=>error(s,"تعذّر الاتصال. حاول مجدداً.")).finally(()=>{s.cityPending=false;});return queue;
   }
   case "kick":{
    const r=roomOf(s),target=r?.members.get(data.target);
    if(!r||r.host!==s.identity.id||!target||target===s)return;
    kicked.set(r.id+":"+target.identity.id,now()+60000);leave(target,"أُخرجت من الغرفة بواسطة المضيف.");return;
   }
   case "signal":{
    const r=roomOf(s),target=r?.members.get(data.target),signal=data.signal;
    if(!r||!target||target===s||!signal||typeof signal!=="object"||!valid(target))return;
    if(r.kind==="radio"&&r.host!==s.identity.id&&r.host!==target.identity.id)return;
    let clean;
    if(signal.description){
     const {type,sdp}=signal.description;
     if(!["offer","answer"].includes(type)||typeof sdp!=="string"||sdp.length>12000)return;
     clean={description:{type,sdp}};
    }else if(signal.candidate){
     const {candidate,sdpMid,sdpMLineIndex,usernameFragment}=signal.candidate;
     if(typeof candidate!=="string"||candidate.length>2048)return;
     if(sdpMid!=null&&(typeof sdpMid!=="string"||sdpMid.length>128))return;
     if(sdpMLineIndex!=null&&(!Number.isInteger(sdpMLineIndex)||sdpMLineIndex<0||sdpMLineIndex>64))return;
     if(usernameFragment!=null&&(typeof usernameFragment!=="string"||usernameFragment.length>128))return;
     clean={candidate:{candidate,sdpMid,sdpMLineIndex,usernameFragment}};
    }else return;
    send(target,{type:"signal",room:r.id,from:s.identity.id,signal:clean});return;
   }
  }
 }
 function attach(s){
  const id=s.identity.id,old=clients.get(id);
  if(old&&old!==s){leave(old);old.close(4000,"Reconnected");}
  clients.set(id,s);s.cityAlive=true;directory(s);
  s.on("pong",()=>{s.cityAlive=true;});
  s.on("error",()=>{});
  s.on("message",raw=>{const current=now();if(!s.cityUntil||s.cityUntil<=current){s.cityUntil=current+10000;s.cityCount=0;}if(++s.cityCount>200)return s.close(1008,"Message limit");let data;try{data=JSON.parse(raw.toString());handle(s,data);}catch{error(s,"رسالة غير صالحة.");}});
  s.on("close",()=>{leave(s);if(clients.get(id)===s)clients.delete(id);});
 }
 function close(id,reason){const s=clients.get(id);if(s){leave(s,reason);s.close(4001,"Session ended");}}
 function revoke(hash){for(const s of clients.values())if(s.sessionHash===hash)close(s.identity.id);}
 function moderate(id,flags){const s=clients.get(id);if(!s)return;Object.assign(s.identity,flags);if(flags.suspended||flags.play_banned)close(id,"الدخول موقوف بواسطة الإدارة.");}
 function notify(id,payload){const s=clients.get(id);if(s&&Number.isFinite(payload.xp)){s.identity.xp=Math.max(s.identity.xp||0,payload.xp);directory(s);}if(payload.type==="blocks_changed"&&payload.peer){blockVersion++;const other=clients.get(payload.peer);if(s&&other&&s.cityRoom&&s.cityRoom===other.cityRoom)leave(s,"تمت مغادرة الغرفة بعد تغيير الحظر.");}}
 function heartbeat(){for(const [key,until] of kicked)if(until<=now())kicked.delete(key);for(const s of clients.values()){if(!valid(s)||!canJoin(s.identity.id)||maintenance()){close(s.identity.id);continue;}if(s.cityAlive===false){s.terminate();continue;}s.cityAlive=false;s.ping();}}
 return {attach,handle,leave,revoke,moderate,notify,heartbeat,close,summaries,refreshIce,prepareActive};
}
module.exports={createCityVoice,BASE};
