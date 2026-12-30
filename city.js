"use strict";
const crypto=require("node:crypto");
const {conduct,settleFamilies,FAMILY_PRIZES}=require("./competition-extras");
const {pool,transaction}=require("./database");
const {spendPlan}=require("./daily-ads");
const {publicIdFor,resolvePublicId}=require("./identity");
const {ITEMS,itemById,MISSIONS,missionById,TOURNAMENT_PRIZES,eventInfo}=require("./city-rules");
const DAY="((now() AT TIME ZONE 'Asia/Dubai')::date)";
const WEEK="(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')::date)";
const boundary=d=>"(("+d+")::timestamp AT TIME ZONE 'Asia/Dubai')";
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ID=/^AQ-[0-9A-F]{8}$/;
const asDate=expr=>"to_char("+expr+",'YYYY-MM-DD')";
const friendSQL="first_id=least($1::text,$2::text) AND second_id=greatest($1::text,$2::text) AND accepted";
const tally="COALESCE(sum(CASE WHEN r.won THEN 3 ELSE 1 END),0)::int";
async function balance(db,id){
 const {rows}=await db.query(`SELECT (
  COALESCE((SELECT sum(CASE WHEN won THEN 15 ELSE 8 END) FROM aqua_results WHERE player_id=$1 AND NOT abandoned AND finished_at IS NOT NULL),0)+
  COALESCE((SELECT sum(delta) FROM aqua_city_ledger WHERE player_id=$1),0))::int AS coins`,[id]);
 return Number(rows[0].coins)||0;
}
async function adCoinBalance(db,id){
 const {rows}=await db.query("SELECT COALESCE(sum(delta),0)::int AS coins FROM aqua_city_ledger WHERE player_id=$1 AND (ref LIKE 'reward-ad:%' OR ref LIKE 'reward-ad-spend:%')",[id]);
 return Math.max(0,Number(rows[0].coins)||0);
}
async function equipment(db,id){
 const {rows}=await db.query("SELECT category,sku FROM aqua_city_equipped WHERE player_id=$1",[id]);
 return Object.fromEntries(rows.filter(r=>itemById(r.sku)?.type===r.category).map(r=>[r.category,itemById(r.sku)]));
}
async function cityProfile(db,id,own=false){
 const [equipped,reputation,coins]=await Promise.all([equipment(db,id),db.query("SELECT count(*) FILTER(WHERE kind='respect')::int AS respect,count(*) FILTER(WHERE kind='teamwork')::int AS teamwork FROM aqua_city_ratings WHERE target=$1",[id]),own?balance(db,id):Promise.resolve(undefined)]);
 return {equipped,reputation:reputation.rows[0],...(own?{coins}:{})};
}
async function friends(db,id){
 const {rows}=await db.query(`SELECT p.id,p.name FROM aqua_friends f JOIN aqua_players p ON p.id=CASE WHEN f.first_id=$1 THEN f.second_id ELSE f.first_id END
 WHERE (f.first_id=$1 OR f.second_id=$1) AND f.accepted AND p.login_name IS NOT NULL AND NOT p.suspended ORDER BY p.name`,[id]);
 return rows.map(p=>({id:p.id,publicId:publicIdFor(p.id),name:p.name}));
}
async function missions(db,id){
 const {rows:[d]}=await db.query(`SELECT ${asDate(DAY)} AS day,${asDate(WEEK)} AS week,
 (SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND NOT abandoned AND finished_at>=${boundary(DAY)} AND finished_at<${boundary(DAY+"+1")}) AS day_games,
 (SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND won AND NOT abandoned AND finished_at>=${boundary(DAY)} AND finished_at<${boundary(DAY+"+1")}) AS day_wins,
 (SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND NOT abandoned AND finished_at>=${boundary(WEEK)} AND finished_at<${boundary(WEEK+"+7")}) AS week_games,
 (SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND won AND NOT abandoned AND finished_at>=${boundary(WEEK)} AND finished_at<${boundary(WEEK+"+7")}) AS week_wins,
 (SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND mvp AND NOT abandoned AND finished_at>=${boundary(WEEK)} AND finished_at<${boundary(WEEK+"+7")}) AS week_mvps`,[id]);
 const list=MISSIONS.map(m=>({...m,stamp:d[m.period],progress:Number(d[m.period+"_"+m.metric])||0,ref:"mission:"+m.id+":"+d[m.period]}));
 const {rows}=await db.query("SELECT ref FROM aqua_city_ledger WHERE player_id=$1 AND ref=ANY($2::text[])",[id,list.map(m=>m.ref)]);
 const claimed=new Set(rows.map(r=>r.ref));
 return list.map(({ref,...m})=>({...m,claimed:claimed.has(ref),ready:m.progress>=m.goal&&!claimed.has(ref)}));
}
async function shop(db,id){
 const [coins,owned,equipped,peers,personalCoins]=await Promise.all([balance(db,id),db.query("SELECT sku FROM aqua_city_inventory WHERE player_id=$1",[id]),equipment(db,id),friends(db,id),adCoinBalance(db,id)]);
 return {coins,giftCoins:Math.max(0,coins-personalCoins),items:ITEMS,owned:owned.rows.map(r=>r.sku),equipped,peers};
}
async function weeklyClans(db,id){
 const {rows}=await db.query(`WITH members AS (
 SELECT clan_id,count(*)::int AS members FROM aqua_clan_members GROUP BY clan_id
 ),points AS (
 SELECT f.clan_id,sum(f.points)::int AS points FROM aqua_family_points f
 JOIN aqua_players p ON p.id=f.player_id AND NOT p.suspended AND NOT p.play_banned
 WHERE f.finished_at>=${boundary(WEEK)} AND f.finished_at<${boundary(WEEK+"+7")} GROUP BY f.clan_id
 ),scores AS (
 SELECT c.id,c.name,c.emblem,coalesce(m.members,0) AS members,coalesce(p.points,0) AS points
 FROM aqua_clans c LEFT JOIN members m ON m.clan_id=c.id LEFT JOIN points p ON p.clan_id=c.id
 ),ranked AS (SELECT *,row_number() OVER(ORDER BY points DESC,id)::int AS rank FROM scores)
 SELECT r.*,EXISTS(SELECT 1 FROM aqua_clan_members m WHERE m.clan_id=r.id AND m.player_id=$1) AS self
 FROM ranked r WHERE rank<=15 OR EXISTS(SELECT 1 FROM aqua_clan_members m WHERE m.clan_id=r.id AND m.player_id=$1) ORDER BY rank`,[id]);
 return rows;
}
function tournamentQuery(week,end,filter){
 return `WITH scores AS (SELECT p.id,p.name,${tally} AS points,count(*) FILTER(WHERE r.won)::int AS wins
 FROM aqua_city_tournament_entries e JOIN aqua_players p ON p.id=e.player_id JOIN aqua_results r ON r.player_id=p.id
 WHERE e.week=${week} AND NOT p.suspended AND NOT p.play_banned AND NOT r.abandoned
 AND r.finished_at>=GREATEST(e.joined_at,${boundary(week)}) AND r.finished_at<${boundary(end)}
 GROUP BY p.id,p.name),ranked AS (SELECT *,row_number() OVER(ORDER BY points DESC,wins DESC,id)::int AS rank FROM scores)
 SELECT * FROM ranked WHERE ${filter} ORDER BY rank`;
}
// Settle the prior week's points tournament only once, in the same transaction
// as crediting earned coins. Rankings are frozen, not client supplied.
async function settleTournament(transact){
 return transact(async c=>{
  await c.query("SELECT pg_advisory_xact_lock(270033)");
  const {rows:[dates]}=await c.query(`SELECT ${asDate(WEEK+"-7")} AS prior,${asDate(WEEK)} AS week`);
  const {rows:weeks}=await c.query(`SELECT ${asDate("week")} AS week FROM (
   SELECT DISTINCT week FROM aqua_city_tournament_entries WHERE week<${WEEK}
   UNION SELECT ${WEEK}-7
  ) w WHERE NOT EXISTS(SELECT 1 FROM aqua_city_tournament_closed x WHERE x.week=w.week) ORDER BY week`);
  for(const {week} of weeks){
   const closed=await c.query("INSERT INTO aqua_city_tournament_closed(week) VALUES($1) ON CONFLICT DO NOTHING",[week]);
   if(!closed.rowCount)continue;
   const {rows}=await c.query(tournamentQuery("$1::date","$1::date+7","rank<=3"),[week]);
   for(const r of rows){
    await c.query("INSERT INTO aqua_city_tournament_podium(week,rank,player_id,points) VALUES($1,$2,$3,$4)",[week,r.rank,r.id,r.points]);
    await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[r.id,"tournament:"+week,TOURNAMENT_PRIZES[r.rank-1]]);
   }
  }
  return dates;
 });
}
async function competition(db,id,transact){
 const dates=await settleTournament(transact);
 await settleFamilies(transact);
 const [clans,leaders,me,podium,familyPodium]=await Promise.all([
  weeklyClans(db,id),
  db.query(tournamentQuery(WEEK,WEEK+"+7","rank<=15 OR id=$1"),[id]),
  db.query(`SELECT EXISTS(SELECT 1 FROM aqua_city_tournament_entries WHERE player_id=$1 AND week=${WEEK}) AS joined,${asDate(WEEK+"+7")} AS ends`,[id]),
  db.query("SELECT p.rank,u.name,p.points,p.player_id=$2 AS self FROM aqua_city_tournament_podium p JOIN aqua_players u ON u.id=p.player_id WHERE p.week=$1 ORDER BY p.rank",[dates.prior,id]),
  db.query("SELECT rank,name,points FROM aqua_family_podium WHERE week=$1 ORDER BY rank",[dates.prior])
 ]);
 return {week:dates.week,prior:dates.prior,ends:me.rows[0].ends,joined:me.rows[0].joined,clans,leaders:leaders.rows.map(r=>({rank:r.rank,name:r.name,points:r.points,wins:r.wins,self:r.id===id})),podium:podium.rows,prizes:TOURNAMENT_PRIZES,familyPodium:familyPodium.rows,familyPrizes:FAMILY_PRIZES};
}
async function recentRatings(db,id){
 const {rows}=await db.query(`WITH recent AS (
 SELECT game_id,finished_at FROM aqua_results WHERE player_id=$1 AND NOT abandoned AND finished_at>=now()-interval '24 hours' ORDER BY finished_at DESC LIMIT 3)
 SELECT r.game_id::text AS "gameId",p.name,p.id,r.finished_at,x.kind
 FROM recent g JOIN aqua_results r ON r.game_id=g.game_id AND NOT r.abandoned AND r.player_id<>$1
 JOIN aqua_players p ON p.id=r.player_id AND NOT p.suspended
 LEFT JOIN aqua_city_ratings x ON x.game_id=r.game_id AND x.rater=$1 AND x.target=r.player_id
 ORDER BY r.finished_at DESC,p.name LIMIT 45`,[id]);
 return rows.map(r=>({gameId:r.gameId,id:r.id,publicId:publicIdFor(r.id),name:r.name,finishedAt:r.finished_at,kind:r.kind}));
}
function installCity(api,{route,fail,limited,notify,database=pool,transact=transaction,watch}){
 const userid=req=>req.session.profile.id;
 const get=(path,handler)=>api.get("/city"+path,route(async(req,res)=>{const id=userid(req);limited("city:"+path+":"+id,60,60000);await handler(req,res,id);}));
 const post=(path,handler)=>api.post("/city"+path,route(async(req,res)=>{const id=userid(req);limited("city-write:"+path+":"+id,35,60000);await handler(req,res,id);}));
 async function lock(c,ids){const rows=await c.query("SELECT id FROM aqua_players WHERE id=ANY($1::text[]) AND login_name IS NOT NULL AND NOT suspended ORDER BY id FOR UPDATE",[ids]);if(rows.rowCount!==ids.length)fail(403,"الحساب غير متاح.");}
 get("",async(req,res,id)=>{await settleTournament(transact);await settleFamilies(transact);res.json({coins:await balance(database,id),missions:await missions(database,id),event:eventInfo()});});
 get("/shop",async(req,res,id)=>res.json(await shop(database,id)));
 get("/competition",async(req,res,id)=>res.json(await competition(database,id,transact)));
 get("/ratings",async(req,res,id)=>res.json({players:await recentRatings(database,id),profile:await cityProfile(database,id),conduct:await conduct(database,id)}));
 get("/news",async(req,res,id)=>{
  const [comp,leaders]=await Promise.all([competition(database,id,transact),database.query("SELECT name,wins FROM aqua_players WHERE login_name IS NOT NULL AND NOT suspended AND NOT play_banned AND wins>0 ORDER BY wins DESC,xp DESC,id LIMIT 3")]);
  res.json({event:eventInfo(),clan:comp.clans.find(x=>x.rank===1&&x.points>0)||null,tournament:comp.leaders.find(x=>x.rank===1)||null,podium:comp.podium,leaders:leaders.rows,week:comp.week,ends:comp.ends});
 });
 get("/watch",async(req,res,id)=>{
  const peers=await friends(database,id);
  res.json({blocked:watch?.blocked(id)||false,peers:peers.map(p=>({publicId:p.publicId,name:p.name,watchable:!!watch?.available(p.id)}))});
 });
 get("/watch/:friend",async(req,res,id)=>{
  const target=resolvePublicId(req.params.friend);
  if(!ID.test(target)||target===id)fail(400,"اختر صديقاً صالحاً.");
  if(watch?.blocked(id))fail(409,"لا يمكن المشاهدة وأنت في مباراة جارية.");
  const q=await database.query("SELECT 1 FROM aqua_friends WHERE "+friendSQL,[id,target]);
  if(!q.rowCount)fail(403,"المشاهدة للأصدقاء المقبولين فقط.");
  const snapshot=watch?.snapshot(target);if(!snapshot)fail(404,"لا توجد مباراة عامة متاحة الآن.");
  res.json(snapshot);
 });
 post("/mission",async(req,res,id)=>{
  const m=missionById(req.body?.id);if(!m||typeof req.body?.stamp!=="string")fail(400,"مهمة غير صالحة.");
  const result=await transact(async c=>{
   await lock(c,[id]);const state=(await missions(c,id)).find(x=>x.id===m.id);
   if(state.stamp!==req.body.stamp||!state.ready)fail(409,"المهمة غير مكتملة أو مستلمة سابقاً.");
   const ref="mission:"+m.id+":"+state.stamp;
   const q=await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[id,ref,m.coins]);
   if(!q.rowCount)fail(409,"تم الاستلام سابقاً.");
   return {coins:await balance(c,id),reward:m.coins};
  });notify(id,{type:"profile_changed"});res.json(result);
 });
 post("/buy",async(req,res,id)=>{
  const item=itemById(req.body?.sku);if(!item)fail(400,"العنصر غير معروف.");
  const target=req.body?.giftTo?resolvePublicId(req.body.giftTo):id;
  if(!ID.test(target))fail(400,"معرّف اللاعب غير صالح.");
  const result=await transact(async c=>{
   await lock(c,[...new Set([id,target])]);
   if(target!==id){const f=await c.query("SELECT 1 FROM aqua_friends WHERE "+friendSQL,[id,target]);if(!f.rowCount)fail(403,"يمكن إرسال هدية لصديق مقبول فقط.");}
   const plan=spendPlan(await balance(c,id),await adCoinBalance(c,id),item.price,target!==id);
   if(!plan.ok)fail(409,plan.reason==="gift"?"أكوا الإعلانات مخصصة لمقتنيات حسابك فقط. استخدم أكوا اللعب للهدايا.":"رصيد أكوا غير كافٍ.");
   const q=await c.query("INSERT INTO aqua_city_inventory(player_id,sku) VALUES($1,$2) ON CONFLICT DO NOTHING",[target,item.id]);
   if(!q.rowCount)fail(409,"هذا العنصر موجود بالفعل في المقتنيات.");
   const purchaseId=crypto.randomUUID();
   if(plan.adCoins)await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3)",[id,"reward-ad-spend:"+purchaseId,-plan.adCoins]);
   if(plan.regularCoins)await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3)",[id,"buy:"+purchaseId,-plan.regularCoins]);
   return {coins:await balance(c,id),gift:target!==id,sku:item.id};
  });
  notify(id,{type:"profile_changed"});if(target!==id)notify(target,{type:"profile_changed"});res.json(result);
 });
 post("/equip",async(req,res,id)=>{
  const {category,sku}=req.body||{};if(!["title","frame","entry"].includes(category)||!(sku===null||itemById(sku)?.type===category))fail(400,"اختيار غير صالح.");
  const equipped=await transact(async c=>{
   await lock(c,[id]);
   if(sku===null)await c.query("DELETE FROM aqua_city_equipped WHERE player_id=$1 AND category=$2",[id,category]);
   else{
    const q=await c.query("INSERT INTO aqua_city_equipped(player_id,category,sku) SELECT player_id,$2,sku FROM aqua_city_inventory WHERE player_id=$1 AND sku=$3 ON CONFLICT(player_id,category) DO UPDATE SET sku=EXCLUDED.sku",[id,category,sku]);
    if(!q.rowCount)fail(403,"يجب فتح العنصر أولاً.");
   }
   return equipment(c,id);
  });notify(id,{type:"profile_changed",cityEquipped:equipped});res.json({equipped});
 });
 post("/tournament",async(req,res,id)=>{
  await transact(async c=>{await lock(c,[id]);const q=await c.query(`INSERT INTO aqua_city_tournament_entries(week,player_id) SELECT ${WEEK},id FROM aqua_players WHERE id=$1 AND NOT play_banned ON CONFLICT DO NOTHING`,[id]);if(!q.rowCount)fail(409,"أنت مسجل بالفعل أو لا يمكنك المشاركة.");});res.json({ok:true});
 });
 post("/rating",async(req,res,id)=>{
  const {gameId,kind,target:raw}=req.body||{},target=resolvePublicId(raw);
  if(!UUID.test(gameId||"")||!ID.test(target)||target===id||!["respect","teamwork"].includes(kind))fail(400,"تقييم غير صالح.");
  const q=await database.query(`INSERT INTO aqua_city_ratings(game_id,rater,target,kind)
  SELECT a.game_id,$2,$3,$4 FROM aqua_results a JOIN aqua_results b ON b.game_id=a.game_id AND b.player_id=$3
  JOIN aqua_players p ON p.id=$3 AND NOT p.suspended
  WHERE a.game_id=$1 AND a.player_id=$2 AND NOT a.abandoned AND NOT b.abandoned AND a.finished_at>=now()-interval '24 hours'
  ON CONFLICT DO NOTHING`,[gameId,id,target,kind]);
  if(!q.rowCount)fail(409,"يمكن تقييم لاعب من مباراة مكتملة مرة واحدة خلال 24 ساعة.");
  notify(target,{type:"profile_changed"});res.json({ok:true});
 });
}
module.exports={installCity,cityProfile,balance,equipment,missions,shop,competition,weeklyClans,settleTournament,recentRatings};
