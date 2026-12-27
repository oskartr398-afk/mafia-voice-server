(function(root,factory){
  const rules=factory();
  if(typeof module==="object"&&module.exports)module.exports=rules;
  else root.MafiaProgressionRules=rules;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const MAX_LEVEL=120;
  const STYLE_LEVELS=Object.freeze({"classic": 1, "gold": 10, "aqua": 25, "crimson": 45, "titan": 60, "inferno": 75, "royal": 90, "dragon": 100, "storm": 110, "legendary": 120});
  const STYLE_NAMES=Object.freeze({"classic": "المجهول", "gold": "المحترف", "aqua": "النخبة", "crimson": "المهيمن", "titan": "الذي لا يُقهر", "inferno": "ملك الجحيم", "royal": "إمبراطور المافيا", "dragon": "الأسطورة الخالدة", "storm": "سيد الأساطير", "legendary": "عرش الخلود"});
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
  function cosmeticsFor(profile){
    const style=styleFor(profile?.xp);
    return {frameStyle:style,cardStyle:style,entryStyle:style};
  }
  function rankName(level){
    return STYLE_NAMES[styleFor(xpForLevel(level))];
  }
  function progressFor(xp){
    const points=normalizeXP(xp),level=levelOf(points),floor=xpForLevel(level),maxed=level===MAX_LEVEL;
    const next=maxed?floor:xpForLevel(level+1),needed=maxed?0:next-floor,earned=maxed?0:points-floor;
    return {level,maxLevel:MAX_LEVEL,xp:points,levelStart:floor,nextLevelXp:maxed?null:next,earned,needed,remaining:maxed?0:next-points,percent:maxed?100:Math.max(0,Math.min(100,earned/needed*100)),maxed,style:styleFor(points),rank:rankName(level)};
  }
  return Object.freeze({MAX_LEVEL,STYLE_LEVELS,STYLE_NAMES,xpForLevel,levelOf,styleFor,availableStyle,cosmeticsFor,progressFor,rankName});
});
