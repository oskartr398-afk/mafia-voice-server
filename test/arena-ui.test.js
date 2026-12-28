const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");
test("three arena modes select one accessible panel without replacing actions",()=>{
 const modes=["quick","rooms","training"];
 const tabs=modes.map(arenaMode=>({dataset:{arenaMode},events:{},attrs:{},tabIndex:-1,setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.events[k]=f},focus(){this.focused=true}}));
 const panels=modes.map(arenaPanel=>({dataset:{arenaPanel},hidden:false}));
 const window={},document={documentElement:{dir:"rtl"},getElementById(){return{querySelectorAll:()=>tabs}},querySelectorAll:()=>panels};
 vm.runInNewContext(read("public/arena-ui.js"),{window,document});
 const check=mode=>{
  assert.deepEqual(tabs.filter(t=>t.attrs["aria-selected"]==="true").map(t=>t.dataset.arenaMode),[mode]);
  assert.deepEqual(tabs.filter(t=>t.tabIndex===0).map(t=>t.dataset.arenaMode),[mode]);
  assert.deepEqual(panels.filter(p=>!p.hidden).map(p=>p.dataset.arenaPanel),[mode]);
 };
 check("quick");tabs[1].events.click();check("rooms");
 tabs[1].events.keydown({key:"ArrowLeft",preventDefault(){}});check("training");assert.ok(tabs[2].focused);
 tabs[2].events.keydown({key:"Home",preventDefault(){}});check("quick");
 window.AquaArena.select("unknown");check("quick");
});
test("tabbed arena keeps quick match, public/private rooms, training and saved room controls",()=>{
 const html=read("public/index.html"),app=read("public/app.js");
 const arena=html.slice(html.indexOf('id="worldPlayPage"'),html.indexOf('id="roomsPage"'));
 assert.equal((arena.match(/role="tab"/g)||[]).length,3);
 assert.equal((arena.match(/role="tabpanel"/g)||[]).length,3);
 assert.match(arena,/id="quickMatchBtn"/);assert.match(arena,/data-hub-page="roomsPage"/);assert.match(arena,/id="openTrainingSetupBtn"/);assert.match(arena,/id="resumeRoomBtn"/);
 assert.match(app,/send\("quick_match"/);assert.match(app,/showRoomSetup\("training"\)/);
 assert.match(arena,/id="worldOnlineCount"/);
 for(const mode of ["quick","rooms","training"]){
  const b=fs.readFileSync(path.join(__dirname,"../public/arena-art",mode+".webp"));
  assert.equal(b.toString("ascii",0,4),"RIFF");assert.equal(b.toString("ascii",8,12),"WEBP");assert.ok(b.length<100000);
 }
});
