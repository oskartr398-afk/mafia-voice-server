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
 "noir-title":["سيد الظلال","Lord of Shadows","Gölgelerin Efendisi","Seigneur des Ombres","Herr der Schatten"],
 "raven-title":["عين الغراب","Raven Eye","Kuzgun Gözü","Œil du corbeau","Rabenauge"],
 "aqua-frame":["إطار الموجة","Wave Frame","Dalga Çerçevesi","Cadre vague","Wellenrahmen"],
 "ruby-frame":["إطار القرمز","Crimson Frame","Kızıl Çerçeve","Cadre pourpre","Purpurrahmen"],
 "imperial-frame":["إطار الإمبراطورية","Empire Frame","İmparatorluk Çerçevesi","Cadre impérial","Imperiumsrahmen"],
 "aqua-entry":["دخول نبض أكوا","Aqua Pulse Entrance","Aqua Nabız Girişi","Entrée pulsation Aqua","Aqua-Puls-Auftritt"],
 "crimson-entry":["دخول ظل قرمزي","Crimson Shadow Entrance","Kızıl Gölge Girişi","Entrée ombre pourpre","Purpur-Schatten-Auftritt"],
 "council-entry":["دخول مجلس الليل","Night Council Entrance","Gece Konseyi Girişi","Entrée conseil nocturne","Nachtrat-Auftritt"]
};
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
let active=false,view="home",generation=0,writing=false,model=null,owner=null,competitionTab="clan",watchId=null,watchName="",watchTimer=null,giftSku=null,giftPeer=null;
function setStatus(text=""){status.textContent=text;}
function wallet(coins){if(Number.isFinite(Number(coins))&&coins!==null){$("cityCoins").textContent=String(coins);$("cityProfileCoins").textContent=coins+" "+w("coins");}}
function paintCityPact(){
 const label=$("cityPactTier"),meter=$("cityPactProgress");if(!label||!meter)return;
 const tier=owner?.pact?.tier;const stage=Number.isInteger(tier)?Math.max(0,Math.min(25,tier)):null;
 label.replaceChildren(document.createTextNode(t("المرحلة ","Tier ","Aşama ","Palier ","Stufe ")));
 const n=el("bdi",(stage===null?"—":stage)+" / 25");n.dir="ltr";label.append(n);meter.value=stage??0;
}
function profile(p){
 if(!p?.registered||!p.id){owner=null;active=false;generation++;writing=false;stopWatch();$("cityCoins").textContent="—";$("cityProfileCoins").textContent="—";$("cityProfileTitle").hidden=true;$("cityProfileReputation").hidden=true;document.querySelector(".elite-avatar").dataset.cityFrame="";document.querySelector(".aq-home-portrait").dataset.cityFrame="";return;}
 if(owner?.id!==p.id){generation++;writing=false;model=null;stopWatch();}
 owner=p;paintCityPact();if(!p.city)return;
 wallet(p.city.coins);
 const title=$("cityProfileTitle"),rep=$("cityProfileReputation");
 title.hidden=!p.city.equipped?.title;title.textContent=labelItem(p.city.equipped?.title);
 document.querySelector(".elite-avatar").dataset.cityFrame=p.city.equipped?.frame?.id||"";
 document.querySelector(".aq-home-portrait").dataset.cityFrame=p.city.equipped?.frame?.id||"";
 if(p.city.reputation){rep.hidden=false;rep.replaceChildren(reputation(p.city.reputation));}
}
function reputation(r){const row=el("div",undefined,"aq-city-rep-row");for(const [k,ic] of [["respect","shield"],["teamwork","families"]]){const b=el("span");b.append(icon(ic),el("small",w(k)),number(r?.[k]||0));row.append(b);}return row;}
function visitor(body,avatar,city){const title=city.equipped?.title;if(title){const badge=el("span",labelItem(title),"aq-city-title-badge");body.append(badge);}avatar.dataset.cityFrame=city.equipped?.frame?.id||"";body.append(reputation(city.reputation));}
async function request(path,body){
 const options=body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
 const r=await fetch("/api/city"+path,options),data=await r.json().catch(()=>null);if(!r.ok)throw Error(data?.error||"تعذر الاتصال");return data;
}
const paths={home:"",missions:"",shop:"/shop",competition:"/competition",news:"/news",watch:"/watch",ratings:"/ratings"};
function stopWatch(){clearInterval(watchTimer);watchTimer=null;watchId=null;watchName="";}
function show(next){
 if(!Object.hasOwn(paths,next))next="home";view=next;model=null;generation++;writing=false;giftSku=giftPeer=null;stopWatch();
 $("cityHeading").textContent=w(next);content.replaceChildren();setStatus(w("loading"));$("appDashboard").scrollTop=0;load();
}
async function load(){
 const g=++generation;try{const d=await request(paths[view]);if(!active||g!==generation)return;model=d;if(d.coins!==undefined)wallet(d.coins);render();setStatus("");}
 catch(e){if(active&&g===generation){setStatus(e.message);if(!model)content.replaceChildren(btn(w("retry"),load));}}
}
async function mutate(path,body){
 if(!active||writing)return;const g=generation,id=owner?.id;writing=true;render();setStatus(w("loading"));
 try{const d=await request(path,body);if(owner?.id!==id||!active||g!==generation)return;if(d.coins!==undefined)wallet(d.coins);giftSku=giftPeer=null;window.MafiaAudio?.cue("reward");await load();setStatus(w("done"));}
 catch(e){if(active&&g===generation)setStatus(e.message);}
 finally{if(owner?.id===id){writing=false;if(active&&model)render();}}
}
function heading(){const e=el("div",undefined,"aq-city-section-heading");e.append(btn(w("refresh"),load,"aq-city-tiny"));return e;}
function renderHome(){
 const pact=btn(undefined,null,"aq-city-pact-feature");pact.dataset.hubPage="pactPage";
 const copy=el("span",undefined,"aq-city-pact-copy"),title=el("b",t("عهد أكوا","Aqua Pact","Aqua Paktı","Pacte Aqua","Aqua-Pakt"));
 const tier=el("small");tier.id="cityPactTier";
 const meter=el("progress");meter.id="cityPactProgress";meter.max=25;meter.setAttribute("aria-label",t("تقدم العهد","Pact progress","Pakt ilerlemesi","Progression du pacte","Paktfortschritt"));
 copy.append(title,tier,meter);
 const arrow=el("span","‹","aq-city-pact-arrow");arrow.setAttribute("aria-hidden","true");
 pact.append(icon("shield","aq-city-pact-icon"),copy,arrow);content.append(pact);paintCityPact();
 const grid=el("div",undefined,"aq-city-menu");
 const ready=(model.missions||[]).filter(x=>x.ready).length;
 for(const [k,ic,sub] of [
  ["missions","target",ready?t(ready+" جاهزة للاستلام",ready+" ready to claim",ready+" ödül hazır",ready+" à récupérer",ready+" abholbereit"):t("يومية وأسبوعية","Daily & weekly","Günlük ve haftalık","Quotidiennes et hebdo","Täglich & wöchentlich")],
  ["shop","gift",t("مقتنيات وهدايا","Items & gifts","Eşyalar ve hediyeler","Objets et cadeaux","Objekte & Geschenke")],
  ["competition","family-rank",t("العائلات والبطولة","Families & tournament","Aileler ve turnuva","Familles et tournoi","Familien & Turnier")],
  ["news","rules",t("أخبار وفعاليات","News & events","Haberler ve etkinlikler","Actualités et événements","News & Events")],
  ["watch","play",t("الغرف العامة فقط","Public rooms only","Yalnızca açık odalar","Salons publics uniquement","Nur öffentliche Räume")],
  ["ratings","medal",t("احترام وتعاون","Respect & teamwork","Saygı ve iş birliği","Respect et coopération","Respekt & Teamarbeit")]
 ]){const b=btn(undefined,()=>show(k),"aq-city-menu-card");b.append(icon(ic),el("b",w(k)),el("small",sub));grid.append(b);}
 content.append(grid);
 if(model.event.active)content.append(eventCard(model.event));
}
function renderMissions(){
 content.append(heading(w("missions")));
 for(const [period,title] of [["day",w("daily")],["week",w("weekly")]]){
  const box=card(title);
  for(const m of model.missions.filter(x=>x.period===period)){
   const row=el("div",undefined,"aq-city-mission"),copy=el("div");const detail=el("small",Math.min(m.progress,m.goal)+" / "+m.goal+" · +"+m.coins+" "+w("coins"));detail.dir="ltr";copy.append(el("b",localMissions[m.id]?t(...localMissions[m.id]):m.name),detail,progress(m.progress,m.goal));
   const b=btn(m.claimed?w("claimed"):m.ready?w("claim"):w("locked"),()=>mutate("/mission",{id:m.id,stamp:m.stamp}));b.disabled=writing||!m.ready;row.append(icon("target","aq-city-icon"),copy,b);box.append(row);
  }content.append(box);
 }
 content.append(note(t("المباريات المكتملة فقط. التدريب والانسحاب لا يمنحان نقاطاً أو عملة.","Only completed real matches. Practice and leaving earn nothing.","Yalnızca tamamlanan gerçek maçlar.","Parties réelles terminées uniquement.","Nur abgeschlossene echte Spiele.")));
}
function giftPicker(item,box){
 const panel=el("div",undefined,"aq-city-gift-panel");
 if(!model.peers.length){panel.append(note(t("أضف صديقاً أولاً.","Add a friend first.","Önce arkadaş ekle.","Ajoutez un ami.","Füge zuerst einen Freund hinzu.")));box.append(panel);return;}
 panel.append(el("b",t("اختر صديقاً لإهدائه","Choose a friend","Arkadaş seç","Choisir un ami","Freund auswählen")));
 for(const peer of model.peers){const b=btn(peer.name+" · "+peer.publicId,()=>{giftPeer=peer.publicId;render();},"aq-city-friend-choice");b.dataset.active=String(giftPeer===peer.publicId);panel.append(b);}
 const picked=model.peers.find(p=>p.publicId===giftPeer);
 const confirm=btn(t("إرسال الهدية","Send gift","Hediye gönder","Envoyer le cadeau","Geschenk senden")+" · "+item.price+" "+w("coins"),()=>mutate("/buy",{sku:item.id,giftTo:giftPeer}));confirm.disabled=writing||!picked||model.coins<item.price;
 panel.append(confirm,btn(t("إلغاء","Cancel","İptal","Annuler","Abbrechen"),()=>{giftSku=giftPeer=null;render();},"aq-city-tiny"));box.append(panel);
}
function renderShop(){
 content.append(heading(w("shop")));
 content.append(note(t("عملة مكتسبة باللعب فقط: الفوز 15 أكوا، الخسارة المكتملة 8. جميع العناصر تجميلية.","Earn only by playing: win 15 Aqua, completed loss 8. Cosmetic items only.","Galibiyet 15, tamamlanan mağlubiyet 8 Aqua. Yalnızca kozmetik.","Victoire 15, défaite terminée 8 Aqua. Cosmétiques uniquement.","Sieg 15, beendete Niederlage 8 Aqua. Nur Kosmetik.")));
 for(const cat of ["title","frame","entry"]){
  const panel=card(w(cat));for(const item of model.items.filter(x=>x.type===cat)){
   const owned=model.owned.includes(item.id),equipped=model.equipped?.[cat]?.id===item.id;
   const e=el("article",undefined,"aq-city-shop-item"),copy=el("div",undefined,"aq-city-item-copy"),actions=el("div",undefined,"aq-city-actions");
   e.style.setProperty("--item-accent",item.color);copy.append(el("b",labelItem(item)),el("small",owned?(equipped?t("مفعّل","Equipped","Etkin","Équipé","Ausgerüstet"):t("مملوك","Owned","Sahip","Possédé","Besitzt")):item.price+" "+w("coins")));
   const main=btn(owned?(equipped?w("unequip"):w("equip")):w("buy"),()=>owned?mutate("/equip",{category:cat,sku:equipped?null:item.id}):mutate("/buy",{sku:item.id}));main.disabled=writing||(!owned&&model.coins<item.price);actions.append(main);
   const gift=btn(w("gift"),()=>{giftSku=giftSku===item.id?null:item.id;giftPeer=null;render();},"aq-city-tiny");gift.disabled=writing||model.coins<item.price;actions.append(gift);
   if(cat==="entry"){const preview=btn(t("معاينة","Preview","Önizleme","Aperçu","Vorschau"),()=>window.rankFX?.preview({...owner,cityEquipped:{entry:item}}),"aq-city-tiny");actions.append(preview);}
   e.append(icon(item.icon,"aq-city-item-icon"),copy,actions);panel.append(e);if(giftSku===item.id)giftPicker(item,panel);
  }content.append(panel);
 }
}
function rankRow(p,detail){const e=el("div",undefined,"aq-city-rank");e.dataset.self=String(!!p.self);e.append(el("strong","#"+p.rank),el("b",p.name),el("small",detail));return e;}
function renderCompetition(){
 content.append(heading(w("competition")));
 const nav=el("div",undefined,"aq-city-tabs");
 for(const k of ["clan","tournament"]){const b=btn(w(k),()=>{competitionTab=k;render();});b.dataset.active=String(competitionTab===k);nav.append(b);}content.append(nav);
 if(competitionTab==="clan"){
  const p=card(w("clan"),t("منافسة أسبوعية حسب مباريات أعضاء العائلة منذ انضمامهم. الفوز 3 نقاط والخسارة نقطة.","Weekly competition from members' completed matches after joining. Win 3, loss 1.","Haftalık aile yarışması: galibiyet 3, mağlubiyet 1.","Compétition hebdomadaire : victoire 3, défaite 1.","Wöchentlicher Familienwettbewerb: Sieg 3, Niederlage 1."));
  p.append(note(t("ينتهي ","Ends ","Bitiş ","Fin ","Ende ")+fmtDate(model.ends)));for(const c of model.clans)p.append(rankRow(c,c.points+" "+t("نقطة","pts","puan","pts","Pkt.")));if(!model.clans.length)p.append(note(w("none")));content.append(p);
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
  const stages={night:t("الليل","Night","Gece","Nuit","Nacht"),discussion:t("النقاش","Discussion","Tartışma","Discussion","Diskussion"),defense:t("الدفاع","Defense","Savunma","Défense","Verteidigung"),day:t("التصويت","Voting","Oylama","Vote","Abstimmung")};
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
 const matches=new Map();for(const p of model.players){if(!matches.has(p.gameId))matches.set(p.gameId,[]);matches.get(p.gameId).push(p);}
 for(const players of matches.values()){const box=card(t("مباراة ","Match ","Maç ","Partie ","Spiel ")+fmtDate(players[0].finishedAt));
 for(const p of players){const row=el("div",undefined,"aq-city-rating-row"),buttons=el("div",undefined,"aq-city-actions");row.append(el("b",p.name));if(p.kind)buttons.append(el("small",w(p.kind)+" ✓"));else for(const kind of ["respect","teamwork"]){const b=btn(w(kind),()=>mutate("/rating",{gameId:p.gameId,target:p.publicId,kind}),"aq-city-tiny");b.disabled=writing;buttons.append(b);}row.append(buttons);box.append(row);}content.append(box);}
 if(!matches.size)content.append(note(w("none")));
}
function render(){if(!active||!model)return;content.replaceChildren();({home:renderHome,missions:renderMissions,shop:renderShop,competition:renderCompetition,news:renderNews,watch:renderWatch,ratings:renderRatings}[view]||renderHome)();}
function visit(on,destination){active=!!on;generation++;stopWatch();if(!active){model=null;writing=false;return;}show(destination||"home");}
$("cityBack").onclick=()=>{if(view!=="home")show("home");else document.querySelector('.hub-nav-item[data-hub-page="hubHomePage"]')?.click();};
document.addEventListener("visibilitychange",()=>{if(active&&!document.hidden){if(watchId)refreshWatch();else if(!writing)load();}});
window.AquaCity={visit,profile,visitor};
})();
