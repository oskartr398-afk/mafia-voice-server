"use strict";
const {itemById}=require("./city-rules");
const KINDS=["match","attendance","pact","trial"],DAY="((now() AT TIME ZONE 'Asia/Dubai')::date)";
const DATE=/^\d{4}-\d{2}-\d{2}$/,UUID=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isExtra=key=>KINDS.includes(key);
const cap=key=>key==="match"?3:1;
const boundary=d=>"(("+d+")::timestamp AT TIME ZONE 'Asia/Dubai')";
const range=(start)=>"finished_at>="+boundary(start)+" AND finished_at<"+boundary("("+start+")+1");
const trialItem=sku=>{const x=itemById(sku);return x&&["title","frame"].includes(x.type)?x:null;};
async function today(c){return (await c.query(`SELECT to_char(${DAY},'YYYY-MM-DD') AS day`)).rows[0].day;}
async function activeTrial(c,id){
 const {rows:[r]}=await c.query(`SELECT sku,category,expires_at AS "expiresAt" FROM aqua_extra_ad_awards
  WHERE player_id=$1 AND kind='trial' AND ended_at IS NULL AND expires_at>now()
  ORDER BY created_at DESC LIMIT 1`,[id]);
 return r||null;
}
async function effectiveEquipment(c,id){
 const {rows}=await c.query("SELECT category,sku FROM aqua_city_equipped WHERE player_id=$1",[id]);
 const data=Object.fromEntries(rows.filter(r=>itemById(r.sku)?.type===r.category).map(r=>[r.category,itemById(r.sku)]));
 const trial=await activeTrial(c,id),item=trialItem(trial?.sku);
 if(item&&item.type===trial.category)data[item.type]={...item,trial:true,trialExpiresAt:trial.expiresAt};
 return data;
}
async function endTrial(c,id,category){
 await c.query("UPDATE aqua_extra_ad_awards SET ended_at=now() WHERE player_id=$1 AND kind='trial' AND category=$2 AND ended_at IS NULL AND expires_at>now()",[id,category]);
}
async function expireTrials(c){
 const {rows}=await c.query("UPDATE aqua_extra_ad_awards SET ended_at=now() WHERE kind='trial' AND ended_at IS NULL AND expires_at<=now() RETURNING player_id");
 return [...new Set(rows.map(r=>r.player_id))];
}
async function getState(c,id,kind,requested,day){
 if(!isExtra(kind)||!DATE.test(day||""))return null;
 const a={kind,day,reference:requested||day,coins:0,xp:0,points:0,ready:false,claimed:false,pending:false,limit:cap(kind),used:0};
 const {rows:[n]}=await c.query("SELECT count(*)::int AS used FROM aqua_extra_ad_awards WHERE player_id=$1 AND kind=$2 AND day=$3",[id,kind,day]);
 a.used=Number(n.used)||0;
 const {rows:[p]}=await c.query("SELECT EXISTS(SELECT 1 FROM aqua_ad_attempts WHERE player_id=$1 AND purpose='extra' AND extra_kind=$2 AND tx_id IS NULL AND released_at IS NULL AND expires_at>now()) AS pending",[id,kind]);
 a.pending=!!p.pending;
 if(kind==="match"){
  if(requested&&!UUID.test(requested))return null;
  const {rows:[r]}=await c.query(`SELECT r.game_id::text AS reference,CASE WHEN r.won THEN 15 ELSE 8 END AS coins,
   EXISTS(SELECT 1 FROM aqua_extra_ad_awards a WHERE a.player_id=r.player_id AND a.kind='match' AND a.ref=r.game_id::text) AS claimed
   FROM aqua_results r WHERE r.player_id=$1 AND NOT r.abandoned AND ${range("$2::date")}
   AND ($3::uuid IS NULL OR r.game_id=$3::uuid)
   ORDER BY CASE WHEN EXISTS(SELECT 1 FROM aqua_extra_ad_awards a WHERE a.player_id=r.player_id AND a.kind='match' AND a.ref=r.game_id::text) THEN 1 ELSE 0 END,r.finished_at DESC LIMIT 1`,[id,day,requested||null]);
  if(r){a.reference=r.reference;a.coins=Number(r.coins);a.claimed=!!r.claimed;a.ready=!r.claimed&&a.used<a.limit;}
 }else if(kind==="attendance"){
  if(requested&&requested!==day)return null;
  const {rows:[r]}=await c.query("SELECT delta FROM aqua_city_ledger WHERE player_id=$1 AND ref=$2",[id,"daily-login:"+day]);
  a.coins=[5,25].includes(Number(r?.delta))?Number(r.delta):0;a.xp=25;a.claimed=a.used>=1;a.ready=a.coins>0&&!a.claimed;
 }else if(kind==="pact"){
  if(requested&&requested!==day)return null;
  a.points=10;a.claimed=a.used>=1;a.ready=!a.claimed;
 }else{
  const item=trialItem(requested);if(!item)return null;
  a.reference=item.id;a.activeTrial=await activeTrial(c,id);a.claimed=a.used>=1;
  const owned=await c.query("SELECT 1 FROM aqua_city_inventory WHERE player_id=$1 AND sku=$2",[id,item.id]);
  a.ready=!a.claimed&&!a.activeTrial&&!owned.rowCount;a.category=item.type;
 }
 return a;
}
async function status(c,id,kind,ref){return getState(c,id,kind,ref,await today(c));}
async function grantExtra(c,id,kind,ref,day){
 const s=await getState(c,id,kind,ref,day);
 if(!s?.ready)return null;
 const uniqueRef=kind==="match"?s.reference:day;
 const created=await c.query(`INSERT INTO aqua_extra_ad_awards(player_id,kind,ref,day,coins,xp,points,sku,category,expires_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $2='trial' THEN now()+interval '24 hours' ELSE NULL END)
  ON CONFLICT DO NOTHING RETURNING ref`,[id,kind,uniqueRef,day,s.coins,s.xp&&kind==="attendance"?s.xp:0,s.points,kind==="trial"?s.reference:null,kind==="trial"?s.category:null]);
 if(!created.rowCount)return null;
 if(s.coins)await c.query("INSERT INTO aqua_city_ledger(player_id,ref,delta) VALUES($1,$2,$3)",[id,"reward-ad:extra:"+kind+":"+uniqueRef,s.coins]);
 const payload={id};
 if(kind==="attendance"){const {rows:[r]}=await c.query("UPDATE aqua_players SET xp=xp+$2 WHERE id=$1 RETURNING xp",[id,s.xp]);payload.xp=r.xp;}
 if(kind==="trial"){ // Never overwrite the permanent inventory/equipment.
  payload.cityEquipped=await effectiveEquipment(c,id);
 }
 return payload;
}
module.exports={KINDS,isExtra,cap,today,status,getState,grantExtra,effectiveEquipment,activeTrial,endTrial,expireTrials,trialItem};
