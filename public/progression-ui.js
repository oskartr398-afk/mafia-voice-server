(function(){
  "use strict";
  const names={classic:"كلاسيكي",gold:"ذهبي",aqua:"أكوا",crimson:"قرمزي",royal:"ملكي"};
  const rankName=level=>level>=30?"زعيم المافيا":level>=20?"العرّاب":level>=10?"قائد العصابة":level>=5?"محترف":"مبتدئ";
  window.createProgressionPanel=function({getProfile,refreshProfile,notify}){
    const el=id=>document.getElementById(id);
    const page=el("progressionPage");
    let generation=0,active=false,busy=false,data=null,tab="rank";
    const text=(tag,value,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=value;return n;};
    const status=value=>{el("aqProgressStatus").textContent=value||"";};
    async function request(path,body){
      const res=await fetch("/api/progression"+path,body===undefined?{credentials:"same-origin",cache:"no-store"}:{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await res.json().catch(()=>({}));if(!res.ok)throw Error(result.error||"تعذّر الاتصال بالسيرفر.");return result;
    }
    function choose(next){
      tab=next;
      page.querySelectorAll("[data-progress-tab]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.progressTab===tab)));
      page.querySelectorAll("[data-progress-panel]").forEach(p=>p.hidden=p.dataset.progressPanel!==tab);
    }
    function preview(){
      const p=el("aqStylePreview");
      p.dataset.frameStyle=el("aqFrameStyle").value||"classic";p.dataset.cardStyle=el("aqCardStyle").value||"classic";p.dataset.entryStyle=el("aqEntryStyle").value||"classic";
    }
    function render(result){
      data=result;
      const rank=el("aqLeaderboard"),history=el("aqHistory");
      rank.replaceChildren();history.replaceChildren();
      for(const r of result.leaderboard||[]){
        const row=text("div","","aq-progress-row"+(r.self?" self":""));
        const no=text("strong","#"+r.rank,"aq-rank-number");const details=text("div","","aq-progress-detail");
        details.append(text("b",r.name),text("small",rankName(1+Math.floor(r.xp/100))+" · مستوى "+(1+Math.floor(r.xp/100))));
        row.append(no,details,text("strong",r.wins+" فوز","aq-win-count"));rank.append(row);
      }
      if(!rank.children.length)rank.append(text("p","لا يوجد لاعبون مؤهلون بعد.","aq-progress-note"));
      for(const r of result.history||[]){
        const row=text("div","","aq-progress-row");
        const detail=text("div","","aq-progress-detail");
        const info=[r.side?(r.side==="mafia"?"المافيا":"أهل المدينة"):null,r.player_count?r.player_count+" لاعب":null,r.rounds?"الجولة "+r.rounds:null].filter(Boolean).join(" · ");
        detail.append(text("b",info||"مباراة سابقة"),text("small",r.finished_at?new Date(r.finished_at).toLocaleString("ar",{timeZone:"Asia/Dubai",dateStyle:"medium",timeStyle:"short"}):"التاريخ غير مسجّل"));
        row.append(text("span",r.won?"🏆":"◈","aq-history-icon"),detail,text("strong",r.won?"انتصار":"خسارة",r.won?"aq-win-count":"aq-loss-count"));history.append(row);
      }
      if(!history.children.length)history.append(text("p","لم تلعب مباريات حقيقية بعد.","aq-progress-note"));
      el("aqDailyXP").textContent="+"+result.daily.xp+" XP";
      el("aqDailyState").textContent=result.daily.claimed?"تم استلام مكافأة اليوم.":"مكافأتك جاهزة للاستلام.";
      el("aqDailyClaim").disabled=busy||result.daily.claimed;
      el("aqStyleLevel").textContent="المستوى "+result.level+" · تفتح تصاميم جديدة مع تقدم مستواك.";
      for(const [id,key] of [["aqFrameStyle","frameStyle"],["aqCardStyle","cardStyle"],["aqEntryStyle","entryStyle"]]){
        const select=el(id);select.replaceChildren();
        for(const [style,min] of Object.entries(result.styleLevels||{})){
          const option=text("option",names[style]+(result.level<min?" · مستوى "+min+" 🔒":""));option.value=style;option.disabled=result.level<min;select.append(option);
        }
        select.value=result.cosmetics[key]||"classic";
      }
      el("aqStyleSave").disabled=busy;preview();
    }
    async function load(){
      const version=++generation,id=getProfile()?.id;
      if(!active||!id)return;
      status("جاري تحميل البيانات...");
      try{const result=await request("");if(version!==generation||!active||id!==getProfile()?.id)return;render(result);status("");}
      catch(e){if(version===generation&&active)status(e.message);}
    }
    async function action(path,body,message){
      if(!active||busy||!getProfile()?.id)return;
      const id=getProfile().id;busy=true;el("aqDailyClaim").disabled=true;el("aqStyleSave").disabled=true;
      try{await request(path,body);if(id!==getProfile()?.id)return;notify(message);await refreshProfile();if(active)await load();}
      catch(e){if(active&&id===getProfile()?.id){status(e.message);notify(e.message);}}
      finally{busy=false;if(active&&data){el("aqDailyClaim").disabled=data.daily.claimed;el("aqStyleSave").disabled=false;}}
    }
    page.addEventListener("click",e=>{const b=e.target.closest("[data-progress-tab]");if(b)choose(b.dataset.progressTab);});
    el("aqDailyClaim").onclick=()=>action("/daily",{},"تمت إضافة المكافأة اليومية إلى حسابك.");
    el("aqStyleSave").onclick=()=>action("/cosmetics",{frame:el("aqFrameStyle").value,card:el("aqCardStyle").value,entry:el("aqEntryStyle").value},"تم حفظ تصميم حسابك.");
    for(const id of ["aqFrameStyle","aqCardStyle","aqEntryStyle"])el(id).addEventListener("change",preview);
    return {visit(next){if(next){active=true;load();}else{active=false;generation++;}},reset(){active=false;generation++;data=null;busy=false;el("aqLeaderboard").replaceChildren();el("aqHistory").replaceChildren();status("");choose("rank");}};
  };
})();
