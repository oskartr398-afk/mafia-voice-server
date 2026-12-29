"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
const markup=read("public/index.html"),app=read("public/app.js"),community=read("public/community-ui.js"),progression=read("public/progression-ui.js");
const worldSubscriptionCode=app.slice(app.indexOf("  function currentWorldSubscription("),app.indexOf('  document.addEventListener("visibilitychange",updateWorldSubscription)'));
const mountDirectoryCode=app.slice(app.indexOf("  function mountRoomDirectory("),app.indexOf("  function connect("));
class Node{
 constructor(){this.dataset={};this.classes=new Set();this.children=[];this.attributes={};this.hidden=false;this.disabled=false;this.classList={add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),contains:k=>this.classes.has(k),toggle:(k,v)=>{const on=v===undefined?!this.classes.has(k):v;on?this.classes.add(k):this.classes.delete(k);return on;}};}
 append(...n){for(const child of n){if(child.parentElement)child.parentElement.children=child.parentElement.children.filter(c=>c!==child);child.parentElement=this;this.children.push(child);}}
 replaceChildren(...n){this.children=n;}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return (this._text||"")+this.children.map(c=>c.textContent).join(" ");}
 setAttribute(k,v){this.attributes[k]=String(v);}
 removeAttribute(k){delete this.attributes[k];}
 hasAttribute(k){return Object.hasOwn(this.attributes,k);}
 addEventListener(k,fn){this[k]=fn;}
 querySelector(){return new Node();}
 querySelectorAll(){return [];}
}
function harness(){const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id);};return {el,ids};}
test("each play and room destination has a single independent purpose",()=>{
 const play=markup.slice(markup.indexOf('id="worldPlayPage"'),markup.indexOf('id="roomsPage"'));
 const rooms=markup.slice(markup.indexOf('id="roomsPage"'),markup.indexOf('id="globalChatPage"'));
 assert.match(play,/id="quickMatchBtn"/);assert.match(play,/data-hub-page="roomsPage"/);assert.match(play,/id="openTrainingSetupBtn"/);
 assert.doesNotMatch(play,/id="worldRooms"|id="openPrivateRoomBtn"|progressionPage|communityPage/);
 assert.match(rooms,/id="worldRooms"/);assert.match(rooms,/id="refreshWorldBtn"/);assert.match(rooms,/id="openPrivateRoomBtn"/);assert.match(rooms,/id="openJoinRoomBtn"/);
 const nav=markup.slice(markup.indexOf('<nav class="hub-nav"'),markup.indexOf('id="hubHomePage"'));
 assert.match(nav,/data-hub-page="communityPage"/);
 assert.doesNotMatch(nav,/data-hub-page="worldPlayPage"/);
 const home=markup.slice(markup.indexOf('id="hubHomePage"'),markup.indexOf('id="profilePage"'));
 assert.match(home,/id="openLobbyBtn"/);assert.doesNotMatch(home,/data-hub-page="worldPlayPage"|id="resumeRoomBtn"/);assert.match(play,/id="resumeRoomBtn"/);
});
test("mode-specific setup and back buttons preserve the matching destination",()=>{
 const {el}=harness(),pages=["hubHomePage","profilePage","worldPlayPage","roomsPage","globalChatPage","friendsPage","gameRulesPage","progressionPage","communityPage"];
 const nav=pages.filter(p=>["hubHomePage","communityPage","globalChatPage","friendsPage"].includes(p)).map(p=>{const e=new Node();e.dataset.hubPage=p;e.classes.add("hub-nav-item");return e;});
 const visits=[],ctx={$:el,document:{querySelectorAll:()=>nav,querySelector:()=>new Node()},window:{scrollTo(){},AquaCommunity:{visit:(...args)=>visits.push(["community",...args])}},renderProfile(){},social:{visit(){},refreshProfile(){}},progression:{visit:(...args)=>visits.push(["progression",...args])},currentProfile:null,ws:null,WebSocket:{OPEN:1},send(){}};
 const src=app.slice(app.indexOf("  function setHubPage("),app.indexOf('  $("resumeRoomBtn").addEventListener'));
 vm.runInNewContext(worldSubscriptionCode+mountDirectoryCode+app.slice(app.indexOf("  function clearRoomPasswords("),app.indexOf("  function checkRoomPassword("))+src,ctx);
 el("openLobbyBtn").click();assert.equal(el("appDashboard").dataset.hubActive,"worldPlayPage");
 el("arenaRooms").hidden=false;ctx.mountRoomDirectory();assert.equal(el("worldPanel").parentElement,el("arenaDirectorySlot"));
 el("arenaCreatePrivateBtn").click();assert.equal(el("setupCreatePanel").hidden,false);el("backDashboardBtn").click();assert.equal(el("appDashboard").dataset.hubActive,"worldPlayPage");
 ctx.setHubPage("roomsPage");assert.equal(el("worldPanel").parentElement,el("fullDirectorySlot"));
 el("openPrivateRoomBtn").click();assert.equal(el("roomCapacityPanel").hidden,false);assert.equal(el("setupCreatePanel").hidden,false);assert.equal(el("setupJoinPanel").hidden,true);assert.equal(el("setupTrainingPanel").hidden,true);
 el("roomCreatePassword").value="A1B2";el("backDashboardBtn").click();assert.equal(el("roomCreatePassword").value,"");assert.equal(el("appDashboard").dataset.hubActive,"roomsPage");assert.equal(nav.find(n=>n.dataset.hubPage==="hubHomePage").classes.has("active"),true);
 el("openJoinRoomBtn").click();assert.equal(el("setupModeMark").dataset.aqIcon,"city");assert.equal(el("roomCapacityPanel").hidden,true);assert.equal(el("setupJoinPanel").hidden,false);assert.equal(el("setupCreatePanel").hidden,true);
 el("backDashboardBtn").click();assert.equal(el("appDashboard").dataset.hubActive,"roomsPage");
 ctx.showRoomSetup("training");assert.equal(el("setupModeMark").dataset.aqIcon,"target");assert.equal(el("roomCapacityPanel").hidden,false);assert.equal(el("setupTrainingPanel").hidden,false);assert.equal(el("setupCreatePanel").hidden,true);assert.equal(el("setupJoinPanel").hidden,true);
 el("backDashboardBtn").click();assert.equal(el("appDashboard").dataset.hubActive,"worldPlayPage");
 ctx.setHubPage("communityPage","familyRank");assert.deepEqual(visits.at(-1),["community",true,"familyRank"]);
 ctx.setHubPage("progressionPage","style");assert.deepEqual(visits.at(-2),["progression",true,"style"]);assert.equal(nav.find(n=>n.dataset.hubPage==="communityPage").classes.has("active"),true);
});
test("system Back restores hub destinations and their detail tabs without growing history",()=>{
 const {el}=harness(),window={scrollTo(){},AquaCommunity:{visit:(on,detail)=>{if(on)el("communityPage").dataset.communityActive=detail||"families";}},AquaCity:{visit:(on,detail)=>{if(on)el("cityPage").dataset.cityView=detail||"home";}}};
 const ctx={$:el,document:{querySelectorAll:()=>[],querySelector:()=>new Node()},window,renderProfile(){},social:{visit(){},refreshProfile(){}},progression:{visit(on,detail){if(on)el("progressionPage").dataset.progressActive=detail||"rank";}},currentProfile:null,ws:null,WebSocket:{OPEN:1},send(){}};
 const source=app.slice(app.indexOf("  function setHubPage("),app.indexOf('  $("resumeRoomBtn").addEventListener'));
 vm.runInNewContext(worldSubscriptionCode+mountDirectoryCode+source,ctx);
 const active=()=>el("appDashboard").dataset.hubActive;
 ctx.setHubPage("hubHomePage");ctx.setHubPage("profilePage");ctx.setHubPage("progressionPage","style");
 el("progressionPage").dataset.progressActive="history";
 ctx.backHub();assert.equal(el("progressionPage").dataset.progressActive,"style");
 ctx.backHub();assert.equal(active(),"profilePage");
 ctx.backHub();assert.equal(active(),"hubHomePage");ctx.backHub();assert.equal(active(),"hubHomePage");
 ctx.setHubPage("cityPage");el("cityPage").dataset.cityView="shop";ctx.setHubPage("pactPage");ctx.backHub();assert.equal(active(),"cityPage");assert.equal(el("cityPage").dataset.cityView,"shop");ctx.backHub();assert.equal(el("cityPage").dataset.cityView,"home");ctx.backHub();assert.equal(active(),"hubHomePage");
 ctx.setHubPage("friendsPage");ctx.setHubPage("hubHomePage");ctx.backHub();assert.equal(active(),"hubHomePage");
});
test("Android Back dismisses layers first, stays in live matches, and never exits at root",()=>{
 const {el}=harness(),screenIds=["cinemaIntro","cinemaSettingsPanel","cinemaExitPanel","aqLanguageMenu","roomView","homeView","appDashboard","privateThread","friendsRequestsPane"];
 for(const id of screenIds)el(id).hidden=true;
 const clicks=[];for(const id of ["cinemaSettingsClose","cinemaExitClose","aqLanguageToggle","leaveBtn","backDashboardBtn","backToFriends","friendsListTab"])el(id).click=()=>clicks.push(id);
 let dialogs=[],focused=null,confirm=false,active="friendsPage",hubBacks=0;
 let room={phase:"night"};const notices=[];
 const ctx={$:el,document:{querySelectorAll:()=>dialogs, get activeElement(){return focused;}},window:{confirm:()=>confirm},Event,room,toast:m=>notices.push(m),hubSnapshot:()=>({page:active}),backHub:()=>hubBacks++};
 vm.runInNewContext(app.slice(app.indexOf("  function visible(id)"),app.lastIndexOf("})();")),ctx);
 const back=ctx.window.aqHandleBack;
 let closed=0;const top={open:true,requestClose:()=>closed++};dialogs=[top];el("roomView").hidden=false;
 assert.equal(back(),true);assert.equal(closed,1);assert.equal(notices.length,0);
 dialogs=[];back();assert.equal(notices.length,1);assert.deepEqual(clicks,[]);
 room.phase="lobby";back();assert.deepEqual(clicks,[]);confirm=true;back();assert.equal(clicks.pop(),"leaveBtn");
 el("roomView").hidden=true;el("homeView").hidden=false;back();assert.equal(clicks.pop(),"backDashboardBtn");
 el("homeView").hidden=true;el("appDashboard").hidden=false;el("privateThread").hidden=false;back();assert.equal(clicks.pop(),"backToFriends");
 el("privateThread").hidden=true;el("friendsRequestsPane").hidden=false;back();assert.equal(clicks.pop(),"friendsListTab");
 el("friendsRequestsPane").hidden=true;back();assert.equal(hubBacks,1);
 el("appDashboard").hidden=true;el("cinemaIntro").hidden=false;el("cinemaSettingsPanel").hidden=false;back();assert.equal(clicks.pop(),"cinemaSettingsClose");
 el("cinemaSettingsPanel").hidden=true;back();assert.deepEqual(clicks,[]);assert.equal(hubBacks,1);
});
const flush=()=>new Promise(setImmediate);
test("family directory, family rankings and player season are mutually exclusive",async()=>{
 const {el}=harness(),tabs=["families","familyRank","season","admin"].map(k=>{const b=new Node();b.dataset.communityTab=k;return b;});
 const result={admin:false,clans:[{id:"1",name:"Zulu",emblem:"♛",members:3,points:20},{id:"2",name:"Alpha",emblem:"♠",members:2,points:5}],membership:null,season:{end:"2027-01-01T00:00:00Z"},leaders:[{rank:1,name:"Top",wins:4,points:12}],myRank:4,achievements:[],announcement:null};
 const ctx={document:{getElementById:el,createElement:()=>new Node(),querySelectorAll:()=>tabs,addEventListener(){},hidden:false,documentElement:{lang:"ar"}},window:{},fetch:async()=>({ok:true,json:async()=>result}),setInterval(){},console,Date};
 vm.runInNewContext(community,ctx);
 const api=ctx.window.AquaCommunity,output=el("communityContent");
 api.visit(true,"families");await flush();
 assert.match(output.textContent,/دليل العائلات/);assert.doesNotMatch(output.textContent,/#1|نقطة موسم/);assert.ok(output.textContent.indexOf("Alpha")<output.textContent.indexOf("Zulu"));assert.equal(el("communityAdminTab").hidden,true);
 api.visit(true,"familyRank");await flush();
 assert.match(output.textContent,/#1.*Zulu.*20 نقطة موسم.*#2.*Alpha/s);assert.doesNotMatch(output.textContent,/إنشاء العائلة|انضمام/);
 api.visit(true,"season");await flush();
 assert.match(output.textContent,/ترتيبك في الموسم/);assert.match(output.textContent,/Top/);assert.doesNotMatch(output.textContent,/Alpha|Zulu/);
 api.visit(true,"achievement");await flush();assert.equal(el("communityProfileBack").hidden,false);
 api.reset();assert.equal(output.children.length,0);
});
test("progression destinations display only the requested ranking, reward, history or customization panel",()=>{
 const {el}=harness(),panels=["rank","history","daily","style"].map(k=>{const n=new Node();n.dataset.progressPanel=k;return n;});
 el("progressionPage").querySelectorAll=q=>q==="[data-progress-panel]"?panels:[];
 const ctx={window:{MafiaProgressionRules:{STYLE_NAMES:{}}},document:{getElementById:el,createElement:()=>new Node(),hidden:false},setInterval(){},console};
 vm.runInNewContext(progression,ctx);
 const panel=ctx.window.createProgressionPanel({getProfile:()=>null});
 for(const kind of ["rank","style","daily","history"]){panel.visit(true,kind);assert.deepEqual(panels.filter(x=>!x.hidden).map(x=>x.dataset.progressPanel),[kind]);assert.equal(el("aqProgressCityNav").hidden,!["rank","style"].includes(kind));assert.equal(el("aqOverallRankingSwitch").hidden,kind!=="rank");}
});
test("world updates follow the active page and stop sending unused lists",()=>{
 const {el}=harness(),sent=[],doc={hidden:false};
 const ctx={$:el,document:doc,ws:{readyState:1},WebSocket:{OPEN:1},send:(type,payload)=>sent.push([type,payload.subscription])};
 vm.runInNewContext(worldSubscriptionCode,ctx);
 el("roomView").classList.add("hidden");
 for(const page of ["hubHomePage","roomsPage","globalChatPage","globalChatPage","profilePage"]){el("appDashboard").dataset.hubActive=page;ctx.updateWorldSubscription();}
 assert.deepEqual(sent.map(x=>x[1]),["summary","rooms","chat","summary"]);
 el("appDashboard").dataset.hubActive="globalChatPage";ctx.updateWorldSubscription();
 doc.hidden=true;ctx.updateWorldSubscription();
 doc.hidden=false;ctx.updateWorldSubscription();
 el("roomView").classList.remove("hidden");ctx.updateWorldSubscription();
 assert.deepEqual(sent.slice(-4).map(x=>x[1]),["chat","summary","chat","summary"]);
});
