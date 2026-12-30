"use strict";
const {MISSIONS,missionById}=require("./city-rules");
const DAY="((now() AT TIME ZONE 'Asia/Dubai')::date)";
const WEEK="(date_trunc('week',now() AT TIME ZONE 'Asia/Dubai')::date)";
const boundary=d=>"(("+d+")::timestamp AT TIME ZONE 'Asia/Dubai')";
const ref=(id,stamp)=>"mission:"+id+":"+stamp;
const adRef=(id,stamp)=>"reward-ad:mission:"+id+":"+stamp;
const dateFormat=x=>"to_char("+x+",'YYYY-MM-DD')";
const periodStart=m=>m.period==="day"?DAY:WEEK;
const filter=m=>m.metric==="wins"?" AND won":m.metric==="mvps"?" AND mvp":"";
function range(m,start){return "NOT abandoned"+filter(m)+" AND finished_at>="+boundary(start)+" AND finished_at<"+boundary("("+start+")+"+(m.period==="day"?1:7));}
async function missionList(db,id){
 const {rows:[d]}=await db.query(`SELECT ${dateFormat(DAY)} AS day,${dateFormat(WEEK)} AS week,
 ${MISSIONS.map(m=>`(SELECT count(*)::int FROM aqua_results WHERE player_id=$1 AND ${range(m,periodStart(m))}) AS ${m.period}_${m.metric}`).join(",\n")}`,[id]);
 const list=MISSIONS.map(m=>({...m,stamp:d[m.period],progress:Number(d[m.period+"_"+m.metric])||0}));
 const {rows}=await db.query("SELECT ref FROM aqua_city_ledger WHERE player_id=$1 AND ref=ANY($2::text[])",[id,list.map(m=>ref(m.id,m.stamp))]);
 const claimed=new Set(rows.map(r=>r.ref));
 const pending=await db.query(`SELECT mission_id, to_char(day,'YYYY-MM-DD') AS stamp FROM aqua_ad_attempts
  WHERE player_id=$1 AND purpose='mission' AND day=ANY($2::date[]) AND tx_id IS NULL AND released_at IS NULL AND expires_at>now()`,[id,[d.day,d.week]]);
 const waiting=new Set(pending.rows.map(r=>ref(r.mission_id,r.stamp)));
 return list.map(m=>{const key=ref(m.id,m.stamp),done=claimed.has(key);return {...m,claimed:done,ready:m.progress>=m.goal&&!done,pending:!done&&waiting.has(key)};});
}
async function missionState(db,id,key){
 const m=missionById(key);
 if(!m)return null;
 const start=periodStart(m);
 const {rows:[s]}=await db.query(`SELECT ${dateFormat(start)} AS stamp,
  (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${range(m,start)}) AS progress,
  EXISTS(SELECT 1 FROM aqua_city_ledger WHERE player_id=p.id AND ref='mission:'||$2||':'||${dateFormat(start)}) AS claimed,
  EXISTS(SELECT 1 FROM aqua_ad_attempts WHERE player_id=p.id AND purpose='mission' AND mission_id=$2 AND day=${start}
    AND tx_id IS NULL AND released_at IS NULL AND expires_at>now()) AS pending
  FROM aqua_players p WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL`,[id,key]);
 if(!s)return null;
 return {...m,...s,ready:s.progress>=m.goal&&!s.claimed,pending:!s.claimed&&s.pending};
}
// The previous mission marker stays authoritative, including claims made before ads.
// For a verified ad, a zero-valued marker and the personal-only coin credit commit together.
async function grantMission(db,id,key,stamp){
 const m=missionById(key);
 if(!m||!/^\d{4}-\d{2}-\d{2}$/.test(stamp||""))return false;
 const result=await db.query(`WITH marked AS (
  INSERT INTO aqua_city_ledger(player_id,ref,delta)
  SELECT p.id,$3,0 FROM aqua_players p WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.delete_after IS NULL
   AND (SELECT count(*) FROM aqua_results WHERE player_id=p.id AND ${range(m,"$2::date")}) >= $4
  ON CONFLICT DO NOTHING RETURNING player_id
 ) INSERT INTO aqua_city_ledger(player_id,ref,delta)
 SELECT player_id,$5,$6 FROM marked RETURNING player_id`,[id,stamp,ref(key,stamp),m.goal,adRef(key,stamp),m.coins]);
 return result.rowCount===1;
}
module.exports={missionList,missionState,grantMission,ref,adRef};
