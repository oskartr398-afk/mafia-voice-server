"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {savePlayers,filename}=require("../public/admin-export-ui");
const {playersCsv}=require("../admin-export");
const csv=playersCsv([{id:"AQ-12345678",name:"لاعب",xp:20,wins:1,losses:0,password:"NEVER_EXPORT_THIS",password_hash:"NEVER_EXPORT_HASH"}]);
function response({ok=true,type="text/csv; charset=utf-8"}={}){
  return {ok,headers:{get:()=>type},text:async()=>csv.slice(1),blob:async()=>({csv})};
}
function native(saveCsv,available=true){return {isNativePlatform:()=>true,isPluginAvailable:()=>available,Plugins:{AquaExport:{saveCsv}}};}
test("native export waits for actual save and preserves Excel UTF-8 BOM",async()=>{
 let passed,fetchArgs,finished=false,resolve;
 const plugin=new Promise(r=>resolve=r);
 const promise=savePlayers({cap:native(args=>{passed=args;return plugin;}),fetcher:async(...args)=>{fetchArgs=args;return response();}}).then(v=>{finished=true;return v;});
 await new Promise(r=>setImmediate(r));assert.equal(finished,false);assert.equal(fetchArgs[0],"/api/admin/players-export.csv");assert.equal(fetchArgs[1].credentials,"same-origin");assert.equal(passed.csv,csv);assert.doesNotMatch(passed.csv,/NEVER_EXPORT/);
 resolve({saved:true,fileName:"mafia-aqua-players (1).csv",location:"downloads"});const result=await promise;assert.equal(result.kind,"saved");assert.match(result.message,/التنزيلات/);assert.match(result.message,/\(1\)\.csv/);
});
test("native cancel, error and legacy APK never claim success",async()=>{
 const fetcher=async()=>response();
 assert.equal((await savePlayers({cap:native(async()=>({cancelled:true})),fetcher})).kind,"cancelled");
 await assert.rejects(savePlayers({cap:native(async()=>({saved:false})),fetcher}),/لم يتم حفظ الملف/);
 await assert.rejects(savePlayers({cap:native(async()=>{throw Error("storage full");}),fetcher}),/storage full/);
 await assert.rejects(savePlayers({cap:native(()=>{},false),fetcher:()=>{throw Error("must not request");}}),/تحديث تطبيق أندرويد/);
});
test("refuses to download unauthorized response or non-CSV content",async()=>{
 for(const val of [{ok:false},{type:"application/json"}]){
  await assert.rejects(savePlayers({cap:native(()=>{throw Error("must not save");}),fetcher:async()=>response(val)}),/تعذّر تصدير/);
 }
});
test("browser export uses a download anchor, releases object URL, and reports request not confirmed save",async()=>{
 let clicked=false,appended=false,removed=false,released=false;
 const link={click(){clicked=true;assert.equal(this.download,filename);assert.equal(this.href,"blob:test");},remove(){removed=true;}};
 const result=await savePlayers({fetcher:async()=>response(),doc:{createElement:t=>{assert.equal(t,"a");return link;},body:{append(){appended=true;}}},urls:{createObjectURL:b=>{assert.equal(b.csv,csv);return "blob:test";},revokeObjectURL:uri=>{assert.equal(uri,"blob:test");released=true;}},delay:fn=>fn()});
 assert.equal(result.kind,"requested");assert.ok(clicked&&appended&&removed&&released);
});
