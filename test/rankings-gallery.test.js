"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attrs={};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attrs[k]=String(v);}
 addEventListener(k,fn){this[k]=fn;}
 showModal(){this.open=true;}
 close(){this.open=false;}
}
const flush=()=>new Promise(setImmediate);
test("avatar picker exposes 6 choices per faction, saves only confirmed preset and keeps gallery upload",async()=>{
 let picked=0,saved=[],draw,calls=[],profile={id:"AQ-12345678",registered:true};
 class Image{set src(v){calls.push(v);this.naturalWidth=768;this.naturalHeight=1024;queueMicrotask(()=>this.onload());}}
 const body=new Node("body"),document={body,createElement:tag=>{
   const n=new Node(tag);if(tag==="canvas"){n.getContext=()=>({drawImage:(...args)=>draw=args});n.toDataURL=()=> "data:image/jpeg;base64,TEST";}return n;
 }};
 const ctx={document,window:{},Image,Number,Math};vm.runInNewContext(read("public/avatar-gallery.js"),ctx);
 const picker=ctx.window.createAquaAvatarGallery({getProfile:()=>profile,saveAvatar:async(a,id)=>saved.push({a,id}),pickFile:()=>picked++,toast(){}});
 picker.open();const dialog=body.children[0],tabs=dialog.children[2],grid=dialog.children[3],footer=dialog.children[6],save=footer.children[0];
 assert.equal(dialog.open,true);assert.equal(grid.children.length,6);assert.deepEqual(grid.children.map(b=>b.dataset.avatarIndex),["0","1","2","3","4","5"]);assert.equal(save.disabled,true);
 tabs.children[1].onclick();assert.deepEqual(grid.children.map(b=>b.dataset.avatarIndex),["6","7","8","9","10","11"]);
 grid.children[5].onclick();assert.equal(saved.length,0);assert.equal(save.disabled,false);
 await save.onclick();await flush();
 assert.equal(calls[0],"/profile-avatars.webp");assert.deepEqual(draw.slice(1),[512,768,256,256,0,0,128,128]);assert.deepEqual(saved,[{a:"data:image/jpeg;base64,TEST",id:"AQ-12345678"}]);assert.equal(dialog.open,false);
 picker.open();footer.children[1].onclick();assert.equal(picked,1);assert.equal(dialog.open,false);
 picker.open();grid.children[0].onclick();profile={id:"AQ-99999999",registered:true};await save.onclick();assert.equal(saved.length,1);
});
test("both ranking views use dynamic server rows and local original art",()=>{
 const html=read("public/index.html"),season=read("public/community-ui.js"),world=read("public/progression-ui.js"),backend=read("progression.js");
 assert.match(season,/for\(const rank of \[2,1,3\]\)/);assert.match(season,/data\.myTier/);assert.match(season,/data\.seasonReward/);
 assert.match(world,/result\.myPlacement/);assert.match(world,/for\(const n of \[2,1,3\]\)/);assert.match(backend,/row_number\(\) OVER \(ORDER BY wins DESC,xp DESC,id ASC\)/);assert.match(backend,/WHERE id=\$1 AND rank>100/);
 assert.match(html,/avatar-gallery\.js/);assert.match(html,/id="profilePhoto" type="file"/);
 for(const name of ["season-art.webp","world-rank-art.webp","profile-avatars.webp"]){const raw=fs.readFileSync(path.join(__dirname,"../public",name));assert.equal(raw.toString("ascii",0,4),"RIFF");assert.equal(raw.toString("ascii",8,12),"WEBP");}
});
