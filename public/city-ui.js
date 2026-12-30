(function(){
"use strict";
const $=id=>document.getElementById(id),page=$("cityPage"),content=$("cityContent"),status=$("cityStatus");
if(!page||!content)return;
const lang=()=>["ar","en","tr","fr","de"].indexOf(document.documentElement.lang);
const t=(...v)=>v[Math.max(0,lang())]||v[0];
const words={
 home:["مدينة أكوا","Aqua City","Aqua Şehri","Ville Aqua","Aqua-Stadt"],
 missions:["المهام","Missions","Görevler","Missions","Missionen"],
 shop:["السوق السوداء","Black market","Kara pazar","Marché noir","Schwarzmarkt"],
 competition:["المنافسات","Competitions","Yarışmalar","Compétitions","Wettbewerbe"],
 news:["صحيفة المدينة","City Gazette","Şehir gazetesi","Gazette de la ville","Stadtzeitung"],
 watch:["مشاهدة الأصدقاء","Watch friends","Arkadaş izle","Observer les amis","Freunde beobachten"],
 ratings:["تقييم اللاعبين","Player commendations","Oyuncu takdiri","Évaluation des joueurs","Spielerlob"],
 clan:["حروب العائلات","Family wars","Aile savaşları","Guerres de familles","Familienkriege"],
 tournament:["بطولة الأسبوع","Weekly tournament","Haftalık turnuva","Tournoi hebdomadaire","Wochenturnier"],
 events:["الفعاليات","Events","Etkinlikler","Événements","Events"],
 daily:["المهام اليومية","Daily missions","Günlük görevler","Missions quotidiennes","Tagesmissionen"],
 weekly:["المهام الأسبوعية","Weekly missions","Haftalık görevler","Missions hebdomadaires","Wochenmissionen"],
 title:["الألقاب","Titles","Unvanlar","Titres","Titel"],
 frame:["الإطارات","Frames","Çerçeveler","Cadres","Rahmen"],
 entry:["الدخوليات","Entrances","Giriş efektleri","Entrées","Auftritte"],
 claim:["استلام","Claim","Al","Récupérer","Abholen"],
 claimed:["مستلمة","Claimed","Alındı","Reçu","Erhalten"],
 locked:["غير مكتملة","Incomplete","Tamamlanmadı","Incomplète","Unvollständig"],
 respect:["احترام","Respect","Saygı","Respect","Respekt"],
 teamwork:["تعاون","Teamwork","İş birliği","Coopération","Teamarbeit"],
 buy:["شراء","Buy","Satın al","Acheter","Kaufen"],
 equip:["تفعيل","Equip","Kullan","Équiper","Ausrüsten"],
 unequip:["إلغاء التفعيل","Unequip","Kaldır","Retirer","Ablegen"],
 gift:["إهداء","Gift","Hediye","Offrir","Schenken"],
 refresh:["تحديث","Refresh","Yenile","Actualiser","Aktualisieren"],
 none:["لا توجد بيانات بعد","No data yet","Henüz veri yok","Pas encore de données","Noch keine Daten"],
 retry:["إعادة المحاولة","Retry","Tekrar dene","Réessayer","Erneut versuchen"],
 loading:["جارٍ التحميل…","Loading…","Yükleniyor…","Chargement…","Wird geladen…"],
 done:["تم بنجاح","Done","Tamamlandı","Terminé","Erledigt"],
 coins:["أكوا","Aqua","Aqua","Aqua","Aqua"]
};
const w=k=>t(...words[k]);
const localItems={
 "city-newcomer-title":["وافد المدينة","City Newcomer","Şehrin Yeni Sakini","Nouveau citadin","Stadtneuling"],
 "aqua-eye-title":["عين أكوا","Aqua Eye","Aqua'nın Gözü","Œil d’Aqua","Aqua-Auge"],
 "alley-guard-title":["حارس الأزقة","Alley Guardian","Sokak Muhafızı","Gardien des ruelles","Gassenwächter"],
 "noir-title":["سيد الظلال","Lord of Shadows","Gölgelerin Efendisi","Seigneur des Ombres","Herr der Schatten"],
 "raven-title":["عين الليل","Eye of the Night","Gecenin Gözü","Œil de la nuit","Auge der Nacht"],
 "identity-title":["الهوية السرية","Secret Identity","Gizli Kimlik","Identité secrète","Geheime Identität"],
 "city-ghost-title":["شبح المدينة","City Ghost","Şehir Hayaleti","Fantôme de la ville","Stadtgeist"],
 "council-title":["ختم المجلس","Council Seal","Konsey Mührü","Sceau du conseil","Ratssiegel"],
 "aqua-prestige-title":["هيبة أكوا","Aqua Prestige","Aqua İhtişamı","Prestige d’Aqua","Aqua-Prestige"],
 "shadow-boss-title":["زعيم الظلال","Shadow Boss","Gölgelerin Lideri","Chef des ombres","Schattenboss"],
 "city-crown-title":["تاج المدينة","City Crown","Şehrin Tacı","Couronne de la ville","Stadtkrone"],
 "shadow-legend-title":["أسطورة الظلال","Legend of Shadows","Gölgelerin Efsanesi","Légende des ombres","Schattenlegende"],
 "bronze-frame":["طوق البرونز","Bronze Halo","Bronz Hale","Halo bronze","Bronzehalo"],
 "silver-frame":["طوق الفضة","Silver Halo","Gümüş Hale","Halo argent","Silberhalo"],
 "emerald-frame":["نبض الزمرد","Emerald Pulse","Zümrüt Nabzı","Pouls émeraude","Smaragdpuls"],
 "amethyst-frame":["سر الجمشت","Amethyst Secret","Ametist Sırrı","Secret d’améthyste","Amethystgeheimnis"],
 "aqua-frame":["طوق الحارس","Guardian Halo","Muhafız Halkası","Halo du gardien","Wächterring"],
 "steel-frame":["درع أكوا","Aqua Shield","Aqua Kalkanı","Bouclier Aqua","Aqua-Schild"],
 "ruby-frame":["ختم القرمز","Crimson Seal","Kızıl Mühür","Sceau pourpre","Purpursiegel"],
 "storm-frame":["برق العاصفة","Storm Lightning","Fırtına Şimşeği","Éclair de tempête","Sturmblitz"],
 "imperial-frame":["هيبة العرّاب","Godfather's Prestige","Baba'nın İhtişamı","Prestige du parrain","Patenprestige"],
 "obsidian-frame":["أفعى السبج","Obsidian Serpent","Obsidyen Yılanı","Serpent d’obsidienne","Obsidianschlange"],
 "phoenix-frame":["لهيب العنقاء","Phoenix Flame","Anka Alevi","Flamme du phénix","Phönixflamme"],
 "royal-frame":["تاج الإمبراطورية","Imperial Crown","İmparatorluk Tacı","Couronne impériale","Kaiserkrone"],
 "alley-entry":["دخول زقاق الليل","Midnight Alley Entrance","Gece Sokağı Girişi","Entrée ruelle de nuit","Mitternachtsgasse"],
 "motorcade-entry":["دخول الموكب الفضي","Silver Motorcade Entrance","Gümüş Konvoy Girişi","Entrée cortège argent","Silberkorso-Auftritt"],
 "speakeasy-entry":["دخول النادي السري","Secret Club Entrance","Gizli Kulüp Girişi","Entrée club secret","Geheimclub-Auftritt"],
 "phantom-entry":["دخول شبح الظلال","Shadow Phantom Entrance","Gölge Hayaleti Girişi","Entrée fantôme des ombres","Schattengeist-Auftritt"],
 "aqua-entry":["دخول صدى الليل","Night Echo Entrance","Gece Yankısı Girişi","Entrée écho nocturne","Nachtecho-Auftritt"],
 "elevator-entry":["دخول المصعد الملكي","Royal Elevator Entrance","Kraliyet Asansörü Girişi","Entrée ascenseur royal","Königsaufzug-Auftritt"],
 "crimson-entry":["دخول الموكب القرمزي","Crimson Procession","Kızıl Alay Girişi","Cortège pourpre","Purpur-Auftritt"],
 "storm-entry":["دخول عاصفة أكوا","Aqua Storm Entrance","Aqua Fırtınası Girişi","Entrée tempête Aqua","Aqua-Sturm-Auftritt"],
 "council-entry":["دخول مجلس الظلال","Shadow Council Entrance","Gölge Konseyi Girişi","Entrée du conseil des ombres","Schattenrat-Auftritt"],
 "vault-entry":["دخول الخزنة الذهبية","Golden Vault Entrance","Altın Kasa Girişi","Entrée coffre doré","Goldtresor-Auftritt"],
 "phoenix-entry":["دخول العنقاء","Phoenix Entrance","Anka Girişi","Entrée du phénix","Phönix-Auftritt"],
 "throne-entry":["دخول عرش المافيا","Mafia Throne Entrance","Mafya Tahtı Girişi","Entrée trône de la mafia","Mafiathron-Auftritt"]
};
const shopNames={
 title:["خزنة أكوا","Aqua Vault","Aqua Kasası","Coffre Aqua","Aqua-Tresor"],
 frame:["التحف السرية","Secret Collection","Gizli Koleksiyon","Collection secrète","Geheime Kollektion"],
 entry:["نادي الظلال","Shadow Club","Gölge Kulübü","Club des ombres","Schattenclub"]
};
const frameSpecs=Object.freeze({"bronze-frame":{"color":"#c08b61","seconds":5.8},"silver-frame":{"color":"#dce8f4","seconds":5.5},"emerald-frame":{"color":"#54e0aa","seconds":5.2},"amethyst-frame":{"color":"#b69bff","seconds":5},"aqua-frame":{"color":"#6de9ef","seconds":4.8},"steel-frame":{"color":"#80d7f4","seconds":4.7},"ruby-frame":{"color":"#ff7c91","seconds":4.6},"storm-frame":{"color":"#74b9ff","seconds":4.5},"imperial-frame":{"color":"#f6d486","seconds":4.3},"obsidian-frame":{"color":"#f6c371","seconds":4.1},"phoenix-frame":{"color":"#ff9564","seconds":3.9},"royal-frame":{"color":"#e4b9ff","seconds":3.7}}); 
const entrySpecs=Object.freeze({"alley-entry":{"color":"#c7a275","fx":"mist"},"motorcade-entry":{"color":"#a6ccdf","fx":"sweep"},"speakeasy-entry":{"color":"#6bcaa6","fx":"mist"},"phantom-entry":{"color":"#b79cf8","fx":"mist"},"aqua-entry":{"color":"#63eafa","fx":"rain"},"elevator-entry":{"color":"#c3dcf0","fx":"sweep"},"crimson-entry":{"color":"#fc7891","fx":"ember"},"storm-entry":{"color":"#72caff","fx":"storm"},"council-entry":{"color":"#f6c978","fx":"royal"},"vault-entry":{"color":"#f4cb83","fx":"royal"},"phoenix-entry":{"color":"#ff9564","fx":"ember"},"throne-entry":{"color":"#cfadff","fx":"royal"}}); 
const isFrame=id=>Object.hasOwn(frameSpecs,id);
const isEntry=id=>Object.hasOwn(entrySpecs,id);
function entryLook(host,id){
 if(!isEntry(id))return false;
 const meta=entrySpecs[id];host.dataset.cityEntry=id;host.dataset.entryFx=meta.fx;
 host.style.setProperty("--city-entry-art",'url("'+asset(id)+'")');host.style.setProperty("--city-entry",meta.color);return true;
}
function frameGlow(id,cls="aq-city-frame-glow"){
 if(!isFrame(id))return null;
 const light=el("span",undefined,"aq-frame-sheen "+cls);light.setAttribute("aria-hidden","true");
 light.style.setProperty("--frame-mask",'url("'+asset(id)+'")');
 light.style.setProperty("--frame-ink",frameSpecs[id].color);light.style.setProperty("--frame-cycle",frameSpecs[id].seconds+"s");
 return light;
}
function markFrame(host,id){
 if(!host)return "";
 const valid=isFrame(id)?id:"";host.dataset.cityFrame=valid;
 if(valid)host.style.setProperty("--city-frame",frameSpecs[valid].color);
 else host.style.removeProperty("--city-frame");return valid;
}
const asset=id=>Object.hasOwn(localItems,id)?"/shop/"+id+".webp":"";
const localMissions={
 "day-play":["أكمل مباراتين","Complete two matches","İki maç tamamla","Terminer deux parties","Zwei Spiele beenden"],
 "day-win":["انتصر في مباراة","Win one match","Bir maç kazan","Gagner une partie","Ein Spiel gewinnen"],
 "week-play":["أكمل 10 مباريات","Complete 10 matches","10 maç tamamla","Terminer 10 parties","10 Spiele beenden"],
 "week-win":["انتصر 4 مرات","Win 4 matches","4 maç kazan","Gagner 4 parties","4 Spiele gewinnen"],
 "week-mvp":["كن أفضل لاعب مرتين","Earn MVP twice","İki kez MVP ol","Être MVP deux fois","Zweimal MVP werden"]
};
const labelItem=i=>localItems[i?.id]?t(...localItems[i.id]):i?.name||"";
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const icon=(name,cls)=>{const e=el("span",undefined,cls);e.dataset.aqIcon=name;e.setAttribute("aria-hidden","true");return e;};
const btn=(label,fn,cls="aq-city-btn")=>{const b=el("button",label,cls);b.type="button";b.onclick=fn;return b;};
const note=txt=>el("p",txt,"aq-city-note");
const card=(title,sub)=>{const e=el("section",undefined,"aq-city-panel");e.append(el("h3",title));if(sub)e.append(note(sub));return e;};
const progress=(n,max)=>{const e=el("progress");e.max=max;e.value=Math.min(n,max);return e;};
const number=(n,suffix)=>{const e=el("b",String(n)+(suffix?" "+suffix:""));e.dir="ltr";return e;};
const fmtDate=d=>new Date(d.length===10?d+"T00:00:00+04:00":d).toLocaleDateString(lang()===0?"ar":document.documentElement.lang,{timeZone:"Asia/Dubai",month:"short",day:"numeric",year:"numeric"});
let active=false,view="home",generation=0,writing=false,model=null,owner=null,competitionTab="clan",watchId=null,watchName="",watchTimer=null,writeSerial=0,shopTab="title",missionAds=null;
function setStatus(text=""){status.textContent=text;}
function wallet(coins){if(Number.isFinite(Number(coins))&&coins!==null){$("cityCoins").textContent=String(coins);$("cityProfileCoins").textContent=coins+" "+w("coins");}}
function paintCityPact(){
 const label=$("cityPactTier"),meter=$("cityPactProgress");if(!label||!meter)return;
 const tier=owner?.pact?.tier;const stage=Number.isInteger(tier)?Math.max(0,Math.min(25,tier)):null;
 label.replaceChildren(document.createTextNode(t("المرحلة ","Tier ","Aşama ","Palier ","Stufe ")));
 const n=el("bdi",(stage===null?"—":stage)+" / 25");n.dir="ltr";label.append(n);meter.value=stage??0;
}
function art(id,cls="aq-shop-art"){
 const img=el("img",undefined,cls);img.src=asset(id);img.alt="";img.decoding="async";img.onerror=()=>img.hidden=true;return img;
}
function frame(host,id){
 if(!host)return;
 const valid=markFrame(host,id);
 const old=host.querySelector(":scope > .aq-city-frame-art"),glow=host.querySelector(":scope > .aq-city-frame-glow");
 if(!valid){old?.remove();glow?.remove();return;}
 if(old?.dataset.sku===valid&&glow?.dataset.sku===valid)return;
 old?.remove();glow?.remove();
 const image=art(valid,"aq-city-frame-art"),light=frameGlow(valid);
 image.dataset.sku=valid;image.setAttribute("aria-hidden","true");light.dataset.sku=valid;
 image.addEventListener("error",()=>light.remove(),{once:true});host.append(image,light);
}
// One transparent atlas contains the twelve original title emblems. The title itself
// is real, localized text and never part of the image or positioned over the emblem.
const titleEmblemIds=Object.freeze(["city-newcomer-title","aqua-eye-title","alley-guard-title","noir-title","raven-title","identity-title","city-ghost-title","council-title","aqua-prestige-title","shadow-boss-title","city-crown-title","shadow-legend-title"]);
function titleEmblem(item){
 const emblem=el("span",undefined,"aq-market-title-emblem");
 emblem.setAttribute("aria-hidden","true");
 const index=titleEmblemIds.indexOf(item?.id);
 const color=/^#[0-9a-f]{6}$/i.test(item?.color||"")?item.color:"#e8c88e";
 emblem.style.setProperty("--title-metal",color);
 emblem.style.setProperty("--title-cycle",index>=8?"4.8s":index>=4?"6s":"7s");
 const fallback=icon(item?.icon||"medal","aq-market-title-fallback");
 if(index<0){emblem.append(fallback);return emblem;}
 const crop=el("span",undefined,"aq-market-title-crop"),img=el("img",undefined,"aq-market-title-sprite");
 img.alt="";img.decoding="async";
 img.style.setProperty("--title-x",String(index%4));img.style.setProperty("--title-y",String(Math.floor(index/4)));
 fallback.hidden=true;img.onerror=()=>{crop.remove();fallback.hidden=false;};
 img.src="/shop/title-emblems-v1.webp";
 crop.append(img);emblem.append(crop,fallback);return emblem;
}
function titlePlate(item){
 const plate=el("span",undefined,"aq-market-title-plate");
 const index=titleEmblemIds.indexOf(item?.id);
 const color=/^#[0-9a-f]{6}$/i.test(item?.color||"")?item.color:"#e8c88e";
 plate.style.setProperty("--plate-color",color);plate.style.setProperty("--title-cycle",index>=8?"4.8s":index>=4?"6s":"7s");
 plate.append(titleEmblem(item),el("span",labelItem(item),"aq-market-title-text"));
 return plate;
}
function titleBadge(host,item){
 host.replaceChildren();host.classList.toggle("aq-title-plate-badge",Boolean(item));if(!item)return;
 host.append(titlePlate(item));
}
function profile(p){
 window.AquaCitySocial?.updateProfile(p);
 if(!p?.registered||!p.id){owner=null;active=false;generation++;writing=false;writeSerial++;closeShopDialog();stopWatch();$("cityCoins").textContent="—";$("cityProfileCoins").textContent="—";$("cityProfileTitle").hidden=true;$("cityProfileReputation").hidden=true;frame(document.querySelector(".elite-avatar"),"");frame(document.querySelector(".aq-home-portrait"),"");return;}
 if(owner?.id!==p.id){generation++;writing=false;writeSerial++;model=null;closeShopDialog();stopWatch();}
 owner=p;paintCityPact();if(!p.city)return;
 wallet(p.city.coins);
 const title=$("cityProfileTitle"),rep=$("cityProfileReputation");
 title.hidden=!p.city.equipped?.title;titleBadge(title,p.city.equipped?.title);
 frame(document.querySelector(".elite-avatar"),p.city.equipped?.frame?.id);
 frame(document.querySelector(".aq-home-portrait"),p.city.equipped?.frame?.id);
 if(p.city.reputation){rep.hidden=false;rep.replaceChildren(reputation(p.city.reputation));}
}
function reputation(r){const row=el("div",undefined,"aq-city-rep-row");for(const [k,ic] of [["respect","shield"],["teamwork","families"]]){const b=el("span");b.append(icon(ic),el("small",w(k)),number(r?.[k]||0));row.append(b);}return row;}
function visitor(body,avatar,city){const title=city.equipped?.title;if(title){const badge=el("span",undefined,"aq-city-title-badge");titleBadge(badge,title);body.append(badge);}frame(avatar,city.equipped?.frame?.id);body.append(reputation(city.reputation));}
async function request(path,body){
 const options=body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
 const r=await fetch("/api/city"+path,options),data=await r.json().catch(()=>null);if(!r.ok)throw Error(data?.error||"تعذر الاتصال");return data;
}
const paths={home:"",missions:"",shop:"/shop",competition:"/competition",news:"/news",watch:"/watch",ratings:"/ratings"};
function stopWatch(){clearInterval(watchTimer);watchTimer=null;watchId=null;watchName="";}
function show(next){
 missionAds=null;
 if(window.AquaCitySocial?.pages.includes(next)){
  view=next;page.dataset.cityView=next;model=null;generation++;writing=false;writeSerial++;closeShopDialog();stopWatch();
  $("cityHeading").textContent=window.AquaCitySocial.title(next);content.replaceChildren();setStatus("");$("appDashboard").scrollTop=0;
  window.AquaCitySocial.open(next,content,status,owner);return;
 }
 window.AquaCitySocial?.stop();
 if(!Object.hasOwn(paths,next))next="home";view=next;page.dataset.cityView=next;model=null;generation++;writing=false;writeSerial++;shopTab="title";closeShopDialog();stopWatch();
 $("cityHeading").textContent=w(next);content.replaceChildren();setStatus(w("loading"));$("appDashboard").scrollTop=0;load();
}
async function load(){
 const g=++generation;try{const d=await request(paths[view]);if(!active||g!==generation)return;model=d;if(d.coins!==undefined)wallet(d.coins);render();setStatus("");if(view==="missions")void detectMissionAds(g);}
 catch(e){if(active&&g===generation){setStatus(e.message);if(!model)content.replaceChildren(btn(w("retry"),load));}}
}
async function mutate(path,body){
 if(!active||writing)return;const g=generation,id=owner?.id,token=++writeSerial,initialView=view;writing=true;render();setStatus(w("loading"));
 try{
  const d=await request(path,body);if(owner?.id!==id||!active||g!==generation||token!==writeSerial)return;
  if(d.coins!==undefined)wallet(d.coins);window.MafiaAudio?.cue("reward");await load();
  if(token===writeSerial&&active&&view===initialView&&owner?.id===id)setStatus(w("done"));
 }catch(e){if(active&&g===generation&&token===writeSerial)setStatus(e.message);}
 finally{if(token===writeSerial){writing=false;if(active&&model)render();}}
}
function refreshButton(){const b=btn(w("refresh"),load,"aq-city-tiny");b.disabled=writing;return b;}
function heading(){const e=el("div",undefined,"aq-city-section-heading");e.append(refreshButton());return e;}
function renderHome(){
 const pact=btn(undefined,null,"aq-city-pact-feature");pact.dataset.hubPage="pactPage";
 const copy=el("span",undefined,"aq-city-pact-copy"),title=el("b",t("عهد أكوا","Aqua Pact","Aqua Paktı","Pacte Aqua","Aqua-Pakt"));
 const tier=el("small");tier.id="cityPactTier";
 const meter=el("progress");meter.id="cityPactProgress";meter.max=25;meter.setAttribute("aria-label",t("تقدم العهد","Pact progress","Pakt ilerlemesi","Progression du pacte","Paktfortschritt"));
 copy.append(title,tier,meter);
 const arrow=el("span","‹","aq-city-pact-arrow");arrow.setAttribute("aria-hidden","true");
 const emblem=el("img",undefined,"aq-city-pact-icon");emblem.src="/city-art/pact-shield.webp";emblem.alt="";emblem.decoding="async";
 pact.append(emblem,copy,arrow);content.append(pact);paintCityPact();
 const grid=el("div",undefined,"aq-city-menu");
 const ready=(model.missions||[]).filter(x=>x.ready).length;
 for(const [k,ic,sub] of [
  ["missions","target",ready?t(ready+" جاهزة للاستلام",ready+" ready to claim",ready+" ödül hazır",ready+" à récupérer",ready+" abholbereit"):t("يومية وأسبوعية","Daily & weekly","Günlük ve haftalık","Quotidiennes et hebdo","Täglich & wöchentlich")],
  ["shop","gift",t("مقتنيات وهدايا","Items & gifts","Eşyalar ve hediyeler","Objets et cadeaux","Objekte & Geschenke")],
  ["competition","family-rank",t("العائلات والبطولة","Families & tournament","Aileler ve turnuva","Familles et tournoi","Familien & Turnier")],
  ["news","rules",t("أخبار وفعاليات","News & events","Haberler ve etkinlikler","Actualités et événements","News & Events")],
  ["watch","play",t("الغرف العامة فقط","Public rooms only","Yalnızca açık odalar","Salons publics uniquement","Nur öffentliche Räume")],
  ["ratings","medal",t("احترام وتعاون","Respect & teamwork","Saygı ve iş birliği","Respect et coopération","Respekt & Teamarbeit")]
 ]){const b=btn(undefined,()=>show(k),"aq-city-menu-card");b.dataset.department=k;b.append(icon(ic),el("b",w(k)),el("small",sub));grid.append(b);}
 if(window.AquaCitySocial)for(const [k,ic] of [["lounges","chat"],["elite","medal"],["studio","custom"],["radio","megaphone"]]){
  const b=btn(undefined,()=>show(k),"aq-city-menu-card aq-social-menu-card");b.dataset.department=k;
  b.append(icon(ic),el("b",window.AquaCitySocial.title(k)));grid.append(b);
 }
 content.append(grid);
 if(model.event.active)content.append(eventCard(model.event));
}
async function detectMissionAds(g){
 const id=owner?.id;
 try{
  const cap=await window.AquaAds?.progressionCapability?.();
  if(!active||view!=="missions"||g!==generation||id!==owner?.id)return;
  missionAds=cap||null;if(!writing&&model)render();
 }catch{}
}
async function watchMission(m){
 if(!active||view!=="missions"||writing||!m.ready||m.pending||!missionAds||!window.AquaAds?.claimMission)return;
 const id=owner?.id,token=++writeSerial;
 const current=()=>active&&view==="missions"&&owner?.id===id&&token===writeSerial;
 const safe=()=>current()&&!document.hidden&&!page.classList.contains("hidden")&&$("roomView")?.classList.contains("hidden")&&!document.querySelector("dialog[open]");
 if(!safe())return;
 writing=true;render();
 try{
  const r=await window.AquaAds.claimMission({key:m.id,period:m.stamp,coins:m.coins,adRequired:!!m.adRequired,safe,onStatus:setStatus});
  if(!current()||r.cancelled)return;
  if(r.test){setStatus(r.earned?t("تم الإعلان التجريبي، لم يتغير الرصيد.","Test ad completed. Balance unchanged.","Test reklamı tamamlandı. Bakiye değişmedi.","Annonce test terminée. Solde inchangé.","Testanzeige beendet. Guthaben unverändert."):t("تم إغلاق الإعلان التجريبي.","Test ad closed.","Test reklamı kapandı.","Annonce test fermée.","Testanzeige geschlossen."));}
  else if(r.confirmed){window.MafiaAudio?.cue("reward");await load();if(current())setStatus(t("تم استلام +"+m.coins+" أكوا.","Received +"+m.coins+" Aqua.","+"+m.coins+" Aqua alındı.","+"+m.coins+" Aqua reçus.","+"+m.coins+" Aqua erhalten."));}
  else if(r.earned){await load();if(current())setStatus(t("بانتظار تأكيد المكافأة. ستضاف أكوا تلقائياً.","Waiting for confirmation. Aqua will be added automatically.","Onay bekleniyor. Aqua otomatik eklenir.","En attente de confirmation.","Bestätigung steht aus."));}
  else setStatus(t("لم يتم استكمال الإعلان. حاول لاحقاً.","Ad not completed. Try later.","Reklam tamamlanmadı.","Annonce non terminée.","Anzeige nicht beendet."));
 }catch(e){if(current())setStatus(e.message);}
 finally{if(current()){writing=false;if(model)render();}}
}
function renderMissions(){
 content.append(heading(w("missions")));
 for(const [period,title] of [["day",w("daily")],["week",w("weekly")]]){
  const box=card(title);
  for(const m of model.missions.filter(x=>x.period===period)){
   const row=el("div",undefined,"aq-city-mission"),copy=el("div");const detail=el("small",Math.min(m.progress,m.goal)+" / "+m.goal+" · +"+m.coins+" "+w("coins"));detail.dir="ltr";copy.append(el("b",localMissions[m.id]?t(...localMissions[m.id]):m.name),detail,progress(m.progress,m.goal));
   const gated=!!m.adRequired,debug=!!missionAds?.debug,pending=gated&&m.pending&&!m.claimed;
   const adLabel=t("إعلان واستلام","Watch & claim","İzle ve al","Voir et recevoir","Ansehen & abholen");
   const testLabel=t("تجربة إعلان","Test ad","Test reklamı","Annonce test","Testanzeige");
   if(gated&&!m.claimed&&m.ready){
    copy.append(el("small",debug?t("تجريبي · بدون رصيد","Test · no coins","Test · ödülsüz","Test · sans pièces","Test · keine Münzen"):t("إعلان واحد للاستلام","1 ad to claim","Almak için 1 reklam","1 annonce pour recevoir","1 Anzeige zum Abholen")));
   }
   const label=m.claimed?w("claimed"):pending?t("بانتظار التأكيد","Confirming","Onay bekleniyor","Confirmation","Bestätigung"):!m.ready?w("locked"):gated?(debug?testLabel:missionAds?adLabel:t("من أندرويد","Android app","Android uygulaması","Appli Android","Android-App")):w("claim");
   const b=btn(label,()=>gated?watchMission(m):mutate("/mission",{id:m.id,stamp:m.stamp}));b.dataset.missionClaim=m.id;
   b.disabled=writing||!m.ready||pending||(gated&&!missionAds);
   if(gated&&m.ready&&!pending)b.setAttribute("aria-label",debug?testLabel:adLabel+" +"+m.coins+" "+w("coins"));
   if(!gated&&debug&&m.ready&&!m.claimed){const test=btn(testLabel+" · "+t("بدون أكوا","no coins","ödülsüz","sans pièces","keine Münzen"),()=>watchMission(m),"aq-city-tiny");test.dataset.missionTest=m.id;test.disabled=writing;copy.append(test);}
   row.append(icon("target","aq-city-icon"),copy,b);box.append(row);
  }content.append(box);
 }
 content.append(note(t("المباريات المكتملة فقط. التدريب والانسحاب لا يمنحان نقاطاً أو عملة.","Only completed real matches. Practice and leaving earn nothing.","Yalnızca tamamlanan gerçek maçlar.","Parties réelles terminées uniquement.","Nur abgeschlossene echte Spiele.")));
}
// One section at a time, with a live preview and a themed purchase confirmation.
let shopDialog=null;
function closeShopDialog(){if(shopDialog?.open)shopDialog.close();shopDialog?.remove();shopDialog=null;}
function openShopDialog(item,mode){
 closeShopDialog();const dialog=el("dialog",undefined,"aq-shop-dialog");shopDialog=dialog;
 dialog.setAttribute("aria-label",labelItem(item));const head=el("header"),heading=el("h3",labelItem(item)),close=btn("×",closeShopDialog,"aq-shop-close");close.setAttribute("aria-label",t("إغلاق","Close","Kapat","Fermer","Schließen"));head.append(heading,close);dialog.append(head);
 const stage=el("div",undefined,"aq-shop-dialog-stage");stage.append(itemArt(item,true));dialog.append(stage);
 if(mode==="gift"){
  const label=el("p",t("اختر صديقاً لإهدائه","Choose a friend","Arkadaş seç","Choisir un ami","Freund auswählen"));dialog.append(label);
  if(!model.peers.length)dialog.append(note(t("أضف صديقاً أولاً.","Add a friend first.","Önce arkadaş ekle.","Ajoutez un ami.","Füge zuerst einen Freund hinzu.")));
  else{
   let selected=null;const list=el("div",undefined,"aq-shop-peer-list");
   const confirm=btn(t("إرسال الهدية","Send gift","Hediye gönder","Envoyer le cadeau","Geschenk senden")+" · "+item.price+" "+w("coins"),()=>{if(!selected)return;closeShopDialog();mutate("/buy",{sku:item.id,giftTo:selected});},"aq-shop-buy");
   confirm.disabled=true;
   for(const peer of model.peers){const b=btn(peer.name+" · "+peer.publicId,()=>{selected=peer.publicId;for(const node of list.children)node.dataset.active=String(node===b);confirm.disabled=writing||(model.giftCoins??model.coins)<item.price;},"aq-city-friend-choice");list.append(b);}
   dialog.append(list,confirm);
  }
 }else if(mode==="buy"){
  dialog.append(note(t("هل تريد شراء هذه المقتنيات؟","Buy this collectible?","Bu eşyayı satın al?","Acheter cet objet ?","Dieses Objekt kaufen?")));
  const confirm=btn(w("buy")+" · "+item.price+" "+w("coins"),()=>{closeShopDialog();mutate("/buy",{sku:item.id});},"aq-shop-buy");confirm.disabled=writing||model.coins<item.price;dialog.append(confirm);
 }else if(mode==="preview"&&item.type==="entry"){
  dialog.append(btn(t("تشغيل المعاينة","Play preview","Önizlemeyi oynat","Jouer l'aperçu","Vorschau abspielen"),()=>window.rankFX?.preview({...owner,frame_style:owner?.frame_style||"classic",cityEquipped:{entry:item,frame:owner?.city?.equipped?.frame},previewHost:dialog}),"aq-shop-buy"));
 }else if(mode==="preview"&&item.type==="title"){
  const badge=el("div",undefined,"aq-city-title-badge");titleBadge(badge,item);dialog.append(badge);
 }
 dialog.addEventListener("close",()=>{if(shopDialog===dialog){shopDialog=null;dialog.remove();}});document.body.append(dialog);dialog.showModal();
}
function itemArt(item,preview=false){
 const visual=el("div",undefined,"aq-shop-visual");visual.dataset.type=item.type;
 if(item.type==="frame"){
  const portrait=el("div",undefined,"aq-shop-avatar");portrait.textContent=owner?.name?.slice(0,1)||"M";
  if(owner?.avatar||owner?.id==="AQ-0B4A5585"){const img=el("img",undefined,"aq-shop-avatar-photo");img.alt="";img.src=owner.avatar||"/svqpro-royal-cover-v2.png";img.onerror=()=>img.remove();portrait.append(img);}
  const image=art(item.id,"aq-shop-frame-visual"),light=frameGlow(item.id,"aq-shop-frame-glow");
  visual.append(portrait,image);if(light){image.addEventListener("error",()=>light.remove(),{once:true});visual.append(light);}
 }else if(item.type==="title"){visual.append(titleEmblem(item));}
 else visual.append(art(item.id));
 return visual;
}
function product(item,featured){
 const cat=item.type,owned=model.owned.includes(item.id),equipped=model.equipped?.[cat]?.id===item.id;
 const e=el("article",undefined,"aq-shop-product");e.dataset.category=cat;e.dataset.featured=String(featured);e.style.setProperty("--shop-item",item.color);e.dataset.sku=item.id;
 const copy=el("div",undefined,"aq-shop-copy"),title=el("h3",labelItem(item)),price=el("span",undefined,"aq-shop-price");
 if(owned){price.textContent=equipped?t("مفعّل","Equipped","Etkin","Équipé","Ausgerüstet"):t("مملوك","Owned","Sahip","Possédé","Besitzt");price.dataset.owned="true";}else{const n=el("bdi",String(item.price));price.append(el("i",undefined,"aq-shop-coin"),n,el("small",w("coins")));}
 copy.append(title,price);
 if(!owned&&equipped&&model.trial?.sku===item.id)copy.append(el("small",t("تجربة مؤقتة","Temporary trial","Geçici deneme","Essai temporaire","Testzeit"),"aq-ad-status"));
 const actions=el("div",undefined,"aq-shop-actions");
 const main=btn(owned?(equipped?w("unequip"):w("equip")):w("buy"),()=>owned?mutate("/equip",{category:cat,sku:equipped?null:item.id}):openShopDialog(item,"buy"),"aq-shop-buy");
 main.disabled=writing||(!owned&&model.coins<item.price);actions.append(main);
 const preview=btn(undefined,()=>openShopDialog(item,"preview"),"aq-shop-tool");preview.append(icon("play"));preview.setAttribute("aria-label",t("معاينة","Preview","Önizleme","Aperçu","Vorschau"));preview.title=preview.getAttribute("aria-label");actions.append(preview);
 const gift=btn(undefined,()=>openShopDialog(item,"gift"),"aq-shop-tool");gift.append(icon("gift"));gift.disabled=writing||(model.giftCoins??model.coins)<item.price;gift.setAttribute("aria-label",w("gift"));gift.title=(model.giftCoins??model.coins)<item.price&&model.coins>=item.price?t("أكوا الإعلانات لمقتنياتك فقط","Ad rewards are for your own items","Reklam ödülleri kişisel","Récompenses publicitaires personnelles","Werbeprämien sind persönlich"):w("gift");actions.append(gift);
 copy.append(actions);e.append(itemArt(item),copy);return e;
}
function renderShop(){
 const nav=el("div",undefined,"aq-shop-tabs");nav.setAttribute("role","tablist");
 for(const [cat,ic] of [["title","medal"],["frame","shield"],["entry","city"]]){
  const b=btn(undefined,()=>{shopTab=cat;render();},"aq-shop-tab");b.setAttribute("role","tab");b.setAttribute("aria-selected",String(shopTab===cat));b.dataset.active=String(shopTab===cat);b.append(icon(ic),el("span",w(cat)));nav.append(b);
 }
 content.append(nav);
 window.AquaAds?.mount(content,owner,load);
 if(model.trial){
  const trial=el("section",undefined,"aq-ad-rewards"),item=model.items.find(x=>x.id===model.trial.sku);
  trial.append(el("strong",t("تجربة مفعّلة","Active trial","Etkin deneme","Essai actif","Aktiver Test")),
   el("small",(item?labelItem(item)+" · ":"")+new Date(model.trial.expiresAt).toLocaleString(document.documentElement.lang||"ar",{timeZone:"Asia/Dubai",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}),"aq-ad-status"),
   btn(t("إنهاء التجربة","End trial","Denemeyi bitir","Terminer l’essai","Test beenden"),()=>mutate("/trial/end",{}),"aq-ad-watch"));content.append(trial);
 }else{
  const id=owner?.id,choices=model.items.filter(x=>["title","frame"].includes(x.type)&&!model.owned.includes(x.id)).map(x=>({id:x.id,label:labelItem(x)}));
  window.AquaAds?.mountExtra(content,"trial",{ownerId:id,choices,safe:()=>active&&!writing&&view==="shop"&&owner?.id===id&&!page.classList.contains("hidden")&&$("roomView")?.classList.contains("hidden"),refresh:load});
 }
 const title=el("div",undefined,"aq-shop-section-title");title.append(el("h3",t(...shopNames[shopTab])),refreshButton());content.append(title);
 const items=model.items.filter(x=>x.type===shopTab),grid=el("div",undefined,"aq-shop-grid");grid.dataset.category=shopTab;grid.setAttribute("role","tabpanel");
 items.sort((a,b)=>a.price-b.price);
 items.forEach(item=>grid.append(product(item,false)));content.append(grid);
 content.append(note(t("الفوز 15 أكوا · الخسارة المكتملة 8 · مقتنيات تجميلية فقط.","Win 15 Aqua · completed loss 8 · cosmetic items only.","Galibiyet 15 · tamamlanan mağlubiyet 8 · yalnızca kozmetik.","Victoire 15 · défaite terminée 8 · cosmétiques uniquement.","Sieg 15 · beendete Niederlage 8 · nur Kosmetik.")));
}
function rankRow(p,detail){const e=el("div",undefined,"aq-city-rank");e.dataset.self=String(!!p.self);e.append(el("strong","#"+p.rank),el("b",p.name),el("small",detail));return e;}
function renderCompetition(){
 content.append(heading(w("competition")));
 const nav=el("div",undefined,"aq-city-tabs");
 for(const k of ["clan","tournament"]){const b=btn(w(k),()=>{competitionTab=k;render();});b.dataset.active=String(competitionTab===k);nav.append(b);}content.append(nav);
 if(competitionTab==="clan"){
  const p=card(w("clan"),t("منافسة أسبوعية حسب مباريات أعضاء العائلة منذ انضمامهم. الفوز 3 نقاط والخسارة نقطة.","Weekly competition from members' completed matches after joining. Win 3, loss 1.","Haftalık aile yarışması: galibiyet 3, mağlubiyet 1.","Compétition hebdomadaire : victoire 3, défaite 1.","Wöchentlicher Familienwettbewerb: Sieg 3, Niederlage 1."));
  p.append(note(t("ينتهي ","Ends ","Bitiş ","Fin ","Ende ")+fmtDate(model.ends)));for(const c of model.clans)p.append(rankRow(c,c.points+" "+t("نقطة","pts","puan","pts","Pkt.")));if(!model.clans.length)p.append(note(w("none")));content.append(p);
  if(model.familyPrizes){const box=card(t("حرب العائلات · الجوائز","Family war rewards","Aile savaşı ödülleri","Récompenses des familles","Familienkrieg-Preise"),t("مكافأة لكل عضو ساهم في النقاط. تغيير العائلة لا ينقل النقاط.","Every contributing member earns a prize. Switching families does not transfer points.","Katkı yapan her üye ödül alır.","Chaque membre contributeur reçoit une récompense.","Jedes beitragende Mitglied erhält eine Belohnung."));box.append(note(model.familyPrizes.join(" / ")+" "+w("coins")));for(const r of model.familyPodium||[])box.append(rankRow(r,r.points+" · +"+model.familyPrizes[r.rank-1]+" "+w("coins")));content.append(box);}

 }else{
  const p=card(w("tournament"),t("بطولة نقاط أسبوعية؛ تُحتسب المباريات المكتملة بعد التسجيل. الفوز 3 والخسارة نقطة.","Weekly points tournament; completed matches after joining count. Win 3, loss 1.","Haftalık puan turnuvası. Kayıttan sonraki maçlar sayılır.","Tournoi de points hebdomadaire après inscription.","Wöchentliches Punkteturnier nach Anmeldung."));
  p.append(note(t("ينتهي ","Ends ","Bitiş ","Fin ","Ende ")+fmtDate(model.ends)),note(t("جوائز المراكز الثلاثة تلقائياً","Automatic top-three prizes","İlk üçe otomatik ödül","Prix automatiques du podium","Automatische Top-3-Preise")+": "+model.prizes.join(" / ")+" "+w("coins")));
  const b=btn(model.joined?t("أنت مسجل","Registered","Kayıtlı","Inscrit","Angemeldet"):t("انضم للبطولة","Join tournament","Turnuvaya katıl","Rejoindre le tournoi","Turnier beitreten"),()=>mutate("/tournament",{}));b.disabled=writing||model.joined;p.append(b);for(const r of model.leaders)p.append(rankRow(r,r.points+" "+t("نقطة","pts","puan","pts","Pkt.")));if(!model.leaders.length)p.append(note(w("none")));content.append(p);
  if(model.podium.length){const box=card(t("منصة الأسبوع الماضي","Last week's podium","Geçen haftanın podyumu","Podium précédent","Podium der Vorwoche"));for(const r of model.podium)box.append(rankRow(r,"+"+model.prizes[r.rank-1]+" "+w("coins")));content.append(box);}
 }
}
function eventCard(e){const box=card(t("ليالي أكوا","Aqua Nights","Aqua Geceleri","Nuits Aqua","Aqua-Nächte"),t("كل جمعة وسبت: ضعف XP ونقاط عهد أكوا للمباريات الحقيقية المكتملة.","Every Friday & Saturday: double XP and Pact points for completed matches.","Her cuma ve cumartesi: iki kat XP ve Pakt puanı.","Vendredi et samedi : XP et points du pacte doublés.","Freitag und Samstag: doppelte XP und Paktpunkte."));
 box.classList.add("aq-city-event");box.append(el("strong",e.active?t("الفعالية نشطة الآن","Active now","Şimdi etkin","Active","Jetzt aktiv"):t("الفعالية القادمة","Next event","Sonraki etkinlik","Prochain événement","Nächstes Event"),"aq-city-event-state"),note(fmtDate(e.start)+" — "+fmtDate(e.end)+" · Dubai"));return box;}
function renderNews(){
 content.append(heading(w("news")),eventCard(model.event));
 const news=card(t("عناوين المدينة","City headlines","Şehir manşetleri","À la une","Stadtschlagzeilen"));
 if(model.clan)news.append(note(t("عائلة الأسبوع المتصدرة: ","Leading family: ","Lider aile: ","Famille en tête : ","Führende Familie: ")+model.clan.name+" · "+model.clan.points));
 if(model.tournament)news.append(note(t("متصدر البطولة: ","Tournament leader: ","Turnuva lideri: ","Leader du tournoi : ","Turnierführung: ")+model.tournament.name+" · "+model.tournament.points));
 if(!model.clan&&!model.tournament)news.append(note(t("المنافسة بانتظار أول النتائج.","Awaiting the first results.","İlk sonuçlar bekleniyor.","En attente des premiers résultats.","Die ersten Ergebnisse stehen aus.")));
 if(model.leaders.length){const box=card(t("أبرز اللاعبين بالانتصارات","Top players by wins","Galibiyet liderleri","Meilleurs joueurs par victoires","Führende Spieler nach Siegen"));model.leaders.forEach((p,i)=>box.append(rankRow({...p,rank:i+1},p.wins+" "+t("انتصار","wins","galibiyet","victoires","Siege"))));content.append(news,box);}else content.append(news);
}
async function refreshWatch(){
 if(!active||view!=="watch"||!watchId||document.hidden)return;const g=generation,id=watchId;
 try{const d=await request("/watch/"+encodeURIComponent(id));if(!active||g!==generation||watchId!==id)return;renderBoard(d);}
 catch(e){if(active&&g===generation&&watchId===id){stopWatch();setStatus(e.message);load();}}
}
function startWatch(peer){stopWatch();watchId=peer.publicId;watchName=peer.name;renderBoard({pending:true});refreshWatch();watchTimer=setInterval(refreshWatch,5000);}
function renderBoard(d){
 content.replaceChildren();const toolbar=heading(w("watch"));toolbar.lastChild.onclick=refreshWatch;content.append(toolbar);
 const b=card(watchName,t("لوحة مشاهدة متأخرة 30 ثانية · لا أدوار سرية أو صوت أو كاميرا.","30-second delayed board · no secret roles, voice or camera.","30 saniye gecikmeli · gizli rol/ses/kamera yok.","Plateau différé de 30 s · sans rôles secrets, voix ni caméra.","30 Sekunden verzögert · keine geheimen Rollen, kein Ton oder Kamera."));
 b.append(btn(t("إيقاف المشاهدة","Stop watching","İzlemeyi durdur","Arrêter","Beobachtung beenden"),()=>{stopWatch();render();}));
 if(d.pending)b.append(note(t("بانتظار أول بيانات مؤخرة…","Waiting for delayed data…","Gecikmeli veri bekleniyor…","En attente des données…","Warte auf verzögerte Daten…")));
 else{
  const stages={recap:t("نتائج الليل","Night results","Gece sonuçları","Résultats de la nuit","Nachtergebnisse"),night:t("الليل","Night","Gece","Nuit","Nacht"),discussion:t("النقاش","Discussion","Tartışma","Discussion","Diskussion"),defense:t("الدفاع","Defense","Savunma","Défense","Verteidigung"),day:t("التصويت","Voting","Oylama","Vote","Abstimmung")};
  b.append(note((stages[d.phase]||"")+" · "+t("الجولة ","Round ","Tur ","Manche ","Runde ")+d.round));
  const grid=el("div",undefined,"aq-city-watch-grid");for(const p of d.players){const seat=el("div",undefined,"aq-city-watch-seat");seat.dataset.alive=String(p.alive);seat.append(number(p.seat),el("b",p.name),el("small",p.alive?t("حي","Alive","Hayatta","Vivant","Lebt"):t("مقصى","Out","Elendi","Éliminé","Ausgeschieden")));grid.append(seat);}b.append(grid);
 }content.append(b);
}
function renderWatch(){
 content.append(heading(w("watch")));content.append(note(t("شاهد مباريات الأصدقاء المقبولين في الغرف العامة بتأخير 30 ثانية؛ لا يمكنك المشاهدة أثناء مشاركتك بمباراة.","Watch accepted friends in public rooms with a 30-second delay; unavailable while playing.","Açık odalarda 30 saniye gecikmeli arkadaş izle.","Observez les amis dans des salons publics avec 30 s de délai.","Freunde in öffentlichen Räumen mit 30 s Verzögerung beobachten.")));
 if(model.blocked){content.append(note(t("أنهِ مباراتك أولاً.","Finish your match first.","Önce maçını bitir.","Terminez votre partie.","Beende zuerst dein Spiel.")));return;}
 for(const peer of model.peers){const e=el("div",undefined,"aq-city-mission"),copy=el("div");copy.append(el("b",peer.name),el("small",peer.watchable?t("في مباراة عامة","Public match","Açık maçta","Partie publique","Öffentliches Spiel"):t("لا توجد مباراة متاحة","No available match","Maç yok","Aucune partie","Kein Spiel")));const b=btn(t("مشاهدة","Watch","İzle","Observer","Beobachten"),()=>startWatch(peer));b.disabled=!peer.watchable;e.append(icon("play","aq-city-icon"),copy,b);content.append(e);}
 if(!model.peers.length)content.append(note(w("none")));
}
function renderRatings(){
 content.append(heading(w("ratings")));
 content.append(note(t("امنح لاعباً من آخر مبارياتك تقديراً على الاحترام أو التعاون. مرة واحدة لكل لاعب خلال 24 ساعة.","Commend respect or teamwork after a match. Once per player within 24 hours.","Son maçlarda saygı veya iş birliği takdiri ver.","Saluez le respect ou la coopération après un match.","Lobe Respekt oder Teamarbeit nach einem Spiel.")),reputation(model.profile?.reputation));
 if(model.conduct){const c=model.conduct,box=card(t("سمعة اللعب","Fair play","Adil oyun","Fair-play","Faires Spiel"),t("تعتمد السمعة على المباريات المكتملة والانسحابات المسجّلة، ليس على البلاغات.","Reputation uses completed matches and recorded abandonment, not reports.","İtibar tamamlanan maçlar ve ayrılmalara dayanır.","La réputation dépend des parties terminées et des abandons.","Der Ruf basiert auf beendeten Spielen und Abbrüchen."));const meter=el("progress");meter.max=100;meter.value=c.score;meter.setAttribute("aria-label","Fair play reputation");box.append(el("strong",c.score+" / 100","aq-conduct-score"),meter,note(t("آخر 30 يوماً: ","Last 30 days: ","Son 30 gün: ","30 derniers jours : ","Letzte 30 Tage: ")+c.completed+" ✓ · "+c.abandoned+" ×"));if(c.restrictedUntil&&Date.parse(c.restrictedUntil)>Date.now())box.append(note(t("إيقاف مؤقت للدخول بسبب الانسحابات.","Temporary matchmaking restriction.","Geçici katılım kısıtlaması.","Restriction temporaire.","Vorübergehende Sperre.")));content.append(box);}
 const matches=new Map();for(const p of model.players){if(!matches.has(p.gameId))matches.set(p.gameId,[]);matches.get(p.gameId).push(p);}
 for(const players of matches.values()){const box=card(t("مباراة ","Match ","Maç ","Partie ","Spiel ")+fmtDate(players[0].finishedAt));
 for(const p of players){const row=el("div",undefined,"aq-city-rating-row"),buttons=el("div",undefined,"aq-city-actions");row.append(el("b",p.name));if(p.kind)buttons.append(el("small",w(p.kind)+" ✓"));else for(const kind of ["respect","teamwork"]){const b=btn(w(kind),()=>mutate("/rating",{gameId:p.gameId,target:p.publicId,kind}),"aq-city-tiny");b.disabled=writing;buttons.append(b);}row.append(buttons);box.append(row);}content.append(box);}
 if(!matches.size)content.append(note(w("none")));
}
function render(){if(!active||!model)return;content.replaceChildren();({home:renderHome,missions:renderMissions,shop:renderShop,competition:renderCompetition,news:renderNews,watch:renderWatch,ratings:renderRatings}[view]||renderHome)();}
function visit(on,destination){active=!!on;generation++;closeShopDialog();stopWatch();if(!active){window.AquaCitySocial?.stop();model=null;missionAds=null;writing=false;writeSerial++;return;}show(destination||"home");}
$("cityBack").onclick=()=>{if(view!=="home")show("home");else document.querySelector('.hub-nav-item[data-hub-page="hubHomePage"]')?.click();};
document.addEventListener("visibilitychange",()=>{if(active&&!document.hidden&&!window.AquaCitySocial?.active()){if(watchId)refreshWatch();else if(!writing)load();}});
window.AquaCity={visit,profile,visitor,frame,labelItem,asset,titlePlate,titleEmblem,frameGlow,markFrame,isFrame,isEntry,entryLook};
})();



