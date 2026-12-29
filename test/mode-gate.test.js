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
test("golden gate artwork is original compact WebP media and only the quick panel receives the animated skin",()=>{
 const html=read("public/index.html"),css=read("public/mode-gate.css"),app=read("public/app.js");
 assert.match(html,/arena-art\/mode-gate\.webp/);assert.match(html,/mode-gate\.css\?v=1/);
 for(const name of ["gate","classic","quick","pro","chaos","official","ground"]){
  const bytes=fs.readFileSync(path.join(__dirname,"../public/arena-art/mode-"+name+".webp"));
  assert.equal(bytes.toString("ascii",0,4),"RIFF");assert.equal(bytes.toString("ascii",8,12),"WEBP");assert.ok(bytes.length<100000);
 }
 assert.match(css,/@property --aq-gate-angle/);assert.match(css,/animation:aqGateRimOrbit/);assert.match(css,/aqGateButtonShine/);assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(css,/#worldPlayPage #arenaQuick/);assert.doesNotMatch(css,/#roomView|#playersGrid/);
 assert.match(app,/send\("quick_match",\{name:myName,settings:\{\.\.\.essential\.matchSettings\(\),mode:window\.AquaModes\.selectedMode\(\)\}/);
});
