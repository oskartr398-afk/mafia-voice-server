(()=>{
const rules=window.MafiaProgressionRules;
const colors=['#e1a77a','#dceaff','#60efff','#ff3958','#a09aff','#ff761d','#db90ff','#3fffc1','#72caff','#ffcf55'];
const tiers=Object.keys(rules.STYLE_LEVELS),reduce=matchMedia('(prefers-reduced-motion: reduce)');
const frames=new Map(),tau=2*Math.PI;
let raf=0,last=0,ctx,roomId='',present=new Set(),queue=[],timer,card;
function draw(canvas,tier,time){
 const n=Math.max(0,tiers.indexOf(tier)),c=canvas.getContext('2d'),ink=colors[n],a=time*.001;
 c.setTransform(2,0,0,2,128,128);c.clearRect(-64,-64,128,128);
 c.strokeStyle=c.fillStyle=ink;c.shadowColor=ink;c.shadowBlur=4;c.lineJoin='round';
 function line(points,fill=false){c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));fill?c.fill():c.stroke()}
 function arc(r,b,e,w){c.lineWidth=w;c.beginPath();c.arc(0,0,r,b,e);c.stroke()}
 function polar(r,b){return [r*Math.cos(b),r*Math.sin(b)]}
 // The founder has a separate, engraved platinum-gold crest.
 if(n===9&&canvas.imperial){
  function metal(x1,y1,x2,y2){
   const g=c.createLinearGradient(x1,y1,x2,y2);
   if(!g)return '#ffda83';
   for(const [o,col] of [[0,'#5d3212'],[.22,'#d2913b'],[.4,'#fff6d0'],[.57,'#b57829'],[.74,'#ffe0a0'],[1,'#704114']])g.addColorStop(o,col);
   return g;
  }
  c.shadowBlur=2;
  if(!canvas.parentElement?.classList.contains('aq-medallion'))for(const side of [-1,1]){
   c.save();c.scale(side,1);
   for(let j=0;j<6;j++){
    c.beginPath();c.moveTo(37,-16+j*5);
    c.bezierCurveTo(46,-21+j*7,60,-27+j*10,64-j*1.4,-42+j*12);
    c.bezierCurveTo(62-j,-14+j*10,52,3+j*5,38,6+j*3);c.closePath();
    c.fillStyle=metal(36,-18+j*6,61,-4+j*6);c.fill();
    c.strokeStyle='#80511e';c.lineWidth=.6;c.stroke();
   }
   c.restore();
  }
  c.strokeStyle='#421b15';arc(47,0,tau,8);
  c.strokeStyle=metal(-42,-48,46,48);arc(49,0,tau,3.4);arc(44.5,0,tau,2.2);
  c.strokeStyle='#ffe4a1';arc(51.2,0,tau,.65);
  c.strokeStyle='#b8873d';
  for(let i=0;i<40;i++){const b=i*tau/40;line([polar(46,b),polar(47.4,b+.026)]);}
  c.strokeStyle='#fff4c9';c.shadowColor='#e7a75a';c.shadowBlur=8;arc(49,a*.45,a*.45+.42,2.2);
  c.shadowBlur=2;
  c.fillStyle=metal(-24,-58,24,-40);c.strokeStyle='#fff0af';c.lineWidth=.8;
  const crown=[[-23,-53],[-13,-48],[-12,-60],[-5,-53],[0,-63],[5,-53],[12,-60],[13,-48],[23,-53],[17,-40],[-17,-40],[-23,-53]];
  line(crown,true);line(crown);
  c.strokeStyle='#55300e';line([[-17,-43],[17,-43]]);
  for(const [x,y,r] of [[0,-54,4.7],[-48,0,4],[48,0,4],[0,49,4.8]]){
   c.fillStyle='#840c23';c.strokeStyle='#ffeaba';c.lineWidth=.9;
   const gem=[[x,y-r],[x+r,y],[x,y+r],[x-r,y],[x,y-r]];line(gem,true);line(gem);
   c.fillStyle='#ffb7a6';line([gem[0],gem[3],[x,y]],true);
  }
  // Small downward shield at the base of the medallion.
  c.fillStyle=metal(-8,51,8,62);line([[-9,51],[9,51],[8,57],[0,63],[-8,57],[-9,51]],true);
  c.fillStyle='#391019';line([[-4,54],[4,54],[0,59]],true);
  return;
 }
 arc(46,0,tau,1.4);
 if(n===7){
  c.save();c.rotate(a*.85);
  for(let i=0;i<48;i++){
   const b=i*.112,r=48+Math.sin(b*4-a*3)*1.7;
   c.strokeStyle=i%2?'#00ad79':'#56ffbd';arc(r,b,b+.125,1+i*.118);
   if(i%2===0)line([polar(r+2,b),polar(r+6+i*.07,b-.09),polar(r+2,b+.09)],true);
  }
  c.rotate(5.32);c.translate(48,0);c.fillStyle='#008656';
  line([[-4,0],[-10,-11],[-4,-7],[0,-5],[10,-14],[6,-3],[9,0],[5,6],[4,13],[-2,14],[-5,6],[-9,1]],true);
  c.strokeStyle='#aaffd9';c.lineWidth=1.2;line([[-6,-2],[-3,2],[-2,10],[3,12],[5,5],[8,1]]);
  c.fillStyle='#fff19b';line([[0,1],[5,-1],[2,3]],true);
  line([[4,11],[10,10],[13,4],[15,5]]);c.restore();
 }else if(n===8){
  for(let j=0;j<3;j++){
   const b=a*.65+j*tau/3;c.lineWidth=j?1:2;c.strokeStyle=j?'#41aaff':'white';
   line(Array.from({length:25},(_,i)=>polar(49+Math.sin(i*17+Math.floor(a*9)+j)*4,b+i*.078)));
   line([polar(49,b+.6),polar(57,b+.7),polar(54,b+.77),polar(62,b+.8)]);
  }
 }else if(n===9){
  if(!canvas.parentElement?.classList.contains("aq-medallion"))for(const side of [-1,1]){c.save();c.scale(side,1);
   for(let j=0;j<5;j++){c.fillStyle=j%2?'#ffc34d':'#fff0a9';line([[42,-15+j*6],[64-j,-34+j*9+Math.sin(a*3)*2],[60-j,-21+j*8],[44,-7+j*6]],true)}c.restore()}
  for(let i=0;i<15;i++){const b=i*tau/15;c.fillStyle=i%2?'#ff5820':'#ffc63b';line([polar(47,b),polar(54+4*Math.sin(a*5+i),b+.09),polar(47,b+.19)],true)}
  c.fillStyle='#ffda65';c.save();c.translate(0,Math.sin(a*3)*2);line([[-14,-43],[-18,-57],[-8,-50],[0,-62],[8,-50],[18,-57],[14,-43]],true);c.restore();

 }else{
  c.save();c.rotate(a*(.24+n*.06));for(let i=0;i<=n;i++){
   let b=i*tau/(n+1);arc(49,b,b+4/(n+1),1+n*.24);
   c.save();c.rotate(b);line([[46,0],[51,-3],[53+n,0],[51,3]],true);c.restore();
  }c.restore();
 }
}
function tick(t){
 raf=0;if(t-last>48||reduce.matches){last=t;for(const [node,tier] of frames){
 if(!node.isConnected){frames.delete(node);continue}
 if(node.getClientRects().length)draw(node,tier,reduce.matches?800:t);
 }}
 if(!reduce.matches&&frames.size&&!document.hidden)raf=requestAnimationFrame(tick);
}
function wake(){if(!raf)raf=requestAnimationFrame(tick)}
function mount(host,tier,id,frameStyle,shopFrame){
 if(!host)return;
 if(window.AquaCosmetics){
  const old=host.querySelector(':scope > canvas.aq-insignia');if(old){frames.delete(old);old.remove();}
  const seat=host.classList.contains("player-card");
  window.AquaCity?.markFrame(host,window.AquaCosmetics.isShopFrame(shopFrame)?shopFrame:"");
  window.AquaCosmetics.mount(host,{frameStyle:frameStyle||host.dataset.frameStyle||tier,ringStyle:tier,id,shopFrame,glow:!seat});return;
 }
 let node=host.querySelector(':scope > canvas.aq-insignia');
 if(!node){node=document.createElement('canvas');node.width=node.height=256;node.className='aq-insignia';node.setAttribute('aria-hidden','true');host.append(node)}
 node.imperial=id==="AQ-0B4A5585" && tier==="legendary";
 frames.set(node,tier);draw(node,tier,800);wake();
}
function unlock(){
 if(localStorage.getItem('mafiaMusic')==='off')return;
 try{ctx??=new AudioContext();if(ctx.state==='suspended')ctx.resume().catch(()=>{})}catch{}
}
document.addEventListener('pointerdown',unlock,{passive:true});
function impact(n,founder){
 if(!ctx||ctx.state!=='running'||localStorage.getItem('mafiaMusic')==='off')return;
 const t=ctx.currentTime,buf=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate),data=buf.getChannelData(0);
 for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
 const noise=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
 noise.buffer=buf;filter.type='bandpass';filter.frequency.setValueAtTime(250,t);filter.frequency.exponentialRampToValueAtTime(1100+n*180,t+.32);
 gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.16,t+.31);gain.gain.exponentialRampToValueAtTime(.001,t+.85);
 noise.connect(filter).connect(gain).connect(ctx.destination);noise.start();
 const thud=ctx.createOscillator(),v=ctx.createGain();thud.frequency.setValueAtTime(185,t+.3);thud.frequency.exponentialRampToValueAtTime(48,t+.65);v.gain.setValueAtTime(.12,t+.3);v.gain.exponentialRampToValueAtTime(.001,t+.8);
 thud.connect(v).connect(ctx.destination);thud.start(t+.3);thud.stop(t+.82);
 if(founder){
  const bass=ctx.createOscillator(),env=ctx.createGain();
  bass.frequency.setValueAtTime(108,t+.32);bass.frequency.exponentialRampToValueAtTime(36,t+1.4);
  env.gain.setValueAtTime(.001,t+.32);env.gain.exponentialRampToValueAtTime(.17,t+.37);env.gain.exponentialRampToValueAtTime(.001,t+1.6);
  bass.connect(env).connect(ctx.destination);bass.start(t+.32);bass.stop(t+1.61);
 }
}
function clear(){clearTimeout(timer);card?.remove();card=null;queue=[]}
function rankLabel(node,id,tier,fallback){
 if(id!=="AQ-0B4A5585" || tier!=="legendary"){node.textContent=fallback;window.AquaCosmetics?.title(node,tier);return}
 window.AquaCosmetics?.title(node,null);
 const label=document.createElement("span"),en=document.createElement("span");
 label.className="aq-developer-label";label.textContent="المطوّر";
 en.lang="en";en.dir="ltr";en.textContent="DEVELOPER";
 label.append(en);node.textContent="";node.append(label);
}
function play(){
 if(card||!queue.length||document.hidden)return;
 const p=queue.shift(),tier=p.entryStyle,n=Math.max(0,tiers.indexOf(tier));
 card=document.createElement('aside');card.className='aq-entrance';card.dataset.tier=tier;const cityEntry=p.cityEquipped?.entry;window.AquaCity?.entryLook(card,cityEntry?.id);card.setAttribute('role','status');
 const portrait=document.createElement('div'),img=document.createElement('img'),title=document.createElement('strong'),rank=document.createElement('b'),label=document.createElement('small');
 portrait.className='aq-medallion';portrait.textContent=p.name.slice(0,1);
 img.src=p.id==='AQ-0B4A5585'?'/svqpro-royal-cover-v2.png':'/api/players/'+encodeURIComponent(p.id)+'/avatar';img.alt='';img.onerror=()=>img.remove();portrait.append(img);
 label.textContent='دخل المدينة';label.className='aq-arrival-sr';
 title.textContent=p.name;title.dir='auto';rankLabel(rank,p.id,p.titleStyle||p.title_style||tier,p.cityEquipped?.title?.name||rules.STYLE_NAMES[p.titleStyle||p.title_style]||rules.STYLE_NAMES[tier]);if(p.cityEquipped?.title)window.AquaCosmetics?.title(rank,null);
 const crest=document.createElement('div');crest.className='aq-crest';
 if(n===9){
  for(const side of ['left','right']){
   const wing=document.createElement('div');wing.className='aq-plume '+side;wing.setAttribute('aria-hidden','true');
   for(let i=0;i<6;i++)wing.append(document.createElement('i'));
   crest.append(wing);
  }
 }
 crest.append(portrait);
 const caption=document.createElement('div');caption.className='aq-crest-title';
 const founder=p.id==="AQ-0B4A5585"&&tier==="legendary";
 if(founder){
  card.className+=" imperial-entry";title.className="founder-name";
  label.className="founder-call";label.textContent="وصل مؤسس المدينة";
  for(let i=0;i<20;i++){
   const spark=document.createElement("i");spark.className="founder-spark";
   spark.style.cssText="--x:"+(i%2?1:-1)*(24+i*6)+"px;--y:"+(-18-(i*31)%71)+"px;animation-delay:"+(0.2+i*.045)+"s";
   crest.append(spark);
  }
 }
 caption.append(label,title,rank);if(card.dataset.cityEntry){const extra=document.createElement("small");extra.className="aq-city-entry-name";extra.textContent=window.AquaCity?.labelItem(cityEntry)||cityEntry.name;caption.append(extra);}if(card.dataset.cityEntry){const atmosphere=document.createElement("i");atmosphere.className="aq-entry-atmosphere";atmosphere.setAttribute("aria-hidden","true");card.append(atmosphere);}card.append(crest,caption);
 (p.previewHost || document.body).append(card);mount(portrait,p.ringStyle||p.ring_style||p.frameStyle||p.frame_style||tier,p.id,p.frameStyle||p.frame_style||tier,p.cityEquipped?.frame?.id);
 if(!reduce.matches&&portrait.animate)portrait.animate([{transform:['scale(.7)','translateY(-22px)','rotate(35deg) scale(.5)','scale(1.35)','scaleY(.4)','translateY(25px)','rotate(-70deg)','rotate(120deg) scale(.4)','skew(18deg)','scale(1.45) rotate(-12deg)'][n]},{transform:'none'}],{duration:680,easing:'cubic-bezier(.16,.8,.3,1)'});
 timer=setTimeout(()=>{card?.remove();card=null;play()},3000);impact(n,founder);
}
window.rankFX={
 rankLabel,frame:mount,
 profile(p){for(const host of document.querySelectorAll('.elite-avatar,.aq-home-portrait'))mount(host,p?.ring_style||p?.frame_style||'classic',p?.id,p?.frame_style||'classic',p?.city?.equipped?.frame?.id)},
 preview(p){if(!p)return;unlock();clear();queue.push({...p,entryStyle:p.entry_style||p.frame_style||'classic',cityEquipped:p.cityEquipped||p.city?.equipped});play()},
 room(r,id){
  if(!r){clear();roomId='';present.clear();return}
  const fresh=roomId!==r.id;if(!card?.closest?.("dialog[open]")&&(fresh||r.phase!=='lobby'))clear();
  const online=r.players.filter(p=>!p.bot&&p.connected);
  for(const p of r.players.filter(p=>!p.bot)){
   const seat=document.getElementById('video-'+p.id)?.closest('.player-card');
   if(seat){mount(seat,p.ringStyle||p.frameStyle,p.id,p.frameStyle,p.cityEquipped?.frame?.id);const avatar=seat.querySelector(".avatar");avatar?.querySelector(":scope > .aq-city-frame-art")?.remove();avatar?.querySelector(":scope > .aq-city-frame-glow")?.remove();if(avatar)avatar.dataset.cityFrame="";}
   if(p.connected&&r.phase==='lobby'&&!document.hidden&&(fresh?p.id===id:!present.has(p.id)))queue.push(p);
  }
  roomId=r.id;present=new Set(online.map(p=>p.id));play();
 }
};
document.addEventListener('visibilitychange',()=>document.hidden?clear():wake());
reduce.addEventListener?.('change',wake);
})();
