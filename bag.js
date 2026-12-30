"use strict";
// Wardrobe choices are cosmetic only. XP, purchased items and timed awards stay server-authoritative.
const {pool,transaction}=require("./database");
const {ITEMS,itemById}=require("./city-rules");
const {equipment}=require("./city");
const {endTrial}=require("./extra-rewards");
const {pactProfile}=require("./pact");
const {awardFor}=require("./tournament");
const rules=require("./public/progression-rules");
const {BAG_CATEGORIES,STYLE_LEVELS,STYLE_NAMES,availableStyle,bagSelections,cosmeticsFor}=rules;
const fields="id,xp,bag_frame,bag_ring,bag_title,bag_entry";
const icons={classic:"fingerprint",gold:"briefcase",aqua:"shield",crimson:"target",titan:"laurel",inferno:"flame",royal:"fedora",dragon:"lion",storm:"lightning",legendary:"medal"};
function bagModel(p,owned,equipped,award=null,pact=null){
 const verified=new Set(owned),bag=bagSelections(p),slots={};
 for(const category of BAG_CATEGORIES){
  const items=Object.entries(STYLE_LEVELS).filter(([style])=>availableStyle(style,p.xp)).map(([style,level])=>({id:"level:"+style,source:"level",style,name:STYLE_NAMES[style],level,icon:icons[style]}));
  items.push(...ITEMS.filter(item=>item.type===category&&verified.has(item.id)).map(item=>({...item,id:"shop:"+item.id,sku:item.id,source:"shop"})));
  const cityItem=category!=="ring"&&equipped[category];
  const active=cityItem&&verified.has(cityItem.id)?"shop:"+cityItem.id:bag["bag_"+category]?"level:"+bag["bag_"+category]:"auto";
  slots[category]={items,active,autoStyle:rules.styleFor(p.xp)};
 }
 return {level:rules.levelOf(p.xp),slots,award,pactMark:pact?.markTier||0};
}
function installBag(api,{route,fail,limited,notify,database=pool,transact=transaction,awardLookup=awardFor,pactLookup=pactProfile}){
 async function readModel(db,id,p){
  const [rows,equipped,award,pact]=await Promise.all([db.query("SELECT sku FROM aqua_city_inventory WHERE player_id=$1",[id]),equipment(db,id),awardLookup(db,id),pactLookup(db,id)]);
  return bagModel(p,rows.rows.map(x=>x.sku),equipped,award,pact);
 }
 async function member(db,id,lock=false){
  const q=await db.query("SELECT "+fields+" FROM aqua_players WHERE id=$1 AND login_name IS NOT NULL AND NOT suspended"+(lock?" FOR UPDATE":""),[id]);
  if(!q.rows.length)fail(401,"سجّل الدخول من جديد.");
  return q.rows[0];
 }
 api.get("/bag",route(async(req,res)=>{
  const id=req.session.profile.id;limited("bag:"+id,60,60000);
  res.json(await readModel(database,id,await member(database,id)));
 }));
 api.post("/bag/equip",route(async(req,res)=>{
  const id=req.session.profile.id;limited("bag-equip:"+id,40,60000);
  const {category,choice}=req.body||{};
  if(!BAG_CATEGORIES.includes(category)||typeof choice!=="string"||choice.length>64)fail(400,"اختيار غير صالح.");
  const fromLevel=choice.startsWith("level:"),fromShop=choice.startsWith("shop:"),style=fromLevel?choice.slice(6):null,item=fromShop?itemById(choice.slice(5)):null;
  if(choice!=="auto"&&!fromLevel&&(!item||item.type!==category))fail(400,"اختيار غير صالح.");
  if(fromShop&&(!item||item.type!==category))fail(400,"العنصر لا ينتمي لهذه الفئة.");
  const result=await transact(async c=>{
   const p=await member(c,id,true);
   if(category!=="ring")await endTrial(c,id,category);
   if(fromLevel&&!availableStyle(style,p.xp))fail(403,"هذا العنصر لم تكتسبه بعد.");
   if(fromShop){
    // The inventory FK and SELECT prevent another player's items or forged purchases.
    const q=await c.query("INSERT INTO aqua_city_equipped(player_id,category,sku) SELECT player_id,$2,sku FROM aqua_city_inventory WHERE player_id=$1 AND sku=$3 ON CONFLICT(player_id,category) DO UPDATE SET sku=EXCLUDED.sku",[id,category,item.id]);
    if(!q.rowCount)fail(403,"هذا العنصر غير موجود في حقيبتك.");
   }else if(category!=="ring"){
    await c.query("DELETE FROM aqua_city_equipped WHERE player_id=$1 AND category=$2",[id,category]);
   }
   // Category has already been whitelisted; every value remains parameterized.
   const updated=(await c.query("UPDATE aqua_players SET bag_"+category+"=$2 WHERE id=$1 RETURNING "+fields,[id,style])).rows[0];
   const cityEquipped=await equipment(c,id);
   return {bag:await readModel(c,id,updated),cosmetics:cosmeticsFor(updated),bagSelection:bagSelections(updated),cityEquipped};
  });
  notify(id,{type:"profile_changed",cosmetics:result.cosmetics,bagSelection:result.bagSelection,cityEquipped:result.cityEquipped});
  res.json(result.bag);
 }));
}
module.exports={bagModel,installBag};
