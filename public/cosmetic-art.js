(function(root,factory){
 const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AquaCosmetics=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const styles=["classic","gold","aqua","crimson","titan","inferno","royal","dragon","storm","legendary"];
 const set=new Set(styles),owner="AQ-0B4A5585";
 const safe=value=>set.has(value)?value:"classic";
 const artStyle=(style,id)=>safe(style)==="legendary"&&id===owner?"founder":safe(style);
 const asset=(kind,style,id)=>"/cosmetics/"+(kind==="ring"?"ring":"frame")+"-"+artStyle(style,id)+".webp";
 function layer(host,kind,style,id,enabled){
  if(!host)return;
  let el=host.querySelector(":scope > .aq-cosmetic-"+kind);
  if(!enabled){el?.remove();return;}
  if(!el){el=host.ownerDocument.createElement("span");el.className="aq-cosmetic-layer aq-cosmetic-"+kind;el.setAttribute("aria-hidden","true");host.append(el);}
  const url=asset(kind,style,id);
  if(el.dataset.asset!==url){el.dataset.asset=url;el.style.backgroundImage='url("'+url+'")';}
 }
 // Equipped frames and rings are independent. Store cosmetics keep priority over rank frames.
 function mount(host,{frameStyle="classic",ringStyle="classic",id,shopFrame,showFrame=true,showRing=true}={}){
  if(!host)return;
  host.classList.add("aq-cosmetic-host");
  layer(host,"frame",frameStyle,id,showFrame&&!shopFrame);
  layer(host,"ring",ringStyle,id,showRing);
  host.dataset.cosmeticFrame=showFrame&&!shopFrame?artStyle(frameStyle,id):"";
  host.dataset.cosmeticRing=showRing?artStyle(ringStyle,id):"";
 }
 function title(node,style){if(node)node.dataset.cosmeticTitle=set.has(style)?style:"";}
 return {styles,safe,artStyle,asset,mount,title};
});
