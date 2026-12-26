const test=require("node:test");
const assert=require("node:assert/strict");
const {availableStyle,cosmeticsFor,installProgression,levelOf}=require("../progression");
test("rank cosmetics unlock at exact thresholds and never accept arbitrary values",()=>{
  assert.equal(levelOf(0),1);assert.equal(levelOf(400),5);assert.equal(availableStyle("gold",399),false);
  assert.equal(availableStyle("gold",400),true);assert.equal(availableStyle("royal",2899),false);
  assert.equal(availableStyle("royal",2900),true);assert.equal(availableStyle("__proto__",9999),false);
  assert.deepEqual(cosmeticsFor({xp:400,frame_style:"gold",card_style:"royal",entry_style:"bad"}),{frameStyle:"gold",cardStyle:"classic",entryStyle:"classic"});
});
test("daily reward is guarded by one atomic database update and duplicate claim is refused",async()=>{
  const routes=new Map(),notices=[];let claimed=false;
  const database={query:async(sql,args)=>{assert.match(sql,/daily_reward_date IS DISTINCT FROM/);assert.deepEqual(args,["AQ-00000001",25]);if(claimed)return {rowCount:0,rows:[]};claimed=true;return {rowCount:1,rows:[{xp:25,day:"2026-12-26"}]};}};
  const api={get:(p,f)=>routes.set(p,f),post:(p,f)=>routes.set(p,f)};
  installProgression(api,{route:f=>f,fail:(status,message)=>{throw Object.assign(new Error(message),{status});},limited:()=>{},notify:(id,p)=>notices.push([id,p]),database});
  const req={session:{profile:{id:"AQ-00000001"}}};let response;const res={json:v=>response=v};
  await routes.get("/progression/daily")(req,res);assert.equal(response.reward,25);assert.equal(notices.length,1);
  await assert.rejects(()=>routes.get("/progression/daily")(req,res),e=>e.status===409);assert.equal(notices.length,1);
});
test("cosmetics update sends required XP threshold to the server database",async()=>{
  const routes=new Map();const database={query:async(sql,args)=>{assert.match(sql,/xp >=/);assert.equal(args[4],2900);return {rowCount:0,rows:[]};}};
  installProgression({get:(p,f)=>routes.set(p,f),post:(p,f)=>routes.set(p,f)},{route:f=>f,fail:(status,message)=>{throw Object.assign(new Error(message),{status});},limited:()=>{},notify:()=>{},database});
  await assert.rejects(()=>routes.get("/progression/cosmetics")({session:{profile:{id:"AQ-00000001"}},body:{frame:"royal",card:"classic",entry:"gold"}},{}),e=>e.status===403);
});
