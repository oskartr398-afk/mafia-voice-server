const test=require("node:test");
const assert=require("node:assert/strict");
const {availableStyle,cosmeticsFor,installProgression,levelOf,xpForLevel,progressFor,STYLE_LEVELS,MAX_LEVEL,REWARDS}=require("../progression");
const browserRules=require("../public/progression-rules");
function harness(database){
  const routes=new Map(),notices=[];
  installProgression({get:(p,f)=>routes.set(p,f),post:(p,f)=>routes.set(p,f)},{route:f=>f,fail:(status,message)=>{throw Object.assign(new Error(message),{status});},limited:()=>{},notify:(id,p)=>notices.push([id,p]),database,transact:async fn=>fn(database)});
  const req={session:{profile:{id:"AQ-00000001"}}};
  return {routes,notices,req,async call(path,body){let result;await routes.get("/progression"+path)({...req,body},{json:v=>result=v});return result;}};
}
test("shared curve caps at 120 and costs rise steeply after 45",()=>{
  assert.equal(levelOf(0),1);assert.equal(xpForLevel(45),4400);
  assert.equal(xpForLevel(46)-xpForLevel(45),500);
  assert.equal(MAX_LEVEL,120);assert.equal(levelOf(999999999),120);
  for(let l=2;l<=120;l++){assert.equal(levelOf(xpForLevel(l)),l);assert.equal(levelOf(xpForLevel(l)-1),l-1);}
  const cost=l=>xpForLevel(l+1)-xpForLevel(l);
  for(let l=46;l<120;l++)assert.ok(cost(l)>cost(l-1));
  assert.ok(cost(119)>8500);assert.equal(progressFor(xpForLevel(120)).percent,100);
  const middle=progressFor(4650);assert.equal(middle.level,45);assert.equal(middle.remaining,250);assert.equal(middle.percent,50);
  assert.equal(browserRules.levelOf(12345),levelOf(12345));
});
test("cosmetics auto-equip only the highest unlocked tier, ignoring stored selections",()=>{
  for(const [style,l] of Object.entries(STYLE_LEVELS)){
    assert.equal(availableStyle(style,xpForLevel(l)),true);
    if(l>1)assert.equal(availableStyle(style,xpForLevel(l)-1),false);
    assert.deepEqual(cosmeticsFor({xp:xpForLevel(l),frame_style:"royal",card_style:"classic",entry_style:"bad"}),{frameStyle:style,cardStyle:style,entryStyle:style});
  }
  assert.equal(availableStyle("__proto__",999999),false);
  assert.equal(cosmeticsFor({xp:0,frame_style:"legendary"}).frameStyle,"classic");
});
test("daily, weekly and monthly claims each use an atomic SQL update with server-only XP and period eligibility",async()=>{
  let xp=0,notices=0;const claimed=new Set();
  const fake={query:async(sql,args)=>{
    assert.equal(args[0],"AQ-00000001");
    if(sql.includes("FOR UPDATE")){assert.match(sql,/NOT suspended/);return {rowCount:1,rows:[{id:args[0]}]};}
    if(sql.includes(" AS played")&&sql.includes("aqua_progression_reward_claims")){
      const type=sql.includes("date_trunc('week'")?"weekly":"monthly";
      assert.match(sql,/NOT abandoned/);assert.match(sql,/finished_at >=/);assert.match(sql,/finished_at </);
      return {rows:[{day:"2026-12-27",reset:"2027-01-01",played:REWARDS[type].required,claimed:claimed.has(type)}]};
    }
    if(sql.includes("INSERT INTO aqua_progression_reward_claims")){
      const [id,period,type,required,reward]=args,r=REWARDS[type];
      assert.equal(period,"2026-12-27");assert.equal(required,r.required);assert.equal(reward,r.xp);
      assert.match(sql,/IS DISTINCT FROM/);assert.match(sql,/ON CONFLICT DO NOTHING/);assert.match(sql,/UPDATE aqua_players p SET xp=p.xp\+\$5/);
      assert.match(sql,/NOT abandoned/);assert.match(sql,/count\(\*\) FROM aqua_results/);
      if(claimed.has(type))return {rowCount:0,rows:[]};
      claimed.add(type);xp+=reward;return {rowCount:1,rows:[{xp,day:period}]};
    }
    assert.match(sql,/UPDATE aqua_players p SET xp=p.xp\+\$2/);assert.match(sql,/IS DISTINCT FROM/);assert.match(sql,/Asia\/Dubai/);
    assert.match(sql,/SET xp=p.xp\+\$2,daily_reward_date=/);assert.equal(args[1],REWARDS.daily.xp);
    assert.match(sql,/INSERT INTO aqua_city_ledger/);assert.match(sql,/ON CONFLICT DO NOTHING/);
    if(claimed.has("daily"))return {rowCount:0,rows:[]};
    claimed.add("daily");xp+=REWARDS.daily.xp;return {rowCount:1,rows:[{xp,day:"2026-12-27",streak:1,coins:5}]};
  }};
  const h=harness(fake);
  for(const [key,r] of Object.entries(REWARDS)){
    const a=await h.call("/"+key,{xp:999999,required:0});
    assert.equal(a.reward,r.xp);assert.equal(a.progress.level,levelOf(a.xp));
    await assert.rejects(()=>h.call("/"+key),e=>e.status===409);
  }
  assert.equal(xp,675);assert.equal(h.notices.length,3);
});
test("weekly/monthly cannot be awarded before the real-match requirement",async()=>{
  const h=harness({query:async(sql,args)=>{
    assert.equal(args[0],"AQ-00000001");
    if(sql.includes("FOR UPDATE"))return {rowCount:1,rows:[{id:args[0]}]};
    assert.match(sql,/ AS played/);assert.match(sql,/NOT abandoned/);
    const required=sql.includes("date_trunc('week'")?5:20;
    return {rows:[{day:"2026-12-27",played:required-1,claimed:false}]};
  }});
  await assert.rejects(()=>h.call("/weekly"),e=>e.status===409);
  await assert.rejects(()=>h.call("/monthly"),e=>e.status===409);
  assert.equal(h.notices.length,0);
});
test("progression status exposes current period counts and unlocked server cosmetics",async()=>{
  const xp=xpForLevel(45);
  const h=harness({query:async(sql)=>{
    if(sql.includes("LIMIT 100"))return{rows:[{id:"AQ-00000001",name:"TestPlayer",wins:7,losses:2,xp}]};
    if(sql.includes("LIMIT 50"))return{rows:[]};
    assert.match(sql,/weekly_games/);assert.match(sql,/monthly_games/);
    return {rows:[{xp,daily_claimed:true,daily_day:"2026-12-27",weekly_claimed:false,weekly_games:5,monthly_claimed:false,monthly_games:3}]};
  }});
  const result=await h.call("");
  assert.equal(result.level,45);assert.equal(result.maxLevel,120);
  assert.equal(result.rewards.daily.ready,false);
  assert.equal(result.rewards.weekly.ready,true);
  assert.equal(result.rewards.monthly.ready,false);
  assert.equal(result.cosmetics.frameStyle,"crimson");
  assert.equal(result.leaderboard[0].level,45);
});
test("legacy customization requests cannot choose another style, even an unlocked one",async()=>{
  const h=harness({query:async(sql)=>{assert.match(sql,/SELECT xp/);return {rowCount:1,rows:[{xp:xpForLevel(45)}]};}});
  await assert.rejects(()=>h.call("/cosmetics",{frame:"royal",card:"crimson",entry:"gold"}),e=>e.status===403);
  await assert.rejects(()=>h.call("/cosmetics",{frame:"classic",card:"classic",entry:"classic"}),e=>e.status===403);
  assert.deepEqual((await h.call("/cosmetics",{frame:"crimson",card:"crimson",entry:"crimson"})).cosmetics,{frameStyle:"crimson",cardStyle:"crimson",entryStyle:"crimson"});
});
test("global placement remains accurate even outside the top 100",async()=>{
 const h=harness({query:async(sql,args)=>{
   if(sql.includes("LIMIT 100")){assert.deepEqual(args,["AQ-00000001"]);return {rows:[
    {id:"AQ-00000002",name:"Leader",wins:900,losses:4,xp:10000,rank:1},
    {id:"AQ-00000001",name:"MyPlayer",wins:1,losses:0,xp:50,rank:117}
   ]};}
   if(sql.includes("LIMIT 50"))return {rows:[]};
   return {rows:[{xp:50,weekly_games:0,monthly_games:0}]};
 }});
 const result=await h.call("");assert.equal(result.leaderboard.length,1);assert.equal(result.leaderboard[0].rank,1);assert.equal(result.myPlacement.rank,117);assert.equal(result.myPlacement.self,true);
});
