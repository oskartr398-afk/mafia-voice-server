"use strict";
const { pool, transaction } = require("./database");
const { isOwner } = require("./admin");
const { resolvePublicId, publicIdFor } = require("./identity");
const OWNER = resolvePublicId("AQ-SVQPRO");
const PAGE = 20;
const SIZE = 20;
module.exports = function installSupport(api, { route, fail, limited, notify }) {
  api.use("/support", (req,res,next) => {
    if (!req.session?.profile || req.session.profile.suspended) return res.status(401).json({error:"ادخل إلى اللعبة أولاً."});
    next();
  });
  api.use("/support/inbox", (req,res,next) => isOwner(req.session.profile)
    ? next() : res.status(403).json({error:"هذه المحادثات خاصة بالإدارة."}));
  function target(req) {
    const id = resolvePublicId(req.params.id);
    if (!/^AQ-[0-9A-F]{8}$/.test(id)) fail(400,"معرّف غير صالح.");
    return id;
  }
  async function read(req,res,id,admin) {
    limited("support-read:"+req.session.profile.id,120,60000);
    const before = req.query.before;
    if (before !== undefined && (typeof before !== "string" || !/^[1-9][0-9]{0,17}$/.test(before))) fail(400,"صفحة غير صالحة.");
    const data = await transaction(async client => {
      // Lock the thread so a read cursor cannot skip a concurrently inserted message.
      const thread = await client.query("SELECT player_id FROM aqua_support_threads WHERE player_id=$1 FOR UPDATE",[id]);
      if (!thread.rowCount && admin) fail(404,"المحادثة غير موجودة.");
      const {rows} = await client.query(
        "SELECT id::text, from_admin, topic, body, sent_at FROM aqua_support_messages WHERE player_id=$1 AND ($2::bigint IS NULL OR id<$2::bigint) ORDER BY aqua_support_messages.id DESC LIMIT $3",
        [id,before||null,SIZE+1]);
      const page = rows.slice(0,SIZE);
      if (!before && page.length) {
        const col = admin ? "owner_read_through" : "player_read_through";
        await client.query("UPDATE aqua_support_threads SET "+col+"=GREATEST("+col+",$2::bigint) WHERE player_id=$1",[id,page[0].id]);
      }
      return {messages:page.reverse(),hasMore:rows.length>SIZE};
    });
    res.json(data);
  }
  async function write(req,res,id,admin) {
    limited("support-write:"+req.session.profile.id,20,60000);
    const {body,topic,clientId} = req.body||{};
    if (typeof body !== "string" || !body.trim() || body.trim().length>1500) fail(400,"اكتب رسالة من ١ إلى ١٥٠٠ حرف.");
    if (!["support","bug"].includes(topic)) fail(400,"اختر نوع الرسالة.");
    if (typeof clientId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) fail(400,"معرّف الرسالة غير صالح.");
    const inserted = await transaction(async client => {
      if (!admin) await client.query("INSERT INTO aqua_support_threads(player_id) VALUES($1) ON CONFLICT DO NOTHING",[id]);
      const thread = await client.query("SELECT player_id FROM aqua_support_threads WHERE player_id=$1 FOR UPDATE",[id]);
      if (!thread.rowCount) fail(404,"المحادثة غير موجودة.");
      const result = await client.query("INSERT INTO aqua_support_messages(player_id,from_admin,topic,client_id,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",[id,admin,topic,clientId,body.trim()]);
      if (result.rowCount) await client.query("UPDATE aqua_support_threads SET updated_at=now() WHERE player_id=$1",[id]);
      if(result.rowCount&&admin)await require("./audit-log").record(client,{actor:OWNER,target:id,action:"support_reply",after:{topic}});
      return result.rowCount;
    });
    if (inserted) notify(admin?id:OWNER,{type:"support_changed"});
    res.sendStatus(204);
  }
  api.get("/support/me",route((req,res)=>read(req,res,req.session.profile.id,false)));
  api.post("/support/me",route((req,res)=>write(req,res,req.session.profile.id,false)));
  api.get("/support/unread",route(async (req,res)=>{
    const profile=req.session.profile;
    limited("support-unread:"+profile.id,120,60000);
    const query=isOwner(profile)
      ? pool.query("SELECT count(*)::int AS unread FROM aqua_support_threads t WHERE EXISTS(SELECT 1 FROM aqua_support_messages m WHERE m.player_id=t.player_id AND NOT m.from_admin AND m.id>t.owner_read_through)")
      : pool.query("SELECT count(*)::int AS unread FROM aqua_support_messages m JOIN aqua_support_threads t USING(player_id) WHERE m.player_id=$1 AND m.from_admin AND m.id>t.player_read_through",[profile.id]);
    res.json((await query).rows[0]);
  }));
  api.get("/support/inbox",route(async (req,res)=>{
    limited("support-read:"+OWNER,120,60000);
    const page=typeof req.query.page==="string"&&/^\d{1,5}$/.test(req.query.page)?Number(req.query.page):0;
    const {rows}=await pool.query(
      "SELECT t.player_id AS id,p.name,(p.login_name IS NOT NULL) AS registered,t.updated_at,l.topic, left(l.body,100) AS preview, (SELECT count(*)::int FROM aqua_support_messages m WHERE m.player_id=t.player_id AND NOT m.from_admin AND m.id>t.owner_read_through) AS unread FROM aqua_support_threads t JOIN aqua_players p ON p.id=t.player_id JOIN LATERAL (SELECT topic,body FROM aqua_support_messages WHERE player_id=t.player_id ORDER BY id DESC LIMIT 1) l ON true ORDER BY t.updated_at DESC,t.player_id LIMIT $1 OFFSET $2",
      [PAGE+1,page*PAGE]);
    res.json({threads:rows.slice(0,PAGE).map(t=>({...t,publicId:publicIdFor(t.id)})),page,hasMore:rows.length>PAGE});
  }));
  api.get("/support/inbox/:id",route((req,res)=>read(req,res,target(req),true)));
  api.post("/support/inbox/:id",route((req,res)=>write(req,res,target(req),true)));
};
