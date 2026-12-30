"use strict";
const crypto=require("node:crypto");
const config=require("./admob-config.json");
const {isPeriod,periodState,claimPeriod}=require("./period-rewards");
const {missionById}=require("./city-rules");
const {missionState,grantMission}=require("./mission-rewards");
const extra=require("./extra-rewards");
const REWARDS=Object.freeze([5,20,25]);
const DAY="((now() AT TIME ZONE 'Asia/Dubai')::date)";
const NEXT="(("+DAY+"+1)::timestamp AT TIME ZONE 'Asia/Dubai')";
const ref=(day,step)=>"reward-ad:"+day+":"+step;
const hash=token=>crypto.createHash("sha256").update(token).digest("hex");
const TOKEN=/^[a-f0-9]{64}$/;
const TRANSACTION=/^[a-fA-F0-9]{16,128}$/;
const mode=()=>process.env.AQUA_ADS_LIVE==="1"?"live":"test";
function invalid(){const e=new Error("Invalid verification");e.status=400;return e;}
function unavailable(){const e=new Error("Verification unavailable");e.status=503;return e;}
// The exact signed query prefix must be verified, not a reserialized req.query.
function parseCallback(url){
 const q=String(url).split("?").slice(1).join("?");
 if(!q||q.length>4096||q.includes("#"))throw invalid();
 const m=q.match(/^(.+)&signature=([A-Za-z0-9_\-%=]+)&key_id=([0-9]{1,12})$/);
 if(!m)throw invalid();
 const params=new URLSearchParams(m[1]),seen=new Set();
 for(const [k] of params){if(seen.has(k)||k==="signature"||k==="key_id")throw invalid();seen.add(k);}
 const token=params.get("custom_data"),transaction=params.get("transaction_id"),unit=params.get("ad_unit"),rawTimestamp=params.get("timestamp")||"";
 const timestamp=rawTimestamp.length===16?Math.floor(Number(rawTimestamp)/1000):Number(rawTimestamp);
 const eligible=TOKEN.test(token||"")&&TRANSACTION.test(transaction||"")&&unit===config.rewardedId.split("/")[1]&&
   /^(?:\d{13}|\d{16})$/.test(rawTimestamp)&&Number.isSafeInteger(timestamp)&&
   /^[1-9]\d{0,8}$/.test(params.get("reward_amount")||"");
 let signature;
 try{const sig=decodeURIComponent(m[2]);if(!/^[A-Za-z0-9_-]+={0,2}$/.test(sig))throw invalid();signature=Buffer.from(sig,"base64url");}catch{throw invalid();}
 if(signature.length<60||signature.length>100)throw invalid();
 return {eligible,token,transaction:(transaction||"").toLowerCase(),timestamp,keyId:m[3],signature,signed:Buffer.from(m[1],"utf8")};
}
function createVerifier({fetchImpl=globalThis.fetch,clock=Date.now}={}){
 let keys=new Map(),fetched=0,refreshing=null,attempted=0;
 async function refresh(){
  if(refreshing)return refreshing;
  if(attempted&&clock()-attempted<30000)throw unavailable();
  attempted=clock();
  refreshing=(async()=>{
   try{
    const response=await fetchImpl("https://www.gstatic.com/admob/reward/verifier-keys.json",{signal:AbortSignal.timeout(5000),redirect:"error"});
    if(!response.ok)throw unavailable();
    const list=(await response.json()).keys;
    if(!Array.isArray(list)||!list.length||list.length>64)throw unavailable();
    const next=new Map();
    for(const k of list){const pem=crypto.createPublicKey(k.pem);if(pem.asymmetricKeyType==="ec"&&pem.asymmetricKeyDetails?.namedCurve==="prime256v1")next.set(String(k.keyId),pem);}
    if(!next.size)throw unavailable();keys=next;fetched=clock();
   }catch{throw unavailable();}
  })().finally(()=>refreshing=null);
  return refreshing;
 }
 return async url=>{
  const d=parseCallback(url);
  if(!keys.size||clock()-fetched>=12*3600000||!keys.has(d.keyId))await refresh();
  const key=keys.get(d.keyId);
  if(!key||!crypto.verify("sha256",d.signed,key,d.signature))throw invalid();
  return d;
 };
}
const verify=createVerifier();
// Reward-ad coins are personal only: never fund gifts to a third party.
function spendPlan(total,restricted,price,gift){
 const personal=Math.max(0,Math.min(total,restricted));
 if(total<price)return {ok:false,reason:"balance"};
 if(gift&&total-personal<price)return {ok:false,reason:"gift"};
 const adCoins=gift?0:Math.min(personal,price);
 return {ok:true,adCoins,regularCoins:price-adCoins};
}
function statusFrom(day,resetAt,rows,pending=false){
 const completed=new Set(rows.map(r=>r.ref));
 const stages=REWARDS.map((coins,i)=>({step:i+1,coins,claimed:completed.has(ref(day,i+1))}));
 const next=stages.find(x=>!x.claimed);
 return {mode:mode(),day,resetAt,stages,next:next?.step||null,pending:!!pending&&!!next,earned:stages.filter(x=>x.claimed).reduce((s,x)=>s+x.coins,0)};
}
async function state(c,id){
 const {rows:[d]}=await c.query(`SELECT to_char(${DAY},'YYYY-MM-DD') AS day,${NEXT} AS "resetAt"`);
 const {rows}=await c.query("SELECT ref FROM aqua_city_ledger WHERE player_id=$1 AND ref=ANY($2::text[])",[id,REWARDS.map((_,i)=>ref(d.day,i+1))]);
 const {rows:[p]}=await c.query("SELECT EXISTS(SELECT 1 FROM aqua_ad_attempts WHERE player_id=$1 AND day=$2 AND purpose='coins' AND tx_id IS NULL AND released_at IS NULL AND expires_at>now()) AS pending",[id,d.day]);
 return statusFrom(d.day,d.resetAt,rows,p.pending);
}
async function lock(c,id){
 const q=await c.query("SELECT id FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended AND delete_after IS NULL FOR UPDATE",[id]);
 return q.rowCount===1;
}
async function begin(c,id,fail,allowed){
 if(!await lock(c,id))fail(403,"الحساب غير متاح.");
 if(!allowed(id))fail(409,"الإعلانات متاحة خارج الغرف فقط.");
 const s=await state(c,id);
 if(!s.next)fail(409,"استلمت كل مكافآت اليوم.");
 if(s.pending)fail(409,"بانتظار تأكيد الإعلان السابق. حاول بعد قليل.");
 const token=crypto.randomBytes(32).toString("hex");
 await c.query("INSERT INTO aqua_ad_attempts(token_hash,player_id,day,step,expires_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '5 minutes')",[hash(token),id,s.day,s.next]);
 return {token,step:s.next,coins:REWARDS[s.next-1]};
}
async function beginPeriod(c,id,key,period,fail,allowed){
 if(!isPeriod(key))fail(400,"مكافأة غير صالحة.");
 if(!await lock(c,id))fail(403,"الحساب غير متاح.");
 if(!allowed(id))fail(409,"الإعلانات متاحة خارج الغرف فقط.");
 const s=await periodState(c,id,key);
 if(!s||!s.ready||s.day!==period)fail(409,"لم تكتمل المكافأة أو تغيّرت الفترة. حدّث الصفحة.");
 if(s.pending)fail(409,"بانتظار تأكيد الإعلان السابق. حاول بعد قليل.");
 const token=crypto.randomBytes(32).toString("hex");
 await c.query("INSERT INTO aqua_ad_attempts(token_hash,player_id,day,step,purpose,expires_at) VALUES($1,$2,$3,1,$4,clock_timestamp()+interval '5 minutes')",[hash(token),id,s.day,key]);
 return {token,key,day:s.day,xp:s.xp};
}
async function beginMission(c,id,key,stamp,fail,allowed){
 if(!missionById(key))fail(400,"مهمة غير صالحة.");
 if(!await lock(c,id))fail(403,"الحساب غير متاح.");
 if(!allowed(id))fail(409,"الإعلانات متاحة خارج الغرف فقط.");
 const s=await missionState(c,id,key);
 if(!s||!s.ready||s.stamp!==stamp)fail(409,"المهمة غير مكتملة أو تغيّرت الفترة. حدّث الصفحة.");
 if(s.pending)fail(409,"بانتظار تأكيد إعلان المهمة. حاول بعد قليل.");
 const token=crypto.randomBytes(32).toString("hex");
 await c.query("INSERT INTO aqua_ad_attempts(token_hash,player_id,day,step,purpose,mission_id,expires_at) VALUES($1,$2,$3,1,'mission',$4,clock_timestamp()+interval '5 minutes')",[hash(token),id,s.stamp,key]);
 return {token,key,day:s.stamp,coins:s.coins};
}
async function beginExtra(c,id,kind,key,day,fail,allowed){
 if(!extra.isExtra(kind))fail(400,"مكافأة غير صالحة.");
 if(!await lock(c,id))fail(403,"الحساب غير متاح.");
 if(!allowed(id))fail(409,"الإعلانات متاحة خارج الغرف فقط.");
 const s=await extra.status(c,id,kind,key);
 if(!s||!s.ready||s.day!==day||s.reference!==key)fail(409,"المكافأة غير متاحة أو تغيّرت. حدّث الصفحة.");
 if(s.pending)fail(409,"بانتظار تأكيد الإعلان السابق.");
 const token=crypto.randomBytes(32).toString("hex");
 await c.query("INSERT INTO aqua_ad_attempts(token_hash,player_id,day,step,purpose,extra_kind,extra_ref,expires_at) VALUES($1,$2,$3,1,'extra',$4,$5,clock_timestamp()+interval '5 minutes')",[hash(token),id,day,kind,key]);
 return {token,...s};
}
async function grant(c,d){
 if(!d.eligible)return null;
 // Lock accounts in the same order as begin and all other wallet writes.
 const first=await c.query("SELECT player_id FROM aqua_ad_attempts WHERE token_hash=$1",[hash(d.token)]);
 const id=first.rows[0]?.player_id;
 if(!id||!await lock(c,id))return null;
 const q=await c.query("SELECT *,to_char(day,'YYYY-MM-DD') AS stamp FROM aqua_ad_attempts WHERE token_hash=$1 FOR UPDATE",[hash(d.token)]);
 const a=q.rows[0];
 if(!a||a.tx_id)return null;
 const t=d.timestamp,now=Date.now();
 if(t<new Date(a.created_at).getTime()-60000||t>new Date(a.expires_at).getTime()||t>now+60000||now-t>86400000)return null;
 const tx=await c.query("UPDATE aqua_ad_attempts SET tx_id=$2 WHERE token_hash=$1 AND NOT EXISTS(SELECT 1 FROM aqua_ad_attempts WHERE tx_id=$2) RETURNING token_hash",[a.token_hash,d.transaction]);
 if(!tx.rowCount)return null;
 if(a.purpose==="extra")return extra.grantExtra(c,id,a.extra_kind,a.extra_ref,a.stamp);
 if(a.purpose==="mission")return await grantMission(c,id,a.mission_id,a.stamp)?id:null;
 if(isPeriod(a.purpose)){
  const reward=await claimPeriod(c,id,a.purpose,a.stamp);
  return reward?id:null;
 }
 // A delayed callback or two attempts for one stage cannot credit twice.
 const credited=await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[id,ref(a.stamp,a.step),REWARDS[a.step-1]]);
 return credited.rowCount?id:null;
}
function installPublic(api,{database,transact,notify}){
 api.get("/ads/ssv",async(req,res)=>{
  res.set("Cache-Control","no-store");
  if(!database)return res.sendStatus(503);
  try{
   const signed=await verify(req.originalUrl);
   // The AdMob console can verify this endpoint before live activation.
   if(mode()!=="live"||!signed.eligible)return res.sendStatus(200);
   const result=await transact(c=>grant(c,signed));
   if(result){const {id,...payload}=typeof result==="object"?result:{id:result};notify(id,{type:"profile_changed",...payload});}
   return res.sendStatus(200);
  }catch(e){return res.sendStatus(e.status===400?400:503);}
 });
}
function installPrivate(api,{database,transact,route,limited,fail,allowed=()=>true}){
 const id=req=>req.session.profile.id;
 api.get("/ads/status",route(async(req,res)=>{limited("ads-status:"+id(req),90,60000);res.json(await state(database,id(req)));}));
 api.get("/ads/progression/:key/status",route(async(req,res)=>{
  limited("ads-progress-status:"+id(req),90,60000);
  const key=req.params.key;if(!isPeriod(key))fail(400,"مكافأة غير صالحة.");
  const s=await periodState(database,id(req),key);
  if(!s)fail(403,"الحساب غير متاح.");
  res.json({...s,mode:mode()});
 }));
 api.get("/ads/mission/:key/status",route(async(req,res)=>{
  limited("ads-mission-status:"+id(req),90,60000);
  const key=req.params.key;if(!missionById(key))fail(400,"مهمة غير صالحة.");
  const s=await missionState(database,id(req),key);
  if(!s)fail(403,"الحساب غير متاح.");
  res.json({...s,mode:mode()});
 }));
 api.get("/ads/extra/:kind/status",route(async(req,res)=>{
  limited("ads-extra-status:"+id(req),90,60000);
  const s=await extra.status(database,id(req),req.params.kind,req.query?.ref);
  if(!s)fail(400,"مكافأة غير صالحة.");
  res.json({...s,mode:mode()});
 }));
 api.post("/ads/begin",route(async(req,res)=>{
  limited("ads-begin:"+id(req),12,60000);
  if(mode()!=="live")fail(503,"إعلانات المكافآت الحقيقية غير مفعّلة بعد.");
  const key=req.body?.reward;
  if(key!==undefined&&!isPeriod(key)&&key!=="mission"&&key!=="extra")fail(400,"مكافأة غير صالحة.");
  res.json(await transact(c=>key==="extra"?beginExtra(c,id(req),req.body?.kind,req.body?.ref,req.body?.period,fail,allowed):key==="mission"?beginMission(c,id(req),req.body?.mission,req.body?.period,fail,allowed):isPeriod(key)?beginPeriod(c,id(req),key,req.body?.period,fail,allowed):begin(c,id(req),fail,allowed)));
 }));
 api.post("/ads/release",route(async(req,res)=>{
  limited("ads-release:"+id(req),20,60000);const token=req.body?.token;if(!TOKEN.test(token||""))fail(400,"طلب غير صالح.");
  await database.query("UPDATE aqua_ad_attempts SET released_at=now() WHERE token_hash=$1 AND player_id=$2 AND tx_id IS NULL",[hash(token),id(req)]);res.json({ok:true});
 }));
}
module.exports={spendPlan,REWARDS,ref,hash,mode,statusFrom,state,begin,beginPeriod,beginMission,beginExtra,lock,grant,parseCallback,createVerifier,installPublic,installPrivate};
