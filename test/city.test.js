const {test}=require("node:test");
const assert=require("node:assert/strict");
const {ITEMS,MISSIONS,eventMultiplier,eventInfo}=require("../city-rules");
const {createWatch}=require("../watch");
test("Aqua earned cosmetics, missions and event schedule are fixed",()=>{
 assert.equal(new Set(ITEMS.map(x=>x.id)).size,ITEMS.length);
 assert.ok(ITEMS.every(x=>Number.isInteger(x.price)&&x.price>0&&["title","entry","frame"].includes(x.type)));
 assert.equal(new Set(MISSIONS.map(x=>x.id)).size,5);
 for(const [at,mult] of [["2027-01-01T19:59:00Z",2],["2026-12-31T19:59:59Z",1],["2026-12-31T20:00:00Z",2],["2027-01-02T20:00:00Z",1]]){
  assert.equal(eventMultiplier(at),mult);assert.equal(eventInfo(at).active,mult===2);
 }
 assert.equal(eventInfo("2026-12-28T10:00:00Z").start,"2026-12-31T20:00:00.000Z");
});
test("spectators only obtain public delayed coarse state, never private game data",()=>{
 let now=10000;
 const p={id:"x",name:"Anas",seat:1,alive:true,connected:true,role:"mafia",vote:"y",avatar:"secret",cityEquipped:{}};
 const room={phase:"night",round:1,players:[p],roster:[{id:"x"},{id:"left"}],chat:["private"],settings:{private:false}};
 const rooms=new Map([["r",room]]),watch=createWatch(rooms,()=>now);
 watch.record(room);
 assert.equal(watch.snapshot("x").pending,true);
 assert.equal(watch.blocked("left"),true);
 assert.equal(watch.blocked("spectator"),false);
 now+=20000;room.phase="day";p.alive=false;watch.record(room);
 now+=10001;
 assert.deepEqual(watch.snapshot("x"),{pending:false,delaySeconds:30,phase:"night",round:1,players:[{seat:1,name:"Anas",alive:true}],at:10000});
 now+=20000;assert.equal(watch.snapshot("x").players[0].alive,false);
 room.settings.private=true;watch.record(room);assert.equal(watch.snapshot("x"),null);
 room.settings.private=false;room.training=true;watch.record(room);assert.equal(watch.available("x"),false);
});

