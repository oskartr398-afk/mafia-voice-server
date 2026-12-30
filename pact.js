"use strict";
const {pool,transaction}=require("./database");
const {cosmeticsFor}=require("./public/progression-rules");

// Independent from lifetime XP and the competitive seasonal leaderboard.
// Points are derived only from the durable, unique real-match result ledger.
const GOALS=[10,25,40,60,80,100,120,140,160,180,205,230,255,280,310,340,370,400,430,460,490,520,550,580,625];
const XP=[25,30,35,40,60,40,45,50,55,80,55,60,65,70,100,70,75,80,90,125,90,100,110,125,200];
const MILESTONES=Object.freeze({
  5:"shadow",10:"city",15:"crimson",20:"council",25:"legend"
});
const REWARDS=Object.freeze(GOALS.map((points,i)=>Object.freeze({tier:i+1,points,xp:XP[i],mark:MILESTONES[i+1]||null})));
const MAX_TIER=REWARDS.length;
function progress(points){
  points=Number.isFinite(Number(points))?Math.max(0,Math.floor(Number(points))):0;
  const tier=REWARDS.filter(r=>points>=r.points).length;
  const floor=tier?REWARDS[tier-1].points:0,next=REWARDS[tier]?.points??null;
  return {points,tier,maxTier:MAX_TIER,floor,next,remaining:next===null?0:next-points,percent:next===null?100:Math.floor((points-floor)/(next-floor)*100)};
}
const PACT_QUERY=`
 WITH period AS (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Dubai')::date AS season),
 totals AS (
   SELECT COALESCE(sum((CASE WHEN r.won THEN 15 ELSE 10 END)*r.event_multiplier),0)::int AS points,count(*)::int AS matches
   FROM aqua_results r CROSS JOIN period p
   WHERE r.player_id=$1 AND NOT r.abandoned
     AND r.finished_at >= (p.season::timestamp AT TIME ZONE 'Asia/Dubai')
     AND r.finished_at < ((p.season+interval '1 month') AT TIME ZONE 'Asia/Dubai')
 )
 SELECT to_char(p.season,'YYYY-MM-DD') AS season,
   to_char(p.season+interval '1 month','YYYY-MM-DD') AS ends,
   t.points+COALESCE((SELECT sum(a.points)::int FROM aqua_extra_ad_awards a WHERE a.player_id=$1 AND a.kind='pact' AND a.day>=p.season AND a.day<p.season+interval '1 month'),0) AS points,t.matches,
   ARRAY(SELECT c.tier FROM aqua_pact_claims c WHERE c.player_id=$1 AND c.season=p.season ORDER BY c.tier) AS claimed,
   ARRAY(SELECT DISTINCT c.tier FROM aqua_pact_claims c WHERE c.player_id=$1 AND c.tier IN (5,10,15,20,25) ORDER BY c.tier) AS collection
 FROM period p CROSS JOIN totals t`;
async function readPact(database,id){
  const {rows}=await database.query(PACT_QUERY,[id]);
  const r=rows[0],p=progress(r.points),claimed=(r.claimed||[]).map(Number),collection=(r.collection||[]).map(Number);
  const markTier=collection.at(-1)||0;
  return {...p,season:r.season,ends:r.ends,matches:Number(r.matches)||0,claimed,collection,markTier,mark:MILESTONES[markTier]||null};
}
async function pactProfile(database,id){
  const {tier,maxTier,points,season,percent,markTier,mark}=await readPact(database,id);
  return {tier,maxTier,points,season,percent,markTier,mark};
}
function installPact(api,{route,fail,limited,notify,database=pool,transact=transaction}){
  const user=req=>req.session.profile.id;
  api.get("/pact",route(async(req,res)=>{
    const id=user(req);limited("pact:"+id,60,60000);
    res.json({...await readPact(database,id),rewards:REWARDS});
  }));
  api.post("/pact/claim",route(async(req,res)=>{
    const id=user(req);limited("pact-claim:"+id,40,60000);
    const {season,tier}=req.body||{};
    if(typeof season!=="string"||!/^\d{4}-\d{2}-01$/.test(season)||!(tier==="all"||Number.isInteger(tier)&&tier>=1&&tier<=MAX_TIER))fail(400,"طلب مكافأة غير صالح.");
    const result=await transact(async c=>{
      // Serializes claims and prevents awarding to a suspended/unregistered account.
      const locked=await c.query("SELECT id FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended FOR UPDATE",[id]);
      if(!locked.rowCount)fail(401,"سجّل الدخول من جديد.");
      const state=await readPact(c,id);
      if(state.season!==season)fail(409,"بدأ موسم جديد. حدّث الصفحة.");
      const eligible=REWARDS.filter(r=>r.tier<=state.tier&&!state.claimed.includes(r.tier)&&(tier==="all"||r.tier===tier));
      if(!eligible.length)fail(409,"المكافأة مقفلة أو مستلمة سابقاً.");
      const added=await c.query(`INSERT INTO aqua_pact_claims(player_id,season,tier)
        SELECT $1,$2::date,earned FROM unnest($3::int[]) AS t(earned)
        ON CONFLICT DO NOTHING RETURNING tier`,[id,state.season,eligible.map(r=>r.tier)]);
      const received=added.rows.map(r=>Number(r.tier));
      if(!received.length)fail(409,"استلمت المكافأة سابقاً.");
      const reward=REWARDS.filter(r=>received.includes(r.tier)).reduce((n,r)=>n+r.xp,0);
      const updated=await c.query("UPDATE aqua_players SET xp=xp+$2 WHERE id=$1 RETURNING xp",[id,reward]);
      return {state:{...await readPact(c,id),rewards:REWARDS},xp:updated.rows[0].xp,reward,received};
    });
    notify(id,{type:"profile_changed",xp:result.xp,cosmetics:cosmeticsFor({xp:result.xp})});
    res.json(result);
  }));
}
module.exports={REWARDS,MAX_TIER,MILESTONES,progress,readPact,pactProfile,installPact,PACT_QUERY};
