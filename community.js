"use strict";
const crypto=require("node:crypto");
const {pool,transaction}=require("./database");
const {publicIdFor,resolvePublicId}=require("./identity");
const {isOwner}=require("./admin");
const {cosmeticsFor}=require("./progression");
const maskChat=require("./moderation");
const {seasonTier}=require("./competition-extras");
const ACHIEVEMENTS=[
 {key:"first",name:"أول انتصار",metric:"wins",required:1,xp:50},
 {key:"master",name:"العقل المدبر",metric:"wins",required:10,xp:250},
 {key:"veteran",name:"أسطورة المدينة",metric:"games",required:30,xp:500},
 {key:"star",name:"نجم الطاولة",metric:"mvps",required:3,xp:300}
];
const SEASON="(date_trunc('month',now() AT TIME ZONE 'Asia/Dubai') AT TIME ZONE 'Asia/Dubai')";
const nextSeason="((date_trunc('month',now() AT TIME ZONE 'Asia/Dubai')+interval '1 month') AT TIME ZONE 'Asia/Dubai')";
const prevSeason="((date_trunc('month',now() AT TIME ZONE 'Asia/Dubai')-interval '1 month') AT TIME ZONE 'Asia/Dubai')";
const tally="count(*) FILTER (WHERE NOT r.abandoned AND r.won)::int*3+count(*) FILTER (WHERE NOT r.abandoned AND NOT r.won)::int";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHAT_LIMIT=50;
const unreadAnnouncementQuery="SELECT a.id,a.body,a.created_at FROM aqua_announcements a WHERE a.deliverable AND NOT EXISTS (SELECT 1 FROM aqua_announcement_reads r WHERE r.player_id=$1 AND r.announcement_id=a.id) ORDER BY a.id ASC LIMIT 1";
function seasonRankQuery(){return `WITH scores AS (SELECT p.id,p.name,${tally} AS points,count(*) FILTER(WHERE r.won AND NOT r.abandoned)::int AS wins FROM aqua_results r JOIN aqua_players p ON p.id=r.player_id WHERE r.finished_at>=${SEASON} AND r.finished_at<${nextSeason} AND NOT p.suspended AND NOT p.play_banned AND NOT r.abandoned GROUP BY p.id,p.name), ranked AS (SELECT *,row_number() OVER (ORDER BY points DESC,wins DESC,id)::int AS rank FROM scores) SELECT * FROM ranked WHERE rank<=30 OR id=$1 ORDER BY rank`; }
function cleanText(v,max){return typeof v==="string"?Array.from(maskChat(Array.from(v.normalize("NFKC").trim().replace(/\s+/g," ")).slice(0,max).join(""))).slice(0,max).join(""):"";}
function clanName(v){const n=cleanText(v,25);return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{2,24}$/u.test(n)?n:null;}
// Freeze the previous month's podium once, using database time in Dubai.
async function seasonPodium(transact=transaction){
 return transact(async c=>{
  const dates=(await c.query(`SELECT to_char((${prevSeason} AT TIME ZONE 'Asia/Dubai')::date,'YYYY-MM-DD') AS season,${SEASON} AS start`)).rows[0];
  await c.query("SELECT pg_advisory_xact_lock(270029)");
  const closed=await c.query("INSERT INTO aqua_closed_seasons(season) VALUES($1) ON CONFLICT DO NOTHING",[dates.season]);
  if(closed.rowCount){
   const q=await c.query(`SELECT p.id,${tally} AS points,count(*) FILTER(WHERE r.won AND NOT r.abandoned)::int AS wins FROM aqua_results r JOIN aqua_players p ON p.id=r.player_id WHERE r.finished_at>=${prevSeason} AND r.finished_at<${SEASON} AND NOT r.abandoned AND NOT p.suspended AND NOT p.play_banned GROUP BY p.id ORDER BY points DESC,wins DESC,p.id LIMIT 3`);
   for(const [i,p] of q.rows.entries())await c.query("INSERT INTO aqua_season_podium(season,rank,player_id,points,wins) VALUES($1,$2,$3,$4,$5)",[dates.season,i+1,p.id,p.points,p.wins]);
  }
  const q=await c.query("SELECT rank,player_id AS id,points,wins FROM aqua_season_podium WHERE season=$1 ORDER BY rank",[dates.season]);
  return {rows:q.rows,start:dates.start,season:dates.season};
 });
}
function install(api,{route,fail,limited,notify,database=pool,transact=transaction}){
 const idof=req=>req.session.profile.id;
 const owner=req=>{if(!isOwner(req.session.profile))fail(403,"هذه اللوحة خاصة بالمطور.");};
 api.get("/community",route(async(req,res)=>{
  const id=idof(req);limited("community:"+id,40,60000);
  const [period,leaders,clans,mine,stats,claimed,announcement,podium]=await Promise.all([
   database.query(`SELECT ${SEASON} AS start,${nextSeason} AS end`),
   database.query(seasonRankQuery(),[id]),
   database.query(`SELECT c.id,c.name,c.emblem,c.owner_id,count(DISTINCT m.player_id)::int AS members,coalesce(${tally},0)::int AS points FROM aqua_clans c LEFT JOIN aqua_clan_members m ON m.clan_id=c.id LEFT JOIN aqua_players p ON p.id=m.player_id AND NOT p.suspended AND NOT p.play_banned LEFT JOIN aqua_results r ON r.player_id=p.id AND r.finished_at>=greatest(m.joined_at,${SEASON}) GROUP BY c.id ORDER BY points DESC,c.created_at LIMIT 50`),
   database.query("SELECT c.id,c.name,c.emblem,c.owner_id FROM aqua_clan_members m JOIN aqua_clans c ON c.id=m.clan_id WHERE m.player_id=$1",[id]),
   database.query("SELECT count(*) FILTER(WHERE won AND NOT abandoned)::int AS wins,count(*) FILTER(WHERE NOT abandoned)::int AS games,count(*) FILTER(WHERE mvp AND NOT abandoned)::int AS mvps FROM aqua_results WHERE player_id=$1",[id]),
   database.query("SELECT achievement FROM aqua_achievement_claims WHERE player_id=$1",[id]),
   database.query(unreadAnnouncementQuery,[id]),
   seasonPodium(transact)
  ]);
  const membership=mine.rows[0]||null;
  let members=[];
  if(membership){const q=await database.query("SELECT p.id,p.name,m.joined_at FROM aqua_clan_members m JOIN aqua_players p ON p.id=m.player_id WHERE m.clan_id=$1 ORDER BY m.joined_at,p.id",[membership.id]);members=q.rows.map(p=>({name:p.name,publicId:publicIdFor(p.id),owner:p.id===membership.owner_id,self:p.id===id}));}
  const claims=new Set(claimed.rows.map(x=>x.achievement)),metric=stats.rows[0];
  const priorRank=podium.rows.find(p=>p.id===id)?.rank||0;
  const podiumKey="podium:"+new Date(podium.start).toISOString();
  const seasonReward=priorRank?{rank:priorRank,xp:[800,500,300][priorRank-1],claimed:claims.has(podiumKey)}:null;
  res.json({season:period.rows[0],seasonReward,myRank:leaders.rows.find(p=>p.id===id)?.rank||null,myTier:seasonTier(leaders.rows.find(p=>p.id===id)?.points),leaders:leaders.rows.filter(p=>p.rank<=30).map(p=>({rank:p.rank,name:p.name,publicId:publicIdFor(p.id),points:p.points,wins:p.wins,tier:seasonTier(p.points),self:p.id===id})),clans:clans.rows.map(c=>({id:c.id,name:c.name,emblem:c.emblem,members:c.members,points:c.points})),membership:membership&&{id:membership.id,name:membership.name,emblem:membership.emblem,owner:membership.owner_id===id,members},achievements:ACHIEVEMENTS.map(a=>({...a,progress:metric[a.metric],claimed:claims.has(a.key),ready:metric[a.metric]>=a.required&&!claims.has(a.key)})),announcement:announcement.rows[0]||null,admin:isOwner(req.session.profile)});
 }));
 api.post("/community/clans",route(async(req,res)=>{
  const id=idof(req);limited("clan:"+id,8,60000);
  const action=req.body?.action,name=clanName(req.body?.name),emblem=["♠","♛","◆","♜"].includes(req.body?.emblem)?req.body.emblem:"♠";
  await transact(async c=>{
   // A serial lock keeps joins, capacity and owner changes consistent across requests.
   await c.query("SELECT pg_advisory_xact_lock(270028)");
   const old=(await c.query("SELECT m.clan_id,c.owner_id FROM aqua_clan_members m JOIN aqua_clans c ON c.id=m.clan_id WHERE m.player_id=$1",[id])).rows[0];
   if(action==="leave"){
    if(!old)fail(409,"أنت لست ضمن عائلة.");
    await c.query("DELETE FROM aqua_clan_members WHERE player_id=$1",[id]);
    if(old.owner_id===id){const next=(await c.query("SELECT player_id FROM aqua_clan_members WHERE clan_id=$1 ORDER BY joined_at,player_id LIMIT 1",[old.clan_id])).rows[0];
     if(next)await c.query("UPDATE aqua_clans SET owner_id=$2 WHERE id=$1",[old.clan_id,next.player_id]);else await c.query("DELETE FROM aqua_clans WHERE id=$1",[old.clan_id]);}
   }else if(["edit","kick","transfer"].includes(action)){
    if(!old||old.owner_id!==id)fail(403,"هذه الصلاحية لقائد العائلة فقط.");
    if(action==="edit"){
     if(!name)fail(400,"اسم العائلة غير صالح.");
     if((await c.query("SELECT 1 FROM aqua_clans WHERE lower(name)=lower($1) AND id<>$2",[name,old.clan_id])).rowCount)fail(409,"اسم العائلة مستخدم.");
     await c.query("UPDATE aqua_clans SET name=$2,emblem=$3 WHERE id=$1",[old.clan_id,name,emblem]);
    }else{
     const target=resolvePublicId(String(req.body?.target||"").trim().toUpperCase());
     if(target===id||!/^AQ-[0-9A-F]{8}$/.test(target))fail(400,"اختر عضواً آخر.");
     if(!(await c.query("SELECT 1 FROM aqua_clan_members WHERE clan_id=$1 AND player_id=$2",[old.clan_id,target])).rowCount)fail(404,"اللاعب ليس في عائلتك.");
     if(action==="kick")await c.query("DELETE FROM aqua_clan_members WHERE clan_id=$1 AND player_id=$2",[old.clan_id,target]);
     else await c.query("UPDATE aqua_clans SET owner_id=$2 WHERE id=$1",[old.clan_id,target]);
    }
   }else if(action==="create"){
    if(old)fail(409,"غادر عائلتك الحالية أولاً.");if(!name)fail(400,"اسم العائلة من 3 إلى 25 حرفاً دون رموز مسيئة.");
    if((await c.query("SELECT 1 FROM aqua_clans WHERE lower(name)=lower($1)",[name])).rowCount)fail(409,"اسم العائلة مستخدم.");
    const clan=crypto.randomUUID();await c.query("INSERT INTO aqua_clans(id,name,emblem,owner_id) VALUES($1,$2,$3,$4)",[clan,name,emblem,id]);await c.query("INSERT INTO aqua_clan_members(clan_id,player_id,joined_at) VALUES($1,$2,clock_timestamp())",[clan,id]);
   }else if(action==="join"){
    if(old)fail(409,"غادر عائلتك الحالية أولاً.");
    const clan=req.body?.clanId;if(typeof clan!=="string"||!UUID.test(clan))fail(400,"عائلة غير صالحة.");
    if(!(await c.query("SELECT 1 FROM aqua_clans WHERE id=$1",[clan])).rowCount)fail(404,"العائلة غير موجودة.");
    if(Number((await c.query("SELECT count(*) FROM aqua_clan_members WHERE clan_id=$1",[clan])).rows[0].count)>=30)fail(409,"العائلة ممتلئة.");
    await c.query("INSERT INTO aqua_clan_members(clan_id,player_id,joined_at) VALUES($1,$2,clock_timestamp())",[clan,id]);
   }else fail(400,"طلب غير صالح.");
  });res.json({ok:true});
 }));
 // The authenticated membership, never a client-supplied sender, controls all access.
 api.get("/community/clan-chat",route(async(req,res)=>{
  const id=idof(req),clan=req.query?.clanId;limited("clan-chat-read:"+id,30,60000);
  if(typeof clan!=="string"||!UUID.test(clan))fail(400,"عائلة غير صالحة.");
  const q=await database.query(`SELECT m.clan_id AS "clanId",msg.id::text AS id,msg.body,msg.created_at,p.name,msg.sender_id
   FROM aqua_clan_members m LEFT JOIN LATERAL (
    SELECT id,body,created_at,sender_id FROM aqua_clan_messages
    WHERE clan_id=m.clan_id AND created_at>=m.joined_at ORDER BY id DESC LIMIT ${CHAT_LIMIT}
   ) msg ON true LEFT JOIN aqua_players p ON p.id=msg.sender_id
   WHERE m.player_id=$1 AND m.clan_id=$2 ORDER BY msg.id ASC`,[id,clan]);
  if(!q.rows.length)fail(403,"دردشة العائلة لأعضائها فقط.");
  res.json({clanId:q.rows[0].clanId,messages:q.rows.filter(r=>r.id!==null).map(r=>({id:r.id,body:r.body,createdAt:r.created_at,name:r.name||"Player",self:r.sender_id===id}))});
 }));
 api.post("/community/clan-chat",route(async(req,res)=>{
  const id=idof(req),clan=req.body?.clanId,body=cleanText(req.body?.body,300);limited("clan-chat-send:"+id,12,60000);
  if(typeof clan!=="string"||!UUID.test(clan)||!body)fail(400,"اكتب رسالة صالحة.");
  await transact(async c=>{
   // Serialize with leave/kick/join to reject a former member before insertion.
   await c.query("SELECT pg_advisory_xact_lock(270028)");
   const q=await c.query(`INSERT INTO aqua_clan_messages(clan_id,sender_id,body)
    SELECT m.clan_id,m.player_id,$3 FROM aqua_clan_members m JOIN aqua_players p ON p.id=m.player_id
    WHERE m.player_id=$1 AND m.clan_id=$2 AND NOT p.suspended RETURNING id`,[id,clan,body]);
   if(!q.rowCount)fail(403,"دردشة العائلة لأعضائها فقط.");
  });
  res.json({ok:true});
 }));
 api.post("/community/achievement",route(async(req,res)=>{
  const id=idof(req);limited("achievement:"+id,15,60000);
  const a=ACHIEVEMENTS.find(x=>x.key===req.body?.key);if(!a)fail(400,"إنجاز غير معروف.");
  const xp=await transact(async c=>{
   const stats=(await c.query("SELECT count(*) FILTER(WHERE won AND NOT abandoned)::int AS wins,count(*) FILTER(WHERE NOT abandoned)::int AS games,count(*) FILTER(WHERE mvp AND NOT abandoned)::int AS mvps FROM aqua_results WHERE player_id=$1",[id])).rows[0];
   if(stats[a.metric]<a.required)fail(409,"لم تكتمل شروط الإنجاز.");
   const added=await c.query("INSERT INTO aqua_achievement_claims(player_id,achievement) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,a.key]);if(!added.rowCount)fail(409,"استلمت المكافأة سابقاً.");
   return (await c.query("UPDATE aqua_players SET xp=xp+$2 WHERE id=$1 RETURNING xp",[id,a.xp])).rows[0].xp;
  });notify(id,{type:"profile_changed",xp,cosmetics:cosmeticsFor({xp})});res.json({xp,reward:a.xp});
 }));
 api.post("/community/podium",route(async(req,res)=>{
  const id=idof(req);limited("podium:"+id,10,60000);
  const podium=await seasonPodium(transact),rank=podium.rows.find(p=>p.id===id)?.rank||0;
  if(!rank)fail(409,"لم تحصل على أحد المراكز الثلاثة في الموسم السابق.");
  const result=await transact(async c=>{
   const key="podium:"+new Date(podium.start).toISOString();
   const added=await c.query("INSERT INTO aqua_achievement_claims(player_id,achievement) VALUES($1,$2) ON CONFLICT DO NOTHING",[id,key]);if(!added.rowCount)fail(409,"استلمت الجائزة سابقاً.");
   const reward=[800,500,300][rank-1],xp=(await c.query("UPDATE aqua_players SET xp=xp+$2 WHERE id=$1 RETURNING xp",[id,reward])).rows[0].xp;return {xp,reward};
  });notify(id,{type:"profile_changed",xp:result.xp,cosmetics:cosmeticsFor({xp:result.xp})});res.json(result);
 }));
 api.get("/community/announcement",route(async(req,res)=>{
  limited("announcement:"+idof(req),20,60000);
  const [a,f]=await Promise.all([database.query(unreadAnnouncementQuery,[idof(req)]),database.query("SELECT c.name,c.emblem FROM aqua_clan_members m JOIN aqua_clans c ON c.id=m.clan_id WHERE m.player_id=$1",[idof(req)])]);
  res.json({announcement:a.rows[0]||null,family:f.rows[0]||null});
 }));
 api.post("/community/announcement/read",route(async(req,res)=>{
  const playerId=idof(req);limited("announcement-read:"+playerId,30,60000);
  const announcementId=String(req.body?.id??"");
  if(!/^[1-9]\d{0,18}$/.test(announcementId)||BigInt(announcementId)>9223372036854775807n)fail(400,"إعلان غير صالح.");
  await database.query("INSERT INTO aqua_announcement_reads(player_id,announcement_id) SELECT $1,a.id FROM aqua_announcements a WHERE a.id=$2 AND a.deliverable ON CONFLICT DO NOTHING",[playerId,announcementId]);
  const next=await database.query(unreadAnnouncementQuery,[playerId]);
  res.json({ok:true,announcement:next.rows[0]||null});
 }));
 api.post("/community/report",route(async(req,res)=>{
  const id=idof(req);limited("report:"+id,5,3600000);
  const target=resolvePublicId(String(req.body?.target||"").trim().toUpperCase()),reason=req.body?.reason,body=cleanText(req.body?.body,500);
  if(!/^AQ-[0-9A-F]{8}$/.test(target)||target===id||!["cheating","abuse","other"].includes(reason)||body.length<5)fail(400,"اكتب معرّف لاعب وسبب البلاغ وتفاصيله.");
  if(!(await database.query("SELECT 1 FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL",[target])).rowCount)fail(404,"اللاعب غير موجود.");
  const row=await database.query("INSERT INTO aqua_reports(reporter_id,target_id,reason,body) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[id,target,reason,body]);
  if(!row.rowCount)fail(409,"لديك بلاغ مفتوح لهذا اللاعب.");res.json({ok:true});
 }));
 api.get("/community/admin",route(async(req,res)=>{owner(req);limited("community-admin:"+idof(req),20,60000);const q=await database.query("SELECT r.id,r.reason,r.body,r.created_at,p.name AS reporter,t.name AS target,r.target_id FROM aqua_reports r JOIN aqua_players p ON p.id=r.reporter_id JOIN aqua_players t ON t.id=r.target_id WHERE r.closed_at IS NULL ORDER BY r.created_at LIMIT 50");res.json({reports:q.rows.map(r=>({...r,target_id:publicIdFor(r.target_id)}))});}));
 api.post("/community/admin",route(async(req,res)=>{
  owner(req);limited("community-admin-write:"+idof(req),15,60000);
  if(req.body?.action==="announce"){const body=cleanText(req.body?.body,300);if(body.length<3)fail(400,"اكتب الإعلان.");await transact(async c=>{const r=await c.query("INSERT INTO aqua_announcements(body) VALUES($1) RETURNING id",[body]);await require("./audit-log").record(c,{actor:idof(req),target:"announcement:"+r.rows[0].id,action:"announce",after:{published:true}});});}
  else if(req.body?.action==="close"){const id=String(req.body?.id||"");if(!/^\d{1,16}$/.test(id))fail(400,"بلاغ غير صالح.");await transact(async c=>{const r=await c.query("UPDATE aqua_reports SET closed_at=now() WHERE id=$1 AND closed_at IS NULL RETURNING id",[id]);if(!r.rowCount)fail(404,"البلاغ غير موجود أو مغلق.");await require("./audit-log").record(c,{actor:idof(req),target:"report:"+id,action:"report_close",before:{closed:false},after:{closed:true}});});}
  else fail(400,"طلب غير صالح.");res.json({ok:true});
 }));
}
module.exports={install,ACHIEVEMENTS,clanName,seasonPodium,seasonRankQuery};
