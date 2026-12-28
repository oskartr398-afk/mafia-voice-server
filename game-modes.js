"use strict";
const {levelOf}=require("./public/progression-rules");
const MODES={
 classic:{name:"الكلاسيكي",min:1,discussion:60,vote:35,defense:30},
 quick:{name:"المباراة السريعة",min:1,discussion:25,vote:15,defense:15},
 pro:{name:"وضع المحترفين",min:15,discussion:45,vote:25,defense:20,full:true},
 chaos:{name:"ليلة الفوضى",min:45,discussion:60,vote:35,defense:30},
 official:{name:"البطولة الرسمية",min:1,discussion:45,vote:25,defense:20,full:true},
 champions:{name:"مجلس الأبطال",min:1,lounge:true}
};
const EVENTS={
 ceasefire:{label:"هدنة المدينة",description:"تتوقف ضربة المافيا لهذه الليلة فقط؛ القناص والطبيب يحتفظان بأدوارهما."},
 extra_night:{label:"ساعة الظلال",description:"وقت إضافي قدره 8 ثوانٍ لكل مهمة ليلية."},
 fast_vote:{label:"نداء الطوارئ",description:"التصويت في هذا النهار 18 ثانية فقط."},
 long_talk:{label:"مجلس المدينة",description:"لكل متحدث 75 ثانية خلال هذا النهار."},
 short_talk:{label:"ليلة الصمت",description:"لكل متحدث 30 ثانية خلال هذا النهار."}
};
const mode=value=>Object.hasOwn(MODES,value)?value:"classic";
const ordinary=value=>["classic","quick","pro","chaos"].includes(value);
function allowed(value,xp){return ordinary(value)&&levelOf(xp)>=MODES[value].min;}
function chooseEvent(previous,random){const options=Object.keys(EVENTS).filter(x=>x!==previous);return options[random(options.length)];}
function seconds(room,nightDefault,env=process.env){
 const m=mode(room.settings?.mode),config=MODES[m],event=room.chaosEvent;
 if(room.phase==="night"){
  if(room.nightStep==="meeting")return 10;
  if(Number(env.MAFIA_NIGHT_STAGE_SECONDS)>0)return nightDefault;
  return nightDefault+(m==="chaos"&&event==="extra_night"?8:0);
 }
 if(room.phase==="discussion"){
  if(Number(env.MAFIA_DISCUSSION_SECONDS)>0)return Math.max(1,Math.min(180,Number(env.MAFIA_DISCUSSION_SECONDS)));
  return m==="chaos"&&event==="long_talk"?75:m==="chaos"&&event==="short_talk"?30:config.discussion||60;
 }
 if(room.phase==="defense")return Number(env.MAFIA_DEFENSE_SECONDS)>0?Math.max(1,Math.min(30,Number(env.MAFIA_DEFENSE_SECONDS))):config.defense||30;
 if(room.phase==="day")return m==="chaos"&&event==="fast_vote"?18:room.settings?.daySeconds||config.vote||35;
 return room.settings?.daySeconds||35;
}
module.exports={MODES,EVENTS,mode,ordinary,allowed,chooseEvent,seconds};
