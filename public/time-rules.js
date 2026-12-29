(function(root,factory){const rules=factory();if(typeof module==='object'&&module.exports)module.exports=rules;else root.AquaTime=rules;})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 function display(value,locale='ar',zone){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '—';return d.toLocaleString(locale,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short',...(zone?{timeZone:zone}:{})});}
 function input(ms){const d=new Date(ms),pad=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;}
 function toInstant(wall){const date=new Date(wall);if(!Number.isFinite(date.getTime())||input(date.getTime())!==wall)return null;return date.toISOString();}
 return {display,input,toInstant};
});
