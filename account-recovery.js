"use strict";
const crypto=require("node:crypto");
const {pool,transaction}=require("./database");
const {OWNER}=require("./account-lifecycle");
const {resolvePublicId,publicIdFor}=require("./identity");
const {record}=require("./audit-log");
const prefix={key:"AQ-RK-",receipt:"AQ-RQ-",token:"AQ-RESET-"};
const make=kind=>prefix[kind]+crypto.randomBytes(32).toString("base64url");
const valid=(kind,value)=>typeof value==="string"&&value.startsWith(prefix[kind])&&/^[A-Za-z0-9_-]{43}$/.test(value.slice(prefix[kind].length));
const digest=value=>crypto.createHash("sha256").update(value).digest("hex");
function matches(kind,value,stored){
 const candidate=valid(kind,value)?digest(value):"0".repeat(64);
 const expected=typeof stored==="string"&&/^[a-f0-9]{64}$/.test(stored)?stored:"0".repeat(64);
 return crypto.timingSafeEqual(Buffer.from(candidate,"hex"),Buffer.from(expected,"hex"))&&valid(kind,value)&&Boolean(stored);
}
const eligible=p=>Boolean(p&&p.id!==OWNER&&p.login_name&&!p.suspended&&(!p.delete_after||new Date(p.delete_after)>new Date()));
const state=r=>["pending","approved"].includes(r.status)&&new Date(r.expires_at)<=new Date()?"expired":r.status;
const publicRequest=r=>({status:state(r),expiresAt:r.expires_at});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function invalidate(c,id,{key=false}={}){
 await c.query("UPDATE aqua_recovery_requests SET status='cancelled', token_hash=NULL, token_expires_at=NULL WHERE player_id=$1 AND status IN ('pending','approved')",[id]);
 if(key)await c.query("UPDATE aqua_players SET recovery_key_hash=NULL,recovery_key_created_at=NULL WHERE id=$1",[id]);
}
async function lockPlayer(c,id){return (await c.query("SELECT id,login_name,password_hash,suspended,delete_after,recovery_key_hash FROM aqua_players WHERE id=$1 FOR UPDATE",[id])).rows[0];}
function installPublic(api,{route,fail,limited,passwordHash,verifyPassword,revoke}){
 const unavailable=()=>fail(401,"تعذّر إثبات ملكية الحساب. تحقق من البيانات ومفتاح الاسترداد.");
 const invalidReceipt=()=>fail(404,"رقم متابعة الطلب غير صالح أو انتهت مدة الاحتفاظ به.");
 async function lockedRequest(c,receipt){
   if(!valid("receipt",receipt))invalidReceipt();
   const lookup=(await c.query("SELECT id,player_id FROM aqua_recovery_requests WHERE receipt_hash=$1",[digest(receipt)])).rows[0];
   if(!lookup)invalidReceipt();
   const p=await lockPlayer(c,lookup.player_id);
   const r=(await c.query("SELECT * FROM aqua_recovery_requests WHERE id=$1 FOR UPDATE",[lookup.id])).rows[0];
   if(!r||!matches("receipt",receipt,r.receipt_hash))invalidReceipt();
   return {p,r};
 }
 api.post("/recovery/request",route(async(req,res)=>{
   limited("recovery-request-ip:"+req.ip,12,600000);
   const {name,id,key}=req.body||{};
   if(typeof name!=="string"||name.length>40||typeof id!=="string"||id.length>30||!valid("key",key))unavailable();
   const target=resolvePublicId(id);
   if(!/^AQ-[0-9A-F]{8}$/.test(target)||target===OWNER)unavailable();
   limited("recovery-request-pair:"+req.ip+":"+target,6,600000);
   const result=await transaction(async c=>{
     const p=await lockPlayer(c,target);
     if(!eligible(p)||p.login_name!==name.normalize("NFKC").trim().toLowerCase()||!matches("key",key,p.recovery_key_hash))unavailable();
     limited("recovery-verified-user:"+target,5,600000);
     await invalidate(c,target);
     const receipt=make("receipt");
     const {rows:[r]}=await c.query("INSERT INTO aqua_recovery_requests(id,player_id,receipt_hash,expires_at) VALUES($1,$2,$3,now()+interval '48 hours') RETURNING status,expires_at",[crypto.randomUUID(),target,digest(receipt)]);
     return {...publicRequest(r),receipt};
   });res.json(result);
 }));
 api.post("/recovery/status",route(async(req,res)=>{
   limited("recovery-status:"+req.ip,60,600000);
   const receipt=req.body?.receipt;if(!valid("receipt",receipt))invalidReceipt();
   const {rows:[r]}=await pool.query("SELECT status,expires_at FROM aqua_recovery_requests WHERE receipt_hash=$1",[digest(receipt)]);
   if(!r)invalidReceipt();res.json(publicRequest(r));
 }));
 api.post("/recovery/token",route(async(req,res)=>{
   limited("recovery-token:"+req.ip,20,600000);
   const {receipt,key}=req.body||{};
   const result=await transaction(async c=>{
     const {p,r}=await lockedRequest(c,receipt);
     if(state(r)!=="approved")fail(409,"الطلب غير معتمد أو انتهت صلاحيته.");
     if(!eligible(p)||!matches("key",key,p.recovery_key_hash))unavailable();
     const token=make("token");
     const {rows:[updated]}=await c.query("UPDATE aqua_recovery_requests SET token_hash=$2,token_expires_at=LEAST(expires_at,now()+interval '15 minutes') WHERE id=$1 RETURNING token_expires_at",[r.id,digest(token)]);
     return {token,expiresAt:updated.token_expires_at};
   });res.json(result);
 }));
 api.post("/recovery/reset",route(async(req,res)=>{
   limited("recovery-reset:"+req.ip,12,600000);
   const {receipt,token,newPassword}=req.body||{};
   if(typeof newPassword!=="string"||newPassword.length<6||newPassword.length>128)fail(400,"اختر كلمة مرور من 6 إلى 128 حرفاً.");
   if(!valid("token",token))unavailable();
   const result=await transaction(async c=>{
     const {p,r}=await lockedRequest(c,receipt);
     if(!eligible(p)||state(r)!=="approved"||!r.token_expires_at||new Date(r.token_expires_at)<=new Date()||!matches("token",token,r.token_hash))unavailable();
     if(await verifyPassword(newPassword,p.password_hash))fail(400,"اختر كلمة مرور مختلفة عن القديمة.");
     const stored=await passwordHash(newPassword);
     await c.query("UPDATE aqua_players SET password_hash=$2,recovery_key_hash=NULL,recovery_key_created_at=NULL WHERE id=$1",[p.id,stored]);
     await c.query("UPDATE aqua_recovery_requests SET status='used',token_hash=NULL,token_expires_at=NULL WHERE id=$1",[r.id]);
     await invalidate(c,p.id);
     const {rows:sessions}=await c.query("DELETE FROM aqua_sessions WHERE player_id=$1 RETURNING token_hash",[p.id]);
     await record(c,{actor:p.id,target:p.id,action:"recovery_completed",after:{method:"verified_recovery_key"}});
     return {sessions};
   });
   for(const s of result.sessions)revoke(s.token_hash);
   res.json({ok:true});
 }));
}
function installPrivate(api,{route,fail,limited,verifyPassword}){
 api.get("/account/recovery-key",route(async(req,res)=>{
   const id=req.session.profile.id;
   limited("recovery-key-status:"+id,60,60000);
   const {rows:[p]}=await pool.query("SELECT recovery_key_created_at FROM aqua_players WHERE id=$1",[id]);
   res.set("Cache-Control","no-store");res.json({protected:id===OWNER,configured:Boolean(p?.recovery_key_created_at),createdAt:p?.recovery_key_created_at||null});
 }));
 api.post("/account/recovery-key",route(async(req,res)=>{
   const id=req.session.profile.id,password=req.body?.password,onlyIfMissing=req.body?.onlyIfMissing===true;
   if(id===OWNER)fail(403,"حساب المؤسس محمي من مسار استرداد اللاعبين.");
   if(typeof password!=="string"||!password||password.length>128)fail(400,"أدخل كلمة المرور الحالية.");
   limited("recovery-key-create:"+id,5,600000);
   const key=await transaction(async c=>{
     const p=await lockPlayer(c,id);
     if(!eligible(p)||p.delete_after||!(await verifyPassword(password,p?.password_hash)))fail(401,"تعذّر التحقق من كلمة المرور.");
     // The first-run prompt must never replace an existing recovery key, even
     // if another signed-in device created one after its status check.
     if(onlyIfMissing&&p.recovery_key_hash)fail(409,"لديك مفتاح استرداد بالفعل. يمكنك استبداله من أمان الحساب.");
     await invalidate(c,id);
     const generated=make("key");
     await c.query("UPDATE aqua_players SET recovery_key_hash=$2,recovery_key_created_at=now() WHERE id=$1",[id,digest(generated)]);
     return generated;
   });res.set("Cache-Control","no-store");res.json({key});
 }));
 // The general admin middleware runs before these endpoints. Re-check explicitly.
 function owner(req){if(req.session?.profile?.id!==OWNER||!req.session.profile.registered||req.session.profile.suspended)fail(403,"هذه اللوحة خاصة بصاحب اللعبة.");}
 api.get("/admin/recovery",route(async(req,res)=>{
   owner(req);limited("admin-recovery-list:"+OWNER,60,60000);
   const page=/^\d{1,5}$/.test(String(req.query.page||""))?Number(req.query.page):0;
   const {rows}=await pool.query("SELECT r.id,r.player_id,p.name,r.status,r.created_at,r.expires_at FROM aqua_recovery_requests r JOIN aqua_players p ON p.id=r.player_id ORDER BY (r.status='pending' AND r.expires_at>now()) DESC,r.created_at DESC,r.id LIMIT 21 OFFSET $1",[page*20]);
   res.json({requests:rows.slice(0,20).map(r=>({id:r.id,playerId:publicIdFor(r.player_id),name:r.name,status:state(r),verified:true,createdAt:r.created_at,expiresAt:r.expires_at})),page,hasMore:rows.length>20});
 }));
 api.post("/admin/recovery/:id",route(async(req,res)=>{
   owner(req);limited("admin-recovery-write:"+OWNER,15,600000);
   const {action,password}=req.body||{};
   if(!uuid.test(req.params.id)||!["approve","reject"].includes(action)||typeof password!=="string"||!password||password.length>128)fail(400,"أكّد القرار بكلمة مرور الإدارة.");
   const result=await transaction(async c=>{
     const admin=await lockPlayer(c,OWNER);
     if(!admin||admin.suspended||admin.delete_after||!(await verifyPassword(password,admin.password_hash)))fail(401,"كلمة مرور الإدارة غير صحيحة.");
     const lookup=(await c.query("SELECT player_id FROM aqua_recovery_requests WHERE id=$1",[req.params.id])).rows[0];
     if(!lookup||lookup.player_id===OWNER)fail(404,"طلب غير موجود.");
     const p=await lockPlayer(c,lookup.player_id);
     const r=(await c.query("SELECT * FROM aqua_recovery_requests WHERE id=$1 FOR UPDATE",[req.params.id])).rows[0];
     if(!r||state(r)!=="pending")fail(409,"الطلب لم يعد بانتظار الموافقة.");
     if(action==="approve"&&(!eligible(p)||!p.recovery_key_hash))fail(409,"الحساب غير متاح للاسترداد.");
     const status=action==="approve"?"approved":"rejected";
     const {rows:[updated]}=await c.query("UPDATE aqua_recovery_requests SET status=$2,expires_at=CASE WHEN $2='approved' THEN LEAST(now()+interval '24 hours',COALESCE($3::timestamptz,now()+interval '24 hours')) ELSE expires_at END WHERE id=$1 RETURNING status,expires_at",[r.id,status,p?.delete_after||null]);
     await record(c,{actor:OWNER,target:r.player_id,action:"recovery_"+action,before:{status:"pending"},after:{status}});
     return publicRequest(updated);
   });res.json(result);
 }));
}
module.exports={installPublic,installPrivate,invalidate,make,valid,digest,matches,eligible,state};
