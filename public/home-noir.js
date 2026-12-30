/* Home-only UI. Opening rewards navigates to the existing shop; it never loads or shows an ad. */
(function(){
  "use strict";
  const card=document.querySelector("#hubHomePage .hub-status-card"),label=document.getElementById("homeConnectionLabel");
  const source=document.getElementById("connectionLabel"),link=document.getElementById("homeRewardsLink");
  if(!card||!label||!source||!link)return;
  const dot=source.previousElementSibling;
  function syncConnection(){
    const connected=dot?.classList.contains("on")===true;
    card.dataset.connected=String(connected);
    const next=connected?"السيرفر يعمل":"غير متصل";
    if(label.dataset.connection!==next){label.dataset.connection=next;label.textContent=next;}
  }
  if(dot)new MutationObserver(syncConnection).observe(dot,{attributes:true,attributeFilter:["class"]});
  syncConnection();
  let ownerId=null,lastCheck=0,seq=0;
  async function profile(owner){
    const id=owner?.registered&&owner?.id||null;
    if(id!==ownerId){ownerId=id;lastCheck=0;link.hidden=true;seq++;}
    if(!id)return;
    const native=window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.isPluginAvailable?.("AquaAds");
    if(!native){link.hidden=true;return;}
    if(Date.now()-lastCheck<30000)return;
    lastCheck=Date.now();const ticket=++seq;
    try{
      const [response,cap]=await Promise.all([fetch("/api/ads/status",{cache:"no-store",credentials:"same-origin"}),window.Capacitor.Plugins.AquaAds.status()]);
      if(!response.ok)throw Error("Ads unavailable");
      const state=await response.json();
      if(ticket===seq)link.hidden=!(cap?.debug||state?.mode==="live");
    }catch{if(ticket===seq)link.hidden=true;}
  }
  window.AquaHome={profile};
})();
