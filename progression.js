const { pool } = require("./database");
const { publicIdFor } = require("./identity");
const rules = require("./public/progression-rules");
const { STYLE_LEVELS, MAX_LEVEL, levelOf, availableStyle, cosmeticsFor, progressFor } = rules;
const localNow="(now() AT TIME ZONE 'Asia/Dubai')";
const day=localNow+"::date";
const week="date_trunc('week', "+localNow+")::date";
const month="date_trunc('month', "+localNow+")::date";
const REWARDS=Object.freeze({
  daily:Object.freeze({xp:25,required:0,column:"daily_reward_date",start:day,step:"1 day"}),
  weekly:Object.freeze({xp:150,required:5,column:"weekly_reward_date",start:week,step:"7 days"}),
  monthly:Object.freeze({xp:500,required:20,column:"monthly_reward_date",start:month,step:"1 month"})
});
const endOf=r=>"("+r.start+" + interval '"+r.step+"')::date";
const boundary=date=>"("+date+"::timestamp AT TIME ZONE 'Asia/Dubai')";
function gameRange(r){return "NOT abandoned AND finished_at >= "+boundary("("+r.start+")")+" AND finished_at < "+boundary("("+endOf(r)+")");}
function rewardState(p,key,r){
  const played=r.required?Number(p[key+"_games"])||0:0,claimed=Boolean(p[key+"_claimed"]);
  return {key,xp:r.xp,required:r.required,played,claimed,ready:!claimed&&played>=r.required,day:p[key+"_day"],reset:p[key+"_reset"]};
}
function installProgression(api,{route,fail,limited,notify,database=pool}){
  api.get("/progression",route(async(req,res)=>{
    const id=req.session.profile.id;limited("progression:"+id,30,60000);
    const [leaderboard,history,me]=await Promise.all([
      database.query(`SELECT id,name,wins,losses,xp FROM aqua_players
        WHERE login_name IS NOT NULL AND NOT suspended AND NOT play_banned
        ORDER BY wins DESC,xp DESC,id ASC LIMIT 100`),
      database.query(`SELECT won,side,winning_side,finished_at,rounds,player_count,mvp,abandoned FROM aqua_results
        WHERE player_id=$1 ORDER BY finished_at DESC NULLS LAST,game_id DESC LIMIT 50`,[id]),
      database.query(`SELECT p.xp,
        ${Object.entries(REWARDS).map(([key,r])=>`COALESCE(p.${r.column}=${r.start},false) AS ${key}_claimed, (${r.start})::text AS ${key}_day, (${endOf(r)})::text AS ${key}_reset`).join(",\n")},
        (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${gameRange(REWARDS.weekly)}) AS weekly_games,
        (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${gameRange(REWARDS.monthly)}) AS monthly_games
        FROM aqua_players p WHERE p.id=$1`,[id])
    ]);
    if(!me.rows.length)fail(401,"سجّل الدخول من جديد.");
    const p=me.rows[0],progress=progressFor(p.xp);
    const rewards=Object.fromEntries(Object.entries(REWARDS).map(([key,r])=>[key,rewardState(p,key,r)]));
    res.json({leaderboard:leaderboard.rows.map((r,i)=>({rank:i+1,publicId:publicIdFor(r.id),name:r.name,wins:r.wins,losses:r.losses,xp:r.xp,level:levelOf(r.xp),frameStyle:cosmeticsFor(r).frameStyle,self:r.id===id})),
      history:history.rows,rewards,daily:rewards.daily,level:progress.level,maxLevel:MAX_LEVEL,progress,cosmetics:cosmeticsFor(p),styleLevels:STYLE_LEVELS});
  }));
  // The period and reward amounts are constants on the server, never user input.
  for(const [key,r] of Object.entries(REWARDS)){
    api.post("/progression/"+key,route(async(req,res)=>{
      const id=req.session.profile.id;limited(key+":"+id,15,60000);
      const requirement=r.required?`AND (SELECT count(*) FROM aqua_results WHERE player_id=p.id AND ${gameRange(r)}) >= $3`:"";
      const args=r.required?[id,r.xp,r.required]:[id,r.xp];
      const result=await database.query(`UPDATE aqua_players p SET xp=p.xp+$2,${r.column}=${r.start}
        WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.${r.column} IS DISTINCT FROM ${r.start}
        ${requirement} RETURNING p.xp,p.${r.column}::text AS day`,args);
      if(!result.rowCount)fail(409,r.required?"لم تكتمل مباريات المكافأة أو استلمتها سابقاً في هذه الفترة.":"استلمت مكافأة اليوم بالفعل. عُد غداً.");
      const row=result.rows[0],cosmetics=cosmeticsFor(row);
      notify(id,{type:"profile_changed",xp:row.xp,cosmetics});
      res.json({xp:row.xp,day:row.day,reward:r.xp,progress:progressFor(row.xp),cosmetics});
    }));
  }
  // Old clients must not be able to equip arbitrary styles through the old API.
  api.post("/progression/cosmetics",route(async(req,res)=>{
    const id=req.session.profile.id;limited("cosmetics:"+id,30,60000);
    const result=await database.query("SELECT xp FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended",[id]);
    if(!result.rowCount)fail(401,"سجّل الدخول من جديد.");
    const cosmetics=cosmeticsFor(result.rows[0]);
    const {frame,card,entry}=req.body||{};
    if(frame!==cosmetics.frameStyle||card!==cosmetics.cardStyle||entry!==cosmetics.entryStyle)fail(403,"التصاميم تُفعّل تلقائياً حسب مستواك ولا يمكن تغييرها يدوياً.");
    res.json({cosmetics});
  }));
}
module.exports={...rules,installProgression,REWARDS};
