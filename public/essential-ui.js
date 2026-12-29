"use strict";
window.createAquaEssential=function({getProfile,getRoom,send,toast,navigate,train,roleInfo}){
 const $=id=>document.getElementById(id);
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const btn=(label,fn,primary=false)=>{const b=el("button",label,primary?"aq-primary":"");b.type="button";b.onclick=fn;return b;};
 const tools=el("div",undefined,"aq-essential-tools");
 const dialog=el("dialog",undefined,"aq-essential-dialog");dialog.setAttribute("aria-labelledby","essentialTitle");
 const header=el("header"),title=el("h2");title.id="essentialTitle";header.append(title,btn("×",()=>dialog.close()));
 const body=el("div");dialog.append(header,body);document.body.append(dialog);
 let mode="",generation=0,stream=null,context=null,frame=0,notice=null,noticeBusy=false,profileId="",refreshTimer=0;
 let matchExplicit=false;let config={maxPlayers:10,language:localStorage.getItem("aqLanguage")||"ar",similarLevel:true};
 const languages={ar:"العربية",en:"English",tr:"Türkçe",fr:"Français",de:"Deutsch"};
 const stopAudio=()=>{if(frame)cancelAnimationFrame(frame);frame=0;stream?.getTracks().forEach(t=>t.stop());stream=null;context?.close().catch(()=>{});context=null;};
 dialog.addEventListener("close",()=>{generation++;mode="";stopAudio();});
 function open(name,heading){stopAudio();mode=name;generation++;title.textContent=heading;body.replaceChildren();if(!dialog.open)dialog.showModal();return generation;}
 function status(text){const p=el("p",text);p.setAttribute("role","status");body.append(p);return p;}
 async function api(path,payload){
  const res=await fetch("/api/"+path,payload===undefined?{credentials:"same-origin",cache:"no-store"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error||"تعذّر تنفيذ الطلب.");return data;
 }
 function row(label,detail,action){const r=el("div",undefined,"aq-row"),copy=el("div");copy.append(el("b",label));if(detail)copy.append(el("small",detail));r.append(copy);if(action)r.append(action);return r;}
 function openMatch(){
  open("match","خيارات المباراة السريعة");if(!matchExplicit)config.language=localStorage.getItem("aqLanguage")||"ar";
  function select(label,options,value){const l=el("label",label),s=el("select");for(const [v,t] of options){const o=el("option",t);o.value=v;s.append(o);}s.value=String(value);l.append(s);body.append(l);return s;}
  const seats=select("عدد المقاعد",Array.from({length:11},(_,i)=>[i+6,i+6+" لاعباً"]),config.maxPlayers);
  const lang=select("لغة الغرفة",Object.entries(languages),config.language);
  const level=select("مستوى الخصوم",[["true","مستويات متقاربة"],["false","جميع المستويات"]],config.similarLevel);
  body.append(el("p","البحث يجمع اللاعبين حسب اللغة والمقاعد والمستوى المختار. تُنشأ غرفة إذا لم توجد مباراة مناسبة."));
  body.append(btn("حفظ الاختيارات",()=>{matchExplicit=true;config={maxPlayers:Number(seats.value),language:lang.value,similarLevel:level.value==="true"};matchButton.textContent=config.maxPlayers+" لاعبين · "+languages[config.language]+" · "+(config.similarLevel?"مستوى متقارب":"أي مستوى");dialog.close();toast("تم حفظ خيارات المطابقة.");},true));
 }
 const matchButton=btn("خيارات المطابقة",openMatch);const audioButton=btn("فحص الصوت",openAudio);
 tools.append(matchButton,audioButton);$("quickMatchBtn").before(tools);
 const setupTools=el("div",undefined,"aq-essential-tools");setupTools.append(btn("فحص الصوت قبل الدخول",openAudio));$("setupHeading").parentElement.after(setupTools);
 function openAudio(){
  const g=open("audio","فحص الميكروفون والسماعة");
  body.append(el("p","اختبار محلي فقط؛ لا يتم إرسال أو تسجيل صوتك."));
  const meter=el("meter");meter.min=0;meter.max=1;meter.value=0;meter.setAttribute("aria-label","مستوى صوت الميكروفون");
  const message=status("اضغط فحص الميكروفون ثم تحدث.");
  body.append(meter);
  const mic=btn("فحص الميكروفون",async()=>{
   mic.disabled=true;stopAudio();
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("الميكروفون غير متاح على هذا الجهاز.");
    const s=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    if(g!==generation||!dialog.open){s.getTracks().forEach(t=>t.stop());return;}
    stream=s;const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("تحليل الصوت غير مدعوم.");
    context=new AC();await context.resume();if(g!==generation||!stream)return;
    const analyser=context.createAnalyser();analyser.fftSize=512;context.createMediaStreamSource(stream).connect(analyser);
    const data=new Uint8Array(analyser.fftSize);message.textContent="تحدث الآن. تحرك المؤشر يعني أن الميكروفون يلتقط صوتاً.";
    const tick=()=>{if(g!==generation||!stream)return;analyser.getByteTimeDomainData(data);let sum=0;for(const n of data)sum+=((n-128)/128)**2;meter.value=Math.min(1,Math.sqrt(sum/data.length)*5);frame=requestAnimationFrame(tick);};tick();
   }catch(e){stopAudio();message.textContent=e.name==="NotAllowedError"?"اسمح باستخدام الميكروفون من إعدادات الجهاز.":e.message;}finally{mic.disabled=false;}
  },true);
  const speaker=btn("اختبار السماعة",async()=>{
   speaker.disabled=true;
   let c;try{const AC=window.AudioContext||window.webkitAudioContext;c=new AC();await c.resume();const o=c.createOscillator(),gain=c.createGain();o.type="sine";o.frequency.value=650;gain.gain.setValueAtTime(.0001,c.currentTime);gain.gain.exponentialRampToValueAtTime(.09,c.currentTime+.03);gain.gain.exponentialRampToValueAtTime(.0001,c.currentTime+.28);o.connect(gain).connect(c.destination);o.start();o.stop(c.currentTime+.30);o.onended=()=>c.close().catch(()=>{});message.textContent="إذا سمعت النغمة فمخرج الصوت يعمل.";}catch(e){c?.close().catch(()=>{});message.textContent="تعذّر تشغيل نغمة الاختبار.";}finally{speaker.disabled=false;}
  });
  const actions=el("div",undefined,"aq-essential-tools");actions.append(mic,speaker,btn("إيقاف الفحص",()=>{stopAudio();meter.value=0;message.textContent="تم إيقاف الفحص.";}));body.append(actions);
 }
 const guide=el("div",undefined,"aq-essential-tools");guide.append(btn("اختبار الأدوار",openLesson,true));$("gameRulesPage").querySelector("header").after(guide);
 const questions={
  sniper:["من يمكنك استهدافه ليلاً؟",["زميل من المافيا","لاعب من خارج المافيا"],1],
  mafia:["متى تتولى مهمة الإقصاء؟",["عندما يُقصى شيخ المافيا ويُسند إليك الدور","كل ليلة مع الشيخ"],0],
  silencer:["كم لاعباً تستطيع تسكيته في الليلة؟",["لاعب واحد","كل اللاعبين"],0],
  doctor:["هل تستطيع حماية نفسك؟",["نعم","لا"],0],
  citizen_sniper:["إذا أصبت مواطناً، ما النتيجة؟",["إقصاؤك وحدك","إقصاؤك وإقصاء المواطن"],1],
  elder:["متى يصبح صوتك بثلاثة أصوات؟",["بعد كشف بطاقتك قبل التصويت","من بداية المباراة"],0],
  citizen:["ما وسيلتك الأساسية لكشف المافيا؟",["النقاش والتصويت","معرفة البطاقات السرية"],0]
 };
 function openLesson(){
  open("lesson","تدريب الأدوار");
  const select=el("select");for(const role of Object.keys(questions)){const o=el("option",roleInfo[role][1]);o.value=role;select.append(o);}
  const prompt=el("div");body.append(select,prompt);
  const draw=()=>{const role=select.value,[q,choices,correct]=questions[role];prompt.replaceChildren(el("p",roleInfo[role][2]),el("h3",q));
   const feedback=el("p");for(const [i,label] of choices.entries())prompt.append(row(label,null,btn("اختيار",()=>{feedback.textContent=i===correct?"إجابة صحيحة!":"حاول مرة أخرى.";feedback.dataset.good=String(i===correct);})));
   prompt.append(feedback,btn("جرّب هذا الدور مع لاعبين آليين",()=>{dialog.close();train(role);},true));
  };select.onchange=draw;draw();
 }
 const friendTools=el("div",undefined,"aq-essential-tools");friendTools.append(btn("المحظورون",openBlocks));$("friendsPage").querySelector(".aq-friends-heading").after(friendTools);
 async function openBlocks(prefill=""){
  const g=open("blocks","قائمة المحظورين");
  body.append(el("p","الحظر يوقف طلبات الصداقة والرسائل الخاصة والدعوات في الاتجاهين، ويلغي الصداقة الحالية."));
  const label=el("label","معرّف اللاعب"),input=el("input");input.placeholder="AQ-1234ABCD";input.dir="ltr";input.value=typeof prefill==="string"?prefill:"";label.append(input);body.append(label);
  const message=status("جاري تحميل القائمة…"),list=el("div");
  async function change(target,action){try{await api("blocks",{target,action});if(g===generation){openBlocks();toast(action==="block"?"تم حظر اللاعب.":"تم فك الحظر.");}}catch(e){message.textContent=e.message;}}
  body.append(btn("حظر اللاعب",()=>{if(input.value.trim())change(input.value.trim(),"block");},true),list);
  try{const d=await api("blocks");if(g!==generation)return;message.textContent=d.players.length?"":"لا يوجد لاعبون محظورون.";for(const p of d.players)list.append(row(p.name,p.publicId,btn("إلغاء الحظر",()=>change(p.publicId,"unblock"))));}catch(e){if(g===generation)message.textContent=e.message;}
 }
 const bell=btn("",()=>openInbox());bell.className="aq-essential-bell";bell.setAttribute("aria-label","الإشعارات");bell.hidden=true;
 bell.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4"/></svg><i hidden></i>';
 document.querySelector(".top-actions").append(bell);
 const kinds={friends:"طلبات الصداقة",support:"ردود الإدارة",announcements:"إعلانات الإدارة",daily:"مكافأة اليوم",season:"مكافأة الموسم",message:"رسالة خاصة",invite:"دعوة غرفة"};
 function inboxAction(kind){dialog.close();if(kind==="support")document.querySelector(".aq-support-open")?.click();else if(kind==="friends"||kind==="message")navigate("friendsPage");else if(kind==="daily")navigate("progressionPage","daily");else if(kind==="season")navigate("communityPage","season");else if(kind==="announcements")navigate("hubHomePage");else navigate("worldPlayPage");}
 function drawInbox(){
  if(mode!=="inbox")return;body.replaceChildren();
  if(!notice){status("جاري تحميل الإشعارات…");return;}
  for(const p of notice.pending)body.append(row(kinds[p.kind],p.count+" متاح",btn("فتح",()=>inboxAction(p.kind))));
  for(const e of notice.events)body.append(row((e.read_at?"":"● ")+(kinds[e.kind]||"إشعار"),(e.name||"")+" · "+new Date(e.created_at).toLocaleString("ar"),btn(e.kind==="invite"?"ساحة اللعب":"فتح",()=>inboxAction(e.kind))));
  if(!notice.events.length&&!notice.pending.length)status("لا توجد إشعارات جديدة.");
  if(notice.events.some(e=>e.kind==="invite"))body.append(el("p","يمكن قبول الدعوات من نافذة الدعوة عند وصولها؛ الإشعار يحتفظ بسجلها فقط."));
  if(notice.unread)body.append(btn("قراءة الرسائل والتنبيهات",async()=>{try{await api("notifications/read",{});refreshInbox();toast("تم تعليم الإشعارات كمقروءة.");}catch(e){toast(e.message);}}));
  body.append(btn("إعدادات الإشعارات",openNotificationPreferences),btn("تحديث",()=>refreshInbox()));
 }
 function openNotificationPreferences(){
  open("noticePreferences","إعدادات الإشعارات");const current=notice?.preferences||{},inputs={};
  body.append(el("p","خصّص التنبيهات التي تظهر في مركز الإشعارات. هذا لا يوقف الرسائل أو دعوات اللاعبين نفسها."));
  for(const [kind,label] of Object.entries(kinds)){const check=el("input");check.type="checkbox";check.checked=current[kind]!==false;inputs[kind]=check;const field=el("label",label);field.append(check);body.append(field);}
  const save=btn("حفظ الإعدادات",async()=>{if(save.disabled)return;save.disabled=true;try{await api("notifications/preferences",{preferences:Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.checked]))});toast("تم حفظ إعدادات الإشعارات.");openInbox();}catch(e){toast(e.message);}finally{save.disabled=false;}},true);body.append(save,btn("رجوع",openInbox));
 }
 async function refreshInbox(){
  const id=getProfile()?.id;if(!id||noticeBusy)return;
  noticeBusy=true;try{const d=await api("notifications");if(id!==getProfile()?.id)return;notice=d;const n=d.unread+d.pending.reduce((sum,p)=>sum+p.count,0);const badge=bell.querySelector("i");badge.hidden=!n;badge.textContent=n>99?"99+":String(n);drawInbox();}catch(e){if(mode==="inbox"){body.replaceChildren(el("p",e.message),btn("إعادة المحاولة",refreshInbox));}}finally{noticeBusy=false;}
 }
 function openInbox(){open("inbox","الإشعارات");drawInbox();refreshInbox();}
 function profile(){const id=getProfile()?.id||"";bell.hidden=!id||!!getRoom();if(id!==profileId){profileId=id;notice=null;bell.querySelector("i").hidden=true;if(!id&&dialog.open)dialog.close();if(id)refreshInbox();}}
 function socketEvent(msg){if(["friends_changed","messages_changed","support_changed","announcement","announcement_changed","room_invite","blocks_changed","profile_changed"].includes(msg.type)){clearTimeout(refreshTimer);refreshTimer=setTimeout(refreshInbox,500);}}
 setInterval(()=>{if(!document.hidden)refreshInbox();},30000);
 function playerPicker(kind){
  const r=getRoom();if(!r)return;const kick=kind==="kick";open(kind,kick?"تصويت لإخراج لاعب":"إبلاغ عن لاعب");
  if(kick)body.append(el("p","يحتاج الإخراج إلى "+r.lobby.threshold+" أصوات على الأقل من اللاعبين الآخرين. التصويت متاح في الردهة فقط."));
  for(const p of r.players.filter(p=>p.id!==getProfile()?.id&&!p.bot&&(kick?p.connected:true))){
   const label=kick?(r.lobby.mine===p.id?"إلغاء صوتك":"تصويت")+" · "+(r.lobby.counts[p.id]||0):"إبلاغ";
   body.append(row("مقعد "+p.seat+" · "+p.name,null,btn(label,()=>{
    const active=getRoom();if(!active||active.id!==r.id||!active.players.some(x=>x.id===p.id))return dialog.close();
    dialog.close();if(kick&&active.phase==="lobby")send("lobby_kick_vote",{targetId:p.id});else if(!kick&&active.phase!=="night")window.AquaCommunity.openReport(p.id,p.name);
   })));
  }
 }
 function rolePreview(r){
  open("preview","توزيع الأدوار المتوقع");
  body.append(el("p","هذا توزيع عدد البطاقات فقط. لا يتم اختيار أصحابها إلا بعد بدء المباراة."));
  const draw=(label,roles)=>{body.append(el("h3",label));const counts={};for(const role of roles)counts[role]=(counts[role]||0)+1;for(const [role,count] of Object.entries(counts))body.append(row(roleInfo[role]?.[1]||role,String(count)));};
  draw("العدد الحالي (6 لاعبين كحد أدنى)",r.lobby.rolePreview);
  if(r.players.length!==r.settings.maxPlayers)draw("عند امتلاء الغرفة",r.lobby.capacityPreview);
 }
 const reportBtn=btn("بلاغ",()=>playerPicker("report"));reportBtn.className="secondary-btn small aq-essential-report";reportBtn.title="إبلاغ عن لاعب";reportBtn.hidden=true;$("leaveBtn").before(reportBtn);
 function roomState(r){
  bell.hidden=!getProfile()?.id||!!r;reportBtn.hidden=!r||r.training||r.phase==="night";
  if(r?.phase==="night"&&$("directReportDialog").open)$("directReportDialog").close();
  if(dialog.open&&(["kick","preview"].includes(mode)&&r?.phase!=="lobby"||mode==="report"&&(!r||r.phase==="night")))dialog.close();
 }
 function lobby(area,r,me){
  if(r.championLounge){area.replaceChildren(el("p","مجلس خاص بالفريق الفائز · دردشة وصوت فقط"));return;}
  const ready=r.players.filter(p=>p.ready&&p.connected).length;
  const wrap=el("div",undefined,"aq-essential-room");
  wrap.append(el("strong",ready+"/"+r.players.length+" جاهز"));
  if(!r.training)wrap.append(btn(me?.ready?"إلغاء الجاهزية":"أنا جاهز",()=>send("set_ready",{ready:!getRoom()?.players.find(p=>p.id===getProfile()?.id)?.ready}),!me?.ready));
  wrap.append(btn("توزيع الأدوار",()=>rolePreview(r)));
  if(!r.training&&!r.official&&r.settings.mode!=="pro"&&r.players.filter(p=>!p.bot&&p.connected).length>=3)wrap.append(btn("تصويت إخراج",()=>playerPicker("kick")));
  if(!r.training)wrap.append(btn("فحص الصوت",openAudio));
  area.replaceChildren(wrap);
 }
 return {matchSettings:()=>({...config,language:matchExplicit?config.language:localStorage.getItem("aqLanguage")||"ar"}),roomState,lobby,profile,socketEvent,openBlocks};
};
