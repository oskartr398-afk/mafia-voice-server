(function(root,factory){
  const rules=factory();
  if(typeof module==="object"&&module.exports)module.exports=rules;
  else root.MafiaProgressionRules=rules;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const MAX_LEVEL=120;
  const STYLE_LEVELS=Object.freeze({"classic": 1, "gold": 10, "aqua": 25, "crimson": 45, "titan": 60, "inferno": 75, "royal": 90, "dragon": 100, "storm": 110, "legendary": 120});
  const STYLE_NAMES=Object.freeze({"classic":"الوافد","gold":"رجل العائلة","aqua":"المحترف الميداني","crimson":"قائد الحي","titan":"رئيس العصابة","inferno":"صاحب النفوذ","royal":"العرّاب","dragon":"زعيم المدينة","storm":"سيد الإمبراطورية","legendary":"أسطورة المافيا"});
  const thresholds=[0,0];
  for(let level=1;level<MAX_LEVEL;level++){
    const d=level-45;
    const cost=level<45?100:500+40*d+d*d;
    thresholds[level+1]=thresholds[level]+cost;
  }
  function normalizeXP(xp){const v=Number(xp);return Number.isFinite(v)?Math.max(0,Math.floor(v)):0;}
  function xpForLevel(level){
    const n=Number(level);
    return thresholds[Math.min(MAX_LEVEL,Math.max(1,Number.isFinite(n)?Math.floor(n):1))];
  }
  function levelOf(xp){
    const points=normalizeXP(xp);
    let low=1,high=MAX_LEVEL;
    while(low<high){const mid=Math.ceil((low+high)/2);if(thresholds[mid]<=points)low=mid;else high=mid-1;}
    return low;
  }
  function styleFor(xp){
    const level=levelOf(xp);
    return Object.keys(STYLE_LEVELS).filter(style=>STYLE_LEVELS[style]<=level).at(-1)||"classic";
  }
  function availableStyle(style,xp){return typeof style==="string"&&Object.hasOwn(STYLE_LEVELS,style)&&levelOf(xp)>=STYLE_LEVELS[style];}
  const BAG_CATEGORIES=Object.freeze(["frame","ring","title","entry"]);
  function bagSelections(profile){
    return Object.fromEntries(BAG_CATEGORIES.map(key=>["bag_"+key,availableStyle(profile?.["bag_"+key],profile?.xp)?profile["bag_"+key]:null]));
  }
  function cosmeticsFor(profile){
    const style=styleFor(profile?.xp),bag=bagSelections(profile);
    const base={frameStyle:bag.bag_frame||style,cardStyle:style,entryStyle:bag.bag_entry||style};
    // Legacy clients/data still get the original defaults; explicit wardrobe state is independent.
    if(BAG_CATEGORIES.some(key=>Object.hasOwn(profile||{},"bag_"+key))){
      base.ringStyle=bag.bag_ring||style;
      base.titleStyle=bag.bag_title;
    }
    return base;
  }
  function rankName(level){
    return STYLE_NAMES[styleFor(xpForLevel(level))];
  }
  function progressFor(xp){
    const points=normalizeXP(xp),level=levelOf(points),floor=xpForLevel(level),maxed=level===MAX_LEVEL;
    const next=maxed?floor:xpForLevel(level+1),needed=maxed?0:next-floor,earned=maxed?0:points-floor;
    return {level,maxLevel:MAX_LEVEL,xp:points,levelStart:floor,nextLevelXp:maxed?null:next,earned,needed,remaining:maxed?0:next-points,percent:maxed?100:Math.max(0,Math.min(100,earned/needed*100)),maxed,style:styleFor(points),rank:rankName(level)};
  }
  return Object.freeze({MAX_LEVEL,STYLE_LEVELS,STYLE_NAMES,xpForLevel,levelOf,styleFor,availableStyle,BAG_CATEGORIES,bagSelections,cosmeticsFor,progressFor,rankName});
});
