"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {ITEMS}=require("../city-rules");
const js=fs.readFileSync(path.join(__dirname,"../public/city-ui.js"),"utf8");
const css=fs.readFileSync(path.join(__dirname,"../public/market-noir.css"),"utf8");
class Node {
 constructor(tag,text,cls){this.tagName=tag;this.textContent=text||"";this.className=cls||"";this.children=[];this.dataset={};this.hidden=false;this.style={values:{},setProperty:(k,v)=>this.style.values[k]=v};this.attributes={};this.classList={toggle:(k,on)=>{this.toggled={key:k,on};}};}
 append(...children){for(const c of children){c.parent=this;this.children.push(c);}}
 replaceChildren(...children){this.children=[];this.append(...children);}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 setAttribute(k,v){this.attributes[k]=v;}
 getAttribute(k){return this.attributes[k];}
}
function setup(){
 const model={items:ITEMS,owned:["aqua-eye-title"],equipped:{title:{id:"aqua-eye-title"}},coins:5};
 const c={model,owner:{name:"SVQPRO"},writing:false,el:(...args)=>new Node(...args),icon:(name,cls)=>{const n=new Node("span","",cls);n.dataset.aqIcon=name;return n;},labelItem:i=>i.name,t:(a)=>a,w:a=>a,btn:(txt,fn,cls)=>new Node("button",txt,cls)};
 vm.createContext(c);
 vm.runInContext(js.slice(js.indexOf("const titleEmblemIds="),js.indexOf("function profile(p)"))+js.slice(js.indexOf("function itemArt("),js.indexOf("function renderShop(")),c);
 return c;
}
test("every owned or purchasable title uses a distinct region of the 4-by-3 atlas and exactly one real name",()=>{
 const c=setup(),titles=ITEMS.filter(i=>i.type==="title"),seen=new Set();
 for(const [i,item] of titles.entries()){
  const emblem=c.titleEmblem(item),sprite=emblem.children[0].children[0];
  assert.equal(sprite.src,"/shop/title-emblems-v1.webp");
  assert.equal(sprite.style.values["--title-x"],String(i%4));
  assert.equal(sprite.style.values["--title-y"],String(Math.floor(i/4)));
  seen.add(sprite.style.values["--title-x"]+":"+sprite.style.values["--title-y"]);
  assert.equal(emblem.attributes["aria-hidden"],"true");
  const product=c.product(item,false);
  assert.equal(product.children[0].children[0].className,"aq-market-title-emblem");
  assert.equal(product.children[1].children[0].textContent,item.name);
  assert.equal(product.children[1].children[0].tagName,"h3");
  assert.equal(product.children[1].children[1].dataset.owned,item.id==="aqua-eye-title"?"true":undefined);
  const plate=c.titlePlate(item);
  assert.equal(plate.children[0].className,"aq-market-title-emblem");
  assert.equal(plate.children[1].textContent,item.name);
 }
 assert.equal(seen.size,12);
});
test("missing sprite falls back to emblem and profile badge is removable",()=>{
 const c=setup(),item=ITEMS.find(x=>x.id==="aqua-eye-title"),host=new Node("div");
 c.titleBadge(host,item);assert.equal(host.children.length,1);
 const emblem=host.children[0].children[0],image=emblem.children[0].children[0],fallback=emblem.children[1];
 assert.equal(fallback.hidden,true);image.onerror();assert.equal(emblem.children.length,1);assert.equal(fallback.hidden,false);
 c.titleBadge(host,null);assert.equal(host.children.length,0);assert.equal(host.toggled.on,false);
});
test("sprite has alpha and compact dimensions, badge is in-flow and reduced motion is respected",()=>{
 const bytes=fs.readFileSync(path.join(__dirname,"../public/shop/title-emblems-v1.webp"));
 assert.equal(bytes.toString("ascii",0,4),"RIFF");assert.equal(bytes.toString("ascii",8,12),"WEBP");
 assert.ok(bytes.length<250000);
 assert.equal(bytes.toString("ascii",12,16),"VP8X");assert.ok(bytes[20]&0x10,"alpha channel");
 assert.equal(bytes.readUIntLE(24,3)+1,1024);assert.equal(bytes.readUIntLE(27,3)+1,768);
 assert.match(css,/width:400%!important;height:300%!important/);
 assert.match(css,/\.aq-market-title-plate\{[\s\S]*?display:inline-flex/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
