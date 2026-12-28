(function(){
"use strict";
const PICKER_CLASS="aq-select-native";
const states=new WeakMap();
const isSelect=e=>e?.tagName==="SELECT";
const isEligible=s=>isSelect(s)&&!s.multiple&&s.size<=1&&!s.hidden&&s.getAttribute("aria-hidden")!=="true";
const emblemLabels={"♠":["الذئب","wolf"],"♛":["الأسد","lion"],"◆":["الغراب","raven"],"♜":["الصقر","eagle"]};
const languages={ar:"🇸🇦",en:"🇬🇧",tr:"🇹🇷",fr:"🇫🇷",de:"🇩🇪"};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
function labelFor(select){
 const explicit=select.getAttribute("aria-label");
 if(explicit)return explicit;
 const refs=select.getAttribute("aria-labelledby");
 if(refs){const label=refs.split(/\s+/).map(id=>document.getElementById(id)?.textContent||"").join(" ").trim();if(label)return label;}
 for(const label of select.labels||[]){
  const copy=label.cloneNode(true);copy.querySelectorAll("select,button,input,textarea").forEach(n=>n.remove());
  const text=copy.textContent.trim();if(text)return text;
 }
 return "اختر الخيار";
}
function presentation(select,option){
 if(!option)return {text:"اختر الخيار",icon:""};
 const text=option.label||option.textContent.trim();
 if(emblemLabels[option.value]){const [label,icon]=emblemLabels[option.value];return {text:label,icon:"aq:"+icon};}
 if(select.id==="cinemaLanguage")return {text,icon:languages[option.value]||""};
 return {text,icon:""};
}
function optionDisabled(o){return o.disabled||o.hidden||(o.parentElement?.tagName==="OPTGROUP"&&(o.parentElement.disabled||o.parentElement.hidden));}
function setRaw(element,value){
 // The existing language observer may translate the displayed text independently.
 if(element.dataset.aqRaw!==value){element.dataset.aqRaw=value;element.textContent=value;}
}
function setIcon(element,icon){const custom=icon.startsWith("aq:");const text=custom?"":icon;if(element.textContent!==text)element.textContent=text;if(custom)element.dataset.aqIcon=icon.slice(3);else delete element.dataset.aqIcon;if(element.hidden!==!icon)element.hidden=!icon;}
function sync(select){
 const state=states.get(select);if(!state)return;
 const {button,label,icon}=state,option=select.options[select.selectedIndex],p=presentation(select,option);
 setRaw(label,p.text);setIcon(icon,p.icon);
 const disabled=select.matches(":disabled")||!select.options.length;
 if(button.disabled!==disabled)button.disabled=disabled;
 if(button.hidden!==select.hidden)button.hidden=select.hidden;
}
let current=null,modal=null,modalTitle=null,optionsBox=null,closeButton=null;
function end(){
 const old=current;current=null;
 if(old){old.button.setAttribute("aria-expanded","false");if(old.button.isConnected&&!old.button.disabled&&!old.button.hidden)old.button.focus({preventScroll:true});}
}
function close(){
 if(modal?.open)modal.close();
 end();
}
function buildModal(){
 if(modal)return;
 modal=el("dialog","aq-select-modal");modal.id="aqSelectModal";
 modal.setAttribute("aria-labelledby","aqSelectHeading");
 const header=el("div","aq-select-header"),mark=el("span","aq-select-heading-mark");mark.dataset.aqIcon="custom";
 mark.setAttribute("aria-hidden","true");
 modalTitle=el("h2","aq-select-title");modalTitle.id="aqSelectHeading";
 closeButton=el("button","aq-select-close","×");closeButton.type="button";closeButton.setAttribute("aria-label","إغلاق");closeButton.addEventListener("click",close);
 header.append(mark,modalTitle,closeButton);
 optionsBox=el("div","aq-select-options");optionsBox.setAttribute("role","listbox");optionsBox.setAttribute("aria-labelledby","aqSelectHeading");
 modal.append(header,optionsBox);document.body.append(modal);
 modal.addEventListener("cancel",e=>{e.preventDefault();close();});
 modal.addEventListener("close",()=>{if(!modal.open)end();});
 modal.addEventListener("click",e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
 modal.addEventListener("keydown",e=>{
  if(!current)return;
  if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();return;}
  if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
  const rows=[...optionsBox.querySelectorAll("button:not(:disabled)")];if(!rows.length)return;
  let i=rows.indexOf(document.activeElement);
  if(e.key==="Home")i=0;else if(e.key==="End")i=rows.length-1;else if(e.key==="ArrowDown")i=(i+1)%rows.length;else i=(i<=0?rows.length:i)-1;
  e.preventDefault();rows[i].focus();
 });
}
function applyChoice(state,index,option){
 const {select}=state;if(current!==state||select.options[index]!==option||select.matches(":disabled")||optionDisabled(option))return;
 const changed=select.selectedIndex!==index;
 select.selectedIndex=index;
 close();sync(select);
 if(changed){select.dispatchEvent(new Event("input",{bubbles:true}));select.dispatchEvent(new Event("change",{bubbles:true}));}
 sync(select);
}
function open(state){
 if(!state.select.isConnected)return;
 sync(state.select);if(state.button.disabled||state.button.hidden)return;
 if(current)close();
 buildModal();current=state;state.button.setAttribute("aria-expanded","true");
 const select=state.select;
 modal.dir=select.closest("[dir]")?.dir||document.documentElement.dir||"rtl";
 setRaw(modalTitle,labelFor(select));
 const rows=[...select.options].map((o,i)=>{
  const p=presentation(select,o),row=el("button","aq-select-option");
  row.type="button";row.setAttribute("role","option");row.setAttribute("aria-selected",String(i===select.selectedIndex));row.disabled=optionDisabled(o);row.hidden=o.hidden||!!(o.parentElement?.tagName==="OPTGROUP"&&o.parentElement.hidden);
  const icon=el("span","aq-select-option-icon");setIcon(icon,p.icon);icon.setAttribute("aria-hidden","true");
  const label=el("span","aq-select-option-label",p.text);
  const tick=el("span","aq-select-indicator");tick.setAttribute("aria-hidden","true");row.append(icon,label,tick);
  row.addEventListener("click",()=>applyChoice(state,i,o));return row;
 });
 optionsBox.replaceChildren(...rows);
 modal.showModal();
 (rows[select.selectedIndex]?.disabled?null:rows[select.selectedIndex])?.focus({preventScroll:true});
 if(!optionsBox.contains(document.activeElement))(rows.find(r=>!r.disabled&&!r.hidden)||closeButton).focus({preventScroll:true});
 rows[select.selectedIndex]?.scrollIntoView({block:"nearest"});
}
function enhance(select){
 if(states.has(select)){const s=states.get(select);if(select.nextElementSibling!==s.button)select.after(s.button);sync(select);return;}
 if(!isEligible(select))return;
 const button=el("button","aq-select-trigger");button.type="button";button.setAttribute("aria-haspopup","dialog");button.setAttribute("aria-expanded","false");button.setAttribute("aria-controls","aqSelectModal");
 const icon=el("span","aq-select-trigger-icon"),label=el("span","aq-select-trigger-label"),arrow=el("span","aq-select-chevron");
 icon.setAttribute("aria-hidden","true");arrow.setAttribute("aria-hidden","true");
 button.append(icon,label,arrow);
 const state={select,button,label,icon};states.set(select,state);
 // Keep the original select as the source of truth for forms and all existing handlers.
 select.classList.add(PICKER_CLASS);select.tabIndex=-1;select.setAttribute("aria-hidden","true");
 select.after(button);button.addEventListener("click",()=>open(state));
 select.addEventListener("input",()=>sync(select));select.addEventListener("change",()=>sync(select));
 sync(select);
}
function scan(root=document){
 if(isSelect(root))enhance(root);
 if(root.querySelectorAll)for(const select of root.querySelectorAll("select"))enhance(select);
}
function refresh(select){if(isSelect(select))enhance(select);else scan(document);}
window.AquaSelect={refresh};
scan();
document.addEventListener("reset",e=>queueMicrotask(()=>scan(e.target)),true);
document.addEventListener("click",e=>{
 const label=e.target.closest?.("label");const state=label&&states.get(label.control);
 if(state&&!e.target.closest("button,input,textarea,select,a")){e.preventDefault();open(state);}
},true);
const observer=new MutationObserver(records=>{
 for(const r of records){
  if(r.type==="childList"){
   for(const node of r.addedNodes)if(node.nodeType===1)scan(node);
   for(const node of r.removedNodes)if(node.nodeType===1){const removed=isSelect(node)?[node]:[...node.querySelectorAll("select")];for(const s of removed)if(!s.isConnected)states.get(s)?.button.remove();}
   const select=isSelect(r.target)?r.target:r.target.closest?.("select");if(select)sync(select);
  }else if(r.type==="attributes"){
   const select=isSelect(r.target)?r.target:r.target.closest?.("select");
   if(select)enhance(select);
   else if(r.attributeName==="hidden"||r.attributeName==="disabled")scan(r.target);
  }else if(r.type==="characterData"){
   const select=r.target.parentElement?.closest("select");if(select)sync(select);
  }
 }
 if(current&&(!current.select.isConnected||!current.button.getClientRects().length))close();
});
observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","disabled","selected","label","value"]});
})();