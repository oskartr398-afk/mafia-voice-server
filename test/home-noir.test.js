"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=name=>fs.readFileSync(path.join(__dirname,"../public",name),"utf8");
function fixture({native=true,debug=false,mode="off",pending}={}){
 const label={dataset:{},textContent:""},link={hidden:true},card={dataset:{}};
 let connected=false,observer,requests=0;
 const source={previousElementSibling:{classList:{contains:()=>connected}}};
 const document={querySelector:()=>card,getElementById:id=>({homeConnectionLabel:label,homeRewardsLink:link,connectionLabel:source})[id]};
 const window={Capacitor:{isNativePlatform:()=>native,isPluginAvailable:n=>n==="AquaAds",Plugins:{AquaAds:{status:async()=>({debug})}}}};
 vm.runInNewContext(read("home-noir.js"),{document,window,MutationObserver:class{constructor(cb){observer=cb;}observe(){}},fetch:async()=>{requests++;if(pending)await pending;return {ok:true,json:async()=>({mode})};},Date,Promise,Error});
 return {window,label,link,card,requests:()=>requests,connect:v=>{connected=v;observer();}};
}
const owner={id:"test",registered:true};
test("home uses real connection state and the existing daily-reward destination",()=>{
 const f=fixture();assert.equal(f.card.dataset.connected,"false");assert.equal(f.label.textContent,"غير متصل");
 f.connect(true);assert.equal(f.card.dataset.connected,"true");assert.equal(f.label.textContent,"السيرفر يعمل");f.connect(false);assert.equal(f.card.dataset.connected,"false");
 assert.match(read("index.html"),/id="homeRewardsLink"[^>]*data-hub-page="cityPage"[^>]*data-city-target="shop"[^>]*hidden/);
 assert.match(read("app.js"),/window\.AquaHome\?\.profile\(currentProfile\)/);
 assert.match(read("home-noir.css"),/prefers-reduced-motion:reduce/);
 for(const name of ["home-rain-v1.webp","home-shortcuts-v1.webp"]){const b=fs.readFileSync(path.join(__dirname,"../public/cinema",name));assert.equal(b.toString("ascii",0,4),"RIFF");assert.equal(b.toString("ascii",8,12),"WEBP");}
});
test("reward shortcut is hidden without native ads or live activation and visible in test builds",async()=>{
 for(const [opts,visible,requests] of [[{native:false},false,0],[{mode:"off"},false,1],[{debug:true},true,1],[{mode:"live"},true,1]]){
  const f=fixture(opts);await f.window.AquaHome.profile(owner);
  assert.equal(!f.link.hidden,visible);assert.equal(f.requests(),requests);
  await f.window.AquaHome.profile(owner);assert.equal(f.requests(),requests);
  await f.window.AquaHome.profile(null);assert.equal(f.link.hidden,true);
 }
});
test("a late ads status reply cannot reveal rewards after logout",async()=>{
 let finish;const pending=new Promise(resolve=>{finish=resolve;});
 const f=fixture({mode:"live",pending});const work=f.window.AquaHome.profile(owner);await f.window.AquaHome.profile(null);finish();await work;assert.equal(f.link.hidden,true);
});
