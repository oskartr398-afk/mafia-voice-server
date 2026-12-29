(function(root,factory){
  const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AquaServerMonitor=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const names={
  server_started:"بدء تشغيل السيرفر",database_unavailable:"قاعدة البيانات غير متاحة",database_recovered:"استعادة اتصال قاعدة البيانات",
  database_slow:"ارتفاع زمن استجابة قاعدة البيانات",cpu_pressure:"ارتفاع استهلاك المعالج",memory_pressure:"ارتفاع استهلاك الذاكرة",
  pool_pressure:"انتظار اتصالات قاعدة البيانات",service_errors:"رُصدت أخطاء في الخدمة",http_5xx:"أخطاء طلبات HTTP (5xx)",
  ws_unavailable:"تعذّر فتح اتصال WebSocket",ws_handler:"خطأ معالجة رسالة اللعبة",database_pool:"خطأ اتصال PostgreSQL",
  room_save:"تعذّر حفظ حالة غرفة",room_sync:"خطأ مزامنة غرفة",database_cleanup:"خطأ مهمة تنظيف البيانات",
  official_join:"خطأ الانضمام للبطولة",abandon_ledger:"خطأ تسجيل مغادرة المباراة"
 };
 const series={online:{label:"المتصلون",unit:"",color:"#67dbe9"},matches:{label:"المباريات",unit:"",color:"#c7e2ae"},cpuPercent:{label:"المعالج",unit:"%",color:"#f2c57d"},rssMB:{label:"الذاكرة",unit:" MB",color:"#94b8ff"},databaseMs:{label:"قاعدة البيانات",unit:" ms",color:"#e9a6bb"}};
 const number=(x,d=0)=>Number.isFinite(x)?x.toLocaleString("en-US",{maximumFractionDigits:d}):"—";
 function time(x){try{return new Date(x).toLocaleString("ar",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});}catch{return "—";}}
 function elapsed(n){
  if(!Number.isFinite(n))return "—";
  const h=Math.floor(n/3600),m=Math.floor(n%3600/60);return (h?h+" س ":"")+m+" د";
 }
 function historySeries(points,key,now){
  const end=Date.parse(now),begin=end-24*60*60000;
  return (Array.isArray(points)?points:[]).map(p=>({at:Date.parse(p.at),value:p[key]}))
    .filter(p=>Number.isFinite(p.at)&&p.at>=begin-5*60000&&p.at<=end&&Number.isFinite(p.value))
    .sort((a,b)=>a.at-b.at).map(p=>({...p,at:Math.max(begin,p.at)}));
 }
 function draw(canvas,points,key,timestamp){
  const ctx=canvas.getContext("2d");if(!ctx)return;
  const w=Math.max(250,canvas.clientWidth||320),h=180,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);ctx.clearRect(0,0,w,h);
  const info=series[key],data=historySeries(points,key,timestamp);
  const right=w-12,left=43,top=14,bottom=h-27,end=Date.parse(timestamp),begin=end-86400000;
  const peak=data.length?Math.max(...data.map(p=>p.value)):0;
  const ceiling=Math.max(key==="cpuPercent"?100:1,Math.ceil(peak*1.12));
  ctx.font="10px system-ui";ctx.textAlign="right";ctx.fillStyle="#9fb2c7";ctx.strokeStyle="#2d4356";ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
   const y=top+(bottom-top)*i/4;
   ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(number(ceiling*(1-i/4),1),left-5,y+3);
  }
  ctx.textAlign="left";ctx.fillText("−24h",left,bottom+18);ctx.textAlign="center";ctx.fillText("−12h",(left+right)/2,bottom+18);ctx.textAlign="right";ctx.fillText("NOW",right,bottom+18);
  if(!data.length){ctx.textAlign="center";ctx.fillStyle="#b4c6d5";ctx.font="13px system-ui";ctx.fillText("بانتظار تسجيل أول قياس",w/2,(top+bottom)/2);return;}
  const px=p=>left+(p.at-begin)/(end-begin)*(right-left),py=p=>bottom-p.value/ceiling*(bottom-top);
  ctx.strokeStyle=info.color;ctx.fillStyle=info.color;ctx.lineWidth=2.3;let prev=null;
  for(const p of data){
    const x=px(p),y=py(p);
    if(prev&&p.at-prev.at<=10*60000){ctx.beginPath();ctx.moveTo(px(prev),py(prev));ctx.lineTo(x,y);ctx.stroke();}
    ctx.beginPath();ctx.arc(x,y,2.1,0,Math.PI*2);ctx.fill();prev=p;
  }
 }
 function installAdmin({parent,anchor,api,isOwner,doc=document}){
  const node=(tag,text,cls)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  const button=node("button","مراقبة السيرفر","aq-mon-open");button.type="button";anchor.after(button);
  const dialog=node("dialog",undefined,"aq-admin-dialog aq-mon-dialog");dialog.dir="rtl";dialog.setAttribute("aria-label","مراقبة السيرفر");
  const header=node("header",undefined,"aq-mon-head"),head=node("div"),kicker=node("small","MAFIA AQUA · WORLD-01","aq-mon-kicker"),title=node("h2","مراقبة السيرفر"),close=node("button","إغلاق");close.type="button";head.append(kicker,title);header.append(head,close);
  const banner=node("div",undefined,"aq-mon-banner"),live=node("strong","جارٍ الاتصال…"),stamp=node("small","—");banner.append(live,stamp);
  const metrics=node("div",undefined,"aq-mon-metrics"),chart=node("section",undefined,"aq-mon-card"),chartTitle=node("h3","ضغط السيرفر · 24 ساعة"),tabs=node("div",undefined,"aq-mon-tabs"),canvas=node("canvas",undefined,"aq-mon-chart"),chartSummary=node("p","بانتظار القياسات","aq-mon-caption");
  canvas.setAttribute("role","img");canvas.setAttribute("aria-label","رسم بياني لتاريخ ضغط السيرفر خلال 24 ساعة");chart.append(chartTitle,tabs,canvas,chartSummary);
  const alertBox=node("section",undefined,"aq-mon-card"),alertTitle=node("h3","التنبيهات"),alertList=node("div",undefined,"aq-mon-rows");alertBox.append(alertTitle,alertList);
  const eventBox=node("section",undefined,"aq-mon-card"),eventTitle=node("h3","سجل الأحداث والأخطاء"),eventList=node("div",undefined,"aq-mon-rows");eventBox.append(eventTitle,eventList);
  const update=node("button","تحديث الآن","aq-mon-refresh");update.type="button";
  dialog.append(header,banner,metrics,chart,alertBox,eventBox,update);doc.body.append(dialog);
  let timer=null,busy=false,version=0,data=null,key="online",lastFetch=0;const tabButtons=new Map();
  for(const [metric,info] of Object.entries(series)){
   const b=node("button",info.label);b.type="button";b.onclick=()=>{key=metric;renderChart();};tabs.append(b);tabButtons.set(metric,b);
  }
  function renderChart(){
    for(const [metric,b] of tabButtons)b.setAttribute("aria-pressed",String(metric===key));
    if(!data)return;
    draw(canvas,data.history,key,data.now);
    const points=historySeries(data.history,key,data.now),info=series[key];
    chartSummary.textContent=points.length?"أعلى قياس: "+number(Math.max(...points.map(p=>p.value)),1)+info.unit+" · "+points.length+" فترات مسجّلة (ذروة كل 5 دقائق)":"يبدأ التسجيل من وقت تفعيل المراقبة. الفترات المفقودة لا تُعرض كصفر.";
    canvas.setAttribute("aria-label",info.label+" خلال 24 ساعة. "+chartSummary.textContent);
  }
  function tile(label,value,detail,flag){
   const card=node("article",undefined,"aq-mon-tile"+(flag?" aq-mon-warning":""));
   card.append(node("small",label),node("strong",value),node("small",detail));return card;
  }
  function render(d){
   data=d;const v=d.live||{},alerts=d.alerts||[],critical=alerts.some(a=>a.severity==="critical");
   const warning=alerts.length>0;
   live.textContent=critical?"الخدمة متأثرة":warning?"توجد تنبيهات":v.database==="connected"?"السيرفر يعمل":"بانتظار القياس";
   banner.dataset.state=critical?"critical":warning?"warning":v.database==="connected"?"ok":"waiting";
   stamp.textContent="آخر قياس: "+(d.sampledAt?time(d.sampledAt):"—")+" · التشغيل "+elapsed(v.uptimeSeconds);
   const ramDetail=v.memoryLimitMB?number(v.memoryLimitMB)+" MB حد الذاكرة المتاح للعملية":"ذاكرة عملية Node.js";
   metrics.replaceChildren(
    tile("اللاعبون المتصلون",number(v.online),number(v.sockets)+" اتصال مفتوح"),
    tile("المباريات النشطة",number(v.matches),number(v.training)+" تدريب فردي"),
    tile("الغرف",number(v.rooms),number(v.lobbies)+" انتظار"),
    tile("المعالج",number(v.cpuPercent,1)+(Number.isFinite(v.cpuPercent)?"%":""),"نسبة من نواة واحدة",v.cpuPercent>=d.thresholds.cpuPercent),
    tile("الذاكرة",number(v.rssMB,1)+(Number.isFinite(v.rssMB)?" MB":""),ramDetail,v.memoryPercent>=d.thresholds.memoryPercent),
    tile("قاعدة البيانات",Number.isFinite(v.databaseMs)?number(v.databaseMs)+" ms":v.database==="unavailable"?"غير متاحة":"—",number(v.poolWaiting)+" طلب ينتظر · "+number(v.poolTotal)+"/"+number(v.poolMax)+" اتصال",v.database==="unavailable"||v.databaseMs>=d.thresholds.databaseMs),
    tile("أخطاء الاتصال · 24 ساعة",number(d.serviceConnectionFailures),number(d.rejectedConnections)+" مرفوضة · "+number(d.abnormalDisconnects)+" انقطاع غير طبيعي",d.serviceConnectionFailures>0),
    tile("أخطاء الخدمة · 24 ساعة",number(d.serviceErrors),"طلبات وأحداث داخلية مجمعة",d.serviceErrors>0)
   );
   alertList.replaceChildren();
   if(!alerts.length)alertList.append(node("p","لا توجد تنبيهات في آخر قياس.","aq-mon-ok"));
   for(const a of alerts){const row=node("div",undefined,"aq-mon-event "+(a.severity==="critical"?"critical":"warning"));row.append(node("strong",names[a.kind]||"تنبيه"),node("small",a.severity==="critical"?"عطل":"تحذير"));alertList.append(row);}
   if(!d.archiveAvailable)alertList.append(node("p","السجل الدائم غير متاح الآن؛ تُعرض القياسات المتوفرة في الذاكرة.","aq-mon-caption"));
   eventList.replaceChildren();if(!d.events?.length)eventList.append(node("p","لا توجد أحداث مسجّلة.","aq-mon-caption"));
   for(const e of d.events||[]){const row=node("article",undefined,"aq-mon-event "+e.severity),stack=node("div");stack.append(node("strong",names[e.kind]||"حدث في السيرفر"),node("small",time(e.at)));row.append(stack,node("small",e.count>1?"×"+number(e.count):e.severity==="warning"?"تحذير":e.severity==="critical"?"عطل":"حدث"));eventList.append(row);}
   renderChart();
  }
  async function refresh(force=false){
   if(!dialog.open||doc.hidden||!isOwner()||busy||(!force&&Date.now()-lastFetch<15000))return;
   busy=true;update.disabled=true;lastFetch=Date.now();const token=version;
   try{const d=await api("server-monitor");if(token===version&&dialog.open&&isOwner())render(d);}
   catch(e){if(token===version&&dialog.open){live.textContent="تعذّر تحديث المراقبة";banner.dataset.state="critical";stamp.textContent=data?"البيانات المعروضة من آخر تحديث · "+(data.sampledAt?time(data.sampledAt):"—"):"تحقق من اتصال السيرفر.";}}
   finally{busy=false;update.disabled=false;}
  }
  function cleanup(){
   version++;clearInterval(timer);timer=null;data=null;lastFetch=0;metrics.replaceChildren();alertList.replaceChildren();eventList.replaceChildren();canvas.width=canvas.width;chartSummary.textContent="بانتظار القياسات";live.textContent="جارٍ الاتصال…";stamp.textContent="—";banner.dataset.state="waiting";
  }
  function dismiss(){if(dialog.open)dialog.close();cleanup();}
  button.onclick=()=>{if(!isOwner()||dialog.open)return;dialog.showModal();key="online";refresh(true);timer=setInterval(refresh,20000);};
  close.onclick=dismiss;dialog.addEventListener("close",cleanup);parent.addEventListener("close",dismiss);
  update.onclick=()=>refresh(true);
  doc.addEventListener("visibilitychange",()=>{if(!doc.hidden&&dialog.open)refresh();});
  window.addEventListener("resize",()=>{if(dialog.open&&data)renderChart();});
  return {close:dismiss};
 }
 return {installAdmin,historySeries,elapsed};
});
