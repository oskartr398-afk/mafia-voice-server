"use strict";
window.createAquaModes=function({getProfile,getRoom,send,ensureConnection,navigate,toast,roleInfo}){
 const $=id=>document.getElementById(id);
 const node=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==null&&text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
 const button=(text,fn,cls)=>{const b=node("button",text,cls||"aq-mode-button");b.type="button";b.onclick=fn;return b;};
 const defs={classic:{name:"الكلاسيكي",min:1,icon:"♟",detail:"60ث حديث · 35ث تصويت"},quick:{name:"المباراة السريعة",min:1,icon:"ϟ",detail:"25ث حديث · 15ث تصويت"},pro:{name:"وضع المحترفين",min:15,icon:"◆",detail:"غرفة كاملة · تصنيف تنافسي"},chaos:{name:"ليلة الفوضى",min:45,icon:"✦",detail:"جوكر · أحداث ليلية عشوائية"},official:{name:"البطولة الرسمية",icon:"♛",detail:"فريقان · جولتان · جوائز حصرية"},champions:{name:"مجلس الأبطال"}};
 const level=()=>window.MafiaProgressionRules.levelOf(getProfile()?.xp||0);
 const owner=()=>getProfile()?.id==="AQ-0B4A5585"&&getProfile()?.registered;
 const unlocked=m=>level()>=defs[m].min;
 let selected="classic",privateMode="classic",active="",generation=0,sceneTimer=0,sceneKey="",entryKeys=new Set();
 const selector=node("div",null,"aq-mode-grid");selector.setAttribute("aria-label","اختيار نوع المباراة");
 const modeButtons=new Map();
 for(const m of ["classic","quick","pro","chaos","official"]){
  const d=defs[m],b=button("",()=>{if(m==="official")return navigate("officialPage");if(!unlocked(m))return toast("يفتح "+d.name+" عند المستوى "+d.min+".");selected=m;updateModes();},"aq-mode-tile aq-mode-"+m);
  b.dataset.matchMode=m;
  const artwork=node("img",null,"aq-mode-card-art");artwork.src="/arena-art/mode-"+m+".webp";artwork.alt="";artwork.decoding="async";artwork.setAttribute("aria-hidden","true");artwork.onerror=()=>{artwork.hidden=true;};
  const icon=node("span",d.icon,"aq-mode-icon");icon.setAttribute("aria-hidden","true");const label=node("div",null,"aq-mode-label"),heading=node("span",null,"aq-mode-label-title");heading.append(icon,node("b",d.name));label.append(heading,node("small",d.detail));const lock=node("em","");b.append(artwork,label,lock);selector.append(b);modeButtons.set(m,{b,lock});
 }
 $("quickMatchBtn").before(selector);
 const rankBtn=button("ترتيب المحترفين",()=>openRank());rankBtn.hidden=true;selector.after(rankBtn);
 const createLabel=node("label","نوع الغرفة","aq-mode-setup"),createSelect=node("select");for(const m of ["classic","quick","chaos"]){const o=node("option",defs[m].name);o.value=m;createSelect.append(o);}
 createLabel.append(createSelect);$("setupCreatePanel").prepend(createLabel);createSelect.onchange=()=>{privateMode=createSelect.value;};
 const adminBtn=button("إدارة البطولات الرسمية",()=>navigate("tournamentAdminPage"));adminBtn.hidden=true;
 const profilePrize=node("div",null,"aq-profile-tournament-prize");profilePrize.hidden=true;
 const adminTools=$("profilePage").querySelector(".aq-profile-admin-tools");
 adminTools.append(adminBtn);
 $("eliteProfile").after(profilePrize);
 function updateModes(){
  if(!unlocked(selected))selected="classic";if(!unlocked(privateMode))privateMode="classic";
  for(const [m,{b,lock}] of modeButtons){
   const locked=m!=="official"&&!unlocked(m);b.dataset.selected=String(m===selected);b.dataset.locked=String(locked);b.setAttribute("aria-pressed",String(m===selected));lock.textContent=m==="official"?"‹":locked?"مستوى "+defs[m].min:m===selected?"✓":"";
  }
  for(const o of createSelect.options){o.disabled=!unlocked(o.value);o.textContent=defs[o.value].name+(o.disabled?" · مستوى "+defs[o.value].min:"");}createSelect.value=privateMode;
  rankBtn.hidden=selected!=="pro";
 }
 const page=(id,title,back)=>{
  const p=node("section",null,"hub-page hidden aq-official-page");p.id=id;
  const head=node("header",null,"aq-official-heading");head.append(button("رجوع",()=>navigate(back)),node("h2",title),button("تحديث",()=>load()));p.append(head);
  const content=node("div",null,"aq-official-content");p.append(content);$("appDashboard").append(p);return content;
 };
 const publicContent=page("officialPage","البطولة الرسمية","worldPlayPage"),adminContent=page("tournamentAdminPage","إدارة البطولة","profilePage");
 const nightEvent=node("p",null,"aq-mode-night-event");nightEvent.hidden=true;$("nightCurtain").querySelector(".aq-night-message").append(nightEvent);
 const modeInfo=node("div",null,"aq-mode-room-info");modeInfo.hidden=true;$("roomView").querySelector(".aq-room-strip").after(modeInfo);
 const escDate=d=>window.AquaTime.display(d,document.documentElement.lang||"ar");
 const api=async(path,payload)=>{const r=await fetch("/api/"+path,payload===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"تعذر تنفيذ الطلب.");return d;};
 function card(title,detail){const c=node("section",null,"aq-official-card");c.append(node("h3",title));if(detail)c.append(node("p",detail));return c;}
 function formField(form,label,tag="input",type="text",value=""){
  const l=node("label",label),input=node(tag);if(tag==="input")input.type=type;input.value=value;if(tag==="input")input.required=true;l.append(input);form.append(l);return input;
 }
 function actionRow(parent){const r=node("div",null,"aq-official-actions");parent.append(r);return r;}
 async function change(path,body,b){
  b.disabled=true;try{await api(path,body);await load();toast("تم تنفيذ الإجراء بنجاح.");}catch(e){toast(e.message);}finally{b.disabled=false;}
 }
 const activeAward=a=>!!a&&Date.parse(a.expiresAt)>Date.now();
 const labels={scheduled:"مجدولة",released:"المباراة متاحة",finished:"انتهت البطولة",cancelled:"ملغاة"};
 function prizeCard(award){
  const c=card("♛ "+award.title,"الجائزة سارية حتى "+escDate(award.expiresAt));
  c.classList.add("aq-champion-card");
  c.append(node("p","لقب وإطار ودخولية حصرية · مجلس الأبطال الخاص بالفريق الفائز."));
  c.append(button("دخول مجلس الأبطال",()=>join("join_champions",award.tournamentId),"aq-mode-button aq-primary"));return c;
 }
 function viewEvent(t,admin=false){
  const c=card(t.name,labels[t.status]+" · "+t.seats+" مقعد · "+t.seats/2+" لاعبين لكل فريق");
  const times=node("div",null,"aq-official-times");for(const [k,label] of [["registrationOpens","فتح التسجيل"],["registrationCloses","إغلاق التسجيل"],["startsAt","موعد المنافسة"]]){const r=node("div");r.append(node("small",label),node("b",escDate(t[k])));times.append(r);}c.append(times);
  c.append(node("p","جائزة الفوز لمدة أسبوع: "+t.rewardTitle+" + إطار ودخولية ومجلس أبطال حصري."));
  const teams=node("div",null,"aq-official-teams");
  for(let i=0;i<2;i++){const team=t.teams[i],col=node("div",null,"aq-official-team");col.append(node("small","الفريق "+(i===0?"A":"B")),node("b",team?.name||"بانتظار التسجيل"),node("small",team?team.confirmed+"/"+team.count+" مؤكد":"0/"+t.seats/2));
   if(team?.members)for(const id of team.members)col.append(node("small",(team.accepted.includes(id)?"✓ ":"○ ")+id));
   if(t.results.length)col.append(node("strong",t.standings.score[i]+" نقاط · "+t.standings.survivors[i]+" ناجين"));teams.append(col);
  }c.append(teams);
  if(t.results.length){for(const r of t.results)c.append(node("p","الجولة "+r.leg+" · "+(r.winner===null?"تعادل":t.teams[r.winner]?.name+" فاز")));if(t.standings.finished)c.append(node("h3",t.standings.winner===null?"تعادل نهائي — لا تُمنح الجائزة":"الفريق البطل: "+t.teams[t.standings.winner]?.name));}
  if(admin&&t.status==="scheduled"){
   const a=actionRow(c);
   const act=(label,action)=>{const b=button(label,()=>change("official/admin",{action,id:t.id},b));a.append(b);return b;};
   const close=act(t.registrationClosed?"إعادة فتح التسجيل":"إغلاق التسجيل",t.registrationClosed?"reopen":"close");close.disabled=t.registrationClosed&&Date.parse(t.registrationCloses)<=Date.now();
   const launch=act("تفعيل المنافسة","launch");launch.disabled=!t.ready||t.open||Date.parse(t.startsAt)>Date.now();
   const cancel=button("إلغاء البطولة",()=>{if(confirm("إلغاء البطولة والتسجيلات؟"))change("official/admin",{action:"cancel",id:t.id},cancel);});a.append(cancel);
   if(!t.ready)c.append(node("p","لن يبدأ التفعيل قبل تأكيد جميع اللاعبين في الفريقين."));
  }
  if(!admin&&t.status==="scheduled"){
   if(t.myTeam>=0){
    c.append(node("p",t.confirmed?"تم تسجيلك وتأكيد مشاركتك.":"قائد الفريق أضاف معرفك، أكّد المشاركة قبل انتهاء التسجيل."));
    if(t.open){const a=actionRow(c);if(!t.confirmed){const b=button("تأكيد الانضمام",()=>change("official/team",{id:t.id,action:"confirm"},b),"aq-mode-button aq-primary");a.append(b);}const decline=button("الانسحاب من الفريق",()=>{if(confirm("سيُلغى تسجيل الفريق؛ يمكنه التسجيل مجدداً بالأعضاء الصحيحين."))change("official/team",{id:t.id,action:"decline"},decline);});a.append(decline);}
   }else if(t.open&&t.teams.length<2){
    const f=node("form",null,"aq-official-form"),name=formField(f,"اسم الفريق");name.maxLength=30;name.minLength=3;
    const own=getProfile()?.publicId||getProfile()?.id;f.append(node("p","أنت قائد الفريق · "+own));
    const inputs=[];for(let i=1;i<t.seats/2;i++){const input=formField(f,"معرّف العضو "+(i+1));input.dir="ltr";input.placeholder="AQ-1234ABCD";inputs.push(input);}
    const submit=node("button","تسجيل الفريق الكامل","aq-mode-button aq-primary");submit.type="submit";f.append(submit);f.onsubmit=e=>{e.preventDefault();change("official/team",{action:"register",id:t.id,name:name.value,members:[own,...inputs.map(x=>x.value.trim())]},submit);};c.append(f);
   }else c.append(node("p",t.open?"اكتمل الفريقان.":"التسجيل مغلق أو لم يبدأ بعد."));
  }
  if(t.canJoin&&!admin)c.append(button("دخول غرفة البطولة",()=>join("join_official",t.id),"aq-mode-button aq-primary"));
  return c;
 }

 function adminForm(){
  const c=card("جدولة بطولة جديدة","المواعيد حسب توقيت جهازك. التسجيل لفريقين متساويين.");
  const f=node("form",null,"aq-official-form"),name=formField(f,"اسم البطولة"),reward=formField(f,"لقب الفريق الفائز لمدة أسبوع");name.maxLength=50;reward.maxLength=40;
  const seats=formField(f,"عدد المقاعد","select");for(let i=6;i<=16;i+=2){const o=node("option",i+" مقعد · "+i/2+" ضد "+i/2);o.value=i;seats.append(o);}seats.value="12";
  const now=Date.now(),opens=formField(f,"فتح التسجيل","input","datetime-local",window.AquaTime.input(now)),closes=formField(f,"إغلاق التسجيل","input","datetime-local",window.AquaTime.input(now+3600000)),starts=formField(f,"موعد بداية المنافسة","input","datetime-local",window.AquaTime.input(now+7200000));
  const submit=node("button","إنشاء البطولة","aq-mode-button aq-primary");submit.type="submit";f.append(submit);f.onsubmit=e=>{e.preventDefault();change("official/admin",{action:"create",name:name.value,rewardTitle:reward.value,seats:Number(seats.value),opens:window.AquaTime.toInstant(opens.value),closes:window.AquaTime.toInstant(closes.value),starts:window.AquaTime.toInstant(starts.value)},submit);};c.append(f);return c;
 }
 async function load(){
  if(!["officialPage","tournamentAdminPage"].includes(active))return;
  const g=++generation,admin=active==="tournamentAdminPage",content=admin?adminContent:publicContent;
  content.replaceChildren(node("p","جاري تحميل البطولات…"));
  try{const d=await api("official");if(g!==generation)return;content.replaceChildren();
   if(admin){if(!d.admin)return content.append(node("p","هذه الصفحة خاصة بالمؤسس."));content.append(adminForm());}
   else{if(activeAward(d.award))content.append(prizeCard(d.award));content.append(card("نظام المنافسة","فريقان متساويان. جولتان مع تبديل الأدوار، الفوز بثلاث نقاط والتعادل بنقطة. إذا تساوت النقاط يفصل مجموع الناجين. حد الجولة 8 ليالٍ."));}
   if(!d.events.length)content.append(card("لا توجد بطولات حالياً","ستظهر المنافسات بعد جدولتها من الإدارة."));else for(const t of d.events)content.append(viewEvent(t,admin));
  }catch(e){if(g===generation)content.replaceChildren(node("p",e.message),button("إعادة المحاولة",load));}
 }
 async function openRank(){
  const d=node("dialog",null,"aq-essential-dialog"),title=node("h2","ترتيب المحترفين");d.append(title,button("إغلاق",()=>d.close()),node("p","الفوز +3 نقاط، الانسحاب −2 نقاط."));document.body.append(d);d.onclose=()=>d.remove();d.showModal();
  try{const r=await api("official/pro-rank");if(!d.open)return;if(!r.leaders.length)d.append(node("p","لا توجد نتائج تنافسية بعد."));for(const p of r.leaders)d.append(card("#"+p.rank+" · "+p.name+(p.self?" · أنت":""),p.points+" نقاط · "+p.wins+"/"+p.games+" فوز"));}catch(e){d.append(node("p",e.message));}
 }
 async function join(type,tournamentId){if(getRoom())return toast("غادر الغرفة الحالية أولاً.");try{await ensureConnection();send(type,{tournamentId});}catch(e){toast(e.message);}}
 function profile(p){
  updateModes();adminBtn.hidden=!owner();adminTools.hidden=!owner();const award=p?.tournamentAward,has=activeAward(award);
  document.querySelector(".elite-avatar")?.classList.toggle("aq-champion-frame",has);profilePrize.hidden=!has;
  if(has)profilePrize.replaceChildren(prizeCard(award));else profilePrize.replaceChildren();
 }
 const scene=node("div",null,"aq-cinematic-scene");scene.hidden=true;scene.setAttribute("aria-live","polite");document.body.append(scene);
 function showScene(content,theme,duration){
  clearTimeout(sceneTimer);scene.dataset.theme=theme;scene.replaceChildren(content);scene.hidden=false;scene.classList.remove("aq-cinematic-active");void scene.offsetWidth;scene.classList.add("aq-cinematic-active");sceneTimer=setTimeout(()=>{scene.hidden=true;scene.replaceChildren();},duration);
 }
 function reveal(r){
  const info=roleInfo[r.myRole];if(!info)return;
  const stage=node("div",null,"aq-role-stage"),flip=node("div",null,"aq-role-flip");flip.dataset.role=r.myRole;
  const back=node("div","MAFIA AQUA","aq-role-back"),front=node("div",null,"aq-role-front");front.append(node("small","هويتك السرية"),node("span",info[1].slice(0,1),"aq-role-emblem"),node("h2",info[1]),node("p",info[2]));flip.append(back,front);stage.append(flip);
  showScene(stage,["sniper","mafia","silencer"].includes(r.myRole)?"mafia":r.myRole==="joker"?"chaos":"town",3400);
 }
 function victory(r){
  const panel=node("div",null,"aq-win-stage"),w=r.winner;
  panel.append(node("span",w==="mafia"?"♠":w==="town"?"♜":"⚖","aq-win-emblem"),node("h2",w==="mafia"?"انتصار المافيا":w==="town"?"انتصار الصالحين":"تعادل الفريقين"));
  if(r.official)panel.append(node("p","البطولة · الجولة "+r.official.leg+" · "+r.official.score.join(" — ")));
  const mvp=r.matchSummary?.mvp;
  if(mvp){const award=node("div",null,"aq-mvp-celebrate");award.append(node("span","✦"),node("small","نجم المباراة"),node("strong",mvp.name),node("small",mvp.score+" نقطة أداء"));panel.append(award);}
  if(r.official?.finished&&r.official.winner!==null)panel.append(node("p","♛ بطل البطولة: "+r.official.teamNames[r.official.winner]));
  showScene(panel,w==="mafia"?"mafia":w==="town"?"town":"chaos",4800);
 }
 const arrival=node("div",null,"aq-champion-arrival");arrival.hidden=true;document.body.append(arrival);let arrivalTimer;
 function room(r){
  if(!r){modeInfo.hidden=true;nightEvent.hidden=true;scene.hidden=true;arrival.hidden=true;clearTimeout(sceneTimer);sceneKey="";entryKeys.clear();return;}
  const m=r.settings.mode||"classic";
  let line=defs[m]?.name||defs.classic.name;
  if(r.official)line+=" · "+r.official.name+" · الجولة "+r.official.leg+"/2 · "+r.official.score.join(" : ")+(r.phase==="ended"&&r.official.leg===1?" · تبديل الأدوار بعد الاحتفال":"");
  if(r.chaos)line+=" · "+r.chaos.label+": "+r.chaos.description;nightEvent.hidden=!r.chaos;nightEvent.textContent=r.chaos?r.chaos.label+" · "+r.chaos.description:"";
  if(modeInfo.textContent!==line)modeInfo.textContent=line;modeInfo.hidden=false;modeInfo.dataset.mode=m;
  if(r.phase==="lobby")sceneKey="";
  else if(r.phase==="ended"&&r.winner){const k=r.gameId+"|end";if(sceneKey!==k){sceneKey=k;victory(r);}}
  else if(r.myRole&&r.gameId){const k=r.gameId+"|role";if(sceneKey!==k){sceneKey=k;reveal(r);}}
  for(const p of r.players){
   if(!activeAward(p.tournamentAward))continue;
   const k=r.id+"|"+p.id+"|"+p.tournamentAward.tournamentId;if(entryKeys.has(k)||!p.connected)continue;entryKeys.add(k);
   if(r.phase!=="lobby")continue;arrival.replaceChildren(node("span","♛"),node("b",p.name),node("small",p.tournamentAward.title));arrival.hidden=false;clearTimeout(arrivalTimer);arrivalTimer=setTimeout(()=>{arrival.hidden=true;},2800);
  }
  for(const p of r.players){const seat=[...$("playersGrid").children].find(e=>e.dataset.player===p.id);if(seat){const awarded=activeAward(p.tournamentAward);seat.classList.toggle("aq-champion-frame",awarded);let title=seat.querySelector(".aq-champion-seat-title");if(awarded&&r.phase==="lobby"){if(!title){title=node("span",null,"aq-champion-seat-title");seat.append(title);}title.textContent="♛ "+p.tournamentAward.title;}else title?.remove();}}
 }
 function visit(page){active=page;generation++;if(["officialPage","tournamentAdminPage"].includes(page))load();}
 return {profile,room,visit,selectedMode:()=>selected,privateMode:()=>privateMode,modeName:m=>defs[m]?.name||defs.classic.name,allowed:m=>unlocked(m),refresh:load};
};
