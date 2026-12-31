const crypto = require("node:crypto");
const { promisify } = require("node:util");
const express = require("express");
const { pool, transaction } = require("./database");
const { canUseName, resolvePublicId, withPublicId } = require("./identity");
const { cosmeticsFor, progressFor } = require("./public/progression-rules");
const {pactProfile,installPact}=require("./pact");
const {cityProfile,installCity}=require("./city");
const {OWNER,GRACE_DAYS}=require("./account-lifecycle");
const recovery=require("./account-recovery");
const security=require("./security");
const mfa=require("./owner-mfa");
const ownerMfa=mfa.configuration();

const scrypt = promisify(crypto.scrypt);
const cookieName = "mafia_session";
const ttl = 30 * 24 * 60 * 60 * 1000;
const publicId = /^AQ-[0-9A-F]{8}$/;
const attempts = new Map();
const fields = "p.id, p.name, (p.login_name IS NOT NULL) AS registered, p.royal_vip, p.wins, p.losses, p.xp, p.play_banned, p.suspended, p.ranked_until, p.avatar_jpeg AS avatar, p.frame_style, p.card_style, p.entry_style, p.bag_frame, p.bag_ring, p.bag_title, p.bag_entry";
let hashing = 0;

class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code=code; }
}
function fail(status, message, code) { throw new ApiError(status, message, code); }
function limited(key, limit, windowMs) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || now >= entry.until) {
    if (!entry && attempts.size >= 50000) fail(429, "محاولات كثيرة. حاول لاحقاً.");
    entry = { count: 0, until: now + windowMs };
    attempts.set(key, entry);
  }
  if (++entry.count > limit) fail(429, "محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.");
}
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
}, 60000).unref();

