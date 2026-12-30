(function(root){
"use strict";
const REWARDS=Object.freeze([5,20,25]), COOLDOWN=10*60*1000, DAY_LIMIT=3;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function recordCompleted(saved,gameId,now){
 const old=saved&&typeof saved==="object"?saved:{};
 const day=new Date(now+4*3600000).toISOString().slice(0,10),ids=Array.isArray(old.ids)?old.ids.filter(x=>typeof x==="string").slice(-64):[];
 const data={ids,count:Number.isSafeInteger(old.count)&&old.count>=0?old.count:0,day,shown:old.day===day&&Number.isInteger(old.shown)?old.shown:0,last:Number(old.last)||0};
 if(!uuid.test(gameId||"")||ids.includes(gameId))return {data,due:false,newGame:false};
 data.ids=[...ids.slice(-63),gameId];data.count++;
 return {data,newGame:true,due:data.count%3===0&&data.shown<DAY_LIMIT&&now-data.last>=COOLDOWN};
}
if(typeof module==="object"&&module.exports){module.exports={REWARDS,recordCompleted,COOLDOWN,DAY_LIMIT};return;}
if(!root.document)return;
const doc=root.document;
const plugin=()=>root.Capacitor?.isNativePlatform?.()&&root.Capacitor?.isPluginAvailable?.("AquaAds")?root.Capacitor.Plugins.AquaAds:null;
const ar=()=>doc.documentElement.lang==="ar"||doc.documentElement.dir==="rtl";
const t=(a,b)=>ar()?a:b;
const element=(tag,cls,txt)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let busy=false,inter=null,seen=new Set(),privacyBound=false;
async function api(route,body){
 const opts=body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
 const r=await fetch("/api/ads/"+route,opts),data=await r.json().catch(()=>null);
 if(!r.ok)throw Error(data?.error||t("الإعلان غير متاح حالياً.","Ad unavailable."));
 return data;
}
function safeShop(panel,owner){
 const city=doc.getElementById("cityPage"),dashboard=doc.getElementById("appDashboard"),room=doc.getElementById("roomView");
 return !!panel.isConnected&&!doc.hidden&&!!owner?.id&&city?.dataset.cityView==="shop"&&!city.classList.contains("hidden")&&!dashboard?.classList.contains("hidden")&&room?.classList.contains("hidden")&&!doc.querySelector("dialog[open]");
}
function button(label,fn,cls){const b=element("button",cls,label);b.type="button";b.onclick=fn;return b;}
async function release(token){if(token){try{await api("release",{token});}catch{}}}
async function privacy(status){const p=plugin();if(!p||busy)return;try{const r=await p.privacy();if(status)status.textContent=r.reason==="notRequired"?t("لا توجد خيارات خصوصية مطلوبة حالياً.","No privacy options are required right now."):r.ok?"":t("تعذّر فتح خيارات الخصوصية.","Privacy options unavailable.");}catch{if(status)status.textContent=t("تعذّر فتح خيارات الخصوصية.","Privacy options unavailable.");}}
async function mount(parent,owner,refresh){
 const p=plugin();if(!p||!owner?.id)return;
 const panel=element("section","aq-ad-rewards");panel.setAttribute("aria-label",t("مكافآت الإعلانات اليومية","Daily ad rewards"));
 parent.append(panel);
 let s,cap;
 try{[s,cap]=await Promise.all([api("status"),p.status()]);}catch{panel.remove();return;}
 if(!panel.isConnected)return;
 const test=!!cap.debug,enabled=s.mode==="live"&&!test;
 if(!enabled&&!test){panel.remove();return;} // no live impressions until activated
 let status,watch,steps;
 function draw(message){
  panel.replaceChildren();
  const head=element("div","aq-ad-head"),copy=element("div","aq-ad-head-copy");
  copy.append(element("strong","",t("مكافآت يومية","Daily ad rewards")),element("small","",test?t("نسخة تجريبية · لا تضيف أكوا للرصيد","Test build · no real Aqua credited"):t("تتجدد منتصف الليل (دبي) · لمقتنياتك فقط","Midnight Dubai reset · personal items only")));
  const total=element("b","aq-ad-total",(test?"0":s.earned)+" / 50 "+t("أكوا","AQUA"));
  head.append(copy,total);panel.append(head);
  steps=element("div","aq-ad-steps");
  REWARDS.forEach((amount,i)=>{const item=element("div","aq-ad-step");item.dataset.claimed=String(!test&&!!s.stages?.[i]?.claimed);item.dataset.next=String(test?i===0:s.next===i+1);
   item.append(element("small","",t("إعلان ","Ad ")+(i+1)),element("b","",String(amount)),element("span","",!test&&s.stages?.[i]?.claimed?"✓":t("أكوا","AQUA")));steps.append(item);});
  panel.append(steps);
  const actions=element("div","aq-ad-actions");
  watch=button(test?t("▶ جرّب الإعلان","▶ Test ad"):s.next?t("▶ شاهد إعلاناً · +","▶ Watch ad · +")+REWARDS[s.next-1]+" "+t("أكوا","AQUA"):t("✓ اكتملت مكافآت اليوم","✓ Daily rewards complete"),claim,"aq-ad-watch");
  watch.disabled=busy||(!test&&(!s.next||s.pending));
  actions.append(watch,button("↻",async()=>{try{s=await api("status");if(panel.isConnected)draw();}catch{status.textContent=t("تعذر التحديث.","Refresh failed.");}},"aq-ad-refresh"));
  actions.lastChild.setAttribute("aria-label",t("تحديث","Refresh"));panel.append(actions);
  status=element("small","aq-ad-status",message||(!test&&s.pending?t("بانتظار تأكيد الإعلان من Google. حدّث بعد قليل.","Waiting for Google verification. Refresh shortly."):""));
  status.setAttribute("role","status");panel.append(status,button(t("خصوصية الإعلانات","Ad privacy options"),()=>privacy(status),"aq-ad-privacy"));
 }
 async function claim(){
  if(busy||!safeShop(panel,owner)||(!test&&(!s.next||s.pending)))return;
  const expected=s.next;busy=true;draw(t("جارٍ تجهيز الإعلان…","Preparing ad…"));
  let token=null,earned=false,shown=false,preparing=true;
  const cancelIfAway=()=>{if(preparing&&!safeShop(panel,owner))void p.discard().catch(()=>{});};
  const observer=new MutationObserver(cancelIfAway);observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class","data-city-view"]});
  doc.addEventListener("visibilitychange",cancelIfAway);
  try{
   const ready=await p.prepare({kind:"rewarded",live:enabled});
   if(!ready?.ok)throw Error(t("ما في إعلان متاح حالياً. جرّب لاحقاً.","No ad available. Try again later."));
   if(!safeShop(panel,owner)){await p.discard();return;}
   if(!test){
    const reserve=await api("begin",{});
    token=reserve.token;
    if(reserve.step!==expected||reserve.coins!==REWARDS[expected-1]||!safeShop(panel,owner)){await p.discard();throw Error(t("تغيرت المكافأة. حدّث الصفحة.","Reward changed. Refresh."));}
   }
   preparing=false;
   const result=await p.show({id:ready.id,token:token||""});
   earned=!!result?.earned;shown=!!result?.ok;
   if(test){draw(earned?t("نجح الإعلان التجريبي. لم يتغير الرصيد.","Test ad completed. Balance unchanged."):t("تم إغلاق الإعلان التجريبي.","Test ad closed."));return;}
   if(!earned){await release(token);token=null;s=await api("status");draw(t("لم يتم استكمال الإعلان.","Ad not completed."));return;}
   // Client completion never credits coins. Only the signed server callback does.
   draw(t("بانتظار تأكيد المكافأة من Google…","Waiting for Google verification…"));
   for(let i=0;i<6&&panel.isConnected;i++){
    s=await api("status");
    if(s.stages?.[expected-1]?.claimed){if(safeShop(panel,owner))await refresh();return;}
    await delay(2200);
   }
   if(panel.isConnected)draw(t("رح تضاف المكافأة تلقائياً بعد تأكيد Google. حدّث بعد قليل.","Reward will appear after Google verification. Refresh shortly."));
  }catch(e){if(token&&!earned&&!shown)await release(token);if(panel.isConnected)draw(e.message);}
  finally{observer.disconnect();doc.removeEventListener("visibilitychange",cancelIfAway);busy=false;if(panel.isConnected&&watch)watch.disabled=!test&&(!s.next||s.pending);}
 }
 draw();
}
// Reuse the same rewarded unit and native bridge; its opaque token selects the
// server-authorized progression bonus rather than a daily Aqua stage.
async function progressionCapability(){
 const p=plugin();if(!p)return null;
 try{return await p.status();}catch{return null;}
}
async function claimBonus({key,period,xp,coins,mission=false,adRequired,safe,onStatus}){
 const valid=mission?["day-play","day-win","week-play","week-win","week-mvp"].includes(key):["weekly","monthly"].includes(key);
 if(!valid||busy||!safe())throw Error(t("الإعلان غير متاح حالياً.","Ad unavailable."));
 const p=plugin();if(!p)throw Error(t("استلم مكافأة الإعلان من تطبيق أندرويد.","Claim this ad reward in the Android app."));
 busy=true;let token=null,earned=false,shown=false,preparing=true;
 const report=m=>{if(safe())onStatus?.(m);};
 const cancelIfAway=()=>{if(preparing&&!safe())void p.discard().catch(()=>{});};
 const observer=new MutationObserver(cancelIfAway);
 observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class","data-progress-active","data-city-view"]});
 doc.addEventListener("visibilitychange",cancelIfAway);
 try{
  const cap=await p.status(),test=!!cap.debug;
  if(!test&&!adRequired)throw Error(t("الإعلانات الحقيقية غير مفعّلة بعد.","Live ads are not enabled yet."));
  if(!safe())return {cancelled:true};
  report(t("جارٍ تجهيز إعلان المكافأة…","Preparing rewarded ad…"));
  const ready=await p.prepare({kind:"rewarded",live:!test&&adRequired});
  if(!ready?.ok)throw Error(t("ما في إعلان متاح حالياً. جرّب لاحقاً.","No ad available. Try again later."));
  if(!safe()){await p.discard();return {cancelled:true};}
  if(!test){
   const reserve=await api("begin",mission?{reward:"mission",mission:key,period}:{reward:key,period});
   token=reserve.token;
   if(!token||reserve.key!==key||reserve.day!==period||(mission?reserve.coins!==coins:reserve.xp!==xp)||!safe()){
    await p.discard();throw Error(t("تغيّرت المكافأة. حدّث الصفحة.","Reward changed. Refresh."));
   }
  }
  preparing=false;
  const result=await p.show({id:ready.id,token:token||""});
  earned=!!result?.earned;shown=!!result?.ok;
  if(test)return {test:true,earned};
  if(!earned){await release(token);token=null;return {earned:false};}
  report(t("بانتظار تأكيد الإعلان…","Waiting for ad confirmation…"));
  for(let i=0;i<6&&safe();i++){
   const state=await api((mission?"mission/":"progression/")+key+"/status");
   if((mission?state.stamp:state.day)!==period)return {earned:true,pending:true};
   if(state.claimed)return {earned:true,confirmed:true};
   await delay(2200);
  }
  return {earned:true,pending:true};
 }catch(e){
  if(preparing)try{await p.discard();}catch{}
  if(token&&!earned&&!shown)await release(token);
  if(earned)return {earned:true,pending:true};
  throw e;
 }finally{
  observer.disconnect();doc.removeEventListener("visibilitychange",cancelIfAway);busy=false;
 }
}
const claimProgression=options=>claimBonus(options);
const claimMission=options=>claimBonus({...options,mission:true});
function storage(id){try{return JSON.parse(localStorage.getItem("aq-ad-frequency:"+id)||"{}");}catch{return {};}}
function save(id,data){try{localStorage.setItem("aq-ad-frequency:"+id,JSON.stringify(data));}catch{}}
function completed(room,owner,stillEnded){
 const p=plugin();
 if(!p||!room||!owner?.id||room.phase!=="ended"||room.training||room.official||room.championLounge||!uuid.test(room.gameId||"")||!room.players?.some(x=>x.id===owner.id))return;
 const key=owner.id+":"+room.gameId;if(seen.has(key))return;
 seen.add(key);if(seen.size>128)seen.delete(seen.values().next().value);
 const r=recordCompleted(storage(owner.id),room.gameId,Date.now());save(owner.id,r.data);
 if(!r.due||busy)return;
 const plan={gameId:room.gameId,owner:owner.id,ready:null,cancelled:false};inter=plan;
 void(async()=>{
  let acquired=false;
  try{
   const [s,cap]=await Promise.all([api("status"),p.status()]);
   if(plan.cancelled||inter!==plan||!stillEnded()||s.mode!=="live"&&!cap.debug||busy)return;
   busy=true;acquired=true;plan.preparing=true;
   const prepared=await p.prepare({kind:"interstitial",live:s.mode==="live"});
   if(plan.cancelled||inter!==plan||!stillEnded()){if(prepared?.ok)await p.discard();return;}
   if(prepared?.ok)plan.ready=prepared;
  }catch{}finally{plan.preparing=false;if(acquired)busy=false;}
 })();
}
function afterLeave(room,owner,safe){
 const p=plugin(),plan=inter;
 if(!plan||!p)return;
 inter=null;plan.cancelled=true;
 if(!room||room.phase!=="ended"||room.training||room.official||room.championLounge||plan.owner!==owner?.id||plan.gameId!==room.gameId||!plan.ready||busy||!safe()){
  if(plan.ready||plan.preparing)void p.discard().catch(()=>{});return;
 }
 // Only an already-preloaded ad can show at this transition. Never wait on the next screen.
 busy=true;void p.show({id:plan.ready.id}).then(r=>{
  if(r?.ok){const v=recordCompleted(storage(owner.id),room.gameId,Date.now()).data;v.shown++;v.last=Date.now();save(owner.id,v);}
 }).catch(()=>{}).finally(()=>{busy=false;});
}
function bindPrivacy(){
 if(privacyBound)return;privacyBound=true;
 const b=doc.getElementById("aquaAdPrivacy");if(!b)return;
 if(plugin()){b.hidden=false;b.onclick=()=>privacy(doc.getElementById("aquaAdPrivacyStatus"));}
}
root.AquaAds={mount,completed,afterLeave,bindPrivacy,progressionCapability,claimProgression,claimMission};
if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",bindPrivacy,{once:true});else bindPrivacy();
})(typeof window!=="undefined"?window:globalThis);
