"use strict";
function createSupportPanel({getProfile}) {
  const button=document.createElement("button");
  button.type="button"; button.className="aq-support-open"; button.title="الدعم والتواصل مع الإدارة"; button.setAttribute("aria-label",button.title);
  button.innerHTML='<span aria-hidden="true" style="display:grid;place-items:center;line-height:0"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 12v-1a8 8 0 0 1 16 0v4a5 5 0 0 1-5 5h-2"/><rect x="3" y="11" width="4.5" height="7" rx="2"/><rect x="16.5" y="11" width="4.5" height="7" rx="2"/><path d="M11 20h2.5"/></svg></span><b>الدعم</b><i hidden></i>';
  document.querySelector(".top-actions").append(button);
  const badge=button.querySelector("i");
  const dialog=document.createElement("dialog");
  dialog.className="aq-support-dialog";dialog.dir="rtl";
  dialog.innerHTML='<header><h2>الدعم والإدارة</h2><button type="button" data-close aria-label="إغلاق">×</button></header><a class="aq-support-mail" href="mailto:qxanas16@gmail.com?subject=Mafia%20Aqua%2027">تواصل مع المطور عبر البريد <b dir="ltr">qxanas16@gmail.com</b></a><p data-status role="status" aria-live="polite"></p><section data-inbox hidden><h3>طلبات المحادثة</h3><div data-threads></div><div class="aq-support-buttons"><button data-prev>السابق</button><button data-next>التالي</button><button data-refresh>تحديث</button></div></section><section data-thread hidden><div class="aq-support-buttons"><button data-back hidden>← الطلبات</button><strong data-title></strong><button data-reload>تحديث</button></div><button data-older hidden>عرض الرسائل الأقدم</button><div data-messages class="aq-support-messages" role="log" aria-live="polite"></div><form><label>نوع الرسالة<select name="topic"><option value="support">تواصل مع الإدارة</option><option value="bug">إبلاغ عن مشكلة</option></select></label><label>رسالتك<textarea name="body" maxlength="1500" rows="3" placeholder="اكتب رسالتك هنا..." required></textarea></label><button type="submit">إرسال الرسالة</button></form></section>';
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s);
  const status=$("[data-status]"), inbox=$("[data-inbox]"), thread=$("[data-thread]"), list=$("[data-threads]"), messages=$("[data-messages]"), form=$("form");
  const owner=()=>getProfile()?.registered===true&&getProfile()?.id==="AQ-0B4A5585";
  let identity=null, selected=null, page=0, generation=0, pending=0, rows=[], more=false, submitting=false, poll=null, nonce=null;
  const setStatus=s=>{status.textContent=s;};
  const date=s=>new Date(s).toLocaleString("ar",{dateStyle:"short",timeStyle:"short"});
  async function api(path,body) {
    const opt={cache:"no-store",credentials:"same-origin"};
    if(body!==undefined){opt.method="POST";opt.headers={"Content-Type":"application/json"};opt.body=JSON.stringify(body);}
    const r=await fetch("/api/support/"+path,opt);
    if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(d.error||"تعذّر الاتصال بالدعم. حاول مجدداً.");}
    return r.status===204?null:r.json();
  }
  async function unread() {
    const id=identity;if(!id)return;
    try{const d=await api("unread");if(id!==identity)return;badge.hidden=!d.unread;badge.textContent=d.unread>99?"99+":d.unread;button.setAttribute("aria-label",button.title+(d.unread?"، رسائل جديدة: "+d.unread:""));}catch{}
  }
  function cleanThread(){rows=[];more=false;messages.replaceChildren();form.reset();nonce=null;$("[data-older]").hidden=true;submitting=false;form.querySelector('button[type="submit"]').disabled=false;}
  function reset(){generation++;pending++;selected=null;page=0;cleanThread();list.replaceChildren();inbox.hidden=true;thread.hidden=true;setStatus("");}
  function path(){return owner()&&selected?"inbox/"+encodeURIComponent(selected.id):"me";}
  function renderMessages(stick) {
    const oldHeight=messages.scrollHeight, oldTop=messages.scrollTop;
    messages.replaceChildren();
    if(!rows.length){const p=document.createElement("p");p.className="aq-support-empty";p.textContent="لا توجد رسائل بعد. ابدأ المحادثة بإرسال رسالة.";messages.append(p);}
    for(const m of rows){
      const el=document.createElement("article");el.className="aq-support-message"+(m.from_admin?" aq-support-admin":"");
      const meta=document.createElement("small");meta.textContent=(m.from_admin?"الإدارة · SVQPRO":owner()?(selected?.name||"اللاعب"):"أنت")+" · "+(m.topic==="bug"?"بلاغ مشكلة":"الدعم")+" · "+date(m.sent_at);
      const body=document.createElement("p");body.textContent=m.body;el.append(meta,body);messages.append(el);
    }
    $("[data-older]").hidden=!more;
    if(stick)messages.scrollTop=messages.scrollHeight;else messages.scrollTop=oldTop+messages.scrollHeight-oldHeight;
  }
  async function loadThread(older=false,silent=false) {
    const gen=generation, request=++pending, old=older&&rows[0]?rows[0].id:null;
    if(!silent)setStatus("جارٍ تحميل المحادثة...");
    try{
      const data=await api(path()+(old?"?before="+encodeURIComponent(old):""));
      if(gen!==generation||request!==pending)return;
      if(old){rows=[...data.messages,...rows];more=data.hasMore;}
      else {const merged=new Map(rows.map(m=>[m.id,m]));for(const m of data.messages)merged.set(m.id,m);rows=[...merged.values()].sort((a,b)=>a.id.length-b.id.length||a.id.localeCompare(b.id));if(rows.length===data.messages.length)more=data.hasMore;}
      renderMessages(!old);setStatus("");unread();
    }catch(e){if(gen===generation&&request===pending)setStatus(e.message);}
  }
  async function loadInbox(silent=false) {
    const gen=generation, request=++pending;
    if(!silent)setStatus("جارٍ تحميل طلبات المحادثة...");
    try {
      const data=await api("inbox?page="+page);
      if(gen!==generation||request!==pending)return;
      list.replaceChildren();
      if(!data.threads.length){const p=document.createElement("p");p.textContent="لا توجد طلبات محادثة في هذه الصفحة.";list.append(p);}
      for(const item of data.threads){
        const el=document.createElement("button");el.type="button";el.className="aq-support-request";
        const title=document.createElement("strong");title.textContent=item.name+" · "+item.publicId+(item.unread?" · "+item.unread+" جديدة":"");
        const meta=document.createElement("small");meta.textContent=(item.registered?"حساب":"ضيف")+" · "+(item.topic==="bug"?"بلاغ مشكلة":"الدعم")+" · "+date(item.updated_at);
        const preview=document.createElement("span");preview.textContent=item.preview;
        const portrait=document.createElement("i");portrait.className="aq-support-avatar";portrait.setAttribute("aria-hidden","true");portrait.textContent=(item.name||"?").slice(0,1).toUpperCase();
        const summary=document.createElement("div");summary.className="aq-support-preview";summary.append(title,meta,preview);el.append(portrait,summary);el.onclick=()=>openThread(item);list.append(el);
      }
      $("[data-prev]").disabled=page===0;$("[data-next]").disabled=!data.hasMore;setStatus("");unread();
    }catch(e){if(gen===generation&&request===pending)setStatus(e.message);}
  }
  function openThread(item=null){generation++;pending++;selected=item;cleanThread();inbox.hidden=true;thread.hidden=false;$("[data-back]").hidden=!owner();$("[data-title]").textContent=item?item.name+" · "+item.publicId:"محادثتي مع الإدارة";if(item?.topic==="bug")form.elements.topic.value="bug";window.AquaSelect?.refresh(form.elements.topic);loadThread();}
  function openInbox(){generation++;pending++;selected=null;cleanThread();thread.hidden=true;inbox.hidden=false;loadInbox();}
  function refresh(silent=false){if(!dialog.open||!identity)return;if(!thread.hidden)loadThread(false,silent);else if(!inbox.hidden)loadInbox(silent);}
  function sync(){
    const profile=getProfile(), id=profile?.id||null, key=id? id+":"+String(owner()):null;
    if(identity===key)return;
    identity=key;reset();badge.hidden=true;
    if(dialog.open)dialog.close();
    if(identity)unread();
  }
  button.onclick=()=>{
    sync();reset();dialog.showModal();
    if(!identity)setStatus("سجّل الدخول بحسابك لتبدأ محادثة خاصة مع الإدارة.");
    else if(owner())openInbox();else openThread();
    if(poll)clearInterval(poll);poll=setInterval(()=>refresh(true),15000);
  };
  $("[data-close]").onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>{clearInterval(poll);poll=null;reset();unread();});
  $("[data-back]").onclick=openInbox;
  $("[data-prev]").onclick=()=>{if(page>0){page--;loadInbox();}};
  $("[data-next]").onclick=()=>{page++;loadInbox();};
  $("[data-refresh]").onclick=()=>loadInbox();
  $("[data-reload]").onclick=()=>loadThread();
  $("[data-older]").onclick=()=>loadThread(true);
  form.onsubmit=async e=>{
    e.preventDefault();if(submitting||!identity||thread.hidden)return;
    const body=form.elements.body.value.trim(),topic=form.elements.topic.value;
    if(!body)return;
    const gen=generation, destination=path();
    if(!nonce||nonce.body!==body||nonce.topic!==topic)nonce={body,topic,clientId:crypto.randomUUID()};
    submitting=true;form.querySelector('button[type="submit"]').disabled=true;setStatus("جارٍ الإرسال...");
    try{await api(destination,nonce);if(gen!==generation)return;if(form.elements.body.value.trim()===body)form.elements.body.value="";nonce=null;await loadThread();if(gen===generation)setStatus("تم إرسال رسالتك بنجاح.");}
    catch(e){if(gen===generation)setStatus(e.message);}
    finally{if(gen===generation){submitting=false;form.querySelector('button[type="submit"]').disabled=false;}}
  };
  return {sync,socketEvent(msg){if(msg.type==="support_changed"){unread();refresh(true);}}};
}

