(function(){
 "use strict";
 const ASSET="/profile-avatars.webp",COLS=3,ROWS=4;
 const node=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e;};
 const action=(label,fn,cls)=>{const b=node("button",label,cls);b.type="button";b.onclick=fn;return b;};
 const position=index=>[(index%COLS)*100/(COLS-1),Math.floor(index/COLS)*100/(ROWS-1)];
 function tile(index){const e=node("span",undefined,"aq-avatar-preset-art");e.style.backgroundPosition=position(index).map(n=>n+"%").join(" ");return e;}
 async function asJPEG(index){
  if(!Number.isInteger(index)||index<0||index>=COLS*ROWS)throw new Error("اختر صورة صالحة.");
  const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error("تعذر تحميل الصور. حاول مجدداً."));img.src=ASSET;});
  const w=img.naturalWidth/COLS,h=img.naturalHeight/ROWS,canvas=document.createElement("canvas");canvas.width=canvas.height=128;
  const d=Math.min(w,h),x=(index%COLS)*w+(w-d)/2,y=Math.floor(index/COLS)*h+(h-d)/2;
  canvas.getContext("2d").drawImage(img,x,y,d,d,0,0,128,128);const webp=canvas.toDataURL("image/webp",.82);return webp.startsWith("data:image/webp;")?webp:canvas.toDataURL("image/jpeg",.82);
 }
 window.createAquaAvatarGallery=function({getProfile,saveAvatar,pickFile,toast}){
  const dialog=node("dialog",undefined,"aq-avatar-gallery");dialog.setAttribute("aria-label","اختيار الصورة الشخصية");
  const head=node("header",undefined,"aq-avatar-gallery-head");head.append(node("h2","صورتك الشخصية"),action("إغلاق",()=>{if(!busy)dialog.close();},"aq-avatar-close"));
  const intro=node("p","اختر صورتك من شخصيات المدينة، أو من معرض هاتفك.","aq-avatar-intro");
  const tabs=node("div",undefined,"aq-avatar-tabs");tabs.setAttribute("aria-label","مجموعة الصور");let group=0,selected=null,busy=false,account=null,choices=[];
  const mafia=action("المافيا",()=>{if(!busy){group=0;paint();}},"aq-avatar-tab"),town=action("الصالحين",()=>{if(!busy){group=1;paint();}},"aq-avatar-tab");tabs.append(mafia,town);
  const grid=node("div",undefined,"aq-avatar-preset-grid");grid.setAttribute("aria-label","الصور الجاهزة");
  const info=node("p","اختيار الصورة تجميلي ولا يكشف دورك داخل المباراة.","aq-avatar-intro");
  const footer=node("div",undefined,"aq-avatar-footer"),save=action("حفظ الصورة",apply,"aq-avatar-save"),gallery=action("اختيار من معرض الهاتف",()=>{if(busy)return;dialog.close();pickFile();},"aq-avatar-upload");
  const status=node("p","","aq-avatar-status");status.setAttribute("role","status");status.setAttribute("aria-live","polite");footer.append(save,gallery);
  dialog.append(head,intro,tabs,grid,info,status,footer);document.body.append(dialog);
  dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
  function controls(){
   mafia.disabled=town.disabled=gallery.disabled=busy;save.disabled=busy||selected===null;save.textContent=busy?"جاري الحفظ…":"حفظ الصورة";
   for(const b of choices){b.disabled=busy;b.setAttribute("aria-pressed",String(Number(b.dataset.avatarIndex)===selected));}
  }
  function paint(){
   mafia.setAttribute("aria-pressed",String(group===0));town.setAttribute("aria-pressed",String(group===1));dialog.dataset.group=String(group);
   grid.replaceChildren();choices=[];
   for(let i=group*6;i<group*6+6;i++){
    const b=action("",()=>{if(!busy){selected=i;status.textContent="تم تحديد الصورة. اضغط حفظ الصورة.";controls();}},"aq-avatar-choice");
    b.dataset.avatarIndex=String(i);b.setAttribute("aria-label",(group===0?"شخصية مافيا ":"شخصية من الصالحين ")+(i%6+1));
    const check=node("span","✓","aq-avatar-check");check.setAttribute("aria-hidden","true");b.append(tile(i),check);grid.append(b);choices.push(b);
   }
   controls();
  }
  async function apply(){
   if(busy||selected===null)return;
   if(getProfile()?.id!==account){dialog.close();return toast("سجّل الدخول من جديد.");}
   busy=true;controls();status.textContent="جاري حفظ الصورة على حسابك…";
   try{const avatar=await asJPEG(selected);if(getProfile()?.id!==account)throw Error("تم تغيير الحساب.");await saveAvatar(avatar,account);if(dialog.open)dialog.close();}
   catch(e){status.textContent=e.message||"تعذر حفظ الصورة.";}finally{busy=false;controls();}
  }
  function open(){
   const profile=getProfile();if(!profile?.registered)return toast("سجّل الدخول أولاً.");
   if(busy||dialog.open)return;account=profile.id;selected=null;group=0;status.textContent="";paint();dialog.showModal();
  }
  return {open,close(){if(!busy&&dialog.open)dialog.close();}};
 };
})();