function sameOrigin(request, options) {
  return security.originAllowed(request, options);
}
function sessionHash(request) {
  const match = (request.headers.cookie || "").match(/(?:^|;\s*)mafia_session=([a-f0-9]{64})(?:;|$)/);
  return match ? crypto.createHash("sha256").update(match[1]).digest("hex") : null;
}
async function getSession(request, {includeAvatar=false,touch=true}={}) {
  const hash = sessionHash(request);
  if (!hash) return null;
  if (!pool) return null;
  // Auth is always checked against PostgreSQL. Avoid reading the base64 photo
  // except on the full profile endpoint, and fetch the current award in one query.
  const selected=includeAvatar?fields:fields.replace(", p.avatar_jpeg AS avatar","");
  const { rows } = await pool.query(`SELECT ${selected}, s.expires_at,s.last_seen_at,
    award.tournament_id AS award_id,award.title AS award_title,award.expires_at AS award_expires
    FROM aqua_sessions s JOIN aqua_players p ON p.id=s.player_id
    LEFT JOIN LATERAL (SELECT tournament_id,title,expires_at FROM aqua_tournament_awards
      WHERE player_id=p.id AND expires_at>now() ORDER BY expires_at DESC LIMIT 1) award ON true
    WHERE s.token_hash=$1 AND s.expires_at>now() AND s.last_seen_at>now()-interval '24 hours'
    AND NOT p.suspended AND p.delete_after IS NULL
    AND ($2::text IS NULL OR p.id<>$3 OR s.mfa_tag=$2)`, [hash,ownerMfa.tag,OWNER]);
  if (!rows.length) return null;
  let { expires_at,last_seen_at,award_id,award_title,award_expires,...profile } = rows[0];
  if(touch&&Date.now()-last_seen_at.getTime()>=security.TOUCH_MS){
    const renewed=await refreshSession(hash,true);
    if(!renewed)return null;
    return {profile:{...profile,tournamentAward:award_id?{tournamentId:award_id,title:award_title,expiresAt:award_expires}:null},expires:renewed.expires,hash};
  }
  profile.tournamentAward=award_id?{tournamentId:award_id,title:award_title,expiresAt:award_expires}:null;
  return { profile, expires: Math.min(expires_at.getTime(),last_seen_at.getTime()+security.IDLE_MS), hash };
}
// Periodically recheck sockets against PostgreSQL; transport pings are not
// account activity. Revocations and suspension take effect across instances.
async function refreshSession(hash,touch=false) {
  if(!pool||typeof hash!=="string")return null;
  const where="s.token_hash=$1 AND s.player_id=p.id AND s.expires_at>now() AND s.last_seen_at>now()-interval '24 hours' AND NOT p.suspended AND p.delete_after IS NULL AND ($2::text IS NULL OR p.id<>$3 OR s.mfa_tag=$2)";
  const query=touch
    ?"UPDATE aqua_sessions s SET last_seen_at=now() FROM aqua_players p WHERE "+where+" RETURNING s.expires_at,s.last_seen_at"
    :"SELECT s.expires_at,s.last_seen_at FROM aqua_sessions s JOIN aqua_players p ON s.player_id=p.id WHERE "+where;
  const {rows:[row]}=await pool.query(query,[hash,ownerMfa.tag,OWNER]);
  return row?{expires:Math.min(row.expires_at.getTime(),row.last_seen_at.getTime()+security.IDLE_MS)}:null;
}
function options(req) {
  return { httpOnly: true, secure: req.secure || Boolean(process.env.RENDER), sameSite: "lax", path: "/" };
}
function newId() { return "AQ-" + crypto.randomBytes(4).toString("hex").toUpperCase(); }
function safeName(name) {
  const normalized = name.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[013457@$]/g, ch => ({"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","@":"a","$":"s"})[ch]).replace(/[^\p{L}]/gu,"");
  const blocked = /porn|xxx|sex|fuck|bitch|nude|dick|pussy|whore|slut|hentai|اباح|سكس|نيك|شرموط|قحب|عاهر|زب|كسك|منيوك/iu;
  if (blocked.test(normalized)) fail(400, "اختر اسماً مناسباً لجميع الأعمار.");
}
function displayName(value) {
  const name = typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{4,19}$/u.test(name)) fail(400, "اكتب اسماً من ٥ إلى ٢٠ حرفاً بالأحرف أو الأرقام.");
  safeName(name);
  return name;
}
async function derive(password, salt) {
  if (hashing >= 3) fail(429, "تسجيل الدخول مشغول. حاول بعد لحظة.");
  hashing++;
  try {
    return await scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  } finally { hashing--; }
}
async function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return salt + "." + (await derive(password, salt)).toString("hex");
}
async function verifyPassword(password, stored) {
  const [salt, key] = (stored || ("0".repeat(32) + "." + "0".repeat(128))).split(".");
  const actual = await derive(password, salt);
  return crypto.timingSafeEqual(actual, Buffer.from(key, "hex")) && Boolean(stored);
}
async function insertPlayer(client, name) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await client.query(`INSERT INTO aqua_players (id,name) VALUES ($1,$2)
      ON CONFLICT (id) DO NOTHING RETURNING id`, [newId(), name]);
    if (rows.length) return rows[0].id;
  }
  fail(503, "تعذّر إنشاء معرّف الآن. حاول مجدداً.");
}
async function issueSession(client, profile, oldHash, expectedPasswordHash, ownerCode) {
  const token = crypto.randomBytes(32).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const expires = Date.now() + ttl;
  if (client) {
    const locked = await client.query("SELECT play_banned, suspended, delete_after, password_hash, owner_totp_counter FROM aqua_players WHERE id=$1 FOR UPDATE", [profile.id]);
    if (!locked.rows.length || locked.rows[0].suspended) fail(403, "تم إيقاف هذا الحساب من الإدارة.");
    if(locked.rows[0].delete_after)fail(409,"الحساب بانتظار الحذف. استعده أولاً.");
    if(expectedPasswordHash&&locked.rows[0].password_hash!==expectedPasswordHash)fail(401,"تغيّرت كلمة المرور. أعد تسجيل الدخول.");
    let mfaTag=null;
    if(profile.id===OWNER&&ownerMfa.enabled){
      const counter=mfa.verify(ownerMfa,ownerCode);
      if(counter===null||BigInt(counter)<=BigInt(locked.rows[0].owner_totp_counter))
        fail(401,"أدخل رمز التحقق الخاص بحساب المؤسس من تطبيق المصادقة.","OWNER_MFA_REQUIRED");
      await client.query("UPDATE aqua_players SET owner_totp_counter=$2 WHERE id=$1",[profile.id,String(counter)]);
      mfaTag=ownerMfa.tag;
    }
    const {password_hash,delete_after,owner_totp_counter,...flags}=locked.rows[0];
    profile = { ...profile, ...flags };
    if (oldHash) await client.query("DELETE FROM aqua_sessions WHERE token_hash=$1", [oldHash]);
    await client.query("INSERT INTO aqua_sessions (token_hash,player_id,expires_at,mfa_tag) VALUES ($1,$2,$3,$4)",
      [hash, profile.id, new Date(expires),mfaTag]);
  } else fail(503, "الحسابات تحتاج اتصال السيرفر بقاعدة البيانات.");
  return { token, profile };
}
function installApi(app, { revoke, notify, lastRoom, moderate, watch, monitor, adsAllowed=()=>true }) {
  const api = express.Router();
  app.use("/api", api);
  const smallJson=express.json({limit:"8kb"}), avatarJson=express.json({limit:"80kb"});
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["GET","HEAD","OPTIONS"].includes(req.method) && !sameOrigin(req,{required:Boolean(process.env.RENDER)})) return res.sendStatus(403);
    if (req.method === "POST" && !req.is("application/json")) return res.sendStatus(415);
    next();
  }, (req,res,next)=>(req.path==="/profile/avatar"?avatarJson:smallJson)(req,res,next));
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const dailyAds=require("./daily-ads");
  dailyAds.installPublic(api,{database:pool,transact:transaction,notify});
  api.use((req, res, next) => getSession(req,{includeAvatar:req.path==="/me",touch:req.headers["x-aqua-background"]!=="1"}).then(session => { req.session = session; next(); }, next));
  function profileResult(profile) {
    if(!profile)return {profile:null,roomId:null};
    const cosmetics=cosmeticsFor(profile);
    return {profile:withPublicId({...profile,progress:progressFor(profile.xp),frame_style:cosmetics.frameStyle,card_style:cosmetics.cardStyle,entry_style:cosmetics.entryStyle,ring_style:cosmetics.ringStyle||cosmetics.frameStyle,title_style:cosmetics.titleStyle||null}),roomId:lastRoom(profile.id)};
  }
  function enforceReservedName(name, req) {
    if (!canUseName(name, req.session?.profile.id)) fail(409, "هذا الاسم محجوز لحساب آخر. اختر اسماً مختلفاً.");
  }
  async function signed(req, res, result) {
    if (req.session) revoke(req.session.hash);
    res.cookie(cookieName, result.token, { ...options(req), maxAge: ttl });
    const data=profileResult(result.profile);
    if(data.profile){[data.profile.pact,data.profile.city]=await Promise.all([pactProfile(pool,data.profile.id),cityProfile(pool,data.profile.id,true)]);}
    res.json(data);
  }
  api.get("/me", route(async(req,res)=>{
    const result=profileResult(req.session?.profile.registered ? req.session.profile : null);
    if(result.profile){[result.profile.pact,result.profile.city]=await Promise.all([pactProfile(pool,result.profile.id),cityProfile(pool,result.profile.id,true)]);}
    res.json(result);
  }));
  // Legacy clients receive an explicit refusal. Existing guest data stays intact
  // and an old guest session may be converted to a registered account via /register.
  api.post("/guest", (_req, res) => res.status(403).json({ error: "الدخول كضيف غير متاح. أنشئ حساباً أو سجّل الدخول." }));
  api.post("/logout", route(async (req, res) => {
    const hash = sessionHash(req);
    if (pool && hash) await pool.query("DELETE FROM aqua_sessions WHERE token_hash=$1", [hash]);
    if (hash) revoke(hash);
    res.clearCookie(cookieName, options(req)).sendStatus(204);
  }));
  api.use((_req, res, next) => pool ? next() : res.status(503).json({ error: "الحسابات تحتاج اتصال السيرفر بقاعدة البيانات." }));
  api.post("/register", route(async (req, res) => {
    limited("register:" + req.ip, 12, 600000);
    const name = displayName(req.body?.name);
    if (!/^[A-Za-z][A-Za-z0-9_]{4,19}$/.test(name) || publicId.test(name.toUpperCase())) fail(400, "اختر اسم حساب بالإنجليزية من ٥ إلى ٢٠ حرفاً، ويمكن استخدام الأرقام والشرطة السفلية.");
    if (req.session?.profile.registered) fail(409, "حسابك مفتوح بالفعل.");
    enforceReservedName(name, req);
    const password = req.body?.password;
    if (typeof password !== "string" || password.length < 6 || password.length > 128) fail(400, "اختر كلمة مرور من ٦ إلى ١٢٨ حرفاً.");
    const stored = await passwordHash(password);
    const result = await transaction(async client => {
      const id = req.session?.profile.id || await insertPlayer(client, name);
      const { rows } = await client.query(`UPDATE aqua_players AS p SET name=$2, login_name=$3, password_hash=$4
        WHERE id=$1 AND login_name IS NULL RETURNING ${fields}`, [id, name, name.toLowerCase(), stored]);
      if (!rows.length) fail(409, "تغيّر الحساب. افتح صفحة الدخول مجدداً.");
      return issueSession(client, rows[0], req.session?.hash);
    });
    await signed(req, res, result);
  }));
  api.post("/login", route(async (req, res) => {
    limited("login:" + req.ip, 40, 600000);
    const name = typeof req.body?.name === "string" ? req.body.name.normalize("NFKC").trim().replace(/\s+/gu, " ").slice(0, 40) : "";
    const password = req.body?.password;
    if (!name || typeof password !== "string" || !password || password.length > 128) fail(400, "أدخل اسم الحساب أو معرّفه وكلمة المرور.");
    limited("login-pair:" + req.ip + ":" + name.toLowerCase(), 10, 600000);
    limited("login-account:" + name.toLowerCase(), 35, 600000);
    const { rows } = await pool.query(`SELECT ${fields},p.password_hash,p.delete_after FROM aqua_players p
      WHERE p.login_name IS NOT NULL AND (p.login_name=$1 OR p.id=$2)`, [name.toLowerCase(), resolvePublicId(name)]);
    const record = rows[0];
    if (!(await verifyPassword(password, record?.password_hash))) fail(401, "اسم الحساب أو كلمة المرور غير صحيحة.");
    if (record.suspended) fail(403, "تم إيقاف هذا الحساب من الإدارة.");
    if(record.delete_after){
      if(new Date(record.delete_after).getTime()<=Date.now())fail(410,"انتهت مهلة استعادة الحساب.");
      return res.json({deletionPending:true,deleteAfter:record.delete_after});
    }
    const { password_hash, delete_after, ...profile } = record;
    await signed(req, res, await transaction(client => issueSession(client, profile, req.session?.hash,password_hash,req.body?.ownerCode)));
  }));
  // Restoration rechecks credentials; knowing the public player ID is never enough.
  api.post("/account/restore",route(async(req,res)=>{
    const name=typeof req.body?.name==="string"?req.body.name.normalize("NFKC").trim().slice(0,40):"";
    const password=req.body?.password;
    if(!name||typeof password!=="string"||!password||password.length>128)fail(400,"أدخل اسم الحساب وكلمة المرور.");
    limited("restore:"+req.ip,12,600000);
    const result=await transaction(async c=>{
      const {rows:[record]}=await c.query(`SELECT ${fields},p.password_hash,p.delete_after FROM aqua_players p WHERE p.login_name IS NOT NULL AND (p.login_name=$1 OR p.id=$2) FOR UPDATE`,[name.toLowerCase(),resolvePublicId(name)]);
      if(!(await verifyPassword(password,record?.password_hash)))fail(401,"اسم الحساب أو كلمة المرور غير صحيحة.");
      if(record.suspended)fail(403,"الحساب موقوف من الإدارة.");
      if(!record.delete_after||new Date(record.delete_after).getTime()<=Date.now())fail(409,"لا توجد عملية حذف يمكن التراجع عنها.");
      const changed=await c.query("UPDATE aqua_players SET delete_after=NULL WHERE id=$1 AND delete_after>now() RETURNING id",[record.id]);
      if(!changed.rowCount)fail(410,"انتهت مهلة الاستعادة.");
      const {password_hash,delete_after,...profile}=record;
      return issueSession(c,profile,req.session?.hash);
    });
    await signed(req,res,result);
  }));
  recovery.installPublic(api,{route,fail,limited,passwordHash,verifyPassword,revoke});
  api.use((req, res, next) => req.session?.profile.registered ? next() : res.status(401).json({ error: "سجّل الدخول بحسابك أولاً." }));
  api.post("/account/delete",route(async(req,res)=>{
    const id=req.session.profile.id,password=req.body?.password;
    if(id===OWNER)fail(403,"حساب المالك محمي من الحذف الذاتي.");
    if(typeof password!=="string"||!password||password.length>128||req.body?.confirm!==true)fail(400,"أكّد طلب الحذف بكلمة مرور حسابك.");
    limited("delete-account:"+id,5,600000);
    if(lastRoom(id))fail(409,"غادر الغرفة أولاً ثم اطلب حذف الحساب.");
    const result=await transaction(async c=>{
      const {rows:[record]}=await c.query("SELECT password_hash,delete_after,suspended FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL FOR UPDATE",[id]);
      if(!(await verifyPassword(password,record?.password_hash)))fail(401,"كلمة المرور غير صحيحة.");
      if(record.suspended||record.delete_after)fail(409,"الحساب غير متاح لهذا الإجراء.");
      if(lastRoom(id))fail(409,"غادر الغرفة أولاً ثم اطلب حذف الحساب.");
      const {rows:[updated]}=await c.query("UPDATE aqua_players SET delete_after=now()+($2::int * interval '1 day') WHERE id=$1 RETURNING delete_after",[id,GRACE_DAYS]);
      const {rows:sessions}=await c.query("DELETE FROM aqua_sessions WHERE player_id=$1 RETURNING token_hash",[id]);
      return {deleteAfter:updated.delete_after,sessions};
    });
    for(const s of result.sessions)revoke(s.token_hash);
    res.clearCookie(cookieName,options(req)).json({ok:true,deleteAfter:result.deleteAfter});
  }));
  api.post("/account/logout-all",route(async(req,res)=>{
    const id=req.session.profile.id;limited("logout-all:"+id,5,600000);
    if(req.body?.confirm!==true)fail(400,"أكّد تسجيل الخروج من جميع الأجهزة.");
    const rows=await transaction(async c=>{
      await c.query("SELECT id FROM aqua_players WHERE id=$1 FOR UPDATE",[id]);
      return (await c.query("DELETE FROM aqua_sessions WHERE player_id=$1 RETURNING token_hash",[id])).rows;
    });
    for(const s of rows)revoke(s.token_hash);
    res.clearCookie(cookieName,options(req)).json({ok:true});
  }));
  api.post("/account/password",route(async(req,res)=>{
    const id=req.session.profile.id,{currentPassword,newPassword}=req.body||{};
    if(typeof currentPassword!=="string"||!currentPassword||currentPassword.length>128||typeof newPassword!=="string"||newPassword.length<6||newPassword.length>128||newPassword===currentPassword)fail(400,"اختر كلمة مرور جديدة مختلفة، من 6 إلى 128 حرفاً.");
    limited("change-password:"+id,5,600000);
    const hashes=await transaction(async c=>{
      const {rows:[p]}=await c.query("SELECT password_hash,suspended,delete_after FROM aqua_players WHERE id=$1 FOR UPDATE",[id]);
      if(!(await verifyPassword(currentPassword,p?.password_hash)))fail(401,"كلمة المرور الحالية غير صحيحة.");
      if(p.suspended||p.delete_after)fail(403,"الحساب غير متاح.");
      await c.query("UPDATE aqua_players SET password_hash=$2 WHERE id=$1",[id,await passwordHash(newPassword)]);
      await recovery.invalidate(c,id,{key:true});
      return (await c.query("DELETE FROM aqua_sessions WHERE player_id=$1 RETURNING token_hash",[id])).rows;
    });
    for(const s of hashes)revoke(s.token_hash);
    res.clearCookie(cookieName,options(req)).json({ok:true});
  }));
  api.post("/profile/avatar", route(async(req,res)=>{
    limited("avatar:"+req.session.profile.id,10,600000);
    const avatar=req.body?.avatar;
    const image=require("./avatar-format").decode(avatar);
    if(!image)fail(400,"اختر صورة شخصية صالحة.");
    const result=await pool.query("UPDATE aqua_players SET avatar_jpeg=$2 WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended",[req.session.profile.id,avatar]);
    if(!result.rowCount)fail(401,"سجّل الدخول من جديد.");
    res.sendStatus(204);
  }));
  require("./progression").installProgression(api, { route, fail, limited, notify, transact:transaction });
  require("./community").install(api,{route,fail,limited,notify});
  installPact(api,{route,fail,limited,notify});
  installCity(api,{route,fail,limited,notify,watch});
  dailyAds.installPrivate(api,{database:pool,transact:transaction,route,fail,limited,allowed:adsAllowed});
  require("./bag").installBag(api,{route,fail,limited,notify});
  require("./support")(api, { route, fail, limited, notify });
  require("./admin")(api, { route, fail, limited, moderate, monitor });
  recovery.installPrivate(api,{route,fail,limited,verifyPassword});
  require("./friends")(api, { route, fail, limited, publicId, notify });
  require("./player-services").install(api,{route,fail,limited,notify});
  require("./tournament").install(api,{route,fail,limited,notify,database:pool,transact:transaction});
  api.use((_req, res) => res.sendStatus(404));
  api.use((err, _req, res, _next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.message,...(err.code?{code:err.code}:{}) });
    if (err.code === "23505") return res.status(409).json({ error: "اسم الحساب مستخدم. اختر اسماً آخر." });
    if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: "تعذّرت قراءة الطلب." });
    console.error("Account request", err.code || err.name);
    res.status(503).json({ error: "تعذّر الاتصال بقاعدة البيانات. حاول مجدداً." });
  });
}

module.exports = { getSession, refreshSession, sameOrigin, installApi };
