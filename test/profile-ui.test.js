"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const rules=require("../public/progression-rules");
const read=name=>fs.readFileSync(path.join(__dirname,"../public",name),"utf8");
const html=read("index.html"),app=read("app.js"),social=read("social.js"),css=read("profile-ui.css");
const OWNER="AQ-0B4A5585";
class Node {
  constructor(tag="div"){this.tag=tag;this.children=[];this.style={};this.dataset={};this.attrs={};this.hidden=false;this.open=false;this.classes=new Set();this.classList={toggle:(key,on)=>on?this.classes.add(key):this.classes.delete(key),add:(...keys)=>keys.forEach(k=>this.classes.add(k)),contains:k=>this.classes.has(k)};}
  set className(s){this.classes=new Set(s.split(/\s+/).filter(Boolean));}
  get className(){return [...this.classes].join(" ");}
  append(...children){for(const child of children){if(child.parent){child.parent.children=child.parent.children.filter(n=>n!==child);}child.parent=this;this.children.push(child);}}
  replaceChildren(...children){this.children=[];this.append(...children);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(){}
  showModal(){this.open=true;}
  close(){this.open=false;}
  querySelector(selector){return this.all(selector)[0]||null;}
  all(selector){return this.children.flatMap(c=>[...(c.classes?.has(selector.slice(1))?[c]:[]),...(c.all?.(selector)||[])]);}
}
test("compact own profile retains all live controls, data bindings and settings",()=>{
 const own=html.slice(html.indexOf('id="profilePage"'),html.indexOf('id="communityPage"'));
 for(const id of ["eliteProfile","profileName","profileAvatar","profileAvatarPicker","profilePhoto","eliteCopy","profileId","eliteRank","profileLevel","profileXp","profileRemaining","eliteProgress","eliteWins","eliteLosses","eliteRate","profileFamily","cityProfileTitle","cityProfileReputation","pactProfileCard","cityProfileCoins","logoutAccount"]){
   assert.equal((own.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 }
 const audio=html.match(/<dialog id="profileAudioDialog"[\s\S]*?<\/dialog>/)[0];
 for(const id of ["musicPreference","effectsPreference","refereeVoicePreference"])assert.equal((audio.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert.match(app,/profileAudioOpen"\)\.addEventListener\("click"/);
 assert.match(own,/aq-profile-avatar-shell[\s\S]*id="profileAvatarPicker"[\s\S]*aq-profile-identity/);
 assert.match(own,/aq-profile-resources[\s\S]*pactProfileCard[\s\S]*cityProfileCoins/);
 assert.equal((own.match(/data-progress-target=/g)||[]).length,3);
 assert.equal((own.match(/data-community-target=/g)||[]).length,3);
 assert.match(app,/profileAvatarPicker"\)\.onclick=/);
 assert.match(app,/eliteCopy"\)\.onclick\s*=/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.ok(html.indexOf("/profile-ui.css")<html.indexOf("/app.js?v="));
});
test("only the canonical registered founder gets founder badge, not VIP or name matches",()=>{
 const ids=new Map(),el=id=>{if(!ids.has(id))ids.set(id,new Node());return ids.get(id);};
 const kicker=new Node();kicker.className="elite-kicker";el("eliteProfile").append(kicker);
 const badge=new Node(),badgeText=new Node();
 const ctx={$:el,ownerProfileBadge:badge,ownerProfileBadgeText:badgeText};
 const code=app.slice(app.indexOf("  function renderOwnerProfile("),app.indexOf("  // This panel is only"));
 vm.runInNewContext(code,ctx);
 for(const [profile,founder,vip] of [
  [{id:OWNER,publicId:"AQ-SVQPRO",registered:true},true,true],
  [{id:"AQ-CED3CC89",publicId:"AQ-CED3CC89",registered:true,royal_vip:true},false,true],
  [{id:"AQ-12345678",publicId:"AQ-12345678",name:"SVQPRO",registered:true},false,false],
  [{id:OWNER,publicId:"AQ-SVQPRO",registered:false},false,false],
  [null,false,false]
 ]){
  ctx.renderOwnerProfile(profile);
  assert.equal(el("eliteProfile").classList.contains("aq-profile-founder"),founder);
  assert.equal(el("profileName").classList.contains("founder-name"),founder);
  assert.equal(badge.hidden,!vip);
  assert.equal(kicker.hidden,!founder);
 }
 assert.match(app,/sync\(\)\{button\.hidden=!isOwner\(\)/);
 assert.match(read("modes-ui.js"),/adminBtn\.hidden=!owner\(\);adminTools\.hidden=!owner\(\)/);
});
test("public visitor uses the same compact layout, truthful level and public-only actions",async()=>{
 const body=new Node(),profile={registered:true,id:"AQ-VIEWER00"},calls=[];
 let info;
 const ctx={profile,active:true,royalProfileVersion:0,royalDialog:null,profileSource:null,request:async(url)=>{calls.push(url);return info;},document:{body,createElement:t=>new Node(t)},window:{MafiaProgressionRules:rules,rankFX:{rankLabel:(n,id,style,label)=>n.textContent=label,frame(){},preview(){}},AquaPact:{visitor:()=>new Node()},AquaCity:{visitor:(tags)=>{const rep=new Node();rep.className="aq-city-rep-row";tags.append(rep);}}},navigator:{clipboard:{writeText:async()=>{}}},notify(){},closeRoyalProfile(){}};
 const code=social.slice(social.indexOf("  const isRoyalAccount"),social.indexOf("  function setDirectoryTab"));
 vm.runInNewContext(code,ctx);
 for(const [id,publicId,xp,vip] of [[OWNER,"AQ-SVQPRO",rules.xpForLevel(120),false],["AQ-CED3CC89","AQ-CED3CC89",rules.xpForLevel(100),true],["AQ-12345678","AQ-12345678",120,false]]){
  info={id,publicId,name:"Player",relation:"friend",profile:{xp,wins:2,losses:1,royalVip:vip,frameStyle:"classic",family:{name:"Clan",emblem:"♜"},city:{reputation:{}},pact:{markTier:0}}};
  await ctx.openPlayerProfile({id});
  const dialog=ctx.royalDialog,card=dialog.querySelector(".aq-compact-profile");
  assert(card);assert.equal(card.classList.contains("aq-profile-founder"),id===OWNER);
  assert.equal(card.classList.contains("aq-profile-vip"),vip);
  assert.equal(card.querySelector(".aq-profile-stats").children.length,3);
  assert.equal(card.querySelector(".aq-profile-stats").children[2].children[0].textContent,"67%");
  assert.equal(card.querySelector(".aq-profile-level").children[0].textContent,"المستوى "+rules.levelOf(xp));
  assert.equal(card.querySelector(".aq-profile-track").attrs["aria-valuenow"],String(rules.progressFor(xp).percent));
  assert(card.querySelector(".aq-city-rep-row"));
  assert(!card.querySelector(".aq-profile-photo-button"));
  assert(!card.querySelector(".aq-admin-open"));
  assert(card.querySelector(".aq-profile-visitor-close"));
 }
 assert.equal(calls.length,3);
});
test("rankings open public profile only for actual ranked accounts, not empty podium positions",()=>{
 for(const name of ["community-ui.js","progression-ui.js"]){
  const code=read(name);
  assert.match(code,/if\(p\?\.publicId\)\{tile\.dataset\.profileId=p\.publicId/);
  assert.match(code,/row\.dataset\.profileId=[pr]\.publicId/);
 }
 assert.match(app,/source:"rank",canOpen:/);
 assert.match(app,/id===\(currentProfile\.publicId\|\|currentProfile\.id\)\)return showHubDestination\("profilePage"\)/);
});
