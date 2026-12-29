"use strict";
const {randomUUID}=require("node:crypto");
const {performance}=require("node:perf_hooks");
const MINUTE=60000, DAY=24*60*MINUTE, EVENT_WINDOW=7*DAY;
const FAILURE_CODES=new Set(["http_5xx","ws_unavailable","ws_rejected","ws_transport","ws_handler","ws_abnormal_close","database_pool","room_save","room_sync","database_cleanup","official_join","abandon_ledger"]);
const SERVICE_CODES=new Set(["http_5xx","ws_unavailable","ws_handler","database_pool","room_save","room_sync","database_cleanup","official_join","abandon_ledger"]);
const LIMITS={cpuPercent:80,memoryPercent:80,databaseMs:500,poolWaiting:8};
function resourceReader(){
 let previous=process.cpuUsage(),last=performance.now();
 return ()=>{
  const now=performance.now(),usage=process.cpuUsage(previous),elapsed=now-last;
  previous=process.cpuUsage();last=now;
  const mem=process.memoryUsage(),limit=typeof process.constrainedMemory==="function"?process.constrainedMemory():0;
  return {cpuPercent:elapsed>=100?Math.round((usage.user+usage.system)/elapsed)/10:null,
   rssMB:Math.round(mem.rss/1048576*10)/10,heapMB:Math.round(mem.heapUsed/1048576*10)/10,
   memoryLimitMB:limit>0?Math.round(limit/1048576):null,
   memoryPercent:limit>0?Math.round(mem.rss/limit*1000)/10:null};
 };
}
function countsOf(codes,counts){return [...codes].reduce((n,k)=>n+(counts[k]||0),0);}
function mergeObjects(a,b){return [...new Map([...a,...b].map(x=>[x.id,x])).values()];}
function summarize(samples,now){
 const buckets=new Map(),totals={};
 for(const s of samples){
  const ms=Date.parse(s.at);if(!Number.isFinite(ms)||ms<now-DAY||ms>now+MINUTE)continue;
  for(const [k,v] of Object.entries(s.counts||{}))if(FAILURE_CODES.has(k))totals[k]=(totals[k]||0)+v;
  const at=Math.floor(ms/(5*MINUTE))*5*MINUTE;
  let b=buckets.get(at);if(!b){b={at:new Date(at).toISOString(),online:0,matches:0,cpuPercent:null,rssMB:null,databaseMs:null,failedConnections:0,samples:0};buckets.set(at,b);}
  b.online=Math.max(b.online,s.online||0);b.matches=Math.max(b.matches,s.matches||0);b.samples++;
  for(const key of ["cpuPercent","rssMB","databaseMs"])if(Number.isFinite(s[key]))b[key]=Math.max(b[key]??0,s[key]);
  b.failedConnections+=(s.counts?.ws_unavailable||0)+(s.counts?.ws_rejected||0)+(s.counts?.ws_transport||0);
 }
 return {points:[...buckets.values()].sort((a,b)=>a.at.localeCompare(b.at)),totals};
}
function createMonitor({pool,inspect,probe,resources=resourceReader(),now=Date.now,intervalMs=MINUTE}){
 const boot=randomUUID(),startedAt=new Date(now()).toISOString();
 let counts={},samples=[],events=[],pendingSamples=[],pendingEvents=[],latest=null,alerts=[],seq=0,timer=null,sampling=false;
 let lastPrune=0,archiveAt=0,archivePromise=null;
 const event=(kind,severity="info",count=1)=>{
  const e={id:boot+"-e"+(++seq),at:new Date(now()).toISOString(),kind,severity,count};
  events.push(e);pendingEvents.push(e);events=events.slice(-500);pendingEvents=pendingEvents.slice(-500);return e;
 };
 event("server_started");
 function record(kind){if(FAILURE_CODES.has(kind))counts[kind]=(counts[kind]||0)+1;}
 function problems(s){
  const result=[];
  if(s.database==="unavailable")result.push({kind:"database_unavailable",severity:"critical"});
  if(s.databaseMs>=LIMITS.databaseMs)result.push({kind:"database_slow",severity:"warning"});
  if(s.cpuPercent>=LIMITS.cpuPercent)result.push({kind:"cpu_pressure",severity:"warning"});
  if(s.memoryPercent>=LIMITS.memoryPercent)result.push({kind:"memory_pressure",severity:"warning"});
  if(s.poolWaiting>=LIMITS.poolWaiting)result.push({kind:"pool_pressure",severity:"warning"});
  if(countsOf(SERVICE_CODES,s.counts||{})>0)result.push({kind:"service_errors",severity:"warning"});
  return result;
 }
 async function persist(){
  if(!pool||latest?.database==="unavailable")return;
  const ss=pendingSamples.slice(),ee=pendingEvents.slice();
  try{
   if(ss.length)await pool.query(`INSERT INTO aqua_monitor_samples(id,taken_at,data)
     SELECT x->>'id',(x->>'at')::timestamptz,x FROM jsonb_array_elements($1::jsonb) x ON CONFLICT(id) DO NOTHING`,[JSON.stringify(ss)]);
   if(ee.length)await pool.query(`INSERT INTO aqua_monitor_events(id,taken_at,data)
     SELECT x->>'id',(x->>'at')::timestamptz,x FROM jsonb_array_elements($1::jsonb) x ON CONFLICT(id) DO NOTHING`,[JSON.stringify(ee)]);
   const savedS=new Set(ss.map(x=>x.id)),savedE=new Set(ee.map(x=>x.id));
   pendingSamples=pendingSamples.filter(x=>!savedS.has(x.id));pendingEvents=pendingEvents.filter(x=>!savedE.has(x.id));
   if(now()-lastPrune>=60*MINUTE){
    await pool.query("DELETE FROM aqua_monitor_samples WHERE taken_at<now()-interval '24 hours'");
    await pool.query("DELETE FROM aqua_monitor_events WHERE taken_at<now()-interval '7 days' OR id IN (SELECT id FROM aqua_monitor_events ORDER BY taken_at DESC,id DESC OFFSET 1000)");
    lastPrune=now();
   }
  }catch{ /* bounded in-memory queue retries on next sample; do not interrupt gameplay */ }
 }
 async function sample(){
  if(sampling)return;sampling=true;
  try{
   const at=new Date(now()).toISOString(),resource=resources(),current=inspect();
   let db;try{db=await probe();}catch{db={database:"unavailable",databaseMs:null};}
   const previous=latest;
   const snapshot={id:boot+"-s"+(++seq),at,...current,...resource,...db,counts};
   counts={};latest=snapshot;
   samples=samples.filter(s=>Date.parse(s.at)>=now()-DAY);samples.push(snapshot);samples=samples.slice(-1441);
   pendingSamples=pendingSamples.filter(s=>Date.parse(s.at)>=now()-DAY);pendingSamples.push(snapshot);pendingSamples=pendingSamples.slice(-1441);
   for(const [kind,count] of Object.entries(snapshot.counts))if(count>0&&SERVICE_CODES.has(kind))event(kind,"warning",count);
   const next=problems(snapshot);
   for(const warning of next)if(!alerts.some(a=>a.kind===warning.kind))event(warning.kind,warning.severity);
   if(previous?.database==="unavailable"&&snapshot.database==="connected")event("database_recovered");
   alerts=next;
   await persist();
  }finally{sampling=false;}
 }
 function start(){
  if(timer)return;sample().catch(()=>{});timer=setInterval(()=>sample().catch(()=>{}),intervalMs);timer.unref?.();
 }
 function stop(){if(timer)clearInterval(timer);timer=null;}
 async function archive(){
  if(!pool)return {samples:[],events:[],available:false};
  if(archivePromise&&now()-archiveAt<MINUTE)return archivePromise;
  archiveAt=now();
  archivePromise=Promise.all([
   pool.query("SELECT data FROM aqua_monitor_samples WHERE taken_at>=now()-interval '24 hours' ORDER BY taken_at DESC LIMIT 2880"),
   pool.query("SELECT data FROM aqua_monitor_events WHERE taken_at>=now()-interval '7 days' ORDER BY taken_at DESC LIMIT 100")
  ]).then(([s,e])=>({samples:s.rows.map(r=>r.data),events:e.rows.map(r=>r.data),available:true})).catch(()=>({samples:[],events:[],available:false}));
  return archivePromise;
 }
 async function report(){
  const old=await archive(),stamp=now(),all=mergeObjects(old.samples,samples);
  const {points,totals}=summarize(all,stamp);
  for(const [k,v] of Object.entries(counts))totals[k]=(totals[k]||0)+v;
  const recent=mergeObjects(old.events,events).filter(e=>Date.parse(e.at)>=stamp-EVENT_WINDOW).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,50);
  const live={...(latest||{at:null,database:"checking",databaseMs:null,cpuPercent:null,rssMB:null,heapMB:null,memoryLimitMB:null,memoryPercent:null}),...inspect()};
  delete live.id;delete live.counts;
  return {startedAt,now:new Date(stamp).toISOString(),sampledAt:latest?.at||null,intervalSeconds:intervalMs/1000,
   live,history:points,events:recent,alerts:problems({...live,counts:{...(latest?.counts||{}),...counts}}),
   failedConnections:(totals.ws_unavailable||0)+(totals.ws_rejected||0)+(totals.ws_transport||0),
   serviceConnectionFailures:(totals.ws_unavailable||0)+(totals.ws_transport||0),rejectedConnections:totals.ws_rejected||0,
   abnormalDisconnects:totals.ws_abnormal_close||0,serviceErrors:countsOf(SERVICE_CODES,totals),
   archiveAvailable:old.available,thresholds:LIMITS};
 }
 return {record,sample,start,stop,report};
}
module.exports={createMonitor,summarize,resourceReader,LIMITS};
