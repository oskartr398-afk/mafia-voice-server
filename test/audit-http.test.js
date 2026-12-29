"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{spawn}=require("node:child_process"),{once}=require("node:events"),path=require("node:path");
test("real HTTP: root and health keep working, unknown page returns styled 404 with home link",{timeout:15000},async t=>{
 const child=spawn(process.execPath,["server.js"],{cwd:path.join(__dirname,".."),env:{...process.env,DATABASE_URL:"",PORT:"0",RENDER:""},stdio:["ignore","pipe","pipe"]});
 t.after(async()=>{if(child.exitCode===null&&!child.signalCode){const stop=once(child,"exit");child.kill("SIGKILL");await stop;}});
 const origin=await new Promise((resolve,reject)=>{let buf="";child.stdout.on("data",x=>{buf+=x;const m=/listening on (\d+)/.exec(buf);if(m)resolve("http://127.0.0.1:"+m[1]);});child.once("exit",()=>reject(Error("server exited")));});
 const root=await fetch(origin+"/");assert.equal(root.status,200);assert.match(await root.text(),/welcomeView/);
 const health=await fetch(origin+"/health");assert.equal(health.status,200);assert.equal((await health.json()).service,"mafia-aqua");
 const missing=await fetch(origin+"/nonexistent-aqua-page");assert.equal(missing.status,404);const html=await missing.text();assert.match(html,/الصفحة غير موجودة/);assert.match(html,/href="\/"/);assert.match(html,/MAFIA AQUA 27/);
});
