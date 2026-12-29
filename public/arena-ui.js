(function(){
  "use strict";
  const list=document.getElementById("arenaModes");
  if(!list)return;
  const tabs=Array.from(list.querySelectorAll("[data-arena-mode]"));
  const panels=Array.from(document.querySelectorAll("#worldPlayPage [data-arena-panel]"));
  function select(mode,focus=false){
    const chosen=tabs.find(tab=>tab.dataset.arenaMode===mode);
    if(!chosen)return;
    for(const tab of tabs){
      const selected=tab===chosen;
      tab.setAttribute("aria-selected",String(selected));
      tab.tabIndex=selected?0:-1;
    }
    for(const panel of panels)panel.hidden=panel.dataset.arenaPanel!==mode;
    if(focus)chosen.focus();
    if(typeof CustomEvent==="function" && typeof list.dispatchEvent==="function")list.dispatchEvent(new CustomEvent("aq:arena-tab", {bubbles:true, detail:{mode}}));
  }
  for(const tab of tabs){
    tab.addEventListener("click",()=>select(tab.dataset.arenaMode));
    tab.addEventListener("keydown",event=>{
      const rtl=document.documentElement.dir==="rtl";
      const i=tabs.indexOf(tab),delta=event.key==="ArrowRight"?(rtl?-1:1):event.key==="ArrowLeft"?(rtl?1:-1):0;
      const next=event.key==="Home"?tabs[0]:event.key==="End"?tabs.at(-1):delta?tabs[(i+delta+tabs.length)%tabs.length]:null;
      if(next){event.preventDefault();select(next.dataset.arenaMode,true);}
    });
  }
  select("quick");
  window.AquaArena={select};
})();
