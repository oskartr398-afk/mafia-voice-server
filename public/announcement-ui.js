(function(root,factory){
"use strict";
const create=factory();
if(typeof module==="object"&&module.exports)module.exports=create;
else root.createAquaAnnouncement=create;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const duration=25000;
 return function createAnnouncement({show,hide,isVisible,acknowledge,progress=()=>{},now=()=>performance.now()}){
  let item=null,elapsed=0,last=null,epoch=0,pending=false,retryAt=0;
  const readHere=new Set();
  function clear(){item=null;elapsed=0;last=null;pending=false;retryAt=0;epoch++;hide();}
  function present(next){
   if(!next?.body||next.id==null){clear();return;}
   const id=String(next.id);
   if(readHere.has(id))return;
   if(item&&String(item.id)===id)return;
   epoch++;item=next;elapsed=0;last=null;pending=false;retryAt=0;show(next);progress(0);
  }
  async function tick(){
   const t=now();
   if(!item||!isVisible()){last=null;return;}
   if(last!==null)elapsed=Math.min(duration,elapsed+Math.max(0,Math.min(t-last,500)));
   last=t;progress(elapsed/duration);
   if(elapsed<duration||pending||t<retryAt)return;
   const id=String(item.id),generation=epoch;pending=true;
   try{
    const result=await acknowledge(id);
    if(generation!==epoch)return;
    readHere.add(id);clear();present(result?.announcement);
   }catch{
    if(generation===epoch){pending=false;retryAt=now()+3000;last=null;}
   }
  }
  return {present,tick,pause(){last=null;},reset(){readHere.clear();clear();}};
 };
});