test("Aqua Pact has one destination in Aqua City and a profile shortcut to that same page",()=>{
 const fs=require("node:fs"),path=require("node:path"),read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
 const html=read("public/index.html"),city=read("public/city-ui.js"),community=read("public/community-ui.js"),app=read("public/app.js");
 assert.match(city,/pact\.dataset\.hubPage="pactPage"/);
 assert.match(city,/function paintCityPact\(/);
 assert.equal((html.match(/id="pactPage"/g)||[]).length,1);
 assert.equal((html.match(/data-hub-page="pactPage"/g)||[]).length,1);
 assert.match(html,/<button[^>]*id="pactProfileCard"[^>]*data-hub-page="pactPage"/);
 assert.doesNotMatch(community,/dataset\.hubPage="pactPage"/);
 assert.match(html,/<button[^>]*class="aq-pact-profile aq-pact-own" id="pactProfileCard"/);
 assert.match(html,/class="aq-pact-back" data-hub-page="cityPage"/);
 const nav=html.match(/<nav class="hub-nav"[\s\S]*?<\/nav>/)[0];
 assert.match(nav,/class="hub-nav-item" data-hub-page="cityPage"/);
 assert.match(app,/const main=target==="pactPage"\?"cityPage":/);
 assert.match(app,/\?"communityPage":target;/);
 assert.match(app,/button\.dataset\.hubPage===main/);
});


test("The compact title market preserves existing SKUs with new tiered title prices and art for every SKU",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const byId=Object.fromEntries(ITEMS.map(x=>[x.id,x]));
 for(const [id,price] of Object.entries({"noir-title":70,"raven-title":90,"identity-title":120,"council-title":190,"aqua-frame":150,"ruby-frame":190,"imperial-frame":280,"aqua-entry":180,"crimson-entry":230,"council-entry":320}))assert.equal(byId[id].price,price,id);
 assert.equal(ITEMS.length,36);
 assert.deepEqual(ITEMS.filter(x=>x.type==='title').map(x=>x.price),[25,35,50,70,90,120,150,190,230,280,350,450]);
 assert.equal(byId["steel-frame"].price,180);
 assert.equal(byId["identity-title"].type,"title");
 assert.equal(byId["council-title"].type,"title");
 for(const item of ITEMS){
  const file=path.join(__dirname,"../public/shop",item.id+".webp");
  const b=fs.readFileSync(file);
  assert.equal(b.toString("ascii",0,4),"RIFF");assert.equal(b.toString("ascii",8,12),"WEBP");
  assert.ok(b.length<100000);
 }
 const ui=fs.readFileSync(path.join(__dirname,"../public/city-ui.js"),"utf8");
 assert.match(ui,/model\.items\.filter\(x=>x\.type===shopTab\)/);
 assert.match(ui,/closeShopDialog\(\);mutate\("\/buy",\{sku:item\.id\}\)/);
 assert.match(ui,/function frame\(host,id\)/);
 assert.match(ui,/function titlePlate\(item\)/);
 assert.match(ui,/items\.forEach\(item=>grid\.append\(product\(item,false\)\)\)/);
 assert.deepEqual(ITEMS.filter(x=>x.type==="frame").map(x=>x.price),[45,65,90,120,150,180,190,230,280,340,420,500]);
 assert.deepEqual(ITEMS.filter(x=>x.type==="entry").map(x=>x.price),[60,90,120,150,180,205,230,270,320,380,450,550]);
 assert.match(ui,/function frameGlow\(id,/);
 assert.match(ui,/function entryLook\(host,id\)/);
 const arrival=fs.readFileSync(path.join(__dirname,"../public/arrival.js"),"utf8");
 assert.match(arrival,/AquaCity\?\.entryLook\(card,cityEntry\?\.id\)/);
 assert.match(arrival,/AquaCity\?\.markFrame\(host,window\.AquaCosmetics\.isShopFrame\(shopFrame\)\?shopFrame:""\)/);assert.match(arrival,/AquaCosmetics\.mount\(host,\{frameStyle:[^}]+shopFrame,glow:!seat\}/);
 assert.match(ui,/items\.sort\(\(a,b\)=>a\.price-b\.price\)/);
 const css=fs.readFileSync(path.join(__dirname,"../public/market-noir.css"),"utf8");
 assert.match(css,/repeat\(3,minmax\(0,1fr\)\)/);
 const bag=fs.readFileSync(path.join(__dirname,"../public/bag-ui.js"),"utf8");
 assert.match(bag,/AquaCity\.titleEmblem/);
 const atlas=fs.readFileSync(path.join(__dirname,"../public/shop/title-emblems-v1.webp"));
 assert.equal(atlas.toString("ascii",0,4),"RIFF");
 assert.equal(atlas.toString("ascii",8,12),"WEBP");
 assert.ok(atlas.length<250000,"single compact title emblem atlas");
 assert.match(ui,/visual\.append\(titleEmblem\(item\)\)/);
 assert.match(ui,/plate\.append\(titleEmblem\(item\),el\("span",labelItem\(item\),"aq-market-title-text"\)\)/);

});

test("Waterfront city uses original art with six live department buttons and one compact Pact link",()=>{
 const fs=require("node:fs"),path=require("node:path"),read=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
 const html=read("public/index.html"),ui=read("public/city-ui.js"),css=read("public/city.css");
 assert.match(html,/id="cityPage" data-city-view="home"/);
 assert.match(html,/id="cityCoins"/);
 assert.match(ui,/page\.dataset\.cityView=next/);
 assert.match(ui,/const b=btn\(undefined,\(\)=>show\(k\),"aq-city-menu-card"\);b\.dataset\.department=k/);
 assert.match(ui,/meter\.value=stage\?\?0/);
 for(const department of ["missions","shop","competition","news","watch","ratings"]){
  assert.match(css,new RegExp('data-department="'+department+'"'));
 }
 for(const name of ["waterfront","pact-ledger","pact-shield","missions","shop","competition","news","watch","ratings"]){
  const file=fs.readFileSync(path.join(__dirname,"../public/city-art",name+".webp"));
  assert.equal(file.toString("ascii",0,4),"RIFF");
  assert.equal(file.toString("ascii",8,12),"WEBP");
  assert.ok(file.length<90000,name);
 }
});

