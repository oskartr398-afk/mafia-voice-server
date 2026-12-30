"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),Module=require("node:module");
const PLAYER="AQ-TEST0001",OWNER="AQ-0B4A5585";
let existing=null,invalidated=0,updated=0,locked=false,properPassword=true;
const pool={async query(sql,args){assert.match(sql,/recovery_key_created_at/);return {rows:[{recovery_key_created_at:existing?new Date():null}]};}};
async function transaction(run){
 locked=false;
 return run({async query(sql,args){
   if(sql.startsWith("SELECT id,login_name")){assert.match(sql,/FOR UPDATE/);locked=true;return {rows:[{id:args[0],login_name:"player",password_hash:"hash",suspended:false,delete_after:null,recovery_key_hash:existing}]};}
   assert.equal(locked,true);
   if(sql.startsWith("UPDATE aqua_recovery_requests")){invalidated++;return {rowCount:1};}
   if(sql.startsWith("UPDATE aqua_players SET recovery_key_hash=")){updated++;existing=args[1];return {rowCount:1};}
   throw Error(sql);
 }});
}
const original=Module._load;
Module._load=function(name,parent,isMain){
 if(parent?.filename.endsWith("/account-recovery.js")){
  if(name==="./database")return {pool,transaction};
  if(name==="./account-lifecycle")return {OWNER};
  if(name==="./identity")return {resolvePublicId:x=>x,publicIdFor:x=>x};
  if(name==="./audit-log")return {record:()=>{}};
 }return original.call(this,name,parent,isMain);
};
const recovery=require("../account-recovery");Module._load=original;
const handlers={},api={get:(p,h)=>handlers["GET "+p]=h,post:(p,h)=>handlers["POST "+p]=h};
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
recovery.installPrivate(api,{route:h=>h,fail,limited:()=>{},verifyPassword:async()=>properPassword});
async function call(method,body={},id=PLAYER){let result,cache;
 await handlers[method+" /account/recovery-key"]({session:{profile:{id}},body},{set(k,v){if(k==="Cache-Control")cache=v;return this;},json(v){result=v;return this;}});
 assert.equal(cache,"no-store");return result;
}
test("onboarding creates a hashed recovery key only when missing; no replacement even under concurrent setup",async()=>{
 existing=null;invalidated=updated=0;properPassword=true;
 assert.equal((await call("GET")).configured,false);
 const first=await call("POST",{password:"test",onlyIfMissing:true});
 assert.match(first.key,/^AQ-RK-[A-Za-z0-9_-]{43}$/);assert.notEqual(existing,first.key);
 assert.match(existing,/^[a-f0-9]{64}$/);assert.equal(updated,1);
 const hash=existing;await assert.rejects(call("POST",{password:"test",onlyIfMissing:true}),e=>e.status===409);
 assert.equal(existing,hash);assert.equal(invalidated,1);assert.equal(updated,1);
 const status=await call("GET");assert.equal(status.configured,true);assert.equal(status.key,undefined);assert.equal(status.hash,undefined);
 const replacement=await call("POST",{password:"test"});assert.notEqual(replacement.key,first.key);assert.equal(updated,2);
 properPassword=false;await assert.rejects(call("POST",{password:"wrong",onlyIfMissing:true}),e=>e.status===401);
 await assert.rejects(call("POST",{password:"test",onlyIfMissing:true},OWNER),e=>e.status===403);
 assert.equal(updated,2);
});
