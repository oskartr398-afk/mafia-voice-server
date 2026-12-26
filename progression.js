const { pool } = require("./database");
const { publicIdFor } = require("./identity");
const STYLE_LEVELS=Object.freeze({classic:1,gold:5,aqua:10,crimson:20,royal:30});
const DAILY_XP=25;
const day="(now() AT TIME ZONE 'Asia/Dubai')::date";
const levelOf=xp=>1+Math.floor(Math.max(0,Number(xp)||0)/100);
function availableStyle(style,xp){return typeof style==="string"&&Object.hasOwn(STYLE_LEVELS,style)&&levelOf(xp)>=STYLE_LEVELS[style];}
function cosmeticsFor(profile){
  const style=key=>availableStyle(profile?.[key],profile?.xp)?profile[key]:"classic";
  return {frameStyle:style("frame_style"),cardStyle:style("card_style"),entryStyle:style("entry_style")};
}
function installProgression(api,{route,fail,limited,notify,database=pool}){
  api.get("/progression",route(async(req,res)=>{
    const id=req.session.profile.id;limited("progression:"+id,30,60000);
    const [leaderboard,history,me]=await Promise.all([
      database.query(`SELECT id,name,wins,losses,xp,frame_style FROM aqua_players
        WHERE login_name IS NOT NULL AND NOT suspended AND NOT play_banned
        ORDER BY wins DESC,xp DESC,id ASC LIMIT 100`),
      database.query(`SELECT won,side,winning_side,finished_at,rounds,player_count FROM aqua_results
        WHERE player_id=$1 ORDER BY finished_at DESC NULLS LAST,game_id DESC LIMIT 50`,[id]),
      database.query(`SELECT xp,frame_style,card_style,entry_style,COALESCE(daily_reward_date=${day},false) AS claimed,
        ${day}::text AS reward_day FROM aqua_players WHERE id=$1`,[id])
    ]);
    if(!me.rows.length)fail(401,"سجّل الدخول من جديد.");
    const p=me.rows[0];
    res.json({leaderboard:leaderboard.rows.map((r,i)=>({rank:i+1,publicId:publicIdFor(r.id),name:r.name,wins:r.wins,losses:r.losses,xp:r.xp,frameStyle:cosmeticsFor(r).frameStyle,self:r.id===id})),
      history:history.rows,daily:{claimed:p.claimed,day:p.reward_day,xp:DAILY_XP},level:levelOf(p.xp),cosmetics:cosmeticsFor(p),styleLevels:STYLE_LEVELS});
  }));
  api.post("/progression/daily",route(async(req,res)=>{
    const id=req.session.profile.id;limited("daily:"+id,15,60000);
    const result=await database.query(`UPDATE aqua_players SET xp=xp+$2,daily_reward_date=${day}
      WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended AND daily_reward_date IS DISTINCT FROM ${day}
      RETURNING xp,daily_reward_date::text AS day`,[id,DAILY_XP]);
    if(!result.rowCount)fail(409,"استلمت مكافأة اليوم بالفعل. عُد غداً.");
    notify(id,{type:"profile_changed",xp:result.rows[0].xp});res.json({xp:result.rows[0].xp,day:result.rows[0].day,reward:DAILY_XP});
  }));
  api.post("/progression/cosmetics",route(async(req,res)=>{
    const id=req.session.profile.id;limited("cosmetics:"+id,30,60000);
    const {frame,card,entry}=req.body||{};
    const keys=[frame,card,entry];
    if(!keys.every(v=>typeof v==="string"&&Object.hasOwn(STYLE_LEVELS,v)))fail(400,"اختر تصميماً صالحاً.");
    const min=Math.max(...keys.map(v=>STYLE_LEVELS[v]));
    const result=await database.query(`UPDATE aqua_players SET frame_style=$2,card_style=$3,entry_style=$4
      WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended AND xp >= $5
      RETURNING xp,frame_style,card_style,entry_style`,[id,frame,card,entry,(min-1)*100]);
    if(!result.rowCount)fail(403,"هذا التصميم يحتاج مستوى أعلى.");
    const cosmetics=cosmeticsFor(result.rows[0]);notify(id,{type:"profile_changed",xp:result.rows[0].xp,cosmetics,frame_style:frame,card_style:card,entry_style:entry});
    res.json({cosmetics});
  }));
}
module.exports={installProgression,availableStyle,cosmeticsFor,levelOf,STYLE_LEVELS};
