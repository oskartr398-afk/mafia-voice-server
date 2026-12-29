(function(root,factory){const rules=factory();if(typeof module==='object'&&module.exports){module.exports=rules;return;}const doc=document;let id=null,current=null,enabled=false;
 function transmit(page,event){if(!enabled||!id||!rules.valid(page,event))return;const body=JSON.stringify({page,event});if(event==='exit'&&navigator.sendBeacon){try{if(navigator.sendBeacon('/api/usage',new Blob([body],{type:'application/json'})))return;}catch{}}fetch('/api/usage',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});}
 function visible(key){const e=doc.getElementById(key);return e&&!e.hidden&&!e.classList.contains('hidden');}
 function sample(){if(!enabled||!id||doc.hidden)return;let page=null;if(visible('roomView'))page='roomView';else if(visible('homeView'))page='homeView';else if(visible('appDashboard'))page=doc.getElementById('appDashboard').dataset.hubActive;if(page&&rules.valid(page,'view')&&page!==current){current=page;transmit(page,'view');}}
 function exit(){if(current){transmit(current,'exit');current=null;}}
 function stored(){try{return id&&localStorage.getItem('aqUsageConsent:'+id)==='yes';}catch{return false;}}
 function sync(){const c=doc.getElementById('usageAnalyticsConsent');if(c)c.checked=enabled;}
 root.AquaAnalytics={account(next){if(id===next)return;current=null;id=next||null;enabled=!!stored();sync();sample();},setEnabled(value){if(!id)return;enabled=!!value;current=null;try{localStorage.setItem('aqUsageConsent:'+id,enabled?'yes':'no');}catch{}sync();sample();},enabled:()=>enabled};
 const c=doc.getElementById('usageAnalyticsConsent');if(c)c.addEventListener('change',()=>root.AquaAnalytics.setEnabled(c.checked));
 const observer=new MutationObserver(sample);for(const key of ['appDashboard','homeView','roomView','welcomeView']){const el=doc.getElementById(key);if(el)observer.observe(el,{attributes:true,attributeFilter:['class','hidden','data-hub-active']});}
 doc.addEventListener('visibilitychange',()=>doc.hidden?exit():sample());root.addEventListener('pagehide',exit);
})(typeof window==='object'?window:globalThis,function(){
 const PAGES=Object.freeze(['hubHomePage','profilePage','worldPlayPage','roomsPage','globalChatPage','friendsPage','gameRulesPage','progressionPage','communityPage','pactPage','cityPage','officialPage','tournamentAdminPage','homeView','roomView']);
 const valid=(page,event)=>PAGES.includes(page)&&['view','exit'].includes(event);
 return {PAGES,valid};
});
