"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const art=require("../public/cosmetic-art"),rules=require("../public/progression-rules");
const publicDir=path.join(__dirname,"../public");
const read=file=>fs.readFileSync(path.join(publicDir,file),"utf8");
test("all earned frame and ring artworks are unique WebP images, including the founder edition",()=>{
 const hashes=new Set(),styles=Object.keys(rules.STYLE_LEVELS);
 assert.deepEqual(art.styles,styles);
 for(const kind of ["frame","ring"]){
  for(const [style,id] of [...styles.map(s=>[s,"AQ-11111111"]),["legendary","AQ-0B4A5585"]]){
   const url=art.asset(kind,style,id),bytes=fs.readFileSync(path.join(publicDir,url.slice(1)));
   assert.equal(bytes.toString("ascii",0,4),"RIFF");assert.equal(bytes.toString("ascii",8,12),"WEBP");
   const hash=crypto.createHash("sha256").update(bytes).digest("hex");assert.ok(!hashes.has(hash),url);hashes.add(hash);
  }
 }
 assert.equal(hashes.size,22);assert.equal(art.asset("frame","../../bad","unknown"),"/shop/bronze-frame.webp");
 assert.match(art.asset("ring","legendary","AQ-0B4A5585"),/founder/);
});
test("independent frame and ring layers change without replacing the avatar or purchased frame",()=>{
 class Element{
  constructor(){this.children=[];this.dataset={};this.style={};this.classList={add(){}};this.ownerDocument={createElement:()=>new Element()};}
  setAttribute(){} append(e){e.parent=this;this.children.push(e);} remove(){this.parent.children=this.parent.children.filter(e=>e!==this);}
  querySelector(selector){return this.children.find(e=>e.className?.split(" ").includes(selector.split(".").at(-1)))||null;}
 }
 const host=new Element(),photo=new Element();photo.className="photo";host.append(photo);
 art.mount(host,{frameStyle:"aqua",ringStyle:"crimson"});assert.equal(host.children.length,3);assert.equal(host.children[1].dataset.asset,"/shop/aqua-frame.webp");assert.match(host.children[2].dataset.asset,/ring-crimson/);
 art.mount(host,{frameStyle:"royal",ringStyle:"storm"});assert.equal(host.children.length,3);assert.equal(host.children[0],photo);assert.equal(host.children[1].dataset.asset,"/shop/amethyst-frame.webp");
 art.mount(host,{frameStyle:"legendary",ringStyle:"gold",shopFrame:"aqua-frame"});assert.equal(host.children.length,3);assert.equal(host.children[1].dataset.asset,"/shop/aqua-frame.webp");assert.match(host.children[2].dataset.asset,/ring-gold/);
 art.title(photo,"dragon");assert.equal(photo.dataset.cosmeticTitle,"dragon");art.title(photo,null);assert.equal(photo.dataset.cosmeticTitle,"");
});
test("bag renders the real frame and ring artwork, and entrance previews are unavailable in the interface",()=>{
 const bag=read("bag-ui.js"),arrival=read("arrival.js"),profile=read("app.js"),social=read("social.js"),html=read("index.html"),progress=read("progression-ui.js");
 assert.match(bag,/AquaCosmetics\?\.mount/);assert.match(bag,/showFrame:category==="frame",showRing:category==="ring"/);
 assert.match(arrival,/AquaCosmetics\.mount/);assert.match(arrival,/mount\(seat,p\.ringStyle\|\|p\.frameStyle,p\.id,p\.frameStyle/);
 assert.match(social,/frame\(avatar,avatar\.dataset\.bagRing,info\.id,avatar\.dataset\.frameStyle/);
 assert.doesNotMatch(bag,/rankFX\?\.preview|aq-bag-preview/);
 assert.doesNotMatch(profile,/previewArrival/);assert.doesNotMatch(html,/id="previewArrival"/);
 assert.doesNotMatch(social,/rankFX\.preview/);assert.doesNotMatch(progress,/data-preview-tier|rankFX\.preview/);
 assert.match(html,/cosmetic-art\.js/);assert.match(html,/cosmetic-art\.css/);
});
