"use strict";
// Serve the real game entry and its assets with the same CSP middleware.
// Only /api/me uses an anonymous test response: no live user or database data.
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {spawn,spawnSync}=require("node:child_process");
const publicDir=path.join(__dirname,"../public"),middleware=require("../security").headers(publicDir);
const probe=String.raw`
(async()=>{
 const result=(status)=>{document.body.dataset.securitySmoke=status};
 try{
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<100&&document.getElementById("enterAppBtn").disabled;i++)await wait(50);
  if(typeof window.aqEnterFromCinema!=="function"||!window.AquaCosmetics||document.getElementById("enterAppBtn").disabled)throw Error("game bootstrap blocked");
  const field=document.getElementById("ownerCodeField");
  if(!field||!field.hidden)throw Error("owner challenge must be hidden before verification");
  let blocked=false;
  addEventListener("securitypolicyviolation",e=>{if(e.blockedURI==="inline"&&e.effectiveDirective.startsWith("script-src"))blocked=true;});
  const injection=document.createElement("script");injection.textContent="window.__aquaCspProbeExecuted=true";document.body.append(injection);
  await wait(100);
  if(window.__aquaCspProbeExecuted||!blocked)throw Error("arbitrary inline JavaScript was not blocked");
  // Exercise the actual table styles without using a live account or camera.
  const room=document.getElementById("roomView"),grid=document.getElementById("playersGrid");
  document.body.append(room);room.classList.remove("hidden");room.dataset.phase="night";
  const portrait=room.querySelector(".aq-referee-avatar");
  const checks=(condition,message)=>{if(!condition)throw Error(message);};
  const near=(a,b)=>Math.abs(a-b)<2;
  for(const capacity of [6,12,16]){
   grid.dataset.capacity=String(capacity);grid.dataset.crowded=String(capacity>=13);
   const size=capacity<=12?21-(capacity-6)*.75:16.5-(capacity-12)*.5;
   grid.style.setProperty("--seat-size",size+"%");grid.style.setProperty("--camera-size",size+"%");
   grid.innerHTML='<div class="player-card camera-live aq-cosmetic-host aq-royal-player" data-arrived="true" style="left:50%;top:8%"><span class="status"></span><div class="avatar">A</div><div class="aq-camera-surface"><video class="remote-video aq-media-attached visible"></video></div><b>اسم اللاعب التجريبي</b><small>متصل</small></div>';
   const seat=grid.firstElementChild,surface=seat.querySelector(".aq-camera-surface"),video=surface.firstElementChild,label=seat.querySelector("b");
   const rect=element=>element.getBoundingClientRect(),g=rect(grid),r=rect(seat),f=rect(surface),v=rect(video),n=rect(label),p=rect(portrait);
   checks(g.width>0&&near(g.height,g.width),"table must be square and visible");
   checks(near(r.left+r.width/2,g.left+g.width*.5)&&near(r.top+r.height/2,g.top+g.height*.08),"camera seat changed position");
   checks(near(f.height,f.width)&&near(v.width,f.width)&&near(v.height,f.height),"camera must fill a square clip");
   checks(getComputedStyle(surface).overflow==="hidden"&&getComputedStyle(video).objectFit==="cover","camera crop incorrect");
   checks(n.top>=f.bottom&&n.height>0,"name overlaps face");
   checks(getComputedStyle(label).webkitTextFillColor!=="rgba(0, 0, 0, 0)","camera name text must not be transparent");
   checks(p.width>0&&near(p.width,p.height)&&getComputedStyle(portrait).backgroundImage.includes("referee.png"),"referee portrait must be a complete square");
   seat.classList.add("aq-seat-concealed");
   checks(getComputedStyle(video).display==="none","concealed player camera must be hidden");
   seat.classList.remove("aq-seat-concealed","camera-live");video.classList.remove("visible");
   checks(getComputedStyle(video).opacity==="0","undecoded camera must remain transparent");
  }
  result("PASS");
 }catch(e){result("FAIL:"+e.message);}
})();
`;
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".webp":"image/webp",".png":"image/png",".mp3":"audio/mpeg"};
async function run(){
 const chrome=[process.env.CHROME_BIN,"google-chrome","google-chrome-stable","chromium","chromium-browser"].filter(Boolean).find(cmd=>spawnSync(cmd,["--version"],{stdio:"ignore"}).status===0);
 assert.ok(chrome,"Chrome required for CSP smoke test");
 const server=http.createServer((req,res)=>{
  res.set=(k,v)=>{if(typeof k==="string")res.setHeader(k,v);else for(const [name,value] of Object.entries(k))res.setHeader(name,value);};
  middleware(req,res,()=>{
   const pathname=new URL(req.url,"http://localhost").pathname;
   if(pathname==="/api/me"){res.setHeader("Content-Type","application/json");return res.end(JSON.stringify({profile:null,roomId:null}));}
   if(pathname==="/__security_probe.js"){res.setHeader("Content-Type","text/javascript");return res.end(probe);}
   if(pathname==="/"){res.setHeader("Content-Type","text/html; charset=utf-8");return res.end(fs.readFileSync(path.join(publicDir,"index.html"),"utf8").replace("</body>",'<script src="/__security_probe.js"></script></body>'));}
   const file=path.resolve(publicDir,"."+pathname);
   if(!file.startsWith(publicDir+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
   res.setHeader("Content-Type",mime[path.extname(file)]||"application/octet-stream");fs.createReadStream(file).pipe(res);
  });
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try{
  const dom=await new Promise((resolve,reject)=>{
   const p=spawn(chrome,["--headless","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--disable-gpu","--host-resolver-rules=MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND","--dump-dom","--virtual-time-budget=12000","http://127.0.0.1:"+server.address().port+"/"],{stdio:["ignore","pipe","ignore"]});
   let output="";p.stdout.on("data",chunk=>output+=chunk);p.on("error",reject);
   const timer=setTimeout(()=>{p.kill("SIGKILL");reject(Error("Chrome CSP test timeout"));},45000);
   p.on("close",code=>{clearTimeout(timer);code===0?resolve(output):reject(Error("Chrome exit "+code));});
  });
  const status=dom.match(/<body[^>]*data-security-smoke="([^"]+)"/)?.[1];
  assert.equal(status,"PASS","CSP browser smoke: "+status);
  console.log("Real Chrome: game bootstrap, strict inline-script CSP and camera layout PASS");
 }finally{server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
