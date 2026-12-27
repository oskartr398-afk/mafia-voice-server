(function(){
"use strict";
const $=id=>document.getElementById(id),page=$("communityPage");
if(!page)return;
let active=false,generation=0,busy=false,data=null,tab="families",lastAnnouncement=0,roomKey="",noticeEpoch=0;
const output=$("communityContent"),status=$("communityStatus");
const roleNames={sniper:"شيخ المافيا",mafia:"مساعد المافيا",silencer:"مافيا التسكيت",doctor:"الطبيب",elder:"عمدة الصالحين",citizen_sniper:"قناص الصالحين",citizen:"مواطن",joker:"الجوكر"};
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function button(text,fn,cls="aq-community-btn"){const b=node("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;}
function card(title,sub){const e=node("article",undefined,"aq-community-card");e.append(node("strong",title));if(sub)e.append(node("small",sub));return e;}
function input(placeholder,max=25){const e=node("input");e.placeholder=placeholder;e.maxLength=max;e.setAttribute("aria-label",placeholder);return e;}
async function req(path,body){const r=await fetch("/api/"+path,body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.error||"تعذّر الاتصال.");return d;}
async function load(){const g=++generation;try{const d=await req("community");if(!active||g!==generation)return;data=d;render();status.textContent="";announcement(d.announcement);familyBadge(d.membership);}catch(e){if(active&&g===generation)status.textContent=e.message;}}
async function mutate(path,body,message){if(busy)return;busy=true;status.textContent="جارٍ الحفظ…";try{await req(path,body);if(active){await load();status.textContent=message||"تم بنجاح.";window.MafiaAudio?.cue("reward");}}catch(e){if(active)status.textContent=e.message;}finally{busy=false;}}
function choose(next){tab=next;document.querySelectorAll("[data-community-tab]").forEach(b=>{b.classList.toggle("active",b.dataset.communityTab===tab);b.setAttribute("aria-pressed",String(b.dataset.communityTab===tab));});render();}
function announcement(a){const box=$("aqAnnouncement");if(!a?.body){box.hidden=true;return;}box.querySelector("p").textContent=a.body;box.hidden=false;if(lastAnnouncement&&lastAnnouncement!==String(a.id))window.MafiaAudio?.cue("notice");lastAnnouncement=String(a.id);}
function familyBadge(family){const badge=$("profileFamily");badge.hidden=!family;badge.textContent=family?family.emblem+" "+family.name:"";}
async function refreshNotice(){if(document.hidden||$("appDashboard").classList.contains("hidden"))return;const epoch=++noticeEpoch;try{const d=await req("community/announcement");if(epoch!==noticeEpoch||$("appDashboard").classList.contains("hidden"))return;announcement(d.announcement);familyBadge(d.family);}catch{}}
function render(){
 output.replaceChildren();if(!data){output.append(node("p","جارٍ تحميل البيانات…"));return;}
 $("communityAdminTab").hidden=!data.admin;
 if(tab==="families"){
  if(data.membership){
   const m=data.membership,c=card(m.emblem+" "+m.name,m.members.length+" / 30 عضو · "+(m.owner?"قائد العائلة":"عضو العائلة"));
   for(const p of m.members){const row=node("div",undefined,"aq-community-row");row.append(node("span",(p.owner?"♛ ":"")+p.name),node("small",p.publicId));c.append(row);
    if(m.owner&&!p.self){const actions=node("div",undefined,"aq-family-actions");actions.append(button("نقل القيادة",()=>{if(confirm("نقل قيادة العائلة إلى "+p.name+"؟"))mutate("community/clans",{action:"transfer",target:p.publicId},"تم نقل القيادة.");}),button("إزالة العضو",()=>{if(confirm("إزالة "+p.name+" من العائلة؟"))mutate("community/clans",{action:"kick",target:p.publicId},"تمت إزالة العضو.");}));c.append(actions);}}
   if(m.owner){const settings=node("details",undefined,"aq-family-settings"),heading=node("summary","إعدادات العائلة"),name=input("اسم العائلة"),emblem=node("select");name.value=m.name;for(const mark of ["♠","♛","◆","♜"]){const o=node("option",mark);o.value=mark;emblem.append(o);}emblem.value=m.emblem;emblem.setAttribute("aria-label","شعار العائلة");settings.append(heading,name,emblem,button("حفظ التعديلات",()=>mutate("community/clans",{action:"edit",name:name.value,emblem:emblem.value},"تم حفظ العائلة.")));c.append(settings);}
   c.append(button("مغادرة العائلة",()=>{if(confirm("هل تريد مغادرة عائلتك؟"))mutate("community/clans",{action:"leave"},"غادرت العائلة.");}));output.append(c);
  }else{
   const c=card("إنشاء عائلة","اختر اسم العائلة وشعارها. الحد الأقصى 30 لاعباً.");
   const name=input("اسم العائلة");const emblem=node("select");
   for(const mark of ["♠","♛","◆","♜"]){const o=node("option",mark);o.value=mark;emblem.append(o);}
   emblem.setAttribute("aria-label","شعار العائلة");c.append(name,emblem,button("إنشاء العائلة",()=>mutate("community/clans",{action:"create",name:name.value,emblem:emblem.value},"تم إنشاء عائلتك.")));output.append(c);
  }
  output.append(node("h3","ترتيب العائلات"));
  if(!data.clans.length)output.append(card("لا توجد عائلات بعد","كن أول من يؤسس عائلته."));
  for(const [i,c] of data.clans.entries()){const e=card((i+1)+". "+c.emblem+" "+c.name,c.members+" / 30 عضو · "+c.points+" نقطة موسم");if(!data.membership&&c.members<30)e.append(button("انضمام",()=>mutate("community/clans",{action:"join",clanId:c.id},"انضممت للعائلة.")));output.append(e);}
 }else if(tab==="season"){
  const date=new Date(data.season.end).toLocaleDateString("ar",{year:"numeric",month:"long",day:"numeric",timeZone:"Asia/Dubai"});
  output.append(card("الموسم الشهري","ينتهي "+date+" · الفوز 3 نقاط، الخسارة نقطة، التدريب والانسحاب صفر."));
  output.append(card("جوائز الموسم","المركز الأول 800 XP · الثاني 500 XP · الثالث 300 XP. تُستلم بعد نهاية الموسم."));
  if(data.seasonReward){const a=data.seasonReward,c=card("مكافأة الموسم السابق · المركز "+a.rank,a.xp+" XP");const b=button(a.claimed?"تم استلامها":"استلام المكافأة",()=>mutate("community/podium",{},"تم استلام جائزة الموسم."));b.disabled=a.claimed;c.append(b);output.append(c);}
  if(!data.leaders.length)output.append(card("لم تبدأ المنافسة بعد","العب مباراة حقيقية لتدخل الترتيب."));
  for(const p of data.leaders){const c=card("#"+p.rank+"  "+p.name+(p.self?" · أنت":""),p.wins+" انتصار · "+p.points+" نقطة");output.append(c);}
 }else if(tab==="achievement"){
  for(const a of data.achievements){const c=card("✦ "+a.name,a.progress+" / "+a.required+" · "+a.xp+" XP");
   const bar=node("progress");bar.max=a.required;bar.value=Math.min(a.progress,a.required);bar.setAttribute("aria-label",a.name);c.append(bar);
   const b=button(a.claimed?"✓ تم استلامها":a.ready?"فتح صندوق الإنجاز":"🔒 مقفل",()=>mutate("community/achievement",{key:a.key},"تم استلام المكافأة."));b.disabled=!a.ready;c.append(b);output.append(c);}
 }else if(tab==="report"){
  const c=card("إبلاغ عن لاعب","تصل البلاغات للإدارة للمراجعة، بدون حظر تلقائي.");
  const target=input("معرّف اللاعب AQ-…",20),reason=node("select"),body=node("textarea");body.placeholder="تفاصيل البلاغ";body.maxLength=500;body.setAttribute("aria-label","تفاصيل البلاغ");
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
setInterval(refreshNotice,60000);
function summary(room){
 const btn=$("matchSummaryBtn"),spectator=$("spectatorNotice"),dialog=$("matchSummaryDialog");
 spectator.hidden=!room?.spectator;btn.hidden=room?.phase!=="ended"||!room?.matchSummary;
 const key=room?.phase==="ended"&&room.matchSummary?room.id+"|"+room.round+"|"+JSON.stringify(room.matchSummary.players.map(p=>[p.id,p.role,p.score])):"";
 if(!key){roomKey="";if(dialog.open)dialog.close();return;}if(key===roomKey)return;roomKey=key;
 const s=room.matchSummary,content=$("matchSummaryContent");content.replaceChildren();
 content.append(card(s.winner==="town"?"انتصار أهل المدينة":"انتصار المافيا",s.rounds+" جولات · "+(s.ranked?"مباراة تنافسية":"بدون نقاط")));
 if(s.mvp)content.append(card("♛ أفضل لاعب · MVP",s.mvp.name+" · "+(roleNames[s.mvp.role]||s.mvp.role)+" · "+s.mvp.score+" نقطة أداء"));
 for(const p of s.players){content.append(card("المقعد "+p.seat+" · "+p.name,(roleNames[p.role]||p.role)+" · "+p.score+" أداء · "+(p.left?"غادر":p.alive?"نجا":"مقصى")+" · تصويت صحيح "+p.correctVotes+" · إقصاء "+p.eliminations+" · إنقاذ "+p.saves));}
 content.append(node("h3","سجل المباراة"));
 for(const e of s.events){const labels={vote:"تصويت",save:"إنقاذ الطبيب",night:"إقصاء ليلي",shot:"طلقة ناجحة",mistake:"طلقة خاطئة"};const c=card("الجولة "+e.round+" · "+(labels[e.type]||e.type),e.seat?"المقعد "+e.seat:"لم يُقصَ لاعب");if(e.type==="vote")for(const vote of e.votes)c.append(node("small","المقعد "+vote.seat+" ← "+(vote.target||"امتناع")));content.append(c);}
}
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
window.AquaCommunity={openReport,visit(on){active=on;generation++;if(on){data=null;choose("families");load();}else refreshNotice();},reset(){active=false;generation++;data=null;roomKey="";noticeEpoch++;familyBadge(null);announcement(null);if(reportDialog.open)reportDialog.close();},summary};
})();
