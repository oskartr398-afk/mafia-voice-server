"use strict";
const SEASON_TIERS=Object.freeze([
 {id:"bronze",name:"برونزي",min:0},{id:"silver",name:"فضي",min:15},{id:"gold",name:"ذهبي",min:40},
 {id:"platinum",name:"بلاتيني",min:80},{id:"diamond",name:"ماسي",min:150},{id:"legend",name:"أسطوري",min:250}
]);
const FAMILY_PRIZES=Object.freeze([100,70,40]);
const MVP_COINS=15;
function seasonTier(value){
 const points=Math.max(0,Math.floor(Number(value)||0));let i=SEASON_TIERS.length-1;
 while(i>0&&points<SEASON_TIERS[i].min)i--;
 const tier=SEASON_TIERS[i],next=SEASON_TIERS[i+1]||null;
 return {...tier,points,next,remaining:next?next.min-points:0,percent:next?Math.floor(100*(points-tier.min)/(next.min-tier.min)):100};
}
// Only server-recorded abandonment changes conduct. Compliments are displayed independently.
function conductScore(abandoned,completed){
 const a=Math.max(0,Number(abandoned)||0),c=Math.max(0,Number(completed)||0);
 return Math.max(0,Math.min(100,100-15*a+Math.min(10*a,2*c)));
}
const WEEK="(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')::date)";
const boundary=d=>"(("+d+")::timestamp AT TIME ZONE 'Asia/Dubai')";
async function conduct(db,id){
 const {rows:[r]}=await db.query(`SELECT p.ranked_until,
  (SELECT count(*)::int FROM aqua_abandons WHERE player_id=p.id AND created_at>now()-interval '30 days') AS abandoned,
  (SELECT count(*)::int FROM aqua_abandons WHERE player_id=p.id AND created_at>now()-interval '24 hours') AS recent,
  (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND NOT abandoned AND finished_at>now()-interval '30 days') AS completed
  FROM aqua_players p WHERE p.id=$1`,[id]);
 const abandoned=Number(r?.abandoned)||0,completed=Number(r?.completed)||0;
 return {score:conductScore(abandoned,completed),abandoned,completed,recent:Number(r?.recent)||0,restrictedUntil:r?.ranked_until||null};
}
// Capture family membership at the completed match, so moving families never transfers points.
const familyInsert=`INSERT INTO aqua_family_points(game_id,player_id,clan_id,clan_name,emblem,finished_at,points)
 SELECT r.game_id,r.player_id,c.id,c.name,c.emblem,r.finished_at,CASE WHEN r.won THEN 3 ELSE 1 END
 FROM aqua_results r JOIN aqua_clan_members m ON m.player_id=r.player_id AND m.joined_at<=r.finished_at
 JOIN aqua_clans c ON c.id=m.clan_id JOIN aqua_players p ON p.id=r.player_id
 WHERE NOT r.abandoned AND NOT p.suspended AND NOT p.play_banned AND r.finished_at IS NOT NULL`;
async function recordFamilyPoints(db,gameId){
 await db.query(familyInsert+" AND r.game_id=$1 ON CONFLICT DO NOTHING",[gameId]);
}
async function backfillFamilyPoints(db){
 await db.query(familyInsert+" AND r.finished_at>="+boundary(WEEK)+" AND r.finished_at<"+boundary(WEEK+"+7")+" ON CONFLICT DO NOTHING");
}
async function settleFamilies(transact){
 return transact(async c=>{
  await c.query("SELECT pg_advisory_xact_lock(270034)");
  const {rows:weeks}=await c.query(`SELECT DISTINCT date_trunc('week',finished_at AT TIME ZONE 'Asia/Dubai')::date::text AS week
   FROM aqua_family_points f WHERE finished_at<${boundary(WEEK)}
   AND NOT EXISTS(SELECT 1 FROM aqua_family_closed z WHERE z.week=date_trunc('week',f.finished_at AT TIME ZONE 'Asia/Dubai')::date)
   ORDER BY week`);
  for(const {week} of weeks){
   const closed=await c.query("INSERT INTO aqua_family_closed(week) VALUES($1) ON CONFLICT DO NOTHING",[week]);
   if(!closed.rowCount)continue;
   await c.query(`INSERT INTO aqua_family_podium(week,rank,clan_id,name,points)
     SELECT $1::date,row_number() OVER(ORDER BY points DESC,clan_id)::int,clan_id,name,points FROM (
       SELECT f.clan_id,COALESCE(MAX(c.name),MAX(f.clan_name)) AS name,sum(f.points)::int AS points
       FROM aqua_family_points f LEFT JOIN aqua_clans c ON c.id=f.clan_id
       JOIN aqua_players p ON p.id=f.player_id AND NOT p.suspended AND NOT p.play_banned
       WHERE f.finished_at>=${boundary("$1::date")} AND f.finished_at<${boundary("$1::date+7")}
       GROUP BY f.clan_id ORDER BY points DESC,f.clan_id LIMIT 3
     ) scores`,[week]);
   // One prize per player per week, even if they contributed to multiple families.
   await c.query(`INSERT INTO aqua_city_ledger(player_id,ref,delta)
     SELECT player_id,'family-war:'||($1::date)::text,CASE rank WHEN 1 THEN ${FAMILY_PRIZES[0]} WHEN 2 THEN ${FAMILY_PRIZES[1]} ELSE ${FAMILY_PRIZES[2]} END
     FROM (SELECT DISTINCT ON (f.player_id) f.player_id,z.rank
       FROM aqua_family_points f JOIN aqua_family_podium z ON z.clan_id=f.clan_id AND z.week=$1::date
       JOIN aqua_players p ON p.id=f.player_id AND NOT p.suspended AND NOT p.play_banned
       WHERE f.finished_at>=${boundary("$1::date")} AND f.finished_at<${boundary("$1::date+7")}
       ORDER BY f.player_id,z.rank) winners ON CONFLICT DO NOTHING`,[week]);
  }
 });
}
function archiveSummary(summary){
 if(!summary?.ranked||!["mafia","town"].includes(summary.winner))return null;
 const sanitize=p=>({seat:p.seat,name:p.name,role:p.role,score:p.score,correctVotes:p.correctVotes,saves:p.saves,eliminations:p.eliminations,alive:!!p.alive,left:!!p.left,bot:!!p.bot});
 return {ranked:true,winner:summary.winner,rounds:summary.rounds,mvp:summary.mvp?sanitize(summary.mvp):null,players:summary.players.map(sanitize),events:summary.events.slice(-200)};
}
module.exports={SEASON_TIERS,FAMILY_PRIZES,MVP_COINS,seasonTier,conductScore,conduct,archiveSummary,recordFamilyPoints,backfillFamilyPoints,settleFamilies};
