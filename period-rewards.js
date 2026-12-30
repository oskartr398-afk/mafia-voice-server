"use strict";
// The bonus is bound to the Dubai calendar period at the instant the server issues the ad token.
const localNow="(now() AT TIME ZONE 'Asia/Dubai')";
const REWARDS=Object.freeze({
  daily:Object.freeze({xp:25,required:0,column:"daily_reward_date",start:localNow+"::date",step:"1 day"}),
  weekly:Object.freeze({xp:150,required:5,column:"weekly_reward_date",start:"date_trunc('week', "+localNow+")::date",step:"7 days"}),
  monthly:Object.freeze({xp:500,required:20,column:"monthly_reward_date",start:"date_trunc('month', "+localNow+")::date",step:"1 month"})
});
const isPeriod=key=>key==="weekly"||key==="monthly";
const endOf=r=>"("+r.start+" + interval '"+r.step+"')::date";
const boundary=date=>"("+date+"::timestamp AT TIME ZONE 'Asia/Dubai')";
function gameRange(r,start=r.start){return "NOT abandoned AND finished_at >= "+boundary("("+start+")")+" AND finished_at < "+boundary("(("+start+") + interval '"+r.step+"')::date");}
const claimedSql=(key,start)=>`(COALESCE(p.${REWARDS[key].column}=${start},false) OR EXISTS(SELECT 1 FROM aqua_progression_reward_claims rc WHERE rc.player_id=p.id AND rc.kind='${key}' AND rc.period=${start}))`;
const pendingSql=(key,start)=>`EXISTS(SELECT 1 FROM aqua_ad_attempts aa WHERE aa.player_id=p.id AND aa.purpose='${key}' AND aa.day=${start} AND aa.tx_id IS NULL AND aa.released_at IS NULL AND aa.expires_at>now())`;
async function periodState(c,id,key){
  if(!isPeriod(key))return null;
  const r=REWARDS[key];
  const {rows:[p]}=await c.query(`SELECT (${r.start})::text AS day,(${endOf(r)})::text AS reset,
    ${claimedSql(key,r.start)} AS claimed,${pendingSql(key,r.start)} AS pending,
    (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${gameRange(r)}) AS played
    FROM aqua_players p WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL`,[id]);
  if(!p)return null;
  return {...p,key,xp:r.xp,required:r.required,ready:!p.claimed&&p.played>=r.required};
}
// Caller holds the player row lock in the same transaction as the verified ad attempt,
// or uses the direct claim transaction when live ads have not been enabled.
// A unique period ledger preserves exactly-once credit even when callbacks cross a reset.
async function claimPeriod(c,id,key,period){
  if(!isPeriod(key)||!/^\d{4}-\d{2}-\d{2}$/.test(period||""))return null;
  const r=REWARDS[key];
  const {rows:[row]}=await c.query(`WITH claimed AS (
    INSERT INTO aqua_progression_reward_claims(player_id,kind,period)
    SELECT p.id,$3,$2::date FROM aqua_players p WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL
      AND p.${r.column} IS DISTINCT FROM $2::date
      AND (SELECT count(*) FROM aqua_results WHERE player_id=p.id AND ${gameRange(r,"$2::date")}) >= $4
    ON CONFLICT DO NOTHING RETURNING player_id
  ) UPDATE aqua_players p SET xp=p.xp+$5,${r.column}=GREATEST(p.${r.column},$2::date)
    FROM claimed WHERE p.id=claimed.player_id
    RETURNING p.xp,p.bag_frame,p.bag_ring,p.bag_title,p.bag_entry,$2::text AS day`,[id,period,key,r.required,r.xp]);
  return row||null;
}
module.exports={REWARDS,isPeriod,endOf,gameRange,claimedSql,pendingSql,periodState,claimPeriod};
