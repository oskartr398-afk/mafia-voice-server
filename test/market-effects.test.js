"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const {ITEMS}=require("../city-rules");
class Node{
 constructor(){this.children=[];this.dataset={};this.attrs={};this.classList={add(){}};this.style={setProperty:(k,v)=>this.style[k]=String(v),removeProperty:k=>delete this.style[k]};}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(){}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
 remove(){this.parent.children=this.parent.children.filter(n=>n!==this);}
 querySelector(s){const name=s.split(".").at(-1);return this.children.find(n=>n.className?.split(" ").includes(name))||null;}
}
test("every new and legacy shop frame mounts one masked light, switches cleanly and never accepts an unknown SKU",()=>{
 const ids=new Map(),document={getElementById:id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id);},documentElement:{lang:"ar"},createElement:()=>new Node(),addEventListener(){}},window={};
 const ui=fs.readFileSync(path.join(__dirname,"../public/city-ui.js"),"utf8");
 vm.runInNewContext(ui,{document,window});
 window.AquaCosmetics=require("../public/cosmetic-art");document.defaultView=window;
 const avatar=new Node(),city=window.AquaCity;avatar.ownerDocument=document;
 for(const item of ITEMS.filter(x=>x.type==="frame")){
  city.frame(avatar,item.id);assert.equal(avatar.children.length,2);assert.equal(avatar.dataset.cityFrame,item.id);
  const img=avatar.children[0],glow=avatar.children[1];
  assert.equal(img.dataset.asset,"/shop/"+item.id+".webp");assert.equal(glow.style["--frame-mask"],'url("/shop/'+item.id+'.webp")');
  assert.equal(glow.style["--frame-ink"],item.color);assert.equal(glow.attrs["aria-hidden"],"true");
  city.frame(avatar,item.id);assert.equal(avatar.children[1],glow);
 }
 city.frame(avatar,"../../bad");assert.equal(avatar.children.length,0);assert.equal(avatar.dataset.cityFrame,"");
 assert.equal(avatar.style["--city-frame"],undefined);
});
test("all 12 entrance SKUs assign validated artwork and animation on the live arrival card",()=>{
 const ids=new Map(),document={getElementById:id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id);},documentElement:{lang:"ar"},createElement:()=>new Node(),addEventListener(){}},window={};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../public/city-ui.js"),"utf8"),{document,window});
 for(const item of ITEMS.filter(x=>x.type==="entry")){
  const card=new Node();assert.equal(window.AquaCity.entryLook(card,item.id),true);
  assert.equal(card.dataset.cityEntry,item.id);assert.equal(card.style["--city-entry-art"],'url("/shop/'+item.id+'.webp")');
  assert.equal(card.style["--city-entry"],item.color);assert.ok(["rain","mist","sweep","storm","royal","ember"].includes(card.dataset.entryFx));
 }
 const unknown=new Node();assert.equal(window.AquaCity.entryLook(unknown,"../../bad"),false);assert.equal(unknown.dataset.cityEntry,undefined);
 const css=fs.readFileSync(path.join(__dirname,"../public/market-noir.css"),"utf8");
 assert.match(css,/mask-image:var\(--frame-mask\)/);assert.match(css,/aq-market-frame-orbit/);assert.match(css,/prefers-reduced-motion:reduce/);
});
