const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");
class Element{
 constructor(tag="div"){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.classList={toggle(){},add(){},remove(){}};this.style={};this.hidden=false;this.value="";this.textContent="";}
 append(...elements){this.children.push(...elements);}
 prepend(...elements){this.children.unshift(...elements);}
 before(...elements){this.beforeNodes=elements;}
 after(...elements){this.afterNodes=elements;}
 querySelector(){return this.child||(this.child=new Element());}
 setAttribute(key,value){this.attrs[key]=value;}
 get options(){return this.children;}
 replaceChildren(...elements){this.children=elements;}
}
test("golden gate tiles retain every mode, selection and server level requirements",()=>{
 const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,new Element());return ids.get(id);};
 const document={getElementById:el,createElement:tag=>new Element(tag),querySelector:()=>null,body:new Element(),documentElement:{lang:"ar"}};
 let xp=1;const window={MafiaProgressionRules:{levelOf:xp=>xp}},messages=[],destinations=[];
 vm.runInNewContext(read("public/modes-ui.js"),{window,document,console});
 const profile=()=>({id:"AQ-TEST",registered:true,xp});
 const modes=window.createAquaModes({getProfile:profile,getRoom:()=>null,send(){},ensureConnection:async()=>{},navigate:page=>destinations.push(page),toast:msg=>messages.push(msg),roleInfo:{}});
 modes.profile(profile());
 const tiles=el("quickMatchBtn").beforeNodes[0].children;
 assert.deepEqual(Array.from(tiles,t=>t.dataset.matchMode),["classic","quick","pro","chaos","official"]);
 for(const tile of tiles){
  assert.equal(tile.children[0].tag,"img");assert.equal(tile.children[0].src,"/arena-art/mode-"+tile.dataset.matchMode+".webp");
  assert.equal(tile.children[0].alt,"");assert.equal(tile.children[0].attrs["aria-hidden"],"true");
  assert.equal(tile.type,"button");
 }
 assert.equal(modes.selectedMode(),"classic");assert.equal(tiles[0].dataset.selected,"true");
 tiles[1].onclick();assert.equal(modes.selectedMode(),"quick");assert.equal(tiles[1].attrs["aria-pressed"],"true");
 tiles[2].onclick();assert.equal(modes.selectedMode(),"quick");assert.equal(tiles[2].dataset.locked,"true");assert.match(messages.at(-1),/15/);
 tiles[3].onclick();assert.equal(modes.selectedMode(),"quick");assert.match(messages.at(-1),/45/);
 xp=45;modes.profile(profile());tiles[2].onclick();assert.equal(modes.selectedMode(),"pro");
 tiles[3].onclick();assert.equal(modes.selectedMode(),"chaos");assert.equal(tiles[3].dataset.selected,"true");
 tiles[4].onclick();assert.deepEqual(destinations,["officialPage"]);assert.equal(modes.selectedMode(),"chaos");
});
test("golden gate artwork is original compact WebP media and compact arena artwork and animated skin remain outside the game table",()=>{
 const html=read("public/index.html"),css=read("public/mode-gate.css"),app=read("public/app.js");
 assert.match(html,/arena-art\/mode-gate\.webp/);assert.match(html,/mode-gate\.css\?v=5/);
 for(const name of ["gate","classic","quick","pro","chaos","official","ground","rooms","training"]){
  const bytes=fs.readFileSync(path.join(__dirname,"../public/arena-art/mode-"+name+".webp"));
  assert.equal(bytes.toString("ascii",0,4),"RIFF");assert.equal(bytes.toString("ascii",8,12),"WEBP");assert.ok(bytes.length<100000);
 }
 assert.match(css,/@property --aq-gate-angle/);assert.match(css,/animation:aqGateRimOrbit/);assert.match(css,/aqGateButtonShine/);assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(css,/#worldPlayPage #arenaQuick/);assert.doesNotMatch(css,/#roomView|#playersGrid/);
 assert.match(app,/send\("quick_match",\{name:myName,settings:\{\.\.\.essential\.matchSettings\(\),mode:window\.AquaModes\.selectedMode\(\)\}/);
});

test("rooms and training match approved layout using live content and existing game actions",()=>{
 const html=read("public/index.html"),app=read("public/app.js"),css=read("public/mode-gate.css"),arenaUi=read("public/arena-ui.js");
 const arena=html.slice(html.indexOf('id="arenaRooms"'),html.indexOf('id="resumeRoomBtn"'));
 assert.equal((arena.match(/class="aq-arena-compact-art"/g)||[]).length,2);
 assert.match(arena,/id="arenaDirectorySlot"/);assert.match(html,/id="fullDirectorySlot"/);
 assert.equal((html.match(/id="worldRooms"/g)||[]).length,1);
 assert.match(app,/slot\.append\(\$\("worldPanel"\)\)/);
 assert.match(app,/active==="worldPlayPage"&&!\$\("arenaRooms"\)\.hidden/);
 assert.match(arenaUi,/aq:arena-tab/);
 assert.match(app,/\$\("openTrainingSetupBtn"\)\.addEventListener\("click",startTraining\)/);
 assert.match(app,/\$\("trainingBtn"\)\.addEventListener\("click",startTraining\)/);
 assert.match(app,/send\("create_training",\{settings:\{maxPlayers\},role\}\)/);
 assert.equal((arena.match(/data-seats="/g)||[]).length,11);
 assert.equal((arena.match(/data-training-role="/g)||[]).length,8);
 assert.match(app,/arenaRoleMinimum=\{mafia:7,silencer:10\}/);
 assert.match(app,/\$\("arenaCreatePrivateBtn"\)\?\.addEventListener\("click",\(\)=>showRoomSetup\("create"\)\)/);
 assert.match(app,/\$\("arenaJoinCodeBtn"\)\?\.addEventListener\("click",\(\)=>showRoomSetup\("join"\)\)/);
 assert.match(css,/\.aq-arena-compact-primary::after/);
 assert.match(css,/world-room-item:nth-child\(n\+4\)/);
 for(const name of ["role-random","role-sniper","role-mafia","role-silencer","role-doctor","role-citizen_sniper","role-elder","role-citizen","room-lock","room-key","room-door","room-gate"]){
  const b=fs.readFileSync(path.join(__dirname,"../public/arena-art/"+name+".webp"));assert.equal(b.toString("ascii",8,12),"WEBP");assert.ok(b.length<40000);
 }
});
test("inline training seat and role selections keep original minimums",()=>{
 const app=read("public/app.js"),start=app.indexOf("  const seatNames="),end=app.indexOf('  $("playerName").value=savedName;',start);
 const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,{value:"",listeners:{},addEventListener(type,fn){this.listeners[type]=fn;}});return ids.get(id);};
 const seats=Array.from({length:11},(_,i)=>({dataset:{seats:String(i+6)},attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v;}}));
 const roles=["random","mafia","silencer","sniper","doctor","citizen_sniper","elder","citizen"].map(role=>({dataset:{trainingRole:role},attrs:{},setAttribute(k,v){this.attrs[k]=v;}}));
 el("maxPlayers").value="6";el("trainingRole").value="random";
 vm.runInNewContext(app.slice(start,end),{$:el,document:{querySelectorAll:s=>s===".seat-option"?seats:roles}});
 const pick=(id,button)=>el(id).listeners.click({target:{closest:()=>button}});
 pick("arenaRolePicker",roles[2]);assert.equal(el("maxPlayers").value,"10");assert.equal(el("trainingRole").value,"silencer");assert.equal(roles[2].attrs["aria-pressed"],"true");
 pick("arenaSeatPicker",seats[1]);assert.equal(el("maxPlayers").value,"7");assert.equal(el("trainingRole").value,"random");
 pick("arenaRolePicker",roles[1]);assert.equal(el("maxPlayers").value,"7");assert.equal(el("trainingRole").value,"mafia");
 pick("arenaSeatPicker",seats[10]);assert.equal(el("maxPlayers").value,"16");assert.equal(el("trainingRole").value,"mafia");
});

test("training digits use the original dark digital seat style and the role art fills the card",()=>{
 const html=read("public/index.html"),css=read("public/mode-gate.css");
 assert.match(html,/data-seats="6" aria-pressed="true"><span class="seat-number">06<\/span>/);
 assert.match(html,/data-seats="9" aria-pressed="false"><span class="seat-number">09<\/span>/);
 assert.match(css,/#arenaSeatPicker \.aq-training-seat::before\{\s*display:none!important;transform:none!important/);
 assert.match(css,/#arenaSeatPicker \.aq-training-seat>\.seat-number\{\s*font-family:Orbitron/);
 assert.match(css,/#arenaRolePicker \.aq-training-role img\{[\s\S]*?width:53%;[\s\S]*?mask-image:linear-gradient/);
 assert.match(css,/mix-blend-mode:normal/);
});

test("join redesign keeps the existing secure password form, sound test and direct server join",()=>{
 const html=read("public/index.html"),app=read("public/app.js"),css=read("public/mode-gate.css");
 for(const id of ["roomCode","roomJoinPassword","joinBtn","joinPasteCode","joinBrowseRooms","joinCreateRoom"]){
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 }
 assert.match(html,/id="roomJoinPassword" type="password" minlength="4" maxlength="4" pattern="\[A-Za-z0-9\]\{4\}"/);
 assert.match(app,/checkRoomPassword\(field,true\)/);
 assert.match(app,/send\("join_room",\{roomId:code,name:myName,roomPassword\}\)/);
 assert.match(app,/navigator\.clipboard\.readText\(\)/);
 assert.match(app,/joinBrowseRooms.*showHubDestination\("roomsPage"\)/);
 assert.match(css,/#homeView\[data-setup-mode="join"\]/);
 assert.match(css,/join-invitation\.webp/);
 const b=fs.readFileSync(path.join(__dirname,"../public/arena-art/join-invitation.webp"));assert.equal(b.toString("ascii",8,12),"WEBP");assert.ok(b.length<150000);
});

test("paste is opt-in, fills only the room code and handles unavailable clipboard",async()=>{
 const app=read("public/app.js"),start=app.indexOf('  $("joinPasteCode").addEventListener'),end=app.indexOf('  $("joinBtn").addEventListener',start);
 const handlers={},input={value:"",focus(){this.focused=true;}},home={dataset:{setupMode:"join"},classList:{contains:()=>false}},messages=[];
 const nodes={roomCode:input,homeView:home};let copied=" a1b2c3 ",navigated="";
 const clipboard={readText:async()=>copied},$=id=>nodes[id]||{addEventListener:(type,fn)=>handlers[id]=fn};
 vm.runInNewContext(app.slice(start,end),{$,navigator:{clipboard},toast:msg=>messages.push(msg),clearRoomPasswords(){},showHubDestination:page=>navigated=page,showRoomSetup:page=>navigated=page});
 assert.equal(input.value,"");await handlers.joinPasteCode();assert.equal(input.value,"A1B2C3");
 copied="this is not a room code";await handlers.joinPasteCode();assert.equal(input.value,"A1B2C3");assert.ok(messages.length);
 clipboard.readText=async()=>{throw Error("denied")};await handlers.joinPasteCode();assert.match(messages.at(-1),/اضغط مطولاً/);
 handlers.joinBrowseRooms();assert.equal(navigated,"roomsPage");handlers.joinCreateRoom();assert.equal(navigated,"create");
});

test("cinema intro has a standalone responsive stylesheet before external assets are needed",()=>{
 const html=read("public/index.html");
 const from=html.indexOf('<style id="aq-intro-critical">'),to=html.indexOf('</style>',from);
 assert.ok(from>=0&&to>from);const css=html.slice(from,to);
 assert.match(css,/#cinemaIntro:not\(\[hidden\]\)\{[^}]*display:flex!important;flex-direction:column/);
 assert.match(css,/intro-v9\.webp/);assert.match(css,/data:image\/webp;base64,/);assert.match(html,/coreReady[\s\S]*?window\.location\.reload\(\)/);
 assert.match(css,/#cinemaIntro \.cinema-controls\{[^}]*flex-direction:column[^}]*width:min\(100%,300px\)/);
 assert.match(css,/#cinemaIntro \[hidden\]|#cinemaIntro\[hidden\]/);
 assert.match(css,/@media\(max-height:600px\)/);
 assert.match(css,/#cinemaIntro \.aq-cinema-modal\[hidden\]/);
});
