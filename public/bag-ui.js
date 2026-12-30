(function(){
 "use strict";
 const labels={
  title:["الألقاب","Titles","Unvanlar","Titres","Titel"],frame:["الإطارات","Frames","Çerçeveler","Cadres","Rahmen"],ring:["الخواتم","Rings","Yüzükler","Anneaux","Ringe"],entry:["الدخوليات","Entrances","Girişler","Entrées","Auftritte"],
  bag:["حقيبتي","My bag","Çantam","Mon sac","Meine Sammlung"],close:["إغلاق","Close","Kapat","Fermer","Schließen"],auto:["تلقائي حسب المستوى","Automatic by level","Seviyeye göre","Selon le niveau","Automatisch nach Stufe"],active:["مجهّز","Equipped","Kuşanıldı","Équipé","Ausgerüstet"],equip:["تجهيز","Equip","Kuşan","Équiper","Ausrüsten"],earned:["مكتسب بالمستوى","Earned by level","Seviye ödülü","Récompense de niveau","Stufenbelohnung"],owned:["من مقتنيات السوق","From owned shop items","Sahip olunan eşya","Objet acquis","Erworbener Gegenstand"],level:["المستوى","Level","Seviye","Niveau","Stufe"],load:["جاري تحميل الحقيبة…","Loading your bag…","Çanta yükleniyor…","Chargement…","Wird geladen…"],retry:["إعادة المحاولة","Retry","Tekrar dene","Réessayer","Erneut versuchen"],saved:["تم تجهيز العنصر","Item equipped","Eşya kuşanıldı","Objet équipé","Gegenstand ausgerüstet"],error:["تعذر الاتصال. حاول مجدداً.","Connection failed. Try again.","Bağlantı başarısız.","Connexion impossible.","Verbindung fehlgeschlagen."],special:["المكافآت الخاصة","Special rewards","Özel ödüller","Récompenses spéciales","Spezialbelohnungen"],automatic:["مفعّلة تلقائياً حسب شروط الجائزة","Automatically active while eligible","Koşullara göre otomatik","Actives selon l’éligibilité","Bei Berechtigung automatisch aktiv"],signIn:["سجل الدخول أولاً","Sign in first","Önce giriş yap","Connectez-vous","Melde dich zuerst an"]
 };
 const lang=()=>Math.max(0,["ar","en","tr","fr","de"].indexOf(document.documentElement.lang)),t=k=>labels[k]?.[lang()]||k;
 const colors={classic:"#b8a27a",gold:"#ecdba2",aqua:"#91e9f3",crimson:"#ff627d",titan:"#bba9fa",inferno:"#ffb47b",royal:"#e8bbff",dragon:"#65dba7",storm:"#91bbff",legendary:"#ffe2a2"};
 const keys=["frame","ring","title","entry"];
 const icons={frame:"shield",ring:"target",title:"laurel",entry:"lightning"};
 const node=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;};
 const btn=(label,fn,cls)=>{const e=node("button",label,cls);e.type="button";e.onclick=fn;return e;};
 const icon=(name)=>{const e=node("span");e.dataset.aqIcon=name;e.setAttribute("aria-hidden","true");return e;};
 window.createAquaBag=function({getProfile,refreshProfile,notify,navigate}){
  let account=null,epoch=0,category="frame",model=null,busy=false;
  const dialog=node("dialog",undefined,"aq-bag-dialog");dialog.setAttribute("aria-label",t("bag"));
  const head=node("header",undefined,"aq-bag-head"),heading=node("h2",t("bag")),close=btn(t("close"),()=>{if(!busy)finish();},"aq-bag-close");head.append(heading,close);
  const tabs=node("div",undefined,"aq-bag-tabs");tabs.setAttribute("role","tablist");
  const tabButtons=new Map();
  for(const key of keys){const b=btn("",()=>{if(!busy){if(category!==key){category=key;render({resetScroll:true});}}},"aq-bag-tab");b.setAttribute("role","tab");b.append(icon(icons[key]),node("b",t(key)),node("small","—"));tabs.append(b);tabButtons.set(key,b);}
  const status=node("p","","aq-bag-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  const list=node("section",undefined,"aq-bag-grid");list.setAttribute("role","tabpanel");
  const special=node("section",undefined,"aq-bag-special");special.hidden=true;
  const toolbar=node("div",undefined,"aq-bag-toolbar");toolbar.append(head,tabs);
  const scroll=node("div",undefined,"aq-bag-scroll");scroll.append(status,list,special);dialog.append(toolbar,scroll);document.body.append(dialog);
  function valid(n){return n===epoch&&dialog.open&&getProfile()?.id===account;}
  function finish(){epoch++;busy=false;model=null;account=null;if(dialog.open)dialog.close();}
  dialog.addEventListener("cancel",e=>{e.preventDefault();if(!busy)finish();});
  async function api(path,body){const r=await fetch("/api/bag"+path,body===undefined?{cache:"no-store",credentials:"same-origin"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||t("error"));return data;}
  function portrait(art,item){
   const p=getProfile()||{},pic=node("div",String(p.name||"A").slice(0,1).toUpperCase(),"aq-bag-portrait");
   const img=node("img");img.alt="";img.decoding="async";img.loading="lazy";
   img.src=typeof p.avatar==="string"&&/^data:image\/(jpeg|webp);base64,/.test(p.avatar)?p.avatar:p.id==="AQ-0B4A5585"?"/svqpro-royal-cover-v2.png":"/api/players/"+encodeURIComponent(p.id||"")+"/avatar";
   img.onerror=()=>img.remove();pic.append(img);art.append(pic);
   window.AquaCosmetics?.mount(pic,{frameStyle:item.style,ringStyle:item.style,id:p.id,showFrame:category==="frame",showRing:category==="ring"});
  }
  function card(item,selected,automatic=false){
   const tile=node("article",undefined,"aq-bag-item"+(automatic?" aq-bag-auto":""));tile.dataset.selected=String(selected);tile.dataset.tier=item.style||"classic";tile.dataset.category=category;tile.style.setProperty("--bag-item-color",item.color||colors[item.style]||colors.classic);
   const art=node("div",undefined,"aq-bag-art");art.dataset.kind=category;
   const styleName=window.MafiaProgressionRules.STYLE_NAMES[item.style]||item.name;
   if(category==="frame"){
    art.append(window.AquaCosmetics.frameImage(document,{style:item.style,id:getProfile()?.id,shopFrame:item.sku,className:"aq-bag-shop-art"}));
    const sku=window.AquaCosmetics.frameSku(item.style,getProfile()?.id,item.sku);
    if(selected&&sku&&!automatic){const glow=window.AquaCity?.frameGlow(sku,"aq-bag-frame-glow");if(glow)art.append(glow);}
   }
   else if(item.source==="shop"&&item.sku&&category==="title"&&window.AquaCity?.titleEmblem){art.append(window.AquaCity.titleEmblem({...item,id:item.sku}));}
   else if(item.source==="shop"&&item.sku){const img=node("img");img.className="aq-bag-shop-art";img.alt="";img.loading="lazy";img.src="/shop/"+encodeURIComponent(item.sku)+".webp";const light=category==="frame"?window.AquaCity?.frameGlow(item.sku,"aq-bag-frame-glow"):null;img.onerror=()=>{img.remove();light?.remove();art.append(icon(item.icon||icons[category]));};art.append(img);if(light)art.append(light);}
   else if(category==="frame"||category==="ring"){portrait(art,item);}
   else if(category==="title"&&automatic){const emblem=node("span",undefined,"aq-bag-auto-emblem");emblem.append(icon(icons.title));art.append(emblem);}
   else if(category==="title"){
    const plaque=node("span",styleName,"aq-bag-title-plate");window.AquaCosmetics?.title(plaque,item.style);art.append(plaque);
   }else{
    // A sealed entrance token identifies the earned item but never shows its full scene.
    const token=node("span",undefined,"aq-bag-entry-token");token.dataset.cosmeticTitle=item.style||"classic";token.append(icon(item.icon||icons.entry));art.append(token);
   }
   const info=node("div",undefined,"aq-bag-info"),name=node("strong",item.source==="shop"&&item.sku?(window.AquaCity?.labelItem({...item,id:item.sku})||item.name):item.name),sub=node("small",automatic?styleName:item.source==="shop"?t("owned"):t("earned")+" · "+item.level);
   if(category!=="title"||automatic||item.source==="shop")info.append(name);
   info.append(sub);
   const actions=node("div",undefined,"aq-bag-actions");
   const equip=btn(selected?"✓ "+t("active"):t("equip"),()=>void equipItem(item.id),"aq-bag-equip");equip.disabled=selected||busy;
   actions.append(equip);
   tile.append(art,info,actions);return tile;
  }
  function render({resetScroll=false}={}){
   const position=resetScroll?0:scroll.scrollTop;
   heading.textContent=t("bag");close.textContent=t("close");close.disabled=busy;
   for(const [key,b] of tabButtons){b.disabled=busy;b.setAttribute("aria-selected",String(key===category));b.querySelector("b").textContent=t(key);b.querySelector("small").textContent=model?.slots?.[key]?.items?.length??"—";}
   list.replaceChildren();special.hidden=true;
   const slot=model?.slots?.[category];if(!slot){scroll.scrollTop=0;return;}
   list.append(card({id:"auto",name:t("auto"),style:slot.autoStyle,icon:icons[category]},slot.active==="auto",true));
   for(const item of slot.items)list.append(card(item,slot.active===item.id));
   special.replaceChildren();if(model.award||model.pactMark){special.hidden=false;special.append(node("strong",t("special")));
    if(model.award)special.append(node("p","♛ "+model.award.title+" · "+new Date(model.award.expiresAt).toLocaleDateString(document.documentElement.lang||"ar")));
    if(model.pactMark)special.append(node("p","AQUA PACT · "+model.pactMark));
    special.append(node("small",t("automatic")));
   }
   scroll.scrollTop=position;
  }
  async function load(){const n=++epoch;busy=true;status.textContent=t("load");render();
   try{const result=await api("");if(valid(n)){model=result;status.textContent="";}}
   catch(e){if(valid(n)){status.textContent=e.message;list.replaceChildren(btn(t("retry"),()=>void load(),"aq-bag-equip"));}}
   finally{if(valid(n)){busy=false;render();if(!model)list.append(btn(t("retry"),()=>void load(),"aq-bag-equip"));}}
  }
  async function equipItem(choice){
   if(busy||!model||!getProfile()?.registered||getProfile().id!==account)return;
   const n=++epoch;busy=true;status.textContent="";render();
   try{const result=await api("/equip",{category,choice});if(valid(n)){model=result;status.textContent=t("saved");await refreshProfile();}}
   catch(e){if(valid(n))status.textContent=e.message;}
   finally{if(valid(n)){busy=false;render();}}
  }
  function open(){const p=getProfile();if(!p?.registered)return notify(t("signIn"));if(dialog.open)return;account=p.id;category="frame";model=null;busy=false;dialog.showModal();scroll.scrollTop=0;void load();}
  const result={open,close:finish};window.AquaBag=result;return result;
 };
})();

