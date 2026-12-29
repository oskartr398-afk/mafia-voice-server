(function(){
"use strict";
const $=id=>document.getElementById(id),page=$("communityPage");
if(!page)return;
let active=false,generation=0,busy=false,data=null,tab="families",lastAnnouncement=0,roomKey="",noticeEpoch=0,noticeRequest=null,lastNoticeFetch=0,chatView=null;
const output=$("communityContent"),status=$("communityStatus");
const roleNames={sniper:"شيخ المافيا",mafia:"مساعد المافيا",silencer:"مافيا التسكيت",doctor:"الطبيب",elder:"عمدة الصالحين",citizen_sniper:"قناص الصالحين",citizen:"مواطن",joker:"الجوكر"};
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const familyMarks={"♠":["wolf","الذئب"],"♛":["lion","الأسد"],"◆":["raven","الغراب"],"♜":["eagle","الصقر"]};
function familyIcon(mark,cls="aq-family-mark"){const e=node("span",undefined,cls);e.dataset.aqIcon=(familyMarks[mark]||familyMarks["♠"])[0];e.setAttribute("aria-hidden","true");return e;}
function familyOptions(select){for(const [mark,[,label]] of Object.entries(familyMarks)){const o=node("option",label);o.value=mark;select.append(o);}}
function familyCard(f,sub,membership=false){
 const e=node("article",undefined,"aq-community-card"+(membership?" aq-family-membership-card":""));
 if(membership){const title=node("div",undefined,"aq-family-title"),copy=node("div",undefined,"aq-family-heading-copy");copy.append(node("strong",f.name));if(sub)copy.append(node("small",sub));title.append(familyIcon(f.emblem),copy);e.append(title);}
 else{const title=node("strong",undefined,"aq-family-title");title.append(familyIcon(f.emblem),node("span",f.name));e.append(title);if(sub)e.append(node("small",sub));}
 return e;
}
function button(text,fn,cls="aq-community-btn"){const b=node("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;}
function card(title,sub){const e=node("article",undefined,"aq-community-card");e.append(node("strong",title));if(sub)e.append(node("small",sub));return e;}
function input(placeholder,max=25){const e=node("input");e.placeholder=placeholder;e.maxLength=max;e.setAttribute("aria-label",placeholder);return e;}
async function req(path,body){const r=await fetch("/api/"+path,body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await r.json().catch(()=>null);if(!r.ok)throw Object.assign(Error(d?.error||"تعذّر الاتصال."),{status:r.status});return d;}
async function load(){const g=++generation;try{const d=await req("community");if(!active||g!==generation)return;data=d;render();status.textContent="";familyBadge(d.membership);}catch(e){if(active&&g===generation)status.textContent=e.message;}}
async function mutate(path,body,message){if(busy)return;busy=true;status.textContent="جارٍ الحفظ…";try{await req(path,body);if(path==="community/admin"&&body.action==="announce")refreshNotice(true);if(active){await load();status.textContent=message||"تم بنجاح.";window.MafiaAudio?.cue("reward");}}catch(e){if(active)status.textContent=e.message;}finally{busy=false;}}
const communityTitles={families:"العائلات",familyRank:"ترتيب العائلات",familyChat:"دردشة العائلة",season:"ترتيب اللاعبين",achievement:"الإنجازات",report:"إبلاغ عن لاعب",admin:"الإدارة"};
function choose(next){
 tab=Object.prototype.hasOwnProperty.call(communityTitles,next)?next:"families";
 page.dataset.communityActive=tab;
 page.classList.toggle("aq-noir-community",["families","familyRank","season"].includes(tab));
 $("communityProfileBack").hidden=!["achievement","report"].includes(tab);
 $("communityHeading").textContent=communityTitles[tab];
 const selected=tab==="familyChat"?"families":tab;
 document.querySelectorAll("[data-community-tab]").forEach(b=>{const on=b.dataset.communityTab===selected;b.classList.toggle("active",on);b.setAttribute("aria-pressed",String(on));});
 status.textContent="";render();
}
function familyRow(family,rank){
 const row=node("article",undefined,"aq-family-list-row"+(rank?" aq-family-rank-row":""));
 if(rank){row.dataset.rank=String(rank);row.append(node("strong","#"+rank,"aq-family-rank-no"));}
 const emblem=familyIcon(family.emblem);
 const copy=node("div",undefined,"aq-family-list-copy");
 copy.append(node("b",family.name),node("small",family.members+" / 30 عضو"+(rank?" · "+family.points+" نقطة موسم":"")));
 row.append(emblem,copy);
 if(!rank&&!data.membership&&family.members<30)row.append(button("انضمام",()=>mutate("community/clans",{action:"join",clanId:family.id},"انضممت للعائلة.")));
 return row;
}
function noticeVisible(){
 const box=$("aqAnnouncement"),home=$("hubHomePage"),dashboard=$("appDashboard"),intro=$("cinemaIntro");
 if(document.hidden||box.hidden||home.classList.contains("hidden")||dashboard.classList.contains("hidden")||(intro&&!intro.hidden))return false;
 if(document.querySelector("dialog[open]"))return false;
 const r=box.getBoundingClientRect(),width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
 if(!r.width||!r.height)return false;
 const area=Math.max(0,Math.min(r.right,width)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,height)-Math.max(r.top,0));
 if(area<r.width*r.height*.8)return false;
 const hit=document.elementFromPoint(Math.min(width-1,Math.max(0,r.left+r.width/2)),Math.min(height-1,Math.max(0,r.top+r.height/2)));
 return !!hit&&box.contains(hit);
}
const noticeTracker=window.createAquaAnnouncement?.({
 show(a){const box=$("aqAnnouncement");box.querySelector("p").textContent=a.body;box.hidden=false;if(lastAnnouncement&&lastAnnouncement!==String(a.id))window.MafiaAudio?.cue("notice");lastAnnouncement=String(a.id);},
 hide(){$("aqAnnouncement").hidden=true;},
 isVisible:noticeVisible,
 progress(f){$("aqAnnouncement").style.setProperty("--aq-notice-progress",String(f));},
 async acknowledge(id){noticeEpoch++;noticeRequest=null;return req("community/announcement/read",{id});}
});
function familyBadge(family){const badge=$("profileFamily");badge.hidden=!family;badge.replaceChildren();if(family)badge.append(familyIcon(family.emblem,"aq-family-badge-icon"),node("span",family.name));}
async function refreshNotice(force=false){
 if(document.hidden||$("appDashboard").classList.contains("hidden"))return;
 if(noticeRequest&&!force)return;
 const now=Date.now();if(!force&&now-lastNoticeFetch<3000)return;lastNoticeFetch=now;
 const epoch=++noticeEpoch;noticeRequest=epoch;
 try{const d=await req("community/announcement");if(epoch!==noticeEpoch||$("appDashboard").classList.contains("hidden"))return;noticeTracker?.present(d.announcement);familyBadge(d.family);}catch{}finally{if(noticeRequest===epoch)noticeRequest=null;}
}
function chatCurrent(v){return active&&tab==="familyChat"&&chatView===v&&data?.membership?.id===v.clanId;}
function chatError(v,e){
 if(!chatCurrent(v))return;
 v.status.textContent=e.message;
 if(e.status===401||e.status===403){v.revoked=true;v.list.replaceChildren();v.field.value="";v.field.disabled=true;v.send.disabled=true;}
}
async function refreshChat(v){
 if(!v||!chatCurrent(v)||v.revoked||v.reading||document.hidden)return;
 v.reading=true;
 try{
  const d=await req("community/clan-chat?clanId="+encodeURIComponent(v.clanId));
  if(!chatCurrent(v)||d.clanId!==v.clanId)return;
  const signature=JSON.stringify(d.messages);
  if(signature!==v.signature){
   const follow=v.signature===null||v.list.scrollHeight-v.list.scrollTop-v.list.clientHeight<50;
   const oldTop=v.list.scrollTop,oldLast=v.lastId;
   const items=d.messages.map(m=>{
    const row=node("div",undefined,"aq-family-message"+(m.self?" own":""));
    const time=new Date(m.createdAt).toLocaleTimeString(document.documentElement.lang||"ar",{hour:"2-digit",minute:"2-digit"});
    row.append(node("small",m.name+" · "+time),node("p",m.body));return row;
   });
   v.list.replaceChildren(...(items.length?items:[node("p","لا توجد رسائل بعد. ابدأ المحادثة.","aq-family-empty")]));
   v.list.scrollTop=follow?v.list.scrollHeight:oldTop;
   const last=d.messages.at(-1);v.lastId=last?.id||null;
   if(oldLast&&last&&!last.self&&oldLast!==last.id)window.MafiaAudio?.cue("notice");
   v.signature=signature;
  }
  if(!v.sending)v.status.textContent="";
 }catch(e){chatError(v,e);}finally{v.reading=false;}
}
function renderChat(){
 if(!data.membership){const c=card("دردشة العائلة","انضم إلى عائلة أو أنشئ واحدة أولاً.");c.append(button("عرض العائلات",()=>choose("families")));output.append(c);return;}
 const c=familyCard(data.membership,"دردشة خاصة للأعضاء · الرسائل منذ انضمامك");
 c.append(button("عرض العائلات",()=>choose("families"),"aq-community-refresh"));
 const list=node("div",undefined,"aq-family-chat");list.id="aqFamilyChatMessages";list.setAttribute("role","log");list.setAttribute("aria-live","polite");list.append(node("p","جارٍ تحميل الرسائل…"));
 const form=node("form",undefined,"aq-family-compose"),field=input("اكتب رسالة",300),send=button("إرسال",()=>{}),info=node("small","");send.type="submit";info.setAttribute("role","status");form.append(field,send);c.append(list,form,info);output.append(c);
 const v=chatView={clanId:data.membership.id,list,field,send,status:info,signature:null,lastId:null,reading:false,sending:false,revoked:false};
 form.onsubmit=async e=>{
  e.preventDefault();if(!chatCurrent(v)||v.sending||v.revoked||!field.value.trim())return;
  const body=field.value;v.sending=true;send.disabled=true;info.textContent="جارٍ الإرسال…";
  try{
   await req("community/clan-chat",{clanId:v.clanId,body});
   if(!chatCurrent(v))return;
   if(field.value===body)field.value="";
   info.textContent="";window.MafiaAudio?.cue("notice");await refreshChat(v);
  }catch(e){chatError(v,e);}finally{v.sending=false;if(chatCurrent(v)&&!v.revoked)send.disabled=false;}
 };
 refreshChat(v);
}
// These are presentation helpers only: ranks, points, tier thresholds and rewards are server authoritative.
function seasonAvatar(player){
 const portrait=node("span",undefined,"aq-season-avatar");
 portrait.append(node("span",(player?.name||"—").slice(0,1).toUpperCase(),"aq-season-avatar-fallback"));
 if(player?.publicId){
  const img=node("img");img.alt="";img.loading="lazy";img.decoding="async";
  img.src="/api/players/"+encodeURIComponent(player.publicId)+"/avatar";
  img.addEventListener("error",()=>{img.hidden=true;});portrait.append(img);
 }
 return portrait;
}
function seasonRender(){
 const navigation=node("div",undefined,"aq-ranking-switch aq-season-switch");
 const current=node("span","ترتيب الموسم");current.setAttribute("aria-current","page");
 const overall=node("button","الترتيب العام");overall.type="button";overall.dataset.hubPage="progressionPage";overall.dataset.progressTarget="rank";
 navigation.append(current,overall);output.append(navigation);
 const date=window.AquaTime?.display(data.season.end,document.documentElement.lang||"ar")||new Date(data.season.end).toLocaleString("ar");
 const hero=node("header",undefined,"aq-season-hero");
 const heroCopy=node("div",undefined,"aq-season-hero-copy");heroCopy.append(node("h2","الموسم الشهري"),node("p","ينتهي "+date));
 const trophy=node("span",undefined,"aq-season-art aq-season-trophy");trophy.setAttribute("aria-hidden","true");
 hero.append(heroCopy,trophy);output.append(hero);
 const tier=data.myTier,points=tier?.points??0;
 const mine=node("article",undefined,"aq-season-personal");
 mine.dataset.tier=tier?.id||"bronze";
 const crest=node("span",undefined,"aq-season-art aq-season-crest");crest.setAttribute("aria-hidden","true");
 const info=node("div",undefined,"aq-season-personal-copy");
 info.append(node("strong",tier?.name||"ترتيبك في الموسم","aq-season-tier-name"),node("span",data.myRank?"المركز #"+data.myRank:"لم تدخل الترتيب بعد.","aq-season-position"));
 const meterLabel=node("div",undefined,"aq-season-meter-label");
 meterLabel.append(node("b",points+" نقطة"),node("small",tier?.next?(points+" / "+tier.next.min):tier?"الرتبة الأعلى":"0 / 15"));info.append(meterLabel);
 const bar=node("progress");bar.max=100;bar.value=tier?.percent??0;bar.setAttribute("aria-label","تقدم رتبة الموسم");info.append(bar);
 info.append(node("small",tier?.next?"متبقي "+tier.remaining+" نقطة إلى "+tier.next.name:tier?"وصلت إلى أعلى رتبة في الموسم.":"العب مباراة حقيقية لتدخل الترتيب.","aq-season-next"));
 mine.append(info,crest);output.append(mine);
 const leaders=Array.isArray(data.leaders)?data.leaders:[];
 const podium=node("section",undefined,"aq-season-podium");podium.setAttribute("aria-label","أفضل ثلاثة لاعبين في الموسم");
 for(const rank of [2,1,3]){
  const p=leaders.find(x=>x.rank===rank);
  const tile=node("article",undefined,"aq-season-podium-tile");tile.dataset.rank=String(rank);if(p?.publicId){tile.dataset.profileId=p.publicId;tile.tabIndex=0;tile.setAttribute("role","button");tile.setAttribute("aria-label","عرض الملف الشخصي: "+p.name);}
  const medallion=node("div",undefined,"aq-season-medallion");
  if(rank===1){const crown=node("span","♛","aq-season-crown");crown.setAttribute("aria-hidden","true");medallion.append(crown);}
  medallion.append(seasonAvatar(p));tile.append(medallion);
  const plate=node("div",undefined,"aq-season-podium-plate");
  plate.append(node("b",p?.name||"—"),node("small",p?p.points+" نقطة":"شاغر"));
  tile.append(plate,node("div",String(rank),"aq-season-podium-base"));podium.append(tile);
 }
 output.append(podium);
 const prizes=node("section",undefined,"aq-season-prizes");prizes.setAttribute("aria-label","جوائز الموسم");
 for(const [i,xp] of [800,500,300].entries()){
  const item=node("div",undefined,"aq-season-prize");item.dataset.rank=String(i+1);
  const icon=node("span",undefined,"aq-season-art aq-season-trophy");icon.setAttribute("aria-hidden","true");
  const copy=node("div",undefined,"aq-season-prize-copy");copy.append(node("small",["المركز الأول","المركز الثاني","المركز الثالث"][i]),node("b",xp+" XP"));item.append(icon,copy);prizes.append(item);
 }
 output.append(prizes);
 if(data.seasonReward){const a=data.seasonReward,c=card("مكافأة الموسم السابق · المركز "+a.rank,a.xp+" XP");const b=button(a.claimed?"تم استلامها":"استلام المكافأة",()=>mutate("community/podium",{},"تم استلام جائزة الموسم."));b.disabled=a.claimed;c.append(b);output.append(c);}
 const rankings=node("section",undefined,"aq-season-rankings");rankings.setAttribute("aria-label","ترتيب الموسم");
 const heading=node("div",undefined,"aq-season-table-head");heading.append(node("span","#"),node("span","اللاعب"),node("span","النقاط"));rankings.append(heading);
 if(!leaders.length)rankings.append(node("p","لم تبدأ المنافسة بعد. العب مباراة حقيقية لتدخل الترتيب.","aq-season-empty"));
 for(const p of leaders){
  const row=node("article",undefined,"aq-season-row"+(p.self?" aq-season-row-self":""));row.dataset.rank=String(p.rank);if(p.publicId){row.dataset.profileId=p.publicId;row.tabIndex=0;row.setAttribute("role","button");row.setAttribute("aria-label","عرض الملف الشخصي: "+p.name);}
  const no=node("strong",String(p.rank),"aq-season-rank-number");
  const person=node("div",undefined,"aq-season-player");person.append(seasonAvatar(p));
  const name=node("div",undefined,"aq-season-player-copy");name.append(node("b",p.name),node("small",p.wins+" انتصار"+(p.self?" · أنت":"")));person.append(name);
  const points=node("strong",p.points+" نقطة","aq-season-row-points");row.append(no,person,points);rankings.append(row);
 }
 output.append(rankings);
 const rules=node("details",undefined,"aq-season-rules");
 rules.append(node("summary","قواعد الموسم والجوائز"),node("p","الفوز 3 نقاط، الخسارة نقطة، التدريب والانسحاب صفر. تُستلم الجوائز بعد نهاية الموسم."),button("↻ تحديث الترتيب",load,"aq-community-refresh"));output.append(rules);
}
function render(){
 chatView=null;
 output.replaceChildren();if(!data){output.append(node("p","جارٍ تحميل البيانات…"));return;}
 $("communityAdminTab").hidden=!data.admin;
 if(tab==="families"){
  if(data.membership){
   const m=data.membership,c=familyCard(m,m.members.length+" / 30 عضو · "+(m.owner?"قائد العائلة":"عضو العائلة"),true);
   const chat=button("فتح دردشة العائلة",()=>choose("familyChat"),"aq-community-btn aq-family-chat-link"),chatIcon=node("span");chatIcon.dataset.aqIcon="chat";chatIcon.setAttribute("aria-hidden","true");chat.prepend(chatIcon);c.append(chat);
   for(const p of m.members){const row=node("div",undefined,"aq-community-row"),person=node("span",undefined,"aq-family-member-name"),name=node("b",p.name),id=node("small",p.publicId);name.dir="auto";id.dir="ltr";if(p.owner){const crown=node("i","♛","aq-family-owner-crown");crown.setAttribute("aria-label","قائد العائلة");person.append(crown);}person.append(name);row.append(person,id);c.append(row);
    if(m.owner&&!p.self){const actions=node("div",undefined,"aq-family-actions");actions.append(button("نقل القيادة",()=>{if(confirm("نقل قيادة العائلة إلى "+p.name+"؟"))mutate("community/clans",{action:"transfer",target:p.publicId},"تم نقل القيادة.");}),button("إزالة العضو",()=>{if(confirm("إزالة "+p.name+" من العائلة؟"))mutate("community/clans",{action:"kick",target:p.publicId},"تمت إزالة العضو.");}));c.append(actions);}}
   if(m.owner){const settings=node("details",undefined,"aq-family-settings"),heading=node("summary","إعدادات العائلة"),name=input("اسم العائلة"),emblem=node("select");name.value=m.name;familyOptions(emblem);emblem.value=m.emblem;emblem.setAttribute("aria-label","شعار العائلة");settings.append(heading,name,emblem,button("حفظ التعديلات",()=>mutate("community/clans",{action:"edit",name:name.value,emblem:emblem.value},"تم حفظ العائلة.")));c.append(settings);}
   c.append(button("مغادرة العائلة",()=>{if(confirm("هل تريد مغادرة عائلتك؟"))mutate("community/clans",{action:"leave"},"غادرت العائلة.");},"aq-community-btn aq-family-leave"));output.append(c);
  }else{
   const c=node("div",undefined,"aq-community-card");c.append(node("small","اختر اسم العائلة وشعارها. الحد الأقصى 30 لاعباً."));
   const name=input("اسم العائلة");const emblem=node("select");
   familyOptions(emblem);
   emblem.setAttribute("aria-label","شعار العائلة");c.append(name,emblem,button("إنشاء العائلة",()=>mutate("community/clans",{action:"create",name:name.value,emblem:emblem.value},"تم إنشاء عائلتك.")));const create=node("details",undefined,"aq-community-card aq-family-creation");create.open=!data.clans.length;create.append(node("summary","تأسيس عائلة"),c);output.append(create);
  }
  output.append(node("h3","دليل العائلات"));
  const filters=node("div",undefined,"aq-list-filters"),search=input("ابحث عن عائلة",40),sort=node("select");sort.setAttribute("aria-label","ترتيب العائلات");for(const [v,label] of [["name","حسب الاسم"],["members","حسب عدد الأعضاء"],["points","حسب نقاط الموسم"]]){const opt=node("option",label);opt.value=v;sort.append(opt);}sort.value="name";filters.append(search,sort);output.append(filters);
  const directory=node("div",undefined,"aq-family-list");output.append(directory);
  const draw=()=>{directory.replaceChildren();const families=window.AquaSearch?window.AquaSearch.families(data.clans,search.value||"",sort.value):[...data.clans].sort((a,b)=>a.name.localeCompare(b.name));if(!families.length)directory.append(card("لا توجد عائلات مطابقة"));for(const family of families)directory.append(familyRow(family));};
  search.addEventListener("input",draw);sort.addEventListener("change",draw);draw();
 }else if(tab==="familyRank"){
  output.append(node("p","مراكز العائلات حسب نقاط الموسم","aq-progress-note"));
  const ranking=node("div",undefined,"aq-family-list");output.append(ranking);
  if(!data.clans.length)ranking.append(card("لا توجد عائلات بعد","كن أول من يؤسس عائلته."));
  for(const [i,family] of data.clans.entries())ranking.append(familyRow(family,i+1));
 }else if(tab==="familyChat"){
  renderChat();
 }else if(tab==="season"){
  seasonRender();
 }else if(tab==="achievement"){
  for(const a of data.achievements){const c=card("✦ "+a.name,a.progress+" / "+a.required+" · "+a.xp+" XP");
   const bar=node("progress");bar.max=a.required;bar.value=Math.min(a.progress,a.required);bar.setAttribute("aria-label",a.name);c.append(bar);
   const b=button(a.claimed?"✓ تم استلامها":a.ready?"فتح صندوق الإنجاز":"🔒 مقفل",()=>mutate("community/achievement",{key:a.key},"تم استلام المكافأة."));b.disabled=!a.ready;c.append(b);output.append(c);}
 }else if(tab==="report"){
  const c=card("إبلاغ عن لاعب","تصل البلاغات للإدارة للمراجعة، بدون حظر تلقائي.");
  const target=input("معرّف اللاعب AQ-…",20),reason=node("select"),body=node("textarea");reason.setAttribute("aria-label","سبب البلاغ");body.placeholder="تفاصيل البلاغ";body.maxLength=500;body.setAttribute("aria-label","تفاصيل البلاغ");
  for(const [v,t] of [["cheating","غش"],["abuse","إساءة"],["other","أخرى"]]){const o=node("option",t);o.value=v;reason.append(o);}
  c.append(target,reason,body,button("إرسال البلاغ",()=>mutate("community/report",{target:target.value,reason:reason.value,body:body.value},"تم إرسال البلاغ للإدارة.")));output.append(c);
 }else if(tab==="admin"&&data.admin){
  const a=card("إعلان رسمي","يظهر لجميع اللاعبين في الواجهة الرئيسية.");const body=node("textarea");body.maxLength=300;body.placeholder="نص الإعلان";a.append(body,button("نشر الإعلان",()=>mutate("community/admin",{action:"announce",body:body.value},"تم نشر الإعلان.")));output.append(a);
  const list=node("div");output.append(list);const g=generation;
  req("community/admin").then(d=>{if(!active||g!==generation||tab!=="admin")return;list.append(node("h3","البلاغات المفتوحة"));if(!d.reports.length)list.append(card("لا توجد بلاغات مفتوحة"));for(const r of d.reports){const c=card(r.target+" · "+r.target_id,r.reporter+" · "+r.reason);c.append(node("p",r.body),button("تمت المراجعة",()=>mutate("community/admin",{action:"close",id:r.id},"تم إغلاق البلاغ.")));list.append(c);}}).catch(e=>{if(active&&g===generation)status.textContent=e.message;});
 }
}
document.querySelectorAll("[data-community-tab]").forEach(b=>b.addEventListener("click",()=>choose(b.dataset.communityTab)));
$("communityRefresh").addEventListener("click",load);
setInterval(()=>refreshNotice(),20000);
setInterval(()=>noticeTracker?.tick(),250);
setInterval(()=>refreshChat(chatView),5000);
document.addEventListener("visibilitychange",()=>{noticeTracker?.pause();if(!document.hidden){refreshChat(chatView);refreshNotice(true);}});
function summary(room){
 const btn=$("matchSummaryBtn"),spectator=$("spectatorNotice"),dialog=$("matchSummaryDialog");
 spectator.hidden=!room?.spectator;btn.hidden=room?.phase!=="ended"||!room?.matchSummary;
 const key=room?.phase==="ended"&&room.matchSummary?room.id+"|"+room.round+"|"+JSON.stringify(room.matchSummary.players.map(p=>[p.id,p.role,p.score])):"";
 if(!key){roomKey="";if(dialog.open)dialog.close();return;}if(key===roomKey)return;roomKey=key;
 fillSummary(room.matchSummary,$("matchSummaryContent"));
}
function fillSummary(s,content){
 content.replaceChildren();
 content.append(card(s.winner==="draw"?"تعادل الفريقين":s.winner==="town"?"انتصار أهل المدينة":"انتصار المافيا",s.rounds+" جولات · "+(s.ranked?"مباراة تنافسية":"بدون نقاط")));
 if(s.mvp)content.append(card("♛ أفضل لاعب · MVP",s.mvp.name+" · "+(roleNames[s.mvp.role]||s.mvp.role)+" · "+s.mvp.score+" نقطة أداء"+(s.ranked?" · +15 عملة أكوا":"")));
 for(const p of s.players){content.append(card("المقعد "+p.seat+" · "+p.name,(roleNames[p.role]||p.role)+" · "+p.score+" أداء · "+(p.left?"غادر":p.alive?"نجا":"مقصى")+" · تصويت صحيح "+p.correctVotes+" · إقصاء "+p.eliminations+" · إنقاذ "+p.saves));}
 content.append(node("h3","سجل المباراة"));
 const detailed=new Set(s.events.filter(e=>e.type==="recap").map(e=>e.round));
 for(const e of s.events){if(e.type==="recap"){content.append(card("الجولة "+e.round+" · إعلان الحكم",e.text));continue;}if(detailed.has(e.round)&&e.type!=="vote")continue;const labels={vote:"تصويت",save:"إنقاذ الطبيب",night:"إقصاء ليلي",shot:"طلقة ناجحة",mistake:"طلقة خاطئة"};const c=card("الجولة "+e.round+" · "+(labels[e.type]||e.type),e.seat?"المقعد "+e.seat+(e.targetSeat?" · المقعد "+e.targetSeat:""):"لم يُقصَ لاعب");if(e.type==="vote")for(const vote of e.votes)c.append(node("small","المقعد "+vote.seat+" ← "+(vote.target||"امتناع")));content.append(c);}
}
let archiveGeneration=0;
const archiveDialog=$("archiveMatchDialog"),archiveContent=$("archiveMatchContent");
async function openArchive(game){
 if(!game)return;
 const g=++archiveGeneration;archiveContent.replaceChildren(card("جاري تحميل سجل المباراة…"));if(!archiveDialog.open)archiveDialog.showModal();
 try{const record=await req("progression/history/"+encodeURIComponent(game));if(g===archiveGeneration&&archiveDialog.open)fillSummary(record,archiveContent);}
 catch(e){if(g===archiveGeneration&&archiveDialog.open)archiveContent.replaceChildren(card("السجل غير متاح",e.message));}
}
$("archiveMatchClose").onclick=()=>archiveDialog.close();
archiveDialog.addEventListener("close",()=>{archiveGeneration++;archiveContent.replaceChildren();});
$("matchSummaryBtn").addEventListener("click",()=>{$("matchSummaryDialog").showModal()});
$("matchSummaryClose").addEventListener("click",()=>$("matchSummaryDialog").close());
const reportDialog=$("directReportDialog");
let reportTarget="",reportBusy=false;
function openReport(target,name){
 if(reportBusy)return;reportTarget=target;
 $("directReportName").textContent=name+" · "+target;
 $("directReportBody").value="";$("directReportStatus").textContent="";
 reportDialog.showModal();
}
$("directReportClose").onclick=()=>reportDialog.close();
$("directReportSend").onclick=async()=>{
 if(reportBusy)return;reportBusy=true;$("directReportSend").disabled=true;
 try{await req("community/report",{target:reportTarget,reason:$("directReportReason").value,body:$("directReportBody").value});$("directReportStatus").textContent="تم إرسال البلاغ للإدارة.";window.MafiaAudio?.cue("notice");}catch(e){$("directReportStatus").textContent=e.message;}finally{reportBusy=false;$("directReportSend").disabled=false;}
};
window.AquaCommunity={openReport,openArchive,visit(on,destination){active=on;generation++;chatView=null;if(on){data=null;$("communityAdminTab").hidden=true;choose(destination||"families");load();}refreshNotice();},reset(){active=false;generation++;chatView=null;data=null;roomKey="";noticeEpoch++;noticeRequest=null;lastNoticeFetch=0;lastAnnouncement=0;$("communityAdminTab").hidden=true;output.replaceChildren();familyBadge(null);noticeTracker?.reset();$("aqAnnouncement").hidden=true;if(reportDialog.open)reportDialog.close();if(archiveDialog.open)archiveDialog.close();},summary};
})();
