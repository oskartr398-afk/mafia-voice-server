"use strict";
const {pool,transaction}=require("./database");
const {resolvePublicId,publicIdFor}=require("./identity");
const notifyRules=require("./notification-rules");
async function record(id,kind,peer){
 if(!pool)return;
 try{await pool.query("INSERT INTO aqua_notifications(player_id,kind,peer_id) VALUES($1,$2,$3)",[id,kind,peer]);}catch(e){console.error("Notification",e.code||e.name);}
}
function install(api,{route,fail,limited,notify,database=pool,transact=transaction}){
 const account=req=>req.session.profile.id;
 let cachedPodium=null,podiumAt=0,podiumMonth="";
 function podiumSnapshot(){
  const month=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Dubai",year:"numeric",month:"numeric"}).format(new Date());
  if(cachedPodium&&podiumMonth===month&&Date.now()-podiumAt<60*60*1000)return cachedPodium;
  podiumMonth=month;podiumAt=Date.now();cachedPodium=require("./community").seasonPodium(transact).catch(e=>{cachedPodium=null;throw e;});return cachedPodium;
 }
 const today="(now() AT TIME ZONE 'Asia/Dubai')::date";
 api.post("/usage",route(async(req,res)=>{
  const {page,event}=req.body||{};limited("usage:"+account(req),120,60000);
  if(!require("./public/usage-analytics").valid(page,event))fail(400,"إحصاء غير صالح.");
  await database.query(`INSERT INTO aqua_usage_daily(day,page,views,exits) VALUES((now() AT TIME ZONE 'UTC')::date,$1,$2,$3)
   ON CONFLICT(day,page) DO UPDATE SET views=aqua_usage_daily.views+excluded.views,exits=aqua_usage_daily.exits+excluded.exits`,[page,event==="view"?1:0,event==="exit"?1:0]);
  res.sendStatus(204);
 }));
 api.get("/blocks",route(async(req,res)=>{
  const id=account(req);limited("blocks:"+id,40,60000);
  const q=await database.query("SELECT p.id,p.name FROM aqua_blocks b JOIN aqua_players p ON p.id=b.target_id WHERE b.owner_id=$1 ORDER BY b.created_at DESC",[id]);
  res.json({players:q.rows.map(p=>({name:p.name,publicId:publicIdFor(p.id)}))});
 }));
 api.post("/blocks",route(async(req,res)=>{
  const id=account(req),target=resolvePublicId(req.body?.target||""),action=req.body?.action;
  if(!/^AQ-[0-9A-F]{8}$/.test(target)||target===id||!["block","unblock"].includes(action))fail(400,"اختر معرّف لاعب صالحاً.");
  limited("block-change:"+id,25,60000);
  await transact(async c=>{
   if(action==="unblock"){await c.query("DELETE FROM aqua_blocks WHERE owner_id=$1 AND target_id=$2",[id,target]);return;}
   const p=await c.query("SELECT 1 FROM aqua_players WHERE id=$2 AND login_name IS NOT NULL AND id<>$1",[id,target]);
   if(!p.rowCount)fail(404,"اللاعب غير موجود.");
   await c.query("INSERT INTO aqua_blocks(owner_id,target_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,target]);
   await c.query("DELETE FROM aqua_friends WHERE first_id=least($1::text,$2::text) AND second_id=greatest($1::text,$2::text)",[id,target]);
   await c.query("DELETE FROM aqua_notifications WHERE (player_id=$1 AND peer_id=$2) OR (player_id=$2 AND peer_id=$1)",[id,target]);
  });
  for(const [who,peer] of [[id,target],[target,id]]){notify(who,{type:"blocks_changed",peer});notify(who,{type:"friends_changed",peer});}
  res.json({ok:true});
 }));
 api.get("/notifications",route(async(req,res)=>{
  const id=account(req);limited("inbox:"+id,45,60000);
  const pref=notifyRules.preferences((await database.query("SELECT notification_prefs FROM aqua_players WHERE id=$1",[id])).rows[0]?.notification_prefs);
  const enabled=notifyRules.KINDS.filter(k=>pref[k]);
  const [events,counts,podium]=await Promise.all([
   database.query(`SELECT n.id,n.kind,n.created_at,n.read_at,p.name FROM aqua_notifications n LEFT JOIN aqua_players p ON p.id=n.peer_id
    WHERE n.player_id=$1 AND n.kind=ANY($2::text[]) AND n.created_at>now()-interval '30 days' AND (n.peer_id IS NULL OR NOT EXISTS(SELECT 1 FROM aqua_blocks b WHERE (b.owner_id=$1 AND b.target_id=n.peer_id) OR (b.owner_id=n.peer_id AND b.target_id=$1))) ORDER BY n.id DESC LIMIT 30`,[id,enabled]),
   database.query(`SELECT
    (SELECT count(*)::int FROM aqua_friends WHERE (first_id=$1 OR second_id=$1) AND NOT accepted AND requested_by<>$1) AS friends,
    (SELECT count(*)::int FROM aqua_support_messages m JOIN aqua_support_threads t ON t.player_id=m.player_id WHERE m.player_id=$1 AND m.from_admin AND m.id>t.player_read_through) AS support,
    (SELECT count(*)::int FROM aqua_announcements a WHERE a.deliverable AND NOT EXISTS(SELECT 1 FROM aqua_announcement_reads r WHERE r.player_id=$1 AND r.announcement_id=a.id)) AS announcements,
    (SELECT NOT coalesce(daily_reward_date=${today},false) FROM aqua_players WHERE id=$1) AS daily`,[id]),
   podiumSnapshot()
  ]);
  const rank=podium.rows.find(p=>p.id===id);
  const claimed=rank?await database.query("SELECT 1 FROM aqua_achievement_claims WHERE player_id=$1 AND achievement=$2",[id,"podium:"+new Date(podium.start).toISOString()]):null;
  const c=counts.rows[0]||{},pending=[];
  if(c.friends)pending.push({kind:"friends",count:c.friends});
  if(c.support)pending.push({kind:"support",count:c.support});
  if(c.announcements)pending.push({kind:"announcements",count:c.announcements});
  if(c.daily)pending.push({kind:"daily",count:1});
  if(rank&&!claimed.rowCount)pending.push({kind:"season",count:1});
  res.json({events:events.rows,pending:pending.filter(p=>pref[p.kind]),unread:events.rows.filter(e=>!e.read_at).length,preferences:pref});
 }));
 api.post("/notifications/preferences",route(async(req,res)=>{
  const id=account(req),raw=req.body?.preferences;limited("notification-prefs:"+id,20,60000);
  if(!notifyRules.valid(raw))fail(400,"خيارات الإشعارات غير صالحة.");
  const pref=(await database.query("UPDATE aqua_players SET notification_prefs=notification_prefs||$2::jsonb WHERE id=$1 RETURNING notification_prefs",[id,JSON.stringify(raw)])).rows[0]?.notification_prefs;
  res.json({preferences:notifyRules.preferences(pref)});
 }));
 api.post("/notifications/read",route(async(req,res)=>{
  const id=account(req);limited("inbox-read:"+id,20,60000);
  await database.query("UPDATE aqua_notifications SET read_at=now() WHERE player_id=$1 AND read_at IS NULL",[id]);res.json({ok:true});
 }));
}
module.exports={install,record};
