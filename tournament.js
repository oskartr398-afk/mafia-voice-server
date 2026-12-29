"use strict";
const crypto=require("node:crypto");
const rules=require("./tournament-rules");
const {resolvePublicId,publicIdFor}=require("./identity");
const maskChat=require("./moderation");
const OWNER=resolvePublicId("AQ-SVQPRO");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean=(value,max)=>typeof value==="string"?maskChat(value.trim().replace(/\s+/g," ").slice(0,max)):"";
const isOwner=p=>p?.registered===true&&p.id===OWNER&&!p.suspended;
function signupOpen(t,now=Date.now()){return t.status==="scheduled"&&!t.registration_closed&&Date.parse(t.registration_opens)<=now&&Date.parse(t.registration_closes)>now;}
function full(t){return t.teams.length===2&&t.teams.every(team=>team.members.length===t.seats/2&&team.accepted.length===team.members.length&&team.members.every(id=>team.accepted.includes(id)));}
async function awardFor(database,id){
 if(!database||!id)return null;
 const q=await database.query("SELECT tournament_id,title,expires_at FROM aqua_tournament_awards WHERE player_id=$1 AND expires_at>now() ORDER BY expires_at DESC LIMIT 1",[id]);
 const r=q.rows[0];return r?{tournamentId:r.tournament_id,title:r.title,expiresAt:r.expires_at}:null;
}
async function getEvent(database,id){if(!UUID.test(String(id||"")))return null;return (await database.query("SELECT * FROM aqua_official_tournaments WHERE id=$1",[id])).rows[0]||null;}
async function championAccess(database,id,tournamentId){
 if(!UUID.test(String(tournamentId||"")))return null;
 const q=await database.query("SELECT t.*,a.expires_at FROM aqua_tournament_awards a JOIN aqua_official_tournaments t ON t.id=a.tournament_id WHERE a.player_id=$1 AND a.tournament_id=$2 AND a.expires_at>now() AND t.status='finished'",[id,tournamentId]);
 const t=q.rows[0];if(!t)return null;const win=rules.standings(t.results).winner;if(win===null)return null;
 return {id:t.id,name:t.name,expiresAt:t.expires_at,members:t.teams[win].members,roomId:"C"+t.id.replace(/-/g,"").slice(0,11).toUpperCase()};
}
function toPublic(t,id,admin){
 const mine=rules.teamIndex(t,id),canJoin=t.status==="released"&&mine>=0&&t.teams[mine].accepted.includes(id);
 return {id:t.id,name:t.name,seats:t.seats,registrationOpens:t.registration_opens,registrationCloses:t.registration_closes,startsAt:t.starts_at,
 registrationClosed:t.registration_closed,open:signupOpen(t),status:t.status,rewardTitle:t.reward_title,teams:t.teams.map((team,i)=>({name:team.name,count:team.members.length,confirmed:team.accepted.length, ...(admin||i===mine?{members:team.members.map(publicIdFor),accepted:team.accepted.map(publicIdFor),captain:publicIdFor(team.captain)}:{})})),
 myTeam:mine,confirmed:mine>=0&&t.teams[mine].accepted.includes(id),canJoin,ready:full(t),results:t.results,standings:rules.standings(t.results)};
}
async function recordLeg(client,room){
 const {id,leg}=room.official;
 const q=await client.query("SELECT * FROM aqua_official_tournaments WHERE id=$1 FOR UPDATE",[id]);const t=q.rows[0];
 if(!t||t.status!=="released"||t.results.some(r=>r.leg===leg)||t.results.length+1!==leg||t.room_id!==room.id)return [];
 const results=[...t.results,rules.legResult(room)],standings=rules.standings(results);
 await client.query("UPDATE aqua_official_tournaments SET results=$2::jsonb,status=$3,finished_at=CASE WHEN $3='finished' THEN now() ELSE NULL END WHERE id=$1",[id,JSON.stringify(results),standings.finished?"finished":"released"]);
 if(!standings.finished||standings.winner===null)return [];
 const recipients=t.teams[standings.winner].members;
 const award=await client.query(`INSERT INTO aqua_tournament_awards(tournament_id,player_id,title,expires_at)
 SELECT $1,id,$2,now()+interval '7 days' FROM aqua_players WHERE id=ANY($3::text[]) ON CONFLICT DO NOTHING RETURNING player_id`,[id,t.reward_title,recipients]);
 return award.rows.map(p=>p.player_id);
}
function install(api,{route,fail,limited,notify,database,transact}){
 const me=req=>req.session.profile.id;
 const owner=req=>{if(!isOwner(req.session.profile))fail(403,"هذه اللوحة خاصة بالمؤسس.");};
 const validId=id=>{if(!UUID.test(String(id||"")))fail(400,"بطولة غير صالحة.");return id;};
 async function locked(c,id){const t=(await c.query("SELECT * FROM aqua_official_tournaments WHERE id=$1 FOR UPDATE",[validId(id)])).rows[0];if(!t)fail(404,"البطولة غير موجودة.");return t;}
 const putTeams=(c,t)=>c.query("UPDATE aqua_official_tournaments SET teams=$2::jsonb WHERE id=$1",[t.id,JSON.stringify(t.teams)]);
 api.get("/official",route(async(req,res)=>{
  const id=me(req);limited("official:"+id,60,60000);
  const q=await database.query("SELECT * FROM aqua_official_tournaments WHERE status IN ('scheduled','released') OR finished_at>now()-interval '30 days' ORDER BY starts_at DESC LIMIT 20");
  res.json({admin:isOwner(req.session.profile),events:q.rows.map(t=>toPublic(t,id,isOwner(req.session.profile))),award:await awardFor(database,id)});
 }));
 api.get("/official/pro-rank",route(async(req,res)=>{
  const id=me(req);limited("pro-rank:"+id,30,60000);
  const q=await database.query(`WITH scores AS (SELECT p.id,p.name,count(*) FILTER(WHERE r.won AND NOT r.abandoned)::int wins,count(*)::int games,
  (count(*) FILTER(WHERE r.won AND NOT r.abandoned)*3-count(*) FILTER(WHERE r.abandoned)*2)::int points FROM aqua_results r JOIN aqua_players p ON p.id=r.player_id WHERE r.game_mode='pro' AND NOT p.suspended AND NOT p.play_banned GROUP BY p.id,p.name),
  ranked AS (SELECT *,row_number() OVER(ORDER BY points DESC,wins DESC,id)::int AS rank FROM scores) SELECT * FROM ranked WHERE rank<=30 OR id=$1 ORDER BY rank`,[id]);
  res.json({leaders:q.rows.map(p=>({name:p.name,publicId:publicIdFor(p.id),wins:p.wins,games:p.games,points:p.points,rank:p.rank,self:p.id===id}))});
 }));
 api.post("/official/admin",route(async(req,res)=>{
  owner(req);limited("official-admin:"+me(req),35,60000);const b=req.body||{},action=b.action;
  if(action==="create"){
   const name=clean(b.name,50),reward=clean(b.rewardTitle,40),seats=Number(b.seats),opens=Date.parse(b.opens),closes=Date.parse(b.closes),starts=Date.parse(b.starts);
   if(name.length<3||reward.length<3||!rules.validSeats(seats)||![opens,closes,starts].every(Number.isFinite)||opens>=closes||closes>starts||starts<Date.now()||closes<=Date.now())fail(400,"أدخل اسماً ولقباً ومواعيد مستقبلية صحيحة وعدد مقاعد زوجياً من 6 إلى 16.");
   const id=crypto.randomUUID();await transact(async c=>{await c.query("INSERT INTO aqua_official_tournaments(id,name,seats,registration_opens,registration_closes,starts_at,reward_title) VALUES($1,$2,$3,$4,$5,$6,$7)",[id,name,seats,new Date(opens),new Date(closes),new Date(starts),reward]);await require("./audit-log").record(c,{actor:me(req),target:"tournament:"+id,action:"tournament_create",after:{name,seats,startsAt:new Date(starts).toISOString()}});});
   return res.json({ok:true,id});
  }
  await transact(async c=>{
   const t=await locked(c,b.id);
   if(t.status!=="scheduled")fail(409,"لا يمكن تغيير بطولة جارية أو منتهية.");
   if(action==="close"||action==="reopen"){
    if(action==="reopen"&&Date.parse(t.registration_closes)<=Date.now())fail(409,"انتهى موعد التسجيل.");
    await c.query("UPDATE aqua_official_tournaments SET registration_closed=$2 WHERE id=$1",[t.id,action==="close"]);
   }else if(action==="cancel"){
    await c.query("UPDATE aqua_official_tournaments SET status='cancelled',registration_closed=true,finished_at=now() WHERE id=$1",[t.id]);
   }else if(action==="launch"){
    if(signupOpen(t)||Date.parse(t.starts_at)>Date.now()||!full(t))fail(409,"أغلق التسجيل، وانتظر موعد المباراة وتأكيد جميع أعضاء الفريقين.");
    const ids=t.teams.flatMap(x=>x.members),valid=await c.query("SELECT id FROM aqua_players WHERE id=ANY($1::text[]) AND login_name IS NOT NULL AND NOT suspended AND NOT play_banned AND delete_after IS NULL",[ids]);
    if(valid.rowCount!==ids.length)fail(409,"بعض أعضاء الفريقين غير مؤهلين للدخول.");
    const code="T"+t.id.replace(/-/g,"").slice(0,11).toUpperCase();
    await c.query("UPDATE aqua_official_tournaments SET status='released',registration_closed=true,room_id=$2 WHERE id=$1",[t.id,code]);
   }else fail(400,"إجراء غير معروف.");
   await require("./audit-log").record(c,{actor:me(req),target:"tournament:"+t.id,action:"tournament_"+action,before:{status:t.status,registrationClosed:t.registration_closed},after:{status:action==="cancel"?"cancelled":action==="launch"?"released":t.status,registrationClosed:action!=="reopen"}});
  });res.json({ok:true});
 }));
 api.post("/official/team",route(async(req,res)=>{
  const id=me(req),b=req.body||{};limited("official-team:"+id,20,60000);
  await transact(async c=>{
   const t=await locked(c,b.id);if(!signupOpen(t))fail(409,"التسجيل غير مفتوح.");
   const index=rules.teamIndex(t,id);
   if(b.action==="register"){
    if(index>=0||t.teams.length>=2)fail(409,"أنت مسجل أو اكتمل الفريقان.");
    const members=Array.isArray(b.members)?b.members.map(resolvePublicId):[],name=clean(b.name,30);
    if(name.length<3||members.length!==t.seats/2||new Set(members).size!==members.length||!members.includes(id)||members.some(x=>!/^AQ-[0-9A-F]{8}$/.test(x)||rules.teamIndex(t,x)>=0))fail(400,"أدخل اسم الفريق وكامل معرفات الأعضاء المختلفة، بما فيها معرفك.");
    const q=await c.query("SELECT id FROM aqua_players WHERE id=ANY($1::text[]) AND login_name IS NOT NULL AND NOT suspended AND NOT play_banned AND delete_after IS NULL",[members]);
    if(q.rowCount!==members.length)fail(400,"يوجد عضو غير مؤهل أو معرّف غير صحيح.");
    t.teams.push({name,captain:id,members,accepted:[id]});
   }else{
    if(index<0)fail(404,"لا يوجد طلب فريق لك.");
    const team=t.teams[index];
    if(b.action==="confirm"){if(!team.accepted.includes(id))team.accepted.push(id);}
    else if(b.action==="decline"||b.action==="cancel"){if(b.action==="cancel"&&team.captain!==id)fail(403,"إلغاء الفريق من قائده فقط.");t.teams.splice(index,1);}
    else fail(400,"إجراء غير صالح.");
   }
   await putTeams(c,t);
  });res.json({ok:true});notify(id,{type:"official_changed"});
 }));
}
module.exports={install,awardFor,getEvent,championAccess,recordLeg,signupOpen,full,toPublic};
