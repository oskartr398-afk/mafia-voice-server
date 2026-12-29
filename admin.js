"use strict";
const { pool, transaction } = require("./database");
const { resolvePublicId, publicIdFor } = require("./identity");
const search=require("./public/search-rules");

const OWNER_ID = resolvePublicId("AQ-SVQPRO");
const ID_PATTERN = /^AQ-[0-9A-F]{8}$/;
const PAGE_SIZE = 20;
function isOwner(profile) {
  return profile?.registered === true && profile.id === OWNER_ID && !profile.suspended;
}
function installAdmin(api, { route, fail, limited, moderate, monitor }) {
  // Every request, including the write endpoint, independently checks the server-side session.
  api.use("/admin", (req, res, next) => isOwner(req.session?.profile)
    ? next() : res.status(403).json({ error: "هذه اللوحة خاصة بصاحب اللعبة." }));
  api.get("/admin/server-monitor",route(async(req,res)=>{
    limited("admin-monitor:"+OWNER_ID,12,60000);
    if(!monitor)fail(503,"مراقبة السيرفر غير متاحة.");
    res.set("Cache-Control","no-store").json(await monitor.report());
  }));
  api.get("/admin/players", route(async (req, res) => {
    limited("admin-list:" + OWNER_ID, 120, 60000);
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 40) : "";
    const page = typeof req.query.page === "string" && /^\d{1,6}$/.test(req.query.page)
      ? Number(req.query.page) : 0;
    const lookup = resolvePublicId(q);
    const [totals, result] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE login_name IS NOT NULL)::int AS registered,
        count(*) FILTER (WHERE login_name IS NULL)::int AS guests,
        count(*) FILTER (WHERE play_banned)::int AS banned,
        count(*) FILTER (WHERE suspended)::int AS suspended FROM aqua_players`),
      pool.query(`SELECT id, name, (login_name IS NOT NULL) AS registered,
        xp, wins, losses, play_banned, suspended
        FROM aqua_players
        WHERE $1='' OR strpos(${search.sql("name")}, $1)>0 OR strpos(lower(id), $1)>0 OR id=$2
        ORDER BY id LIMIT $3 OFFSET $4`, [search.normalize(q), lookup, PAGE_SIZE + 1, page * PAGE_SIZE])
    ]);
    res.json({
      counts: totals.rows[0],
      players: result.rows.slice(0, PAGE_SIZE).map(p => ({
        ...p, publicId: publicIdFor(p.id), owner: p.id === OWNER_ID
      })),
      page, hasMore: result.rows.length > PAGE_SIZE
    });
  }));
  api.get("/admin/players-export.csv",route(async(req,res)=>{
    limited("admin-export:"+OWNER_ID,5,60000);
    const result=await pool.query("SELECT id,name,xp,wins,losses,play_banned,suspended,delete_after FROM aqua_players WHERE login_name IS NOT NULL ORDER BY id LIMIT 10000");
    res.set({"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=mafia-aqua-players.csv","Cache-Control":"no-store"}).send(require("./admin-export").playersCsv(result.rows));
  }));
  api.get("/admin/maintenance",route(async(req,res)=>{res.json(require("./maintenance").get());}));
  api.post("/admin/maintenance",route(async(req,res)=>{
    const {enabled,message}=req.body||{};limited("maintenance:"+OWNER_ID,15,60000);
    if(typeof enabled!=="boolean"||typeof message!=="string"||message.length>240)fail(400,"إعدادات الصيانة غير صالحة.");
    res.json(await require("./maintenance").change(transaction,OWNER_ID,enabled,message.trim()));
  }));
  api.get("/admin/usage",route(async(req,res)=>{
    limited("admin-usage:"+OWNER_ID,30,60000);
    const result=await pool.query("SELECT page,sum(views)::text AS views,sum(exits)::text AS exits FROM aqua_usage_daily WHERE day>=(now() AT TIME ZONE 'UTC')::date-29 GROUP BY page ORDER BY sum(views) DESC,page");
    res.json({days:30,pages:result.rows.map(x=>({...x,views:Number(x.views),exits:Number(x.exits)}))});
  }));
  api.get("/admin/audit",route(async(req,res)=>{
    const page=/^\d{1,5}$/.test(String(req.query.page||""))?Number(req.query.page):0;limited("admin-audit:"+OWNER_ID,60,60000);
    const result=await pool.query("SELECT id::text,actor_id,target_ref,action,before_state,after_state,created_at FROM aqua_audit_log ORDER BY id DESC LIMIT 21 OFFSET $1",[page*20]);
    res.json({entries:result.rows.slice(0,20).map(r=>({...r,actor_id:publicIdFor(r.actor_id),target_ref:publicIdFor(r.target_ref)})),page,hasMore:result.rows.length>20});
  }));
  api.post("/admin/players/:id/moderate", route(async (req, res) => {
    limited("admin-write:" + OWNER_ID, 60, 60000);
    const id = resolvePublicId(req.params.id);
    if (!ID_PATTERN.test(id)) fail(400, "معرّف اللاعب غير صالح.");
    if (id === OWNER_ID) fail(403, "لا يمكن حظر حساب المالك.");
    const action = req.body?.action;
    const statements = {
      ban_play: "play_banned=true", unban_play: "play_banned=false",
      suspend: "suspended=true", restore: "suspended=false"
    };
    if (!Object.hasOwn(statements, action)) fail(400, "الإجراء غير صالح.");
    const flags = await transaction(async client => {
      const {rows:[before]}=await client.query("SELECT play_banned,suspended FROM aqua_players WHERE id=$1 FOR UPDATE",[id]);
      const result = await client.query(
        "UPDATE aqua_players SET " + statements[action] + " WHERE id=$1 RETURNING play_banned,suspended", [id]);
      if (!result.rows.length) fail(404, "الحساب غير موجود.");
      if (action === "suspend") await client.query("DELETE FROM aqua_sessions WHERE player_id=$1", [id]);
      const legacy=await client.query("INSERT INTO aqua_admin_actions(actor_id,target_id,action) VALUES ($1,$2,$3) RETURNING id", [OWNER_ID,id,action]);
      await require("./audit-log").record(client,{actor:OWNER_ID,target:id,action,before,after:result.rows[0],legacyId:legacy.rows[0].id});
      return result.rows[0];
    });
    moderate(id, flags);
    res.json({ id, ...flags });
  }));
}
module.exports = Object.assign(installAdmin, { isOwner });
