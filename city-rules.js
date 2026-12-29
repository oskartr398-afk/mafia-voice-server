"use strict";
// All currency is earned in-game. No payment, random packs, or gameplay benefits.
const ITEMS=Object.freeze([
 {"id":"city-newcomer-title","type":"title","name":"وافد المدينة","icon":"city","color":"#c4a17a","price":25},
 {"id":"aqua-eye-title","type":"title","name":"عين أكوا","icon":"shield","color":"#8ee9f4","price":35},
 {"id":"alley-guard-title","type":"title","name":"حارس الأزقة","icon":"shield","color":"#dfbf91","price":50},
 {"id":"noir-title","type":"title","name":"سيد الظلال","icon":"fedora","color":"#d8bd8a","price":70},
 {"id":"raven-title","type":"title","name":"عين الليل","icon":"raven","color":"#b2dce9","price":90},
 {"id":"identity-title","type":"title","name":"الهوية السرية","icon":"fingerprint","color":"#db9e69","price":120},
 {"id":"city-ghost-title","type":"title","name":"شبح المدينة","icon":"fedora","color":"#69ecf4","price":150},
 {"id":"council-title","type":"title","name":"ختم المجلس","icon":"laurel","color":"#f2d18a","price":190},
 {"id":"aqua-prestige-title","type":"title","name":"هيبة أكوا","icon":"medal","color":"#79eadd","price":230},
 {"id":"shadow-boss-title","type":"title","name":"زعيم الظلال","icon":"fedora","color":"#c8a1fb","price":280},
 {"id":"city-crown-title","type":"title","name":"تاج المدينة","icon":"city","color":"#ffdb89","price":350},
 {"id":"shadow-legend-title","type":"title","name":"أسطورة الظلال","icon":"medal","color":"#e6bbff","price":450},
 {"id":"bronze-frame","type":"frame","name":"طوق البرونز","icon":"shield","color":"#c08b61","price":45},
 {"id":"silver-frame","type":"frame","name":"طوق الفضة","icon":"shield","color":"#dce8f4","price":65},
 {"id":"emerald-frame","type":"frame","name":"نبض الزمرد","icon":"shield","color":"#54e0aa","price":90},
 {"id":"amethyst-frame","type":"frame","name":"سر الجمشت","icon":"medal","color":"#b69bff","price":120},
 {"id":"aqua-frame","type":"frame","name":"طوق الحارس","icon":"shield","color":"#6de9ef","price":150},
 {"id":"steel-frame","type":"frame","name":"درع أكوا","icon":"shield","color":"#80d7f4","price":180},
 {"id":"ruby-frame","type":"frame","name":"ختم القرمز","icon":"flame","color":"#ff7c91","price":190},
 {"id":"storm-frame","type":"frame","name":"برق العاصفة","icon":"lightning","color":"#74b9ff","price":230},
 {"id":"imperial-frame","type":"frame","name":"هيبة العرّاب","icon":"laurel","color":"#f6d486","price":280},
 {"id":"obsidian-frame","type":"frame","name":"أفعى السبج","icon":"medal","color":"#f6c371","price":340},
 {"id":"phoenix-frame","type":"frame","name":"لهيب العنقاء","icon":"flame","color":"#ff9564","price":420},
 {"id":"royal-frame","type":"frame","name":"تاج الإمبراطورية","icon":"medal","color":"#e4b9ff","price":500},
 {"id":"alley-entry","type":"entry","name":"دخول زقاق الليل","icon":"city","color":"#c7a275","price":60},
 {"id":"motorcade-entry","type":"entry","name":"دخول الموكب الفضي","icon":"city","color":"#a6ccdf","price":90},
 {"id":"speakeasy-entry","type":"entry","name":"دخول النادي السري","icon":"city","color":"#6bcaa6","price":120},
 {"id":"phantom-entry","type":"entry","name":"دخول شبح الظلال","icon":"fedora","color":"#b79cf8","price":150},
 {"id":"aqua-entry","type":"entry","name":"دخول صدى الليل","icon":"lightning","color":"#63eafa","price":180},
 {"id":"elevator-entry","type":"entry","name":"دخول المصعد الملكي","icon":"city","color":"#c3dcf0","price":205},
 {"id":"crimson-entry","type":"entry","name":"دخول الموكب القرمزي","icon":"flame","color":"#fc7891","price":230},
 {"id":"storm-entry","type":"entry","name":"دخول عاصفة أكوا","icon":"lightning","color":"#72caff","price":270},
 {"id":"council-entry","type":"entry","name":"دخول مجلس الظلال","icon":"wolf","color":"#f6c978","price":320},
 {"id":"vault-entry","type":"entry","name":"دخول الخزنة الذهبية","icon":"shield","color":"#f4cb83","price":380},
 {"id":"phoenix-entry","type":"entry","name":"دخول العنقاء","icon":"flame","color":"#ff9564","price":450},
 {"id":"throne-entry","type":"entry","name":"دخول عرش المافيا","icon":"medal","color":"#cfadff","price":550}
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
