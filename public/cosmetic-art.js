(function(root,factory){
 const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AquaCosmetics=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const styles=["classic","gold","aqua","crimson","titan","inferno","royal","dragon","storm","legendary"];
 const set=new Set(styles),owner="AQ-0B4A5585";
 const safe=value=>set.has(value)?value:"classic";
 const artStyle=(style,id)=>safe(style)==="legendary"&&id===owner?"founder":safe(style);
 // All level designs use the same physical artwork as the corresponding shop frame.
 // The owner's existing exclusive founder crest remains exclusive.
 const rankFrames=Object.freeze({classic:"bronze-frame",gold:"imperial-frame",aqua:"aqua-frame",crimson:"ruby-frame",titan:"steel-frame",inferno:"phoenix-frame",royal:"amethyst-frame",dragon:"obsidian-frame",storm:"storm-frame",legendary:"royal-frame"});
 const shopFrames=new Set([...Object.values(rankFrames),"silver-frame","emerald-frame"]);
 const isShopFrame=sku=>shopFrames.has(sku);
 function frameSku(style,id,shopFrame){
  if(isShopFrame(shopFrame))return shopFrame;
  return artStyle(style,id)==="founder"?null:rankFrames[safe(style)];
 }
 function frameAsset(style,id,shopFrame){
  const sku=frameSku(style,id,shopFrame);
  return sku?"/shop/"+sku+".webp":"/cosmetics/frame-founder.webp";
 }
 const asset=(kind,style,id)=>kind==="ring"?"/cosmetics/ring-"+artStyle(style,id)+".webp":frameAsset(style,id);
 function frameImage(doc,{style="classic",id,shopFrame,className=""}={}){
  const image=doc.createElement("img");
  image.className="aq-frame-preview-image"+(className?" "+className:"");
  image.alt="";image.decoding="async";image.loading="lazy";
  image.src=frameAsset(style,id,shopFrame);
  return image;
 }
 function layer(host,kind,url,enabled){
  let el=host.querySelector(":scope > .aq-cosmetic-"+kind);
  if(!enabled){el?.remove();return;}
  if(!el){el=host.ownerDocument.createElement("span");el.className="aq-cosmetic-layer aq-cosmetic-"+kind;el.setAttribute("aria-hidden","true");host.append(el);}
  if(el.dataset.asset!==url){el.dataset.asset=url;el.style.backgroundImage='url("'+url+'")';}
 }
 // Purchased and level frames, rendered by one shared implementation. Ring choices
 // remain independent and never change the selected frame or ownership.
 function mountFrame(host,{frameStyle="classic",id,shopFrame,showFrame=true,glow=true}={}){
  if(!host)return;
  host.classList.add("aq-cosmetic-host");
  // Remove any legacy shop-only overlay to prevent double frames on old screens.
  host.querySelector(":scope > .aq-city-frame-art")?.remove();
  host.querySelector(":scope > .aq-city-frame-glow")?.remove();
  const sku=frameSku(frameStyle,id,shopFrame),url=frameAsset(frameStyle,id,shopFrame);
  layer(host,"frame",url,showFrame);
  host.dataset.cosmeticFrame=showFrame?(sku||"founder"):"";
  const old=host.querySelector(":scope > .aq-cosmetic-frame-glow");
  const city=host.ownerDocument.defaultView?.AquaCity;
  if(!showFrame||!glow||!sku||!city?.frameGlow){old?.remove();return;}
  if(old?.dataset.sku===sku)return;
  old?.remove();const sheen=city.frameGlow(sku,"aq-cosmetic-frame-glow");
  if(sheen){sheen.dataset.sku=sku;host.append(sheen);}
 }
 function mount(host,{frameStyle="classic",ringStyle="classic",id,shopFrame,showFrame=true,showRing=true,glow=true}={}){
  if(!host)return;
  mountFrame(host,{frameStyle,id,shopFrame,showFrame,glow});
  layer(host,"ring",asset("ring",ringStyle,id),showRing);
  host.dataset.cosmeticRing=showRing?artStyle(ringStyle,id):"";
 }
 function title(node,style){if(node)node.dataset.cosmeticTitle=set.has(style)?style:"";}
 return {styles,safe,artStyle,asset,rankFrames,isShopFrame,frameSku,frameAsset,frameImage,mountFrame,mount,title};
});
