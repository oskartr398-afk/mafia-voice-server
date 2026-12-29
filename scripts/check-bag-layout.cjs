"use strict";
// Real-browser regression check: use installed Chrome in CI, no new app dependencies.
// The fixture runs locally with invented profile/wardrobe data only.
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const {spawn,spawnSync}=require("node:child_process");
const assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../public");
const links=fs.readFileSync(path.join(root,"index.html"),"utf8").match(/<link[^>]+href="\/[^"]+\.css[^"]*"[^>]*>/g).join("\n");
const sizes=[[320,640],[390,800],[457,880]];
const cases=sizes.flatMap(([w,h])=>["rtl","ltr"].map(dir=>({w,h,dir,name:w+"x"+h+" "+dir})));
const fixtureJs=String.raw`
(async()=>{
 const check=(ok,why)=>{if(!ok)throw new Error(why)};
 const wait=()=>new Promise(r=>setTimeout(r,30));
 const frame=async()=>{await wait();document.body.getBoundingClientRect();};
 const rect=el=>el.getBoundingClientRect();
 const center=(r,axis)=>axis==="x"?r.x+r.width/2:r.y+r.height/2;
 const near=(x,y)=>Math.abs(x-y)<1;
 const P=MafiaProgressionRules;
 const slots={};
 for(const category of ["frame","ring","title","entry"])slots[category]={items:Object.entries(P.STYLE_LEVELS).map(([style,level])=>({id:"level:"+style,style,level,name:P.STYLE_NAMES[style],source:"level",icon:"shield"})),active:"auto",autoStyle:"legendary"};
 const model={slots,award:null,pactMark:0};
 window.fetch=async(url,opts)=>{
   if(opts?.body){const {category,choice}=JSON.parse(opts.body);model.slots[category].active=choice;}
   return {ok:true,json:async()=>structuredClone(model)};
 };
 const profile={registered:true,id:"AQ-TEST0001",name:"TestUser",avatar:"data:image/webp;base64,UklGRiIAAABXRUJQVlA4TBUAAAAvAAAAAAfQ//73v/+BiOh/AAA="};
 const api=createAquaBag({getProfile:()=>profile,refreshProfile:async()=>{},notify:()=>{},navigate:()=>{}});
 const errors=[];
 try{
  api.open();await wait();await frame();
  const dialog=document.querySelector(".aq-bag-dialog"),toolbar=dialog.querySelector(".aq-bag-toolbar"),scroll=dialog.querySelector(".aq-bag-scroll");
  check(dialog.open&&scroll,"missing open dialog/scroller");
  const tabs=[...dialog.querySelectorAll(".aq-bag-tab")];
  check(tabs.length===4,"missing tabs");
  const assertLayers=kind=>{
   const layers=[...dialog.querySelectorAll(".aq-cosmetic-"+kind)];
   check(layers.length===11,"expected 11 "+kind+" layers");
   for(const layer of layers){
    const p=rect(layer.parentElement),r=rect(layer),a=rect(layer.closest(".aq-bag-art")),tile=rect(layer.closest(".aq-bag-item"));
    check(r.width>p.width&&near(r.width,r.height),"bad layer size");
    check(near(center(p,"x"),center(r,"x"))&&near(center(p,"y"),center(r,"y")),"off-center "+kind+" "+layer.dataset.asset+" "+JSON.stringify({p:p.toJSON(),r:r.toJSON()}));
    check(r.left>=tile.left-1&&r.right<=tile.right+1&&r.top>=a.top-1&&r.bottom<=a.bottom+1,"clipped artwork "+kind);
   }
  };
  for(let i=0;i<4;i++){
   // The last tab is reached from the bottom of a long preceding category.
   if(i) {scroll.scrollTop=scroll.scrollHeight;await frame();tabs[i].click();await frame();}
   check(scroll.scrollTop===0,"category did not reset to top: "+i);
   check(rect(toolbar).bottom<=rect(scroll).top+1,"header overlays scroller");
   const tiles=[...dialog.querySelectorAll(".aq-bag-item")];
   check(tiles.length===11&&tiles[0].classList.contains("aq-bag-auto"),"automatic option missing");
   check(rect(tiles[0]).top>=rect(scroll).top-1,"auto option hidden");
   check(rect(tiles[0]).bottom<=rect(scroll).bottom+1,"auto option clipped");
   check(scroll.scrollWidth<=scroll.clientWidth+1,"horizontal overflow");
   if(i===0||i===1) assertLayers(i===0?"frame":"ring");
   if(i===2) check(dialog.querySelectorAll(".aq-bag-title-plate").length===10,"title art missing");
   if(i===3) check(!dialog.querySelector(".aq-entrance,.aq-bag-preview"),"entrance revealed in inventory");
   const original=rect(toolbar).top;
   scroll.scrollTop=scroll.scrollHeight;await frame();
   check(near(rect(toolbar).top,original),"toolbar moved on scroll");
   check(rect(tiles.at(-1)).bottom<=rect(scroll).bottom+1,"last row inaccessible");
  }
  // Equipping must preserve the scroll position and visually select the item.
  const last=dialog.querySelector(".aq-bag-item:last-child"),old=scroll.scrollTop;
  last.querySelector("button").click();await wait();await frame();
  check(dialog.querySelector(".aq-bag-item:last-child").dataset.selected==="true","equip state not persisted");
  check(Math.abs(scroll.scrollTop-old)<4||Math.abs(scroll.scrollTop-(scroll.scrollHeight-scroll.clientHeight))<4,"equip unexpectedly jumped");
  api.close();api.open();await wait();await frame();
  check(scroll.scrollTop===0&&tabs[0].getAttribute("aria-selected")==="true","reopening did not reset");
 }catch(e){errors.push(e.message);}
 parent.postMessage({name:new URLSearchParams(location.search).get("name"),errors},"*");
})().catch(e=>parent.postMessage({name:new URLSearchParams(location.search).get("name"),errors:[String(e)]},"*"));
`;
const profileFixture=dir=>`<!doctype html><html lang="${dir==="rtl"?"ar":"en"}" dir="${dir}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${links}</head><body><script src="/progression-rules.js"></script><script src="/cosmetic-art.js"></script><script src="/bag-ui.js"></script><script>${fixtureJs}</script></body></html>`;
const parentFixture=`<!doctype html><html><body><pre id="result">PENDING</pre><script>
const cases=${JSON.stringify(cases)},results=[];
addEventListener("message",e=>{if(!cases.some(c=>c.name===e.data?.name)||results.some(r=>r.name===e.data.name))return;results.push(e.data);if(results.length===cases.length)document.querySelector("#result").textContent=JSON.stringify(results);});
for(const c of cases){const f=document.createElement("iframe");f.width=c.w;f.height=c.h;f.src="/fixture?dir="+c.dir+"&name="+encodeURIComponent(c.name);f.style.cssText="position:absolute;top:0;left:0;border:0";document.body.append(f);}
</script></body></html>`;
async function run(){
 const candidates=[process.env.CHROME_BIN,"google-chrome","google-chrome-stable","chromium","chromium-browser"].filter(Boolean);
 const chrome=candidates.find(cmd=>spawnSync(cmd,["--version"],{stdio:"ignore"}).status===0);
 assert.ok(chrome,"Chrome is required for the bag-layout browser test");
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/"){res.setHeader("content-type","text/html");return res.end(parentFixture);}
  if(url.pathname==="/fixture"){res.setHeader("content-type","text/html");return res.end(profileFixture(url.searchParams.get("dir")));}
  const file=path.resolve(root,"."+url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
  const ext=path.extname(file);res.setHeader("content-type",({".js":"text/javascript",".css":"text/css",".webp":"image/webp",".png":"image/png",".svg":"image/svg+xml"})[ext]||"application/octet-stream");
  if(ext===".css"){return res.end(fs.readFileSync(file,"utf8").replace(/@import url\(['"]?https?:[^;]+;/g,""));}
  fs.createReadStream(file).pipe(res);
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 try{
  const output=await new Promise((resolve,reject)=>{
   const p=spawn(chrome,["--headless","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--disable-gpu","--dump-dom","--virtual-time-budget=12000","--window-size=1600,1000","http://127.0.0.1:"+server.address().port+"/"],{stdio:["ignore","pipe","ignore"]});
   let data="";p.stdout.on("data",x=>data+=x);p.on("error",reject);
   const timer=setTimeout(()=>{p.kill("SIGKILL");reject(Error("Chrome test timeout"));},45000);
   p.on("close",code=>{clearTimeout(timer);code===0?resolve(data):reject(Error("Chrome exit "+code));});
  });
  const result=output.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
  assert.ok(result&&result!=="PENDING","Layout test result not returned");
  const report=JSON.parse(result.replaceAll("&amp;","&").replaceAll("&lt;","<").replaceAll("&gt;",">").replaceAll("&quot;",'"'));
  for(const r of report)console.log(r.name+": "+(r.errors.length?r.errors.join("; "):"PASS"));
  assert.equal(report.length,cases.length);assert.ok(report.every(r=>r.errors.length===0),"Bag layout regression");
 }finally{server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
