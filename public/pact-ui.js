(function(){
"use strict";
const $=id=>document.getElementById(id),page=$("pactPage"),content=$("pactContent"),status=$("pactStatus");
if(!page||!content)return;
const marks={
 5:{icon:"shield",names:["حارس الظل","Shadow Guard","Gölge Muhafızı","Garde de l'ombre","Schattenwächter"],desc:["شارة حصرية","Exclusive badge","Özel rozet","Badge exclusif","Exklusives Abzeichen"]},
 10:{icon:"fingerprint",names:["عين المدينة","City's Eye","Şehrin Gözü","Œil de la ville","Auge der Stadt"],desc:["لقب الملف الشخصي","Profile title","Profil unvanı","Titre de profil","Profiltitel"]},
 15:{icon:"flame",names:["النفوذ القرمزي","Crimson Influence","Kızıl Nüfuz","Influence pourpre","Purpurner Einfluss"],desc:["تصميم قرمزي للملف","Crimson profile theme","Kızıl profil teması","Thème de profil pourpre","Purpur-Profilthema"]},
 20:{icon:"wolf",names:["مجلس الليل","Night Council","Gece Konseyi","Conseil nocturne","Nachtrat"],desc:["إطار عهد مميز","Pact profile frame","Özel pakt çerçevesi","Cadre du pacte","Pakt-Profilrahmen"]},
 25:{icon:"laurel",names:["أسطورة العهد","Pact Legend","Pakt Efsanesi","Légende du pacte","Paktlegende"],desc:["مظهر أسطوري مضيء","Glowing legendary profile","Parlayan efsanevi profil","Profil légendaire lumineux","Leuchtendes Legendenprofil"]}
};
let active=false,epoch=0,busy=false,model=null,ownerId=null,ownSummary=null;
const lang=()=>["ar","en","tr","fr","de"].includes(document.documentElement.lang)?document.documentElement.lang:"ar";
const t=(...rows)=>rows[["ar","en","tr","fr","de"].indexOf(lang())]||rows[0];
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function icon(name,cls){const e=node("span",undefined,cls);e.dataset.aqIcon=name;e.setAttribute("aria-hidden","true");return e;}
function button(label,fn,cls){const e=node("button",label,cls);e.type="button";e.onclick=fn;return e;}
function setStatus(message){status.textContent=message||"";}
async function request(path,body){
 const options=body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
 const r=await fetch("/api/pact"+path,options),d=await r.json().catch(()=>null);
 if(!r.ok)throw Error(d?.error||t("تعذر الاتصال","Connection failed","Bağlantı kurulamadı","Connexion impossible","Verbindung fehlgeschlagen"));
 return d;
}
function track(percent,cls="aq-pact-track"){
 const el=node("div",undefined,cls),fill=node("i");const v=Math.min(100,Math.max(0,Number(percent)||0));
 el.setAttribute("role","progressbar");el.setAttribute("aria-label",t("تقدم عهد أكوا","Aqua Pact progress","Aqua Paktı ilerlemesi","Progression du Pacte Aqua","Aqua-Pakt-Fortschritt"));
 el.setAttribute("aria-valuemin","0");el.setAttribute("aria-valuemax","100");el.setAttribute("aria-valuenow",String(v));fill.style.width=v+"%";el.append(fill);return el;
}
function markTier(p){return Object.hasOwn(marks,p?.markTier)?Number(p.markTier):0;}
function paintProfile(p){
 const card=$("pactProfileCard"),fill=$("pactProfileFill"),label=$("pactProfileLevel"),mark=$("pactProfileMark");
 if(!card)return;
 const tier=markTier(p);card.dataset.pactMark=String(tier);card.querySelector(".aq-pact-profile-icon").dataset.aqIcon=tier?marks[tier].icon:"shield";
 $("eliteProfile").dataset.pactMark=String(tier);
 label.replaceChildren();
 if(p){const number=node("bdi",p.tier+" / 25");number.dir="ltr";label.append(t("المرحلة ","Tier ","Aşama ","Palier ","Stufe "),number);}else label.append(node("bdi","— / 25"));
 fill.style.width=(p?Math.max(0,Math.min(100,p.tier/25*100)):0)+"%";
 mark.hidden=!tier;mark.textContent=tier?t(...marks[tier].names):"";
}
function profile(p){
 if(!p?.registered||!p.id){
  ownerId=null;ownSummary=null;active=false;epoch++;busy=false;model=null;content.replaceChildren();setStatus("");paintProfile(null);return;
 }
 if(ownerId!==p.id){ownerId=p.id;ownSummary=null;model=null;epoch++;busy=false;}
 if(p.pact)ownSummary=p.pact;
 paintProfile(ownSummary);
}
function visitor(p){
 const tier=markTier(p),card=node("div",undefined,"aq-pact-profile aq-pact-visitor");card.dataset.pactMark=String(tier);
 const copy=node("div",undefined,"aq-pact-profile-copy");
 const rank=node("small"),number=node("bdi",p.tier+" / 25");number.dir="ltr";rank.append(t("المرحلة ","Tier ","Aşama ","Palier ","Stufe "),number);
 copy.append(node("b",t("عهد أكوا","Aqua Pact","Aqua Paktı","Pacte Aqua","Aqua-Pakt")),rank,track(p.tier/25*100,"aq-pact-mini-track"));
 if(tier)copy.append(node("small",t(...marks[tier].names),"aq-pact-visitor-mark"));
 card.append(icon(tier?marks[tier].icon:"shield","aq-pact-profile-icon"),copy);return card;
}
function formatDate(date){return new Date(date+"T00:00:00+04:00").toLocaleDateString(lang(),{day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Dubai"});}
function render(){
 if(!model||!active)return;
 const d=model,claimed=new Set(d.claimed),available=d.rewards.filter(r=>r.tier<=d.tier&&!claimed.has(r.tier)).length;
 content.replaceChildren();
 const banner=node("section",undefined,"aq-pact-hero"),upper=node("div",undefined,"aq-pact-hero-top"),rank=node("div",undefined,"aq-pact-level");
 rank.append(node("small",t("المرحلة الحالية","Current tier","Mevcut aşama","Palier actuel","Aktuelle Stufe")),node("strong",String(d.tier).padStart(2,"0")),node("small",t("من 25","of 25","/ 25","sur 25","von 25")));
 const info=node("div",undefined,"aq-pact-hero-info");
 info.append(node("h3",t("طريق النفوذ","Path to influence","Nüfuz yolu","Voie de l'influence","Weg des Einflusses")),node("small",t("ينتهي ","Ends ","Bitiş ","Fin le ","Endet ")+formatDate(d.ends)),node("b",d.points+" "+t("نقطة عهد","Pact points","Pakt puanı","points du pacte","Paktpunkte")));
 upper.append(rank,info);banner.append(upper,track(d.percent));
 const caption=node("div",undefined,"aq-pact-caption");
 caption.append(node("small",d.next===null?t("أكملت عهد الموسم!","Season pact complete!","Sezon paktı tamamlandı!","Pacte de saison terminé !","Saisonpakt abgeschlossen!"):d.remaining+" "+t("نقطة للمرحلة التالية","points to next tier","puan sonraki aşamaya","points avant le palier suivant","Punkte bis zur nächsten Stufe")),node("small",d.matches+" "+t("مباراة مكتملة","matches completed","tamamlanan maç","parties terminées","abgeschlossene Spiele")));
 banner.append(caption);
 const claimAll=button(t("استلام المكافآت","Claim rewards","Ödülleri al","Récupérer les récompenses","Belohnungen abholen")+(available?" ("+available+")":""),()=>claim("all"),"aq-pact-claim-all");claimAll.disabled=busy||!available;banner.append(claimAll);content.append(banner);
 if(d.tier<25){const id=ownerId;window.AquaAds?.mountExtra(content,"pact",{ownerId:id,safe:()=>active&&!busy&&ownerId===id&&!page.classList.contains("hidden")&&$("roomView")?.classList.contains("hidden"),refresh:load});}
 const rules=node("div",undefined,"aq-pact-rules");
 rules.append(icon("lightning"),node("span",t("الفوز 15 • الخسارة المكتملة 10 • التدريب والانسحاب 0","Win 15 • Complete a loss 10 • Practice/leaving 0","Galibiyet 15 • Tamamlanan mağlubiyet 10 • Antrenman/ayrılma 0","Victoire 15 • Défaite terminée 10 • Entraînement/abandon 0","Sieg 15 • Beendete Niederlage 10 • Training/Verlassen 0")));
 content.append(rules);
 for(let chapter=1;chapter<=5;chapter++){
  const milestone=chapter*5,mark=marks[milestone],section=node("section",undefined,"aq-pact-chapter"),heading=node("div",undefined,"aq-pact-chapter-heading");
  section.dataset.pactMark=String(milestone);
  heading.append(icon(mark.icon,"aq-pact-chapter-icon"));
  const title=node("div");title.append(node("b",t(...mark.names)),node("small",t(...mark.desc)));heading.append(title,node("strong",String(milestone).padStart(2,"0")));section.append(heading);
  const row=node("div",undefined,"aq-pact-reward-row");
  for(const reward of d.rewards.slice((chapter-1)*5,milestone)){
   const done=claimed.has(reward.tier),ready=d.tier>=reward.tier&&!done,mark=marks[reward.tier];
   const tile=button(undefined,()=>claim(reward.tier),"aq-pact-tier");
   tile.dataset.state=done?"claimed":ready?"ready":"locked";
   if(mark)tile.dataset.special="true";
   tile.disabled=busy||!ready;
   const state=done?t("مستلمة","Claimed","Alındı","Reçu","Erhalten"):ready?t("استلام","Claim","Al","Prendre","Abholen"):t("مقفل","Locked","Kilitli","Verrouillé","Gesperrt");
   tile.setAttribute("aria-label",t("مرحلة ","Tier ","Aşama ","Palier ","Stufe ")+reward.tier+" · "+reward.xp+" XP · "+(mark?t(...mark.names)+" · ":"")+state);
   const xp=node("b","+"+reward.xp+" XP");xp.dir="ltr";
   tile.append(node("strong",String(reward.tier).padStart(2,"0"),"aq-pact-tier-number"),icon(mark?mark.icon:"gift","aq-pact-tier-icon"),xp,node("small",state));
   row.append(tile);
  }
  section.append(row);content.append(section);
 }
 if(d.collection.length){
  const col=node("section",undefined,"aq-pact-collection"),heading=node("h3",t("مقتنياتك الدائمة","Permanent collection","Kalıcı koleksiyon","Collection permanente","Dauersammlung")),items=node("div");
  for(const n of d.collection){if(!marks[n])continue;const item=node("span",undefined,"aq-pact-collectible");item.dataset.pactMark=String(n);item.append(icon(marks[n].icon),node("small",t(...marks[n].names)));items.append(item);}
  col.append(heading,items);content.append(col);
 }
 content.append(node("p",t("يتجدد التقدم أول كل شهر. المكافآت المستلمة تبقى في حسابك؛ استلم المتاح قبل نهاية الموسم.","Progress resets on the first of each month. Claimed rewards stay; claim available ones before the season ends.","İlerleme her ayın başında sıfırlanır. Alınan ödüller kalır; sezon bitmeden ödülleri al.","La progression repart à zéro chaque mois. Les récompenses récupérées restent ; réclamez-les avant la fin.","Der Fortschritt wird monatlich zurückgesetzt. Abgeholte Belohnungen bleiben; hole sie vor Saisonende ab."),"aq-pact-note"));
}
async function load(){
 const g=++epoch;
 if(!model){setStatus(t("جارٍ تحميل عهد أكوا…","Loading Aqua Pact…","Aqua Paktı yükleniyor…","Chargement du pacte…","Aqua-Pakt wird geladen…"));}
 try{
  const d=await request("");if(!active||g!==epoch)return;
  model=d;ownSummary=d;paintProfile(d);render();setStatus("");
 }catch(e){if(active&&g===epoch){setStatus(e.message);if(!model){content.replaceChildren(button(t("إعادة المحاولة","Retry","Tekrar dene","Réessayer","Erneut versuchen"),load,"aq-pact-claim-all"));}}}
}
async function claim(tier){
 if(!active||busy||!model)return;
 const g=epoch,id=ownerId;busy=true;render();setStatus(t("جارٍ استلام المكافأة…","Claiming reward…","Ödül alınıyor…","Récupération…","Belohnung wird abgeholt…"));
 try{
  const result=await request("/claim",{season:model.season,tier});
  if(ownerId!==id||!active||g!==epoch)return;
  model=result.state;ownSummary=result.state;paintProfile(result.state);
  setStatus(t("تم استلام ","Received ","Alındı ","Reçu ","Erhalten ")+result.reward+" XP");
  window.MafiaAudio?.cue("reward");
 }catch(e){if(active&&g===epoch){setStatus(e.message);}}
 finally{if(ownerId===id){busy=false;if(active&&g===epoch)render();}}
}
function visit(on){
 active=!!on;
 if(!active){epoch++;busy=false;return;}
 model=null;content.replaceChildren();load();
}
document.addEventListener("visibilitychange",()=>{if(active&&!document.hidden&&!busy)load();});
window.AquaPact={profile,visitor,visit};
})();
