"use strict";
// All currency is earned in-game. No payment, random packs, or gameplay benefits.
const ITEMS=Object.freeze([
 {id:"noir-title",type:"title",name:"سيد الظلال",icon:"fedora",color:"#d8bd8a",price:80},
 {id:"raven-title",type:"title",name:"عين الغراب",icon:"raven",color:"#9da9f8",price:130},
 {id:"aqua-frame",type:"frame",name:"إطار الموجة",icon:"shield",color:"#6de9ef",price:150},
 {id:"ruby-frame",type:"frame",name:"إطار القرمز",icon:"flame",color:"#ff7c91",price:190},
 {id:"imperial-frame",type:"frame",name:"إطار الإمبراطورية",icon:"laurel",color:"#f6d486",price:280},
 {id:"aqua-entry",type:"entry",name:"دخول نبض أكوا",icon:"lightning",color:"#63eafa",price:180},
 {id:"crimson-entry",type:"entry",name:"دخول ظل قرمزي",icon:"flame",color:"#fc7891",price:230},
 {id:"council-entry",type:"entry",name:"دخول مجلس الليل",icon:"wolf",color:"#b5a1ff",price:320}
].map(Object.freeze));
const itemById=id=>ITEMS.find(x=>x.id===id);
const MISSIONS=Object.freeze([
 {id:"day-play",period:"day",metric:"games",goal:2,coins:20,name:"حضور المدينة"},
 {id:"day-win",period:"day",metric:"wins",goal:1,coins:25,name:"انتصار اليوم"},
 {id:"week-play",period:"week",metric:"games",goal:10,coins:75,name:"نشاط الأسبوع"},
 {id:"week-win",period:"week",metric:"wins",goal:4,coins:90,name:"نفوذ الأسبوع"},
 {id:"week-mvp",period:"week",metric:"mvps",goal:2,coins:100,name:"نجم المجلس"}
].map(Object.freeze));
const missionById=id=>MISSIONS.find(x=>x.id===id);
const TOURNAMENT_PRIZES=[350,200,120];
const eventMultiplier=at=>{
 const local=new Date(new Date(at).getTime()+4*3600*1000);
 return [5,6].includes(local.getUTCDay())?2:1;
};
function eventInfo(at=Date.now()){
 const date=new Date(at),local=new Date(date.getTime()+4*3600*1000),day=local.getUTCDay();
 const midnight=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-4*3600*1000;
 const active=day===5||day===6;
 const start=midnight+(active?(day===6?-1:0):(5-day+7)%7)*86400000;
 return {active,start:new Date(start).toISOString(),end:new Date(start+2*86400000).toISOString(),multiplier:2};
}
module.exports={ITEMS,itemById,MISSIONS,missionById,TOURNAMENT_PRIZES,eventMultiplier,eventInfo};
