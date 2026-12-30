const { pool } = require("./database");
const { publicIdFor } = require("./identity");
const DAILY_COINS=5,STREAK_BONUS=20;
const rules = require("./public/progression-rules");
const { STYLE_LEVELS, MAX_LEVEL, levelOf, availableStyle, cosmeticsFor, progressFor } = rules;
const {REWARDS,isPeriod,endOf,gameRange,claimedSql,pendingSql,periodState,claimPeriod}=require("./period-rewards");
const {mode:adMode,lock:lockPlayer}=require("./daily-ads");
const day=REWARDS.daily.start;
function rewardState(p,key,r){
  const played=r.required?Number(p[key+"_games"])||0:0,claimed=Boolean(p[key+"_claimed"]);
  const daily=key==="daily"?{streak:Number(p.daily_streak)||0,nextStreak:claimed?Number(p.daily_streak)||1:(Number(p.daily_streak)||0)+1,coins:DAILY_COINS,bonus:STREAK_BONUS}:{}; 
  return {key,xp:r.xp,required:r.required,played,claimed,ready:!claimed&&played>=r.required,day:p[key+"_day"],reset:p[key+"_reset"],...daily,...(isPeriod(key)? {adRequired:adMode()==="live",pending:adMode()==="live"&&!!p[key+"_pending"]}: {})};
}
function installProgression(api,{route,fail,limited,notify,database=pool,transact}){
  api.get("/progression",route(async(req,res)=>{
    const id=req.session.profile.id;limited("progression:"+id,30,60000);
    const [leaderboard,history,me]=await Promise.all([
      database.query(`WITH ranked AS (
        SELECT id,name,wins,losses,xp,bag_frame,bag_ring,bag_title,bag_entry,row_number() OVER (ORDER BY wins DESC,xp DESC,id ASC)::int AS rank
        FROM aqua_players WHERE login_name IS NOT NULL AND NOT suspended AND NOT play_banned
      ), top_players AS (SELECT * FROM ranked ORDER BY rank LIMIT 100)
      SELECT * FROM top_players UNION ALL SELECT * FROM ranked WHERE id=$1 AND rank>100 ORDER BY rank`,[id]),
      database.query(`SELECT game_id::text AS game_id,won,side,winning_side,finished_at,rounds,player_count,mvp,abandoned,EXISTS(SELECT 1 FROM aqua_match_archive a WHERE a.game_id=aqua_results.game_id) AS archived FROM aqua_results
        WHERE player_id=$1 ORDER BY finished_at DESC NULLS LAST,game_id DESC LIMIT 50`,[id]),
      database.query(`SELECT p.xp,p.bag_frame,p.bag_ring,p.bag_title,p.bag_entry, CASE WHEN p.daily_reward_date >= ${day}-1 THEN greatest(p.daily_reward_streak,1) ELSE 0 END AS daily_streak,
        ${Object.entries(REWARDS).map(([key,r])=>`${isPeriod(key)?claimedSql(key,r.start):`COALESCE(p.${r.column}=${r.start},false)`} AS ${key}_claimed, (${r.start})::text AS ${key}_day, (${endOf(r)})::text AS ${key}_reset${isPeriod(key)?`, ${pendingSql(key,r.start)} AS ${key}_pending`:""}`).join(",\n")},
        (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${gameRange(REWARDS.weekly)}) AS weekly_games,
        (SELECT count(*)::int FROM aqua_results WHERE player_id=p.id AND ${gameRange(REWARDS.monthly)}) AS monthly_games
        FROM aqua_players p WHERE p.id=$1`,[id])
    ]);
    if(!me.rows.length)fail(401,"سجّل الدخول من جديد.");
    const p=me.rows[0],progress=progressFor(p.xp);
    const rewards=Object.fromEntries(Object.entries(REWARDS).map(([key,r])=>[key,rewardState(p,key,r)]));
    const placements=leaderboard.rows.map((r,i)=>({rank:r.rank??i+1,publicId:publicIdFor(r.id),name:r.name,wins:r.wins,losses:r.losses,xp:r.xp,level:levelOf(r.xp),frameStyle:cosmeticsFor(r).frameStyle,self:r.id===id}));
    res.json({leaderboard:placements.filter(r=>r.rank<=100),myPlacement:placements.find(r=>r.self)||null,
      history:history.rows,rewards,daily:rewards.daily,level:progress.level,maxLevel:MAX_LEVEL,progress,cosmetics:cosmeticsFor(p),styleLevels:STYLE_LEVELS});
  }));
  api.get("/progression/history/:id",route(async(req,res)=>{
    const id=req.session.profile.id,game=req.params.id;
    limited("match-history:"+id,30,60000);
    if(typeof game!=="string"||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(game))fail(400,"مباراة غير صالحة.");
    const {rows}=await database.query(`SELECT a.summary FROM aqua_match_archive a
      JOIN aqua_results r ON r.game_id=a.game_id AND r.player_id=$1
      WHERE a.game_id=$2`,[id,game]);
    if(!rows.length)fail(404,"هذا السجل غير متاح.");
    res.json(rows[0].summary);
  }));
  // The period and reward amounts are constants on the server, never user input.
  for(const [key,r] of Object.entries(REWARDS)){
    api.post("/progression/"+key,route(async(req,res)=>{
      const id=req.session.profile.id;limited(key+":"+id,15,60000);
      if(isPeriod(key)){
        if(adMode()==="live")fail(409,"شاهد إعلان المكافأة من زر الاستلام أولاً.");
        // Preserve ordinary bonus claims until production ads are activated.
        const row=await transact(async c=>{
          if(!await lockPlayer(c,id))return null;
          const state=await periodState(c,id,key);
          return state?.ready?claimPeriod(c,id,key,state.day):null;
        });
        if(!row)fail(409,"لم تكتمل مباريات المكافأة أو استلمتها سابقاً في هذه الفترة.");
        const cosmetics=cosmeticsFor(row);
        notify(id,{type:"profile_changed",xp:row.xp,cosmetics});
        return res.json({xp:row.xp,day:row.day,reward:r.xp,progress:progressFor(row.xp),cosmetics});
      }
      const requirement=r.required?`AND (SELECT count(*) FROM aqua_results WHERE player_id=p.id AND ${gameRange(r)}) >= $3`:"";
      const args=r.required?[id,r.xp,r.required]:[id,r.xp];
      const update=`UPDATE aqua_players p SET xp=p.xp+$2,${r.column}=${r.start}${key==="daily"?`,daily_reward_streak=CASE WHEN p.daily_reward_date=${day}-1 THEN greatest(p.daily_reward_streak,1)+1 ELSE 1 END`:""}
        WHERE p.id=$1 AND p.login_name IS NOT NULL AND NOT p.suspended AND p.${r.column} IS DISTINCT FROM ${r.start}
        ${requirement} RETURNING p.xp,p.bag_frame,p.bag_ring,p.bag_title,p.bag_entry,p.${r.column}::text AS day${key==="daily"?",p.daily_reward_streak AS streak,p.id":""}`;
      // The daily XP, streak and earned Aqua Coins commit together, including concurrent requests.
      const sql=key==="daily"?`WITH claimed AS (${update}), coins AS (
        INSERT INTO aqua_city_ledger(player_id,ref,delta)
        SELECT id,'daily-login:'||day,${DAILY_COINS}+CASE WHEN streak%7=0 THEN ${STREAK_BONUS} ELSE 0 END FROM claimed
        ON CONFLICT DO NOTHING RETURNING delta
      ) SELECT claimed.*,coalesce((SELECT delta FROM coins),0)::int AS coins FROM claimed`:update;
      const result=await database.query(sql,args);
      if(!result.rowCount)fail(409,r.required?"لم تكتمل مباريات المكافأة أو استلمتها سابقاً في هذه الفترة.":"استلمت مكافأة اليوم بالفعل. عُد غداً.");
      const row=result.rows[0],cosmetics=cosmeticsFor(row);
      notify(id,{type:"profile_changed",xp:row.xp,cosmetics});
      res.json({xp:row.xp,day:row.day,reward:r.xp,progress:progressFor(row.xp),cosmetics,...(key==="daily"?{streak:row.streak||1,coins:row.coins||0}:{})});
    }));
  }
  // Old clients must not be able to equip arbitrary styles through the old API.
  api.post("/progression/cosmetics",route(async(req,res)=>{
    const id=req.session.profile.id;limited("cosmetics:"+id,30,60000);
    const result=await database.query("SELECT xp,bag_frame,bag_ring,bag_title,bag_entry FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended",[id]);
    if(!result.rowCount)fail(401,"سجّل الدخول من جديد.");
    const cosmetics=cosmeticsFor(result.rows[0]);
    const {frame,card,entry}=req.body||{};
    if(frame!==cosmetics.frameStyle||card!==cosmetics.cardStyle||entry!==cosmetics.entryStyle)fail(403,"غيّر التصاميم المكتسبة من حقيبتي.");
    res.json({cosmetics});
  }));
}
module.exports={...rules,installProgression,REWARDS};
