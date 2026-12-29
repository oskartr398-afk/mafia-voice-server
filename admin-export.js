"use strict";
const {publicIdFor}=require("./identity"),{levelOf}=require("./public/progression-rules");
function cell(value){let text=String(value??"");if(typeof value!=="number"&&/^\s*[=+\-@\t\r\n]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
function playersCsv(rows){const lines=[["معرّف اللاعب","الاسم","المستوى","XP","انتصارات","خسائر","الحالة"]];for(const p of rows)lines.push([publicIdFor(p.id),p.name,levelOf(p.xp),p.xp,p.wins,p.losses,p.delete_after?"بانتظار الحذف":p.suspended?"موقوف":p.play_banned?"محظور من اللعب":"نشط"]);return "\ufeff"+lines.map(r=>r.map(cell).join(",")).join("\r\n")+"\r\n";}
module.exports={cell,playersCsv};
