"use strict";
const { pool, transaction } = require("./database");
const { resolvePublicId, publicIdFor } = require("./identity");

const OWNER_ID = resolvePublicId("AQ-SVQPRO");
const ID_PATTERN = /^AQ-[0-9A-F]{8}$/;
const PAGE_SIZE = 50;
function isOwner(profile) {
  return profile?.registered === true && profile.id === OWNER_ID && !profile.suspended;
}
function installAdmin(api, { route, fail, limited, moderate }) {
  // Every request, including the write endpoint, independently checks the server-side session.
  api.use("/admin", (req, res, next) => isOwner(req.session?.profile)
    ? next() : res.status(403).json({ error: "هذه اللوحة خاصة بصاحب اللعبة." }));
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
        WHERE $1='' OR strpos(lower(name), lower($1))>0 OR strpos(lower(id), lower($1))>0 OR id=$2
        ORDER BY id LIMIT $3 OFFSET $4`, [q, lookup, PAGE_SIZE + 1, page * PAGE_SIZE])
    ]);
    res.json({
      counts: totals.rows[0],
      players: result.rows.slice(0, PAGE_SIZE).map(p => ({
        ...p, publicId: publicIdFor(p.id), owner: p.id === OWNER_ID
      })),
      page, hasMore: result.rows.length > PAGE_SIZE
    });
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
      const result = await client.query(
        "UPDATE aqua_players SET " + statements[action] + " WHERE id=$1 RETURNING play_banned,suspended", [id]);
      if (!result.rows.length) fail(404, "الحساب غير موجود.");
      if (action === "suspend") await client.query("DELETE FROM aqua_sessions WHERE player_id=$1", [id]);
      await client.query("INSERT INTO aqua_admin_actions(actor_id,target_id,action) VALUES ($1,$2,$3)", [OWNER_ID,id,action]);
      return result.rows[0];
    });
    moderate(id, flags);
    res.json({ id, ...flags });
  }));
}
module.exports = Object.assign(installAdmin, { isOwner });
