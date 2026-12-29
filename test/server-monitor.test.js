"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createMonitor,summarize}=require("../server-monitor");
const {historySeries,elapsed}=require("../public/server-monitor-ui");
function storage(){
 const tables={samples:new Map(),events:new Map()};let offline=false;
 return {tables,fail(value){offline=value;},async query(sql,args){
  if(offline)throw Error("offline");
  const name=sql.includes("aqua_monitor_samples")?"samples":"events",table=tables[name];
  if(sql.startsWith("INSERT")){for(const row of JSON.parse(args[0]))table.set(row.id,row);}
  if(sql.startsWith("SELECT"))return {rows:[...table.values()].map(data=>({data}))};
  return {rows:[]};
 }};
}
const resources=()=>({cpuPercent:85,rssMB:410,heapMB:70,memoryLimitMB:512,memoryPercent:80.1});
const inspect=()=>({online:10,sockets:12,rooms:2,lobbies:1,matches:1,training:0,poolWaiting:9,uptimeSeconds:3600});
test("monitor aggregates real counters, distinguishes rejections from faults, raises alerts, persists history and restart events",async()=>{
 let now=Date.parse("2026-12-29T08:00:00Z"),database="connected";const pool=storage();
 const options={pool,inspect,resources,now:()=>now,probe:async()=>({database,databaseMs:database==="connected"?600:null})};
 const m=createMonitor(options);
 m.record("ws_rejected");m.record("ws_rejected");m.record("ws_unavailable");m.record("ws_abnormal_close");m.record("http_5xx");m.record("secret malicious payload");
 await m.sample();
 let r=await m.report();
 assert.equal(r.live.online,10);assert.equal(r.live.sockets,12);
 assert.equal(r.failedConnections,3);assert.equal(r.serviceConnectionFailures,1);assert.equal(r.rejectedConnections,2);assert.equal(r.abnormalDisconnects,1);assert.equal(r.serviceErrors,2);
 assert.equal(r.history.length,1);assert.equal(r.history[0].cpuPercent,85);assert.equal(r.history[0].failedConnections,3);
 assert.deepEqual(r.alerts.map(e=>e.kind).sort(),["cpu_pressure","database_slow","memory_pressure","pool_pressure","service_errors"].sort());
 assert.ok(r.events.some(e=>e.kind==="server_started"));assert.ok(r.events.some(e=>e.kind==="http_5xx"));
 assert.doesNotMatch(JSON.stringify(r),/secret malicious payload/);
 const before=pool.tables.samples.size;now+=60000;database="unavailable";await m.sample();
 assert.equal(pool.tables.samples.size,before,"unavailable DB must not block sampling");
 r=await m.report();assert.ok(r.alerts.some(e=>e.kind==="database_unavailable"));assert.equal(r.history.length,1);
 now+=60000;database="connected";await m.sample();assert.ok(pool.tables.samples.size>=3);
 assert.ok((await m.report()).events.some(e=>e.kind==="database_recovered"));
 now+=60000;const restarted=createMonitor(options);await restarted.sample();r=await restarted.report();
 assert.equal(r.events.filter(e=>e.kind==="server_started").length,2);assert.equal(r.failedConnections,3);assert.equal(r.archiveAvailable,true);
 assert.ok(r.history[0].samples>=4);
});
test("five-minute historic aggregation excludes outside 24h and never fabricates gaps",()=>{
 const now=Date.parse("2026-12-29T08:00:00Z");
 const sample=(at,online,cpuPercent)=>({at:new Date(at).toISOString(),online,cpuPercent,matches:1,counts:{ws_unavailable:1}});
 const result=summarize([sample(now-25*3600000,100,100),sample(now-20*60000,1,9),sample(now-19*60000,11,29),sample(now,3,8)],now);
 assert.equal(result.points.length,2);assert.equal(result.points[0].online,11);assert.equal(result.points[0].cpuPercent,29);assert.equal(result.totals.ws_unavailable,3);
 const chart=historySeries(result.points,"cpuPercent",new Date(now).toISOString());assert.equal(chart.length,2);
 assert.equal(chart[0].value,29);assert.equal(historySeries([{at:new Date(now).toISOString(),cpuPercent:null}],"cpuPercent",new Date(now).toISOString()).length,0);
 assert.equal(elapsed(3661),"1 س 1 د");
});
test("failed persistence is retried with bounded observations and no duplicate IDs",async()=>{
 const pool=storage();let now=Date.parse("2026-12-29T08:00:00Z");
 const monitor=createMonitor({pool,inspect,resources,now:()=>now,probe:async()=>({database:"connected",databaseMs:3})});
 pool.fail(true);monitor.record("room_save");await monitor.sample();assert.equal(pool.tables.samples.size,0);
 pool.fail(false);now+=60000;await monitor.sample();assert.equal(pool.tables.samples.size,2);
 assert.equal((await monitor.report()).events.filter(e=>e.kind==="room_save").length,1);
});
