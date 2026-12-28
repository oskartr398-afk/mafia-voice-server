"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../public/aqua-select.js"),"utf8");
function harness(){
 let doc,observer;
 class Event{constructor(type,opts={}){this.type=type;Object.assign(this,opts);}preventDefault(){this.defaultPrevented=true;}stopPropagation(){}}
 class E{
  constructor(tag){this.tagName=tag.toUpperCase();this.nodeType=1;this.children=[];this.attributes={};this.listeners={};this.dataset={};this.className="";this.hidden=false;this.disabled=false;this.selectedIndex=0;this.size=0;this.multiple=false;this.labels=[];this._text="";this.classList={add:n=>{this.className=(this.className+" "+n).trim();}};}
  get parentElement(){return this.parent||null;}
  get isConnected(){return this===doc?.body||!!this.parent?.isConnected;}
  get nextElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1]||null;}
  get options(){return this.children.flatMap(c=>c.tagName==="OPTGROUP"?c.children:[c]).filter(c=>c.tagName==="OPTION");}
  get label(){return this.getAttribute("label")||this.textContent;}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join("");}
  set textContent(v){this._text=String(v);this.children=[];}
  get value(){return this.tagName==="SELECT"?this.options[this.selectedIndex]?.value||"":this._value||"";}
  set value(v){if(this.tagName==="SELECT")this.selectedIndex=this.options.findIndex(c=>c.value===v);else this._value=v;}
  setAttribute(k,v){this.attributes[k]=String(v);}
  getAttribute(k){return this.attributes[k]??null;}
  append(...n){n.forEach(c=>{c.remove();c.parent=this;this.children.push(c);});}
  after(n){n.remove();n.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this)+1,0,n);}
  remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
  replaceChildren(...n){this.children.slice().forEach(c=>c.remove());this.append(...n);}
  querySelectorAll(q){return this.children.flatMap(c=>[...(q==="select"&&c.tagName==="SELECT"||q==="button:not(:disabled)"&&c.tagName==="BUTTON"&&!c.disabled?[c]:[]),...c.querySelectorAll(q)]);}
  closest(q){if(q==="select"&&this.tagName==="SELECT"||q==="[dir]"&&this.dir)return this;return this.parent?.closest(q)||null;}
  matches(q){return q===":disabled"&&this.disabled;}
  focus(){doc.activeElement=this;}
  contains(e){return this===e||this.children.some(c=>c.contains(e));}
  getClientRects(){return this.hidden?[]:[{}];}
  scrollIntoView(){}
  addEventListener(type,f){(this.listeners[type]||=[]).push(f);}
  dispatchEvent(e){e.target??=this;for(const f of this.listeners[e.type]||[])f(e);return true;}
  click(){if(!this.disabled)this.dispatchEvent(new Event("click"));}
  showModal(){this.open=true;}
  close(){this.open=false;this.dispatchEvent(new Event("close"));}
 }
 const body=new E("body");
 doc={body,documentElement:{dir:"rtl"},activeElement:null,createElement:t=>new E(t),querySelectorAll:q=>body.querySelectorAll(q),getElementById:id=>{function find(e){return e.id===id?e:e.children.map(find).find(Boolean);}return find(body);},addEventListener:(type,f)=>body.addEventListener(type,f)};
 const window={};
 const s=(id,values,attrs={})=>{const e=new E("select");e.id=id;Object.assign(e,attrs);for(const [value,text] of values){const o=new E("option");o.value=value;o.textContent=text;e.append(o);}body.append(e);return e;};
 const language=s("cinemaLanguage",[["ar","العربية"],["en","English"]]),hidden=s("aqLanguage",[["ar","العربية"]],{hidden:true}),seats=s("maxPlayers",[["6","6"]]);seats.setAttribute("aria-hidden","true");
 language.setAttribute("aria-label","لغة اللعبة");
 vm.runInNewContext(source,{document:doc,window,Event,queueMicrotask,MutationObserver:class{constructor(cb){observer=cb;}observe(){}}});
 const modal=()=>doc.getElementById("aqSelectModal"),rows=()=>modal().children[1].children;
 return {doc,window,language,hidden,seats,s,modal,rows,observe:records=>observer(records),Event};
}
test("cinema language uses an in-game control, changes the real select, and dispatches input/change exactly once",()=>{
 const h=harness(),s=h.language,button=s.nextElementSibling;let changes=0,inputs=0;
 s.addEventListener("change",()=>changes++);s.addEventListener("input",()=>inputs++);
 assert.match(s.className,/aq-select-native/);assert.equal(button.tagName,"BUTTON");assert.equal(button.type,"button");
 button.click();assert.equal(h.modal().open,true);assert.equal(h.rows()[0].getAttribute("aria-selected"),"true");
 h.rows()[1].click();assert.equal(s.value,"en");assert.equal(changes,1);assert.equal(inputs,1);assert.equal(h.modal().open,false);assert.match(button.textContent,/English/);
 button.click();h.rows()[1].click();assert.equal(changes,1);
 s.value="ar";h.window.AquaSelect.refresh(s);assert.match(button.textContent,/العربية/);
});
test("existing custom controls stay intact and dynamically inserted family selections get a themed picker",()=>{
 const h=harness();assert.doesNotMatch(h.hidden.className,/aq-select-native/);assert.doesNotMatch(h.seats.className,/aq-select-native/);
 const emblem=h.s("emblem",[["♠","♠"],["♛","♛"],["◆","◆"]]);emblem.setAttribute("aria-label","شعار العائلة");emblem.options[2].disabled=true;
 h.observe([{type:"childList",addedNodes:[emblem],removedNodes:[],target:h.doc.body}]);
 const button=emblem.nextElementSibling;assert.match(button.textContent,/الذئب/);assert.equal(button.children[0].dataset.aqIcon,"wolf");button.click();
 assert.equal(h.rows()[2].disabled,true);h.rows()[2].click();assert.equal(emblem.value,"♠");
 h.rows()[1].click();assert.equal(emblem.value,"♛");assert.match(button.textContent,/الأسد/);assert.equal(button.children[0].dataset.aqIcon,"lion");
 button.click();h.modal().dispatchEvent(new h.Event("cancel"));assert.equal(h.modal().open,false);assert.equal(emblem.value,"♛");
 emblem.remove();h.observe([{type:"childList",addedNodes:[],removedNodes:[emblem],target:h.doc.body}]);assert.equal(button.isConnected,false);
});
test("picker styles are loaded on the real game page and support submits via its explicit submit button",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8"),css=fs.readFileSync(path.join(__dirname,"../public/aqua-select.css"),"utf8"),support=fs.readFileSync(path.join(__dirname,"../public/support.js"),"utf8");
 assert.match(html,/aqua-select\.js\?v=brand-v1/);assert.match(html,/s\.addEventListener\('change',sync\)/);assert.match(html,/aqua-select\.css\?v=1/);
 assert.match(css,/select\.aq-select-native\{display:none!important\}/);assert.match(css,/\.aq-select-modal::backdrop\{background:#02070bd4\}/);
 assert.match(support,/form\.querySelector\('button\[type="submit"\]'\)/);assert.doesNotMatch(support,/form\.querySelector\('button'\)/);
});
