"use strict";
const {record}=require("./audit-log");
const DEFAULT="نعمل على تحديث مدينة أكوا. ستعود المباريات الجديدة قريباً.";
let state={enabled:false,message:DEFAULT,updatedAt:null};
function get(){return {...state};}
function from(row){return row?{enabled:row.enabled===true,message:row.message||DEFAULT,updatedAt:row.updated_at||null}:{enabled:false,message:DEFAULT,updatedAt:null};}
async function load(pool){if(pool)state=from((await pool.query("SELECT enabled,message,updated_at FROM aqua_maintenance WHERE singleton=true")).rows[0]);return get();}
async function change(transact,actor,enabled,message){const next=await transact(async c=>{const before=from((await c.query("SELECT enabled,message,updated_at FROM aqua_maintenance WHERE singleton=true FOR UPDATE")).rows[0]);const row=(await c.query("UPDATE aqua_maintenance SET enabled=$1,message=$2,updated_at=now() WHERE singleton=true RETURNING enabled,message,updated_at",[enabled,message||DEFAULT])).rows[0];await record(c,{actor,target:"maintenance",action:"maintenance",before:{enabled:before.enabled,message:before.message},after:{enabled:row.enabled,message:row.message}});return from(row);});state=next;return get();}
function blocks(type,reconnect=false){return state.enabled&&(["create_room","create_training","quick_match","join_official","join_champions","start_game","start_with_bots","restart"].includes(type)||(type==="join_room"&&!reconnect));}
module.exports={get,load,change,blocks,DEFAULT};
