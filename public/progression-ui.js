(function(){
  "use strict";
  const rules=window.MafiaProgressionRules;
  const names=rules.STYLE_NAMES;
  const marks={"classic":"fingerprint","gold":"briefcase","aqua":"shield","crimson":"target","titan":"laurel","inferno":"flame","royal":"fedora","dragon":"lion","storm":"lightning","legendary":"medal"};
  const arrivals={"classic": "ظهور هادئ", "gold": "بريق الفضة", "aqua": "نبضة المدينة", "crimson": "اندفاع قرمزي", "titan": "صَدمة الفولاذ", "inferno": "لهيب الجحيم", "royal": "هيبة العرّاب", "dragon": "صعود التنين", "storm": "برق الأساطير", "legendary": "دخول الأسطورة"};
  const rewardNames={daily:"مكافأة يومية",weekly:"مكافأة أسبوعية",monthly:"مكافأة شهرية"};
  const rewardSymbols={daily:"calendar",weekly:"gift",monthly:"medal"};
  const number=n=>Number(n||0).toLocaleString("en-US");
  const date=value=>value?new Date(value+"T00:00:00+04:00").toLocaleDateString("ar-AE",{timeZone:"Asia/Dubai",day:"numeric",month:"short"}):"";
  window.createProgressionPanel=function({getProfile,refreshProfile,notify}){
    const el=id=>document.getElementById(id);
    const page=el("progressionPage");
    let generation=0,active=false,busy=false,data=null,tab="rank",adCapability=null;
    const text=(tag,value,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=value;return n;};
    const status=value=>{el("aqProgressStatus").textContent=value||"";};
    async function request(path,body){
      const res=await fetch("/api/progression"+path,body===undefined?{credentials:"same-origin",cache:"no-store"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await res.json().catch(()=>({}));if(!res.ok)throw Error(result.error||"تعذّر الاتصال بالسيرفر.");return result;
    }
    function choose(next){
      tab=["rank","history","daily","style"].includes(next)?next:"rank";
      page.dataset.progressActive=tab;
      page.classList.toggle("aq-noir-community",["rank","style"].includes(tab));
      el("aqProgressHeading").textContent={rank:"ترتيب اللاعبين",history:"مبارياتي",daily:"المكافآت",style:"التخصيص"}[tab];
      if(tab==="daily")void loadAdCapability();
      el("aqProgressCityNav").hidden=!["rank","style"].includes(tab);
      el("aqOverallRankingSwitch").hidden=tab!=="rank";
      page.querySelectorAll("[data-progress-tab]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.progressTab===tab)));
      page.querySelectorAll("[data-progress-panel]").forEach(p=>p.hidden=p.dataset.progressPanel!==tab);
      page.querySelectorAll("[data-city-rank],[data-city-style]").forEach(b=>{const on=(tab==="rank"&&b.hasAttribute("data-city-rank"))||(tab==="style"&&b.hasAttribute("data-city-style"));if(on)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
    }
    async function loadAdCapability(){
      const id=getProfile()?.id;
      try{
        const capability=await window.AquaAds?.progressionCapability?.();
        if(!active||tab!=="daily"||id!==getProfile()?.id)return;
        adCapability=capability||null;if(data&&!busy)showRewards(data.rewards);
      }catch{}
    }
    function showProgress(progress){
      const hero=el("aqProgressSummary");
      hero.hidden=false;hero.dataset.tier=progress.style;
      el("aqLevelNumber").textContent=progress.level;
      el("aqLevelIcon").dataset.aqIcon=marks[progress.style]||marks.classic;
      el("aqLevelRank").textContent=progress.rank;
      el("aqLevelXP").textContent=number(progress.xp)+" XP";
      el("aqLevelMax").textContent=progress.maxed?"MAX LEVEL":"MAX "+progress.maxLevel;
      el("aqLevelTrack").setAttribute("aria-valuenow",String(Math.round(progress.percent)));
      el("aqLevelFill").style.width=progress.percent+"%";
      el("aqLevelFraction").textContent=progress.maxed?"المستوى الأقصى":number(progress.earned)+" / "+number(progress.needed)+" XP";
      el("aqLevelRemaining").textContent=progress.maxed?progress.rank:"متبقي "+number(progress.remaining)+" XP";
    }
    function showRewards(rewards){
      const list=el("aqRewardList");list.replaceChildren();
      for(const key of ["daily","weekly","monthly"]){
        const r=rewards?.[key];if(!r)continue;
        const card=text("article","","aq-reward-tile");card.dataset.reward=key;card.dataset.state=r.claimed?"claimed":r.ready?"ready":"locked";
        const top=text("div","","aq-reward-top"),symbol=text("div","","aq-reward-symbol");symbol.dataset.aqIcon=rewardSymbols[key];
        symbol.setAttribute("aria-hidden","true");
        const details=text("div","","aq-reward-info");
        details.append(text("h3",rewardNames[key]),text("small",r.required?"أكمل "+r.required+" مباراة حقيقية":"سجّل حضورك اليوم"));
        if(key==="daily"&&r.coins){const streak=r.streak||0;details.append(text("small","+"+r.coins+" عملة أكوا يومياً · سلسلة "+streak+" يوم"));const dots=text("div","","aq-login-streak");dots.setAttribute("aria-label","سلسلة الحضور "+streak+" يوم");for(let i=1;i<=7;i++){const d=text("i",String(i));d.dataset.done=String(i<=(streak?((streak-1)%7)+1:0));dots.append(d);}details.append(dots,text("small","اليوم السابع: +"+r.bonus+" عملة إضافية"));}

        const xp=text("b","+"+number(r.xp)+" XP","aq-reward-xp");
        top.append(symbol,details,xp);card.append(top);
        const target=r.required||1,done=r.required?Math.min(r.played,target):1;
        const meter=text("div","","aq-reward-meter"),track=text("div","","aq-reward-track"),fill=text("i","");
        track.setAttribute("role","progressbar");track.setAttribute("aria-label",rewardNames[key]);track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax",String(target));track.setAttribute("aria-valuenow",String(done));
        fill.style.width=(done/target*100)+"%";track.append(fill);
        meter.append(track,text("span",r.required?done+" / "+target:r.claimed?"تم الحضور":"جاهزة","aq-reward-count"));
        card.append(meter);
        const bottom=text("div","","aq-reward-bottom");
        const info=text("span",r.claimed?"✓ تم الاستلام":"تجدد "+date(r.reset),"aq-reward-date");
        const gated=key!=="daily"&&r.adRequired===true,debug=!!adCapability?.debug;
        const pending=gated&&r.pending&&!r.claimed;
        const label=r.claimed?"تم الاستلام":pending?"بانتظار التأكيد":!r.ready?"مقفل":gated?(debug?"تجربة إعلان (بدون XP)":"▶ إعلان · استلام XP"):"استلام";
        const button=text("button",label,"aq-reward-claim");
        button.type="button";button.dataset.claimReward=key;
        button.disabled=busy||!r.ready||pending||(gated&&!adCapability);
        bottom.append(info,button);card.append(bottom);
        if(key!=="daily"&&!r.claimed){
          if(gated)details.append(text("small",debug?"إعلان تجريبي لا يمنح XP":"إعلان واحد لاستلام "+number(r.xp)+" XP بعد اكتمال المباريات"));
          if(gated&&!adCapability&&r.ready)card.append(text("small","الاستلام بالإعلان متاح من تطبيق أندرويد.","aq-progress-note"));
          if(!gated&&debug&&r.ready){const test=text("button","▶ تجربة إعلان (بدون XP)","aq-reward-claim");test.type="button";test.dataset.testReward=key;test.disabled=busy;card.append(test);}
        }
        list.append(card);
        if(key==="daily"&&r.claimed){const id=getProfile()?.id;window.AquaAds?.mountExtra(list,"attendance",{ownerId:id,safe:()=>active&&tab==="daily"&&getProfile()?.id===id&&!page.classList.contains("hidden")&&el("roomView")?.classList.contains("hidden"),refresh:async()=>{await refreshProfile();if(active)await load();}});}
      }
    }
    function showStyles(result,progress){
      const preview=el("aqStylePreview"),milestones=el("aqStyleMilestones");
      for(const [attr,key] of [["frameStyle","frameStyle"],["cardStyle","cardStyle"],["entryStyle","entryStyle"]])preview.dataset[attr]=result.cosmetics[key]||progress.style;
      el("aqStyleActive").textContent=names[progress.style]||names.classic;
      const portrait=preview.querySelector(".aq-style-portrait"),p=getProfile();
      portrait.replaceChildren(window.AquaCosmetics.frameImage(document,{style:result.cosmetics.frameStyle||progress.style,id:p?.id,shopFrame:p?.city?.equipped?.frame?.id}));
      preview.querySelector(".aq-style-preview-copy span").textContent="مكافآت المستوى الحالي";
      el("aqStyleLevel").textContent="تفتح المكافآت مع التقدم. جهّز ما اكتسبته من حقيبتي.";
      milestones.replaceChildren();
      for(const [style,min] of Object.entries(result.styleLevels||rules.STYLE_LEVELS)){
        const unlocked=progress.level>=min,current=style===progress.style;
        const card=text("article","","aq-unlock-tile");card.dataset.tier=style;card.dataset.state=current?"active":unlocked?"unlocked":"locked";
        const emblem=text("span","","aq-unlock-emblem");emblem.setAttribute("aria-hidden","true");
        emblem.append(window.AquaCosmetics.frameImage(document,{style,id:getProfile()?.id}));
        const details=text("div","","aq-unlock-info");
        details.append(text("b",names[style]||style),text("small","المستوى "+min+" · "+number(rules.xpForLevel(min))+" XP"));
        const badge=text("span",current?"✓ مُفعّل":unlocked?"✓ مفتوح":"🔒 مقفل","aq-unlock-status");
        const actions=text("div","","aq-preview-actions");
        actions.append(badge);
        card.append(emblem,details,actions);milestones.append(card);
      }
    }
    function worldAvatar(p){
      const portrait=text("span","","aq-season-avatar");
      portrait.append(text("span",(p?.name||"—").slice(0,1).toUpperCase(),"aq-season-avatar-fallback"));
      if(p?.publicId){const img=text("img","");img.alt="";img.loading="lazy";img.decoding="async";img.src="/api/players/"+encodeURIComponent(p.publicId)+"/avatar";img.addEventListener("error",()=>{img.hidden=true;});portrait.append(img);}
      return portrait;
    }
    function worldRanking(result,rank){
      const leaders=result.leaderboard||[],profile=getProfile(),mine=result.myPlacement||leaders.find(p=>p.self);
      const banner=text("header","","aq-season-hero aq-world-hero"),copy=text("div","","aq-season-hero-copy");
      copy.append(text("h2","الترتيب العالمي"),text("p","حسب عدد الانتصارات"));
      const globe=text("span","","aq-world-globe");globe.setAttribute("aria-hidden","true");banner.append(copy,globe);rank.append(banner);
      const personal=text("article","","aq-season-personal aq-world-personal");
      const info=text("div","","aq-season-personal-copy");
      info.append(text("strong",mine?.name||profile?.name||"مركزك العالمي","aq-season-tier-name"),text("span",mine?"مركزك العالمي #"+mine.rank:"غير مدرج في الترتيب","aq-season-position"));
      personal.append(worldAvatar(mine||profile),info,text("b","مستوى "+(mine?.level??rules.levelOf(profile?.xp)),"aq-world-level"));rank.append(personal);
      const podium=text("section","","aq-season-podium");podium.setAttribute("aria-label","أفضل ثلاثة لاعبين عالمياً");
      for(const n of [2,1,3]){
        const p=leaders.find(r=>r.rank===n),tile=text("article","","aq-season-podium-tile");tile.dataset.rank=String(n);if(p?.publicId){tile.dataset.profileId=p.publicId;tile.tabIndex=0;tile.setAttribute("role","button");tile.setAttribute("aria-label","عرض الملف الشخصي: "+p.name);}
        const medal=text("div","","aq-season-medallion");if(n===1){const crown=text("span","♛","aq-season-crown");crown.setAttribute("aria-hidden","true");medal.append(crown);}medal.append(worldAvatar(p));
        const plate=text("div","","aq-season-podium-plate");plate.append(text("b",p?.name||"—"),text("small",p?number(p.wins)+" انتصار":"شاغر"));if(p)plate.append(text("small","المستوى "+(p.level??rules.levelOf(p.xp))));
        tile.append(medal,plate,text("div",String(n),"aq-season-podium-base"));podium.append(tile);
      }
      rank.append(podium,text("p","الترتيب العالمي حسب الانتصارات، وعند التعادل حسب نقاط الخبرة XP.","aq-season-rules"));
      const table=text("section","","aq-season-rankings aq-world-ranking");table.setAttribute("aria-label","الترتيب العالمي");
      const head=text("div","","aq-season-table-head");head.append(text("span","#"),text("span","اللاعب"),text("span","المستوى"),text("span","الفوز"));table.append(head);
      if(!leaders.length)table.append(text("p","لا يوجد لاعبون مؤهلون بعد.","aq-season-empty"));
      for(const r of leaders){
        const row=text("article","","aq-season-row"+(r.self?" aq-season-row-self":""));row.dataset.rank=String(r.rank);if(r.publicId){row.dataset.profileId=r.publicId;row.tabIndex=0;row.setAttribute("role","button");row.setAttribute("aria-label","عرض الملف الشخصي: "+r.name);}
        const details=text("div","","aq-season-player");details.append(worldAvatar(r));const name=text("div","","aq-season-player-copy");name.append(text("b",r.name),text("small",rules.rankName(r.level??rules.levelOf(r.xp))+(r.self?" · أنت":"")));details.append(name);
        row.append(text("strong",String(r.rank),"aq-season-rank-number"),details,text("span",String(r.level??rules.levelOf(r.xp))),text("strong",number(r.wins),"aq-season-row-points"));table.append(row);
      }
      rank.append(table);
    }
    function render(result){
      data=result;
      const rank=el("aqLeaderboard"),history=el("aqHistory");
      rank.replaceChildren();history.replaceChildren();
      worldRanking(result,rank);
      for(const r of result.history||[]){
        const row=text("div","","aq-progress-row");
        const detail=text("div","","aq-progress-detail");
        const info=[r.side?(r.side==="mafia"?"المافيا":"أهل المدينة"):null,r.player_count?r.player_count+" لاعب":null,r.rounds?"الجولة "+r.rounds:null].filter(Boolean).join(" · ");
        detail.append(text("b",info||"مباراة سابقة"),text("small",r.finished_at?(window.AquaTime?.display(r.finished_at,document.documentElement.lang||"ar")||new Date(r.finished_at).toLocaleString("ar")):"التاريخ غير مسجّل"));
        if(r.mvp)detail.append(text("small","♛ نجم المباراة","aq-history-mvp"));
        row.append(text("span",r.won?"🏆":"◈","aq-history-icon"),detail,text("strong",r.abandoned?"انسحاب":r.won?"انتصار":"خسارة",r.won?"aq-win-count":"aq-loss-count"));
        if(r.archived&&r.game_id){const b=text("button","التفاصيل","aq-history-detail-btn");b.type="button";b.addEventListener("click",()=>window.AquaCommunity?.openArchive(r.game_id));row.append(b);}
        history.append(row);
      }
      if(!history.children.length)history.append(text("p","لم تلعب مباريات حقيقية بعد.","aq-progress-note"));
      else{const slot=text("div",""),id=getProfile()?.id;history.prepend(slot);window.AquaAds?.mountExtra(slot,"match",{ownerId:id,safe:()=>active&&tab==="history"&&getProfile()?.id===id&&!page.classList.contains("hidden")&&el("roomView")?.classList.contains("hidden"),refresh:async()=>{await refreshProfile();if(active)await load();}});}
      const progress=result.progress||rules.progressFor(getProfile()?.xp);
      showProgress(progress);showRewards(result.rewards);showStyles(result,progress);
    }
    async function load(){
      const version=++generation,id=getProfile()?.id;
      if(!active||!id)return;
      status("جاري تحميل البيانات...");
      try{const result=await request("");if(version!==generation||!active||id!==getProfile()?.id)return;render(result);status("");}
      catch(e){if(version===generation&&active)status(e.message);}
    }
    async function watchReward(key){
      const reward=data?.rewards?.[key],id=getProfile()?.id;
      if(!active||tab!=="daily"||busy||!id||!reward?.ready||key==="daily"||reward.pending)return;
      const safe=()=>active&&tab==="daily"&&id===getProfile()?.id&&!document.hidden&&!page.classList.contains("hidden")&&document.getElementById("roomView")?.classList.contains("hidden")&&!document.querySelector("dialog[open]");
      if(!safe()||!window.AquaAds?.claimProgression)return;
      busy=true;showRewards(data.rewards);
      try{
        const result=await window.AquaAds.claimProgression({key,period:reward.day,xp:reward.xp,adRequired:!!reward.adRequired,safe,onStatus:status});
        if(id!==getProfile()?.id||result.cancelled)return;
        if(result.test){if(safe())status(result.earned?"تم الإعلان التجريبي. لم تُضف نقاط XP.":"تم إغلاق الإعلان التجريبي.");}
        else if(result.confirmed){notify("تمت إضافة "+number(reward.xp)+" XP إلى حسابك.");await refreshProfile();if(active)await load();}
        else if(result.earned){if(active)await load();if(safe())status("رح تضاف المكافأة تلقائياً بعد تأكيد الإعلان. حدّث الصفحة بعد قليل.");}
        else if(safe()){status("لم يتم استكمال الإعلان. يمكنك المحاولة لاحقاً.");}
      }catch(e){if(safe()){status(e.message);notify(e.message);}}
      finally{busy=false;if(active&&data)showRewards(data.rewards);}
    }
    async function action(key){
      if(!active||busy||!getProfile()?.id||!data?.rewards?.[key]?.ready)return;
      if(key!=="daily"&&data.rewards[key].adRequired)return watchReward(key);
      const id=getProfile().id;busy=true;showRewards(data.rewards);
      try{
        const result=await request("/"+key,{});
        if(id!==getProfile()?.id)return;
        notify("تمت إضافة "+number(result.reward)+" XP"+(result.coins?" و"+result.coins+" عملة أكوا":"")+" إلى حسابك.");
        if(data?.rewards?.[key]){data.rewards[key].claimed=true;data.rewards[key].ready=false;showRewards(data.rewards);}
        if(result.progress)showProgress(result.progress);
        await refreshProfile();if(active)await load();
      }
      catch(e){if(active&&id===getProfile()?.id){status(e.message);notify(e.message);}}
      finally{busy=false;if(active&&data)showRewards(data.rewards);}
    }
    page.addEventListener("click",e=>{
      const b=e.target.closest("[data-progress-tab]");if(b){choose(b.dataset.progressTab);return;}
      const test=e.target.closest("[data-test-reward]");if(test&&!test.disabled){watchReward(test.dataset.testReward);return;}
      const reward=e.target.closest("[data-claim-reward]");if(reward&&!reward.disabled)action(reward.dataset.claimReward);
    });
    setInterval(()=>{if(active&&!busy&&!document.hidden)load();},60000);
    return {visit(next,destination){if(next){active=true;choose(destination||"rank");load();}else{active=false;generation++;}},reset(){active=false;generation++;data=null;adCapability=null;busy=false;for(const id of ["aqLeaderboard","aqHistory","aqRewardList","aqStyleMilestones"])el(id).replaceChildren();el("aqProgressSummary").hidden=true;status("");choose("rank");}};
  };
})();
