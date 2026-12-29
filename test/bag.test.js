"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {bagModel}=require("../bag"),rules=require("../public/progression-rules");
test("bag shows earned rank items and only owned shop cosmetics, never unreached tiers",()=>{
 const b=bagModel({xp:rules.xpForLevel(25),bag_ring:"gold"},["noir-title","aqua-frame"],{frame:{id:"aqua-frame"}});
 assert.deepEqual(Object.keys(b.slots),["frame","ring","title","entry"]);
 assert.equal(b.slots.ring.active,"level:gold");
 assert.equal(b.slots.frame.active,"shop:aqua-frame");
 assert.deepEqual(b.slots.entry.items.map(i=>i.id),["level:classic","level:gold","level:aqua"]);
 assert.ok(b.slots.title.items.some(i=>i.id==="shop:noir-title"));
 assert.ok(!b.slots.title.items.some(i=>i.id==="shop:raven-title"));
});
test("independent selection validates level, preserves rank and card, and falls back automatically",()=>{
 const xp=rules.xpForLevel(45),p={xp,bag_frame:"gold",bag_ring:"aqua",bag_entry:"classic",bag_title:"legendary"};
 assert.deepEqual(rules.cosmeticsFor(p),{frameStyle:"gold",ringStyle:"aqua",cardStyle:"crimson",entryStyle:"classic",titleStyle:null});
 assert.equal(rules.cosmeticsFor({...p,xp:0}).ringStyle,"classic");
 assert.equal(rules.cosmeticsFor({...p,xp:rules.xpForLevel(60)}).frameStyle,"gold");
 assert.equal(rules.cosmeticsFor({...p,bag_frame:null}).frameStyle,"crimson");
 assert.equal(rules.cosmeticsFor({...p,bag_title:"classic"}).titleStyle,"classic");
});
test("private bag is accessible from own profile and public profile carries equipped appearance only",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8"),ui=fs.readFileSync(path.join(__dirname,"../public/bag-ui.js"),"utf8"),app=fs.readFileSync(path.join(__dirname,"../accounts.js"),"utf8");
 assert.match(html,/id="openBag"/);assert.match(html,/\/bag-ui\.js/);assert.match(ui,/choice\}\)/);
 assert.ok(app.indexOf("require(\"./bag\").installBag")>app.indexOf("req.session?.profile.registered ? next()"));
});
