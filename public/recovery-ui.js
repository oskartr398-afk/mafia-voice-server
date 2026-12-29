"use strict";
(function(root){
 const labels={pending:"بانتظار الإدارة",approved:"وافقَت الإدارة",rejected:"تم رفض الطلب",expired:"انتهت الصلاحية",used:"تم استرداد الحساب",cancelled:"تم إلغاء الطلب"};
 const format=at=>at?new Date(at).toLocaleString(document.documentElement.lang||"ar"):"";
 function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
 async function copyField(input,status){
   if(!input.value)return;
   try{await navigator.clipboard.writeText(input.value);status("تم النسخ. احتفظ به في مكان آمن.");}
   catch{input.focus();input.select();status("حدد النص وانسخه يدوياً.");}
 }
 function install({request,getProfile,onReset}){
   const el=id=>document.getElementById(id),dialog=el("recoveryDialog"),account=el("accountSettingsDialog");
   const status=message=>{el("recoveryMessage").textContent=message||"";};
   let version=0,keyVersion=0,keyConfigured=false;
   function clearToken(){
     el("recoveryResetForm").reset();el("recoveryResetForm").hidden=true;el("recoveryTokenExpiry").textContent="";
     el("recoveryClaimForm").reset();el("recoveryClaimForm").hidden=true;
   }
   function screen(active){
     el("recoveryNewView").hidden=active!=="new";el("recoveryTrackView").hidden=active!=="track";
     el("recoveryNewTab").setAttribute("aria-pressed",String(active==="new"));el("recoveryTrackTab").setAttribute("aria-pressed",String(active==="track"));
   }
   function renderState(data){
     el("recoveryStatusCard").hidden=false;el("recoveryState").textContent=labels[data.status]||"حالة غير معروفة";
     el("recoveryExpiry").textContent=data.expiresAt?"الصلاحية: "+format(data.expiresAt):"";
     clearToken();el("recoveryClaimForm").hidden=data.status!=="approved";
   }
   function closeSecrets(){
     version++;el("recoveryRequestForm").reset();el("recoveryStatusForm").reset();clearToken();
     el("recoveryStatusCard").hidden=true;status("");screen("new");
   }
   dialog.addEventListener("close",closeSecrets);
   el("recoveryClose").onclick=()=>dialog.close();
   el("forgotPasswordBtn").onclick=()=>{
     if(getProfile()?.registered)return;closeSecrets();
     const name=el("welcomeName").value.trim();if(name&&!/^AQ-/i.test(name))el("recoveryName").value=name;
     else if(name)el("recoveryPlayerId").value=name;
     dialog.showModal();
   };
   el("recoveryNewTab").onclick=()=>{screen("new");status("");clearToken();};
   el("recoveryTrackTab").onclick=()=>{screen("track");status("");};
   el("copyRecoveryReceipt").onclick=()=>copyField(el("recoveryReceipt"),status);
   el("recoveryReceipt").addEventListener("input",()=>{version++;el("recoveryStatusCard").hidden=true;clearToken();});
   async function run(button,work){
     if(button.disabled||!dialog.open)return;
     const seq=version;button.disabled=true;status("جارٍ التنفيذ…");
     try{const result=await work();if(dialog.open&&seq===version)result?.();}
     catch(e){if(dialog.open&&seq===version)status(e.message||"تعذّر تنفيذ الطلب.");}
     finally{button.disabled=false;}
   }
   el("recoveryRequestForm").onsubmit=e=>{
     e.preventDefault();const values={name:el("recoveryName").value.trim(),id:el("recoveryPlayerId").value.trim(),key:el("recoveryProof").value.trim()};
     el("recoveryProof").value="";
     run(el("recoverySend"),async()=>{const data=await request("recovery/request",values);return()=>{
       el("recoveryReceipt").value=data.receipt;screen("track");renderState(data);status("تم إرسال طلب موثّق. احفظ رقم المتابعة الآن، ثم راجع الحالة بعد موافقة الإدارة.");
     };});
   };
   el("recoveryStatusForm").onsubmit=e=>{
     e.preventDefault();const receipt=el("recoveryReceipt").value.trim();
     run(el("recoveryCheck"),async()=>{const data=await request("recovery/status",{receipt});return()=>{renderState(data);status("");};});
   };
   el("recoveryClaimForm").onsubmit=e=>{
     e.preventDefault();const receipt=el("recoveryReceipt").value.trim(),key=el("recoveryClaimKey").value.trim();el("recoveryClaimKey").value="";
     run(el("recoveryClaim"),async()=>{const data=await request("recovery/token",{receipt,key});return()=>{
       el("recoveryResetForm").hidden=false;el("recoveryResetToken").value=data.token;el("recoveryTokenExpiry").textContent="الرمز صالح حتى "+format(data.expiresAt);status("تم استلام الرمز. اختر كلمة مرور جديدة قبل انتهاء صلاحيته.");
     };});
   };
   el("recoveryResetForm").onsubmit=e=>{
     e.preventDefault();const receipt=el("recoveryReceipt").value.trim(),token=el("recoveryResetToken").value.trim(),newPassword=el("recoveryNewPassword").value;
     if(newPassword!==el("recoveryConfirmPassword").value){status("تأكيد كلمة المرور غير مطابق.");return;}
     el("recoveryNewPassword").value="";el("recoveryConfirmPassword").value="";
     run(el("recoveryReset"),async()=>{await request("recovery/reset",{receipt,token,newPassword});return()=>{dialog.close();onReset();};});
   };
   const keyStatus=msg=>{el("recoveryKeyStatus").textContent=msg;};
   function clearKey(){keyVersion++;el("recoveryKeyForm").reset();el("recoveryKeyValue").value="";el("recoveryKeyResult").hidden=true;}
   account.addEventListener("close",clearKey);
   async function refreshKey(){
     clearKey();const seq=keyVersion,p=getProfile();
     el("recoveryKeySection").hidden=!p?.registered||p.id==="AQ-0B4A5585";if(el("recoveryKeySection").hidden)return;
     el("createRecoveryKey").disabled=true;
     keyStatus("جارٍ التحقق من حالة المفتاح…");
     try{const data=await request("account/recovery-key");if(seq!==keyVersion||!account.open)return;
       keyConfigured=data.configured;el("createRecoveryKey").textContent=keyConfigured?"إنشاء مفتاح بديل":"إنشاء مفتاح استرداد";
       keyStatus(keyConfigured?"لديك مفتاح استرداد. استبداله يلغي المفتاح والطلبات القديمة.":"احتفظ بمفتاح الاسترداد في مكان آمن قبل أن تفقد وصولك إلى الحساب.");
     }catch(e){if(seq===keyVersion&&account.open)keyStatus(e.message);}
     finally{if(seq===keyVersion)el("createRecoveryKey").disabled=false;}
   }
   el("copyRecoveryKey").onclick=()=>copyField(el("recoveryKeyValue"),keyStatus);
   el("recoveryKeyForm").onsubmit=async e=>{
     e.preventDefault();const button=el("createRecoveryKey"),p=getProfile();if(button.disabled||!p?.registered)return;
     if(keyConfigured&&!window.confirm("استبدال مفتاح الاسترداد؟ سيتم إلغاء المفتاح والطلبات السابقة."))return;
     const password=el("recoveryKeyPassword").value,seq=keyVersion;el("recoveryKeyPassword").value="";button.disabled=true;keyStatus("جارٍ إنشاء المفتاح…");
     try{const data=await request("account/recovery-key",{password});if(seq!==keyVersion||!account.open||getProfile()?.id!==p.id)return;
       keyConfigured=true;el("recoveryKeyValue").value=data.key;el("recoveryKeyResult").hidden=false;button.textContent="إنشاء مفتاح بديل";keyStatus("تم إنشاء المفتاح. لن يظهر مجدداً بعد إغلاق النافذة.");
     }catch(e){if(seq===keyVersion&&account.open)keyStatus(e.message);}
     finally{if(seq===keyVersion)button.disabled=false;}
   };
   return {refreshKey,clearKey};
 }
 function installAdmin({parent,anchor,api,isOwner}){
   const button=node("button","طلبات استرداد الحسابات");button.type="button";anchor.after(button);
   const dialog=node("dialog");dialog.className="aq-admin-dialog aq-admin-recovery";dialog.dir="rtl";dialog.setAttribute("aria-label","طلبات استرداد الحسابات");
   const header=node("header"),heading=node("h2","استرداد الحسابات"),close=node("button","إغلاق"),info=node("p","طلبات أصحاب مفاتيح الاسترداد الموثّقة فقط. وافق بعد المراجعة؛ اللاعب يستلم الرمز على واجهة المتابعة ولا تعرض الإدارة أية مفاتيح أو كلمات مرور.");
   const field=node("label","كلمة مرور المالك لتأكيد القرار"),password=node("input");password.type="password";password.autocomplete="current-password";password.maxLength=128;field.append(password);
   const status=node("p");status.setAttribute("role","status");status.className="aq-admin-status";
   const list=node("div"),paging=node("div"),prev=node("button","السابق"),next=node("button","التالي"),refresh=node("button","تحديث");paging.className="aq-admin-paging";paging.append(prev,refresh,next);header.append(heading,close);dialog.append(header,info,field,status,list,paging);document.body.append(dialog);
   let page=0,generation=0,busy=false;
   async function load(){
     if(!dialog.open||!isOwner())return;const seq=++generation;status.textContent="جارٍ تحميل الطلبات…";prev.disabled=next.disabled=true;list.replaceChildren();
     try{const data=await api("recovery?page="+page);if(!dialog.open||!isOwner()||seq!==generation)return;
       status.textContent="";if(!data.requests.length)list.append(node("p","لا توجد طلبات في هذه الصفحة."));
       for(const r of data.requests){
         const row=node("article");row.className="aq-admin-player";row.append(node("strong",r.name),node("small",r.playerId+" · "+(labels[r.status]||r.status)),node("small","تم إثبات الملكية بمفتاح استرداد محفوظ مسبقاً"),node("small","أُرسل: "+format(r.createdAt)),node("small","الصلاحية: "+format(r.expiresAt)));
         if(r.status==="pending"){
           const actions=node("div");actions.className="aq-admin-actions";
           for(const [action,label] of [["approve","موافقة"],["reject","رفض"]]){
             const decision=node("button",label);decision.type="button";decision.onclick=async()=>{
               if(busy||!dialog.open||!isOwner())return;
               if(!password.value){status.textContent="أدخل كلمة مرور المالك لتأكيد القرار.";password.focus();return;}
               if(!window.confirm(label+" طلب "+r.name+"؟"))return;
               const secret=password.value;password.value="";busy=true;decision.disabled=true;
               try{await api("recovery/"+encodeURIComponent(r.id),{action,password:secret});await load();if(dialog.open)status.textContent=action==="approve"?"تمت الموافقة. يستطيع اللاعب استلام الرمز من شاشة المتابعة.":"تم رفض الطلب.";}
               catch(e){if(dialog.open)status.textContent=e.message;}finally{busy=false;decision.disabled=false;}
             };actions.append(decision);
           }row.append(actions);
         }list.append(row);
       }prev.disabled=page===0;next.disabled=!data.hasMore;
     }catch(e){if(dialog.open&&seq===generation)status.textContent=e.message;}
   }
   button.onclick=()=>{if(!isOwner())return;page=0;password.value="";dialog.showModal();load();};
   refresh.onclick=()=>load();prev.onclick=()=>{if(page>0){page--;load();}};next.onclick=()=>{page++;load();};
   close.onclick=()=>dialog.close();dialog.addEventListener("close",()=>{generation++;password.value="";list.replaceChildren();status.textContent="";});
   parent.addEventListener("close",()=>{if(dialog.open)dialog.close();});
 }
 root.AquaRecovery={install,installAdmin};
})(window);
