const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const rules=require("../public/progression-rules");
const source=fs.readFileSync(path.join(__dirname,"../public/progression-ui.js"),"utf8");
const markup=fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
class Node{
  constructor(tag="div"){this.tag=tag;this.textContent="";this.children=[];this.dataset={};this.style={};this.attributes={};this.hidden=false;this.disabled=false;const classes=new Set();this.classList={toggle(name,force){const on=force===undefined?!classes.has(name):Boolean(force);if(on)classes.add(name);else classes.delete(name);return on;},contains:name=>classes.has(name)};}
  append(...n){this.children.push(...n);}
  replaceChildren(...n){this.children=n;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(k,fn){this[k]=fn;}
  querySelector(){return new Node();} querySelectorAll(){return [];}
  closest(s){if(s==="[data-preview-tier]"&&this.dataset.previewTier)return this;return s==="[data-claim-reward]"&&this.dataset.claimReward?this:null;}
}
const flush=()=>new Promise(setImmediate);
test("custom reward tiles use server eligibility; cosmetic milestones are read-only and match the active tier",async()=>{
  const ids=new Map();
  const el=id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id);};
  const xp=4650,base={leaderboard:[],history:[],progress:rules.progressFor(xp),level:45,styleLevels:rules.STYLE_LEVELS,cosmetics:rules.cosmeticsFor({xp}),rewards:{
    daily:{xp:25,ready:true,claimed:false,required:0,played:0,reset:"2026-12-28"},
    weekly:{xp:150,ready:false,claimed:false,required:5,played:3,reset:"2026-12-28"},
    monthly:{xp:500,ready:false,claimed:true,required:20,played:20,reset:"2027-01-01"}
  }};
  const calls=[],notes=[];
  const c={window:{MafiaProgressionRules:rules,AquaCosmetics:require("../public/cosmetic-art")},document:{getElementById:el,createElement:t=>new Node(t),hidden:false},fetch:async(url)=>{
    calls.push(url);
    if(url.endsWith("/daily")){base.rewards.daily.claimed=true;base.rewards.daily.ready=false;base.progress=rules.progressFor(xp+25);return{ok:true,json:async()=>({reward:25,progress:base.progress})};}
    return{ok:true,json:async()=>base};
  },setInterval:()=>{},console,Date,Number,Object,String,Math};
  vm.createContext(c);vm.runInContext(source,c);
  const panel=c.window.createProgressionPanel({getProfile:()=>({id:"test",xp}),refreshProfile:async()=>{},notify:x=>notes.push(x)});
  panel.visit(true);await flush();
  assert.equal(el("progressionPage").classList.contains("aq-noir-community"),true);
  assert.equal(el("aqLevelNumber").textContent,45);
  assert.equal(el("aqLevelFill").style.width,"50%");
  assert.equal(el("aqRewardList").children.length,3);
  const buttons=()=>el("aqRewardList").children.map(c=>c.children.at(-1).children.at(-1));
  assert.deepEqual(buttons().map(b=>b.disabled),[false,true,true]);
  const styles=el("aqStyleMilestones").children;
  assert.equal(styles.length,10);assert.equal(styles.find(s=>s.dataset.state==="active").dataset.tier,"crimson");
  assert.equal(styles.at(-1).dataset.state,"locked");
  const demos=[],before=calls.length;
  c.window.rankFX={preview:p=>demos.push(p.frame_style)};
  for(const tile of styles)el("progressionPage").click({target:tile.children.at(-1).children.at(-1)});
  assert.deepEqual(demos,[]); // Entrance effects are deliberately never previewed.
  assert.equal(styles.at(-1).children[0].children[0].src,"/shop/royal-frame.webp");assert.match(styles.at(-1).children.at(-1).children[0].textContent,/مقفل/);
  assert.equal(calls.length,before);
  assert.equal(styles.at(-1).dataset.state,"locked");
  assert.equal(base.progress.style,"crimson");
  el("progressionPage").click({target:buttons()[1]});await flush();
  assert.equal(calls.filter(url=>url.endsWith("/weekly")).length,0);
  el("progressionPage").click({target:buttons()[0]});await flush();await flush();
  assert.equal(calls.filter(url=>url.endsWith("/daily")).length,1);
  assert.equal(buttons()[0].disabled,true);assert.equal(buttons()[0].textContent,"تم الاستلام");assert.equal(notes.length,1);
  const section=markup.slice(markup.indexOf('id="progressionPage"'),markup.indexOf('id="worldPlayPage"'));
  assert.doesNotMatch(section,/<select\b|aqStyleSave|aqFrameStyle/);
  assert.ok(markup.indexOf("/progression-rules.js")<markup.indexOf("/app.js"));
});
test("rank entrance runs once per seated player and returns on reconnect",()=>{
 const app=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 const code=app.slice(app.indexOf("  function syncRankArrivals"),app.indexOf("  function render() {"));
 const player={id:"A",name:"Player",connected:true,entryStyle:"legendary"};
 const seat=new Node();seat.dataset.player="A";seat.querySelector=()=>null;
 const announcements=[];
 const ctx={room:{id:"G",phase:"lobby",players:[player]},grid:{querySelectorAll:()=>[seat]},safeStyle:x=>x,document:{createElement:t=>new Node(t)},toast:t=>announcements.push(t)};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 ctx.syncRankArrivals(ctx.grid);player.micOn=true;ctx.syncRankArrivals(ctx.grid);
 assert.equal(announcements.length,1);assert.equal(seat.children.length,1);
 player.connected=false;ctx.syncRankArrivals(ctx.grid);player.connected=true;ctx.syncRankArrivals(ctx.grid);
 assert.equal(announcements.length,2);
});
test("cinematic preview, one entrance on join, no repeat on mic or entry into night",()=>{
 const file=fs.readFileSync(path.join(__dirname,"../public/arrival.js"),"utf8");
 const seen=[],paint=new Proxy({},{get:()=>()=>{}});
 const createElement=()=>({dataset:{},setAttribute(){},append(){},remove(){this.removed=true},querySelector(){return null},getContext:()=>paint});
 const window={MafiaProgressionRules:rules};
 const c={window,document:{createElement,body:{append:n=>seen.push(n)},addEventListener(){},getElementById(){return null}},matchMedia:()=>({matches:true}),localStorage:{getItem:()=>"off"},requestAnimationFrame:()=>1,setTimeout:()=>1,clearTimeout(){}};
 vm.runInNewContext(file,c);
 const me={id:"A",name:"Test",connected:true,frame_style:"dragon",entryStyle:"dragon"},r={id:"1",players:[me],phase:"lobby"};
 window.rankFX.preview(me);assert.equal(seen[0].dataset.tier,"dragon");
 window.rankFX.room(r,"A");assert.equal(seen.length,2);
 me.micOn=true;window.rankFX.room(r,"A");assert.equal(seen.length,2);
 r.phase="night";window.rankFX.room(r,"A");assert.ok(seen[1].removed);
});
test("founder entrance and gem frame are reserved for the founder ID",()=>{
 const file=fs.readFileSync(path.join(__dirname,"../public/arrival.js"),"utf8");
 const seen=[],paint=new Proxy({},{get:()=>()=>{}});
 const createElement=()=>({dataset:{},style:{},children:[],setAttribute(){},append(...nodes){this.children.push(...nodes)},remove(){this.removed=true},querySelector(){return null},getContext:()=>paint});
 const window={MafiaProgressionRules:rules};
 const c={window,document:{createElement,body:{append:n=>seen.push(n)},addEventListener(){},getElementById(){return null}},matchMedia:()=>({matches:true}),localStorage:{getItem:()=>"off"},requestAnimationFrame:()=>1,setTimeout:()=>1,clearTimeout(){}};
 vm.runInNewContext(file,c);
 const founder={id:"AQ-0B4A5585",name:"SVQPRO",frame_style:"legendary"};
 window.rankFX.preview(founder);
 assert.match(seen[0].className,/imperial-entry/);
 assert.equal(seen[0].children[0].children.filter(n=>n.className==="founder-spark").length,20);
 assert.equal(seen[0].children[1].children[0].textContent,"وصل مؤسس المدينة");
 const avatar=createElement();window.rankFX.frame(avatar,"legendary",founder.id);
 assert.equal(avatar.children[0].imperial,true);
 for(const id of ["AQ-CED3CC89","AQ-12345678"]){
  window.rankFX.preview({...founder,id});
  assert.equal(seen.at(-1).className,"aq-entrance");
  const otherAvatar=createElement();window.rankFX.frame(otherAvatar,"legendary",id);
  assert.equal(otherAvatar.children[0].imperial,false);
 }
});
