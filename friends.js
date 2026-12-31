const maskChat = require("./moderation");
const { pool } = require("./database");
const { resolvePublicId, publicIdFor } = require("./identity");
const { cosmeticsFor } = require("./progression");
const {pactProfile}=require("./pact");
const {cityProfile}=require("./city");
const search=require("./public/search-rules");

module.exports = function installFriends(api, { route, fail, limited, publicId, notify }) {
  const pair = "first_id=least($1::text,$2::text) AND second_id=greatest($1::text,$2::text)";
  const unblocked="NOT EXISTS(SELECT 1 FROM aqua_blocks b WHERE (b.owner_id=$1 AND b.target_id=$2) OR (b.owner_id=$2 AND b.target_id=$1))";
  async function checkBlock(ids){const q=await pool.query("SELECT 1 WHERE "+unblocked,ids);if(!q.rowCount)fail(403,"التواصل مع هذا اللاعب غير متاح.");}
  function participants(req) {
    const me = req.session.profile.id;
    const peer = resolvePublicId(req.params.id);
    if (!publicId.test(peer)) fail(400, "أدخل معرّف اللاعب كاملاً مثل AQ-1234ABCD.");
    if (peer === me) fail(400, "هذا معرّفك أنت.");
    return [me, peer];
  }
  async function requireFriend(ids) {
    const { rowCount } = await pool.query("SELECT 1 FROM aqua_friends WHERE " + pair + " AND accepted AND "+unblocked, ids);
    if (!rowCount) fail(403, "تفتح المحادثة بعد قبول طلب الصداقة.");
  }
  function changed(ids, type) { for (const id of ids) notify(id, { type, peer: ids.find(other => other !== id) }); }

  api.get("/players/search",route(async(req,res)=>{
    const me=req.session.profile.id,q=search.normalize(typeof req.query.q==="string"?req.query.q.slice(0,40):"");
    if(q.length<2)fail(400,"أدخل حرفين على الأقل من اسم اللاعب.");limited("player-search:"+me,30,60000);
    const result=await pool.query(`SELECT p.id,p.name,f.accepted,f.requested_by FROM aqua_players p LEFT JOIN aqua_friends f
      ON f.first_id=least($1::text,p.id) AND f.second_id=greatest($1::text,p.id)
      WHERE p.id<>$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL
      AND strpos(${search.sql("p.name")},$2)>0 AND NOT EXISTS(SELECT 1 FROM aqua_blocks b WHERE (b.owner_id=$1 AND b.target_id=p.id) OR (b.owner_id=p.id AND b.target_id=$1))
      ORDER BY (${search.sql("p.name")}=$2) DESC,p.name,p.id LIMIT 15`,[me,q]);
    res.json({players:result.rows.map(p=>({id:p.id,name:p.name,publicId:publicIdFor(p.id),relation:p.accepted?"friend":p.requested_by===me?"outgoing":p.requested_by?"incoming":"none"}))});
  }));
  api.get("/players/:id", route(async (req, res) => {
    limited("search:" + req.session.profile.id, 60, 60000);
    const ids = participants(req);
    const { rows } = await pool.query(`SELECT p.id, p.name, p.xp, p.wins, p.losses, p.avatar_jpeg, p.frame_style, p.bag_frame, p.bag_ring, p.bag_title, p.bag_entry, p.royal_vip, c.name AS clan_name,c.emblem AS clan_emblem, f.requested_by, f.accepted
      FROM aqua_players p LEFT JOIN aqua_friends f ON ${pair}
      LEFT JOIN aqua_clan_members m ON m.player_id=p.id LEFT JOIN aqua_clans c ON c.id=m.clan_id
      WHERE p.id=$2 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL AND ${unblocked}`, ids);
    if (!rows.length) fail(404, "ما لقينا حساب بهالمعرّف. تأكّد من الرمز مع صاحبك.");
    const { id, name, accepted, requested_by, xp, wins, losses, avatar_jpeg } = rows[0];
    const royal = publicIdFor(id) === "AQ-SVQPRO" ? { royalProfile: { xp, wins, losses } } : {};
    const tournamentAward=await require("./tournament").awardFor(pool,id);
    const selected=cosmeticsFor(rows[0]);
    const selectedExtras={...(selected.ringStyle&&selected.ringStyle!==selected.frameStyle?{ringStyle:selected.ringStyle}:{}),...(selected.entryStyle!==selected.frameStyle?{entryStyle:selected.entryStyle}:{}),...(selected.titleStyle?{titleStyle:selected.titleStyle}:{})};
    res.json({ id, publicId: publicIdFor(id), name, profile:{xp,wins,losses,...(tournamentAward?{tournamentAward}:{}),pact:await pactProfile(pool,id),city:await cityProfile(pool,id),royalVip:rows[0].royal_vip===true,avatar:avatar_jpeg||null,frameStyle:selected.frameStyle,...selectedExtras, family:rows[0].clan_name?{name:rows[0].clan_name,emblem:rows[0].clan_emblem}:null}, ...royal, relation: accepted ? "friend" : requested_by === ids[0] ? "outgoing" : requested_by ? "incoming" : "none" });
  }));
  api.get("/players/:id/avatar", route(async(req,res)=>{
    const id=resolvePublicId(req.params.id);
    if(!publicId.test(id))return res.sendStatus(404);
    limited("avatar-read:"+req.session.profile.id,240,60000);
    const {rows}=await pool.query("SELECT avatar_jpeg FROM aqua_players p WHERE p.id=$2 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL AND "+unblocked,[req.session.profile.id,id]);
    if(!rows.length)return res.sendStatus(404);
    const avatar=rows[0]?.avatar_jpeg;
    if(!avatar){if(publicIdFor(id)==="AQ-SVQPRO")return res.redirect(302,"/svqpro-royal-cover-v2.png");return res.sendStatus(204);}
    res.set("Cache-Control","private, max-age=60");
    const image=require("./avatar-format").decode(avatar);
    if(!image)return res.sendStatus(204);
    res.type(image.mime).send(image.bytes);
  }));
  api.get("/friends", route(async (req, res) => {
    const me = req.session.profile.id;
    const { rows } = await pool.query(`SELECT p.id,p.name,f.requested_by,f.accepted FROM aqua_friends f
      JOIN aqua_players p ON p.id=CASE WHEN f.first_id=$1 THEN f.second_id ELSE f.first_id END
      WHERE (f.first_id=$1 OR f.second_id=$1) AND NOT EXISTS(SELECT 1 FROM aqua_blocks b WHERE (b.owner_id=$1 AND b.target_id=p.id) OR (b.owner_id=p.id AND b.target_id=$1)) ORDER BY p.name,p.id`, [me]);
    const result = { friends: [], incoming: [], outgoing: [] };
    for (const row of rows) {
      const group = row.accepted ? "friends" : row.requested_by === me ? "outgoing" : "incoming";
      result[group].push({ id: row.id, publicId: publicIdFor(row.id), name: row.name });
    }
    res.json(result);
  }));
  api.post("/friends/:id/request", route(async (req, res) => {
    const ids = participants(req);
    limited("request:" + ids[0], 30, 600000);await checkBlock(ids);
    const result = await pool.query(`INSERT INTO aqua_friends(first_id,second_id,requested_by)
      SELECT least($1::text,$2::text), greatest($1::text,$2::text), $1
      FROM aqua_players WHERE id=$2 AND login_name IS NOT NULL AND NOT suspended AND delete_after IS NULL AND ${unblocked} ON CONFLICT DO NOTHING`, ids);
    if (!result.rowCount) {
      const existing = await pool.query("SELECT 1 FROM aqua_friends WHERE " + pair, ids);
      if (!existing.rowCount) fail(404, "لم نعثر على هذا اللاعب.");
    } else changed(ids, "friends_changed");
    res.sendStatus(204);
  }));
  api.post("/friends/:id/:decision", route(async (req, res) => {
    const ids = participants(req);
    const decision = req.params.decision;
    if(decision==="accept")await checkBlock(ids);
    const statements = {
      accept: "UPDATE aqua_friends SET accepted=true WHERE " + pair + " AND NOT accepted AND requested_by=$2 AND "+unblocked,
      decline: "DELETE FROM aqua_friends WHERE " + pair + " AND NOT accepted AND requested_by=$2",
      cancel: "DELETE FROM aqua_friends WHERE " + pair + " AND NOT accepted AND requested_by=$1"
    };
    if (!Object.hasOwn(statements, decision)) fail(404, "إجراء غير معروف.");
    const { rowCount } = await pool.query(statements[decision], ids);
    if (!rowCount) fail(409, "تغيّرت حالة طلب الصداقة. حدّث القائمة.");
    changed(ids, "friends_changed");
    res.sendStatus(204);
  }));

  api.get("/messages/:id", route(async (req, res) => {
    const ids = participants(req);
    await requireFriend(ids);
    const before = req.query.before;
    if (before !== undefined && (typeof before !== "string" || !/^[1-9][0-9]{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n))
      fail(400, "مرجع الرسالة غير صالح.");
    const { rows } = await pool.query(`SELECT id,sender_id AS sender,body,sent_at AS at FROM aqua_messages
      WHERE least(sender_id,recipient_id)=least($1::text,$2::text)
      AND greatest(sender_id,recipient_id)=greatest($1::text,$2::text)
      AND ($3::bigint IS NULL OR id < $3) ORDER BY id DESC LIMIT 21`, [...ids, before || null]);
    res.json({ hasMore: rows.length > 20, messages: rows.slice(0, 20).reverse().map(m => ({ ...m, body: maskChat(m.body) })) });
  }));
  api.post("/messages/:id", route(async (req, res) => {
    const ids = participants(req);
    const body = typeof req.body?.text === "string" ? maskChat(req.body.text.trim()) : "";
    const nonce = req.body?.clientId;
    if (!body || body.length > 500 || typeof nonce !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(nonce))
      fail(400, "اكتب رسالة من ١ إلى ٥٠٠ حرف.");
    await requireFriend(ids);
    limited("dm:" + ids[0], 60, 60000);
    const result = await pool.query(`INSERT INTO aqua_messages(sender_id,recipient_id,client_id,body)
      SELECT $1,$2,$3::uuid,$4 WHERE ${unblocked} ON CONFLICT(sender_id,client_id) DO NOTHING RETURNING id`, [...ids, nonce, body]);
    if (result.rowCount) {await require("./player-services").record(ids[1],"message",ids[0]);changed(ids, "messages_changed");}
    else {
      const same = await pool.query("SELECT id FROM aqua_messages WHERE sender_id=$1 AND recipient_id=$2 AND client_id=$3 AND body=$4", [...ids, nonce, body]);
      if (!same.rowCount) fail(409, "أعد إرسال الرسالة.");
    }
    res.sendStatus(204);
  }));
};
