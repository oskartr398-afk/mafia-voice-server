"use strict";
const el=id=>document.getElementById(id);
let busy=false;
async function refresh(){
  if(document.hidden||busy)return;
  busy=true;
  try{
    const res=await fetch("/health",{cache:"no-store",signal:AbortSignal.timeout(12000)});
    const d=await res.json();el("status").textContent=d.ok?"السيرفر يعمل":"الخدمة متأثرة";el("status").style.color=d.ok?"#76dfb4":"#ffac8f";
    el("db").textContent=({connected:"متصلة",disabled:"غير مفعلة",unavailable:"غير متاحة"})[d.database]||"—";
    el("dbtime").textContent=Number.isFinite(d.databaseMs)?d.databaseMs+" ms":"—";
    el("rooms").textContent=d.rooms??"—";
    el("uptime").textContent=Number.isFinite(d.uptimeSeconds)?Math.floor(d.uptimeSeconds/60)+" دقيقة":"—";
  }catch{el("status").textContent="تعذر الاتصال بالسيرفر";el("status").style.color="#ffac8f";for(const id of ["db","dbtime","rooms","uptime"])el(id).textContent="—";}
  finally{el("checked").textContent="آخر تحقق: "+new Date().toLocaleTimeString();busy=false;}
}
refresh();setInterval(refresh,20000);document.addEventListener("visibilitychange",refresh);
