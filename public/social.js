function createAccountPanel({ enterGame, showWelcome, updateProfile, notify }) {
  const el = id => document.getElementById(id);
  let profile = null;
  let mode = "login";
  let active = false;
  let thread = null;
  let firstMessage = null;
  let threadVersion = 0;
  let directoryVersion = 0;
  let searchVersion = 0;
  let oldPage = false;
  let sending = false;
  let pendingMessage = null;
  let authBusy = false;
  let pendingRestore = null;
  let sessionVersion = 0;
  let verifiedSnapshot = null, verifiedAt = 0, refreshGeneration = 0, refreshing = 0;
  let lastResult = null;
  let searchMatches=[];
  let directoryTab = "friends";
  const rows = new Map();

  async function request(path, body) {
    const controller=path==="me"&&body===undefined?new AbortController():null;
    const timer=controller?setTimeout(()=>controller.abort(),12000):null;
    try {
      const response = await fetch("/api/" + path, body === undefined
        ? { cache: "no-store", credentials: "same-origin", ...(document.hidden?{headers:{"X-Aqua-Background":"1"}}:{}), ...(controller?{signal:controller.signal}:{}) }
        : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (response.status === 204) return null;
      const result = await response.json().catch(()=>{if(controller?.signal.aborted)throw new Error("تعذّر الاتصال بالسيرفر. حاول مجدداً.");return {};});
      if (!response.ok) { const error=new Error(result.error || "تعذّر الاتصال بالسيرفر. حاول مجدداً.");error.code=result.code;throw error; }
      return result;
    } catch(error) {
      if(controller?.signal.aborted)throw new Error("استغرق الاتصال بالحساب وقتاً طويلاً. حاول مجدداً.");
      throw error;
    } finally { if(timer)clearTimeout(timer); }
  }
  function status(text = "") { el("friendsStatus").textContent = text; }
  function setMode(next) {
    pendingRestore=null;el("restoreAccountBtn").hidden=true;
    mode = ["login","register","resume"].includes(next) ? next : "login";
    const saved = mode === "resume";
    const password = mode === "register" || mode === "login";
    el("authModes").hidden = saved;
    el("switchAccount").hidden = !saved;
    el("forgotPasswordBtn").hidden=mode!=="login";
    el("passwordField").hidden = !password;
    el("accountPassword").required = password;
    el("accountPassword").minLength = mode === "register" ? 6 : 1;
    el("accountPassword").autocomplete = mode === "register" ? "new-password" : "current-password";
    el("welcomeName").readOnly = saved;
    el("welcomeName").autocomplete = password ? "username" : "nickname";
    el("authNameLabel").textContent = mode === "login" ? "اسم الحساب" : mode === "register" ? "اسم الحساب بالإنجليزية" : "اسم اللاعب";
    el("welcomeName").minLength = mode === "register" ? 5 : 1;
    el("welcomeName").pattern = mode === "register" ? "[A-Za-z][A-Za-z0-9_]{4,19}" : ".*";
    el("welcomeName").placeholder = mode === "register" ? "Anas_27" : "";
    el("welcomeName").autocapitalize = "none";
    el("welcomeName").spellcheck = false;
    el("enterAppBtn").textContent = ({ login: "تسجيل الدخول", register: "إنشاء حساب ودخول", resume: "متابعة إلى اللعبة" })[mode];
    el("accountStatus").style.removeProperty("color");
    el("accountStatus").textContent = mode === "register" ? "اسم إنجليزي من ٥ أحرف على الأقل، وكلمة مرور من ٦ أحرف على الأقل." : saved && profile?.registered ? (profile.publicId || profile.id) : "";
    el("accountPassword").value = "";
    if(el("ownerCodeField"))el("ownerCodeField").hidden=true;
    if(el("ownerCode"))el("ownerCode").value="";
    for (const button of el("authModes").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.authMode === mode));
  }
  function rememberVerified(result,at=Date.now()){
    verifiedSnapshot=result?.profile?.registered?result:null;
    verifiedAt=verifiedSnapshot?at:0;
  }
  function adopt(result,at=Date.now()) {
    profile = result.profile?.registered ? result.profile : null;
    sessionVersion++;
    rememberVerified(result,at);
    el("retryAccountSession").hidden=true;
    updateProfile(profile, result.roomId);
    if (profile) el("welcomeName").value = profile.name;
  }
  async function init() {
    if(authBusy)return;
    authBusy=true;
    el("enterAppBtn").disabled=true;
    el("retryAccountSession").disabled=true;
    el("accountStatus").textContent="جارٍ الاتصال بالحساب…";
    try {
      const early=window.AquaInitialAccount;
      delete window.AquaInitialAccount;
      const prefetched=early?await early:null;
      if(early&&!prefetched)throw new Error("تعذّر الاتصال بالحساب");
      const fresh=prefetched&&Date.now()-prefetched.at<15000;
      const result=fresh?prefetched.result:await request("me");
      adopt(result,fresh?prefetched.at:Date.now());
      setMode(profile ? "resume" : "login");
    } catch {
      setMode("login");
      el("accountStatus").textContent = "تعذّر تحميل الحساب. يمكنك إعادة الاتصال دون تسجيل خروج.";
      el("retryAccountSession").hidden=false;
    } finally { authBusy=false;el("enterAppBtn").disabled = false;el("retryAccountSession").disabled=false; }
  }
  el("retryAccountSession").onclick=()=>void init();
  async function refreshProfile({background=false}={}) {
    if(!profile?.registered)return;
    if(background&&(refreshing||Date.now()-verifiedAt<5000))return;
    const version=sessionVersion,generation=++refreshGeneration;
    refreshing++;
    try {
      const result = await request("me");
      if (version !== sessionVersion||generation!==refreshGeneration) return;
      if (profile && (!result.profile?.registered || result.profile.id !== profile.id)) return resetSession();
      if (profile && result.profile?.id === profile.id) {
        profile = result.profile;
        rememberVerified(result);
        updateProfile(profile, result.roomId);
      }
    } catch { /* The next reconnect or profile visit retries. */ }
    finally{refreshing--;}
  }
  function clearSocial() {
    closeRoyalProfile();
    searchVersion++; directoryVersion++; threadVersion++;
    rows.clear(); thread = null; lastResult = null;searchMatches=[]; firstMessage = null; pendingMessage = null;
    for (const id of ["friendResult","friendRequests","friendOutgoing","friendList","directMessages"]) el(id).replaceChildren();
    setDirectoryCounts({friends:[],incoming:[],outgoing:[]});setDirectoryTab("friends");
    el("friendId").value = ""; el("directText").value = ""; status();
  }
  function resetSession() {
    clearSocial();
    recoveryUI.closeSetup();
    if(el("accountSettingsDialog").open)el("accountSettingsDialog").close();
    if(el("firstRunDialog").open)el("firstRunDialog").close();
    active = false;
    adopt({ profile: null, roomId: null });
    showWelcome();
    el("welcomeName").value = "";
    setMode("login");
  }
  async function logout() {
    try { await request("logout", {}); resetSession(); }
    catch (error) { notify(error.message); }
  }
  el("switchAccount").onclick = logout;
  el("logoutAccount").onclick = logout;
  const firstRun=el("firstRunDialog"),steps=[
    ["ابدأ من ساحة اللعب","اختر مباراة سريعة، غرفة خاصة أو تدريباً فردياً قبل دخول المنافسة."],
    ["دورك سرّك","استمع للحكم في الليل، واستخدم قدرة دورك حين يحين وقتها. نهاراً ناقش وصوّت مع اللاعبين."],
    ["العب مع أصدقائك","أضف أصدقاءك بمعرّف AQ، وراجع إعدادات الميكروفون والسماعة قبل المباراة. يمكنك الرجوع إلى دليل اللعبة في أي وقت. احفظ مفتاح الاسترداد من ملفي ← أمان الحساب حتى تتمكن من استرداد حسابك."]
  ];let firstStep=0;
  function showFirstStep(){el("firstRunStep").textContent=(firstStep+1)+" / "+steps.length;el("firstRunTitle").textContent=steps[firstStep][0];el("firstRunText").textContent=steps[firstStep][1];el("firstRunNext").textContent=firstStep===steps.length-1?"ابدأ اللعب":"التالي";}
  function openFirstRun(){firstStep=0;showFirstStep();if(!firstRun.open)firstRun.showModal();}
  el("firstRunNext").onclick=()=>{if(firstStep+1===steps.length)firstRun.close();else{firstStep++;showFirstStep();}};
  el("firstRunSkip").onclick=()=>firstRun.close();
  const replayGuide=document.createElement("button");replayGuide.type="button";replayGuide.className="aq-community-btn";replayGuide.textContent="دليل البداية السريع";replayGuide.onclick=openFirstRun;el("gameRulesPage").querySelector("header").after(replayGuide);
  const accountDialog=el("accountSettingsDialog");
  const recoveryUI=window.AquaRecovery.install({request,getProfile:()=>profile,onReset:()=>{setMode("login");el("accountStatus").textContent="تم استرداد حسابك. سجّل الدخول بكلمة المرور الجديدة ثم أنشئ مفتاح استرداد جديداً.";}});
  const settingsStatus=message=>{el("accountSettingsStatus").textContent=message||"";};
  el("accountSettingsBtn").onclick=()=>{
    if(!profile?.registered)return;
    el("accountDeleteForm").reset();el("accountPasswordForm").reset();settingsStatus("");
    el("accountDeleteSection").hidden=profile.id==="AQ-0B4A5585";
    if(el("accountDeleteSection").hidden)settingsStatus("حساب المؤسس محمي من الحذف الذاتي.");
    accountDialog.showModal();recoveryUI.refreshKey();
  };
  el("accountSettingsClose").onclick=()=>accountDialog.close();
  accountDialog.addEventListener("close",()=>{el("accountDeleteForm").reset();el("accountPasswordForm").reset();});
  el("logoutAllDevices").onclick=async()=>{
    const button=el("logoutAllDevices");if(button.disabled||!profile?.registered||!window.confirm("تسجيل خروج حسابك من جميع الأجهزة، بما فيها هاتفك الحالي؟"))return;
    button.disabled=true;settingsStatus("جارٍ إغلاق الجلسات…");
    try{await request("account/logout-all",{confirm:true});resetSession();el("accountStatus").textContent="تم تسجيل الخروج من جميع الأجهزة.";notify("تم تسجيل الخروج من جميع الأجهزة.");}
    catch(error){settingsStatus(error.message);}finally{button.disabled=false;}
  };
  el("accountPasswordForm").onsubmit=async e=>{
    e.preventDefault();const button=el("changeAccountPassword"),currentPassword=el("currentAccountPassword").value,newPassword=el("newAccountPassword").value;
    if(button.disabled||!profile?.registered)return;
    if(newPassword!==el("confirmAccountPassword").value){settingsStatus("تأكيد كلمة المرور غير مطابق.");return;}
    button.disabled=true;settingsStatus("جارٍ تحديث كلمة المرور…");
    try{await request("account/password",{currentPassword,newPassword});resetSession();el("accountStatus").textContent="تم تغيير كلمة المرور. سجّل الدخول بكلمتك الجديدة وأنشئ مفتاح استرداد جديداً.";notify("تم تغيير كلمة المرور بنجاح.");}
    catch(error){settingsStatus(error.message);}finally{button.disabled=false;el("accountPasswordForm").reset();}
  };
  el("accountDeleteForm").onsubmit=async e=>{
    e.preventDefault();const button=el("deleteAccountSubmit"),password=el("deleteAccountPassword").value;
    if(button.disabled||!profile?.registered||!el("deleteAccountConfirm").checked)return;
    button.disabled=true;settingsStatus("جارٍ تأكيد الطلب…");
    try{
      const result=await request("account/delete",{password,confirm:true});
      resetSession();const deadline=new Date(result.deleteAfter).toLocaleString(document.documentElement.lang||"ar");
      el("accountStatus").textContent="تم تسجيل طلب الحذف. يمكنك استعادة الحساب حتى "+deadline+" بتسجيل الدخول مرة أخرى.";
      notify("تم طلب حذف الحساب. يمكنك التراجع خلال 7 أيام.");
    }catch(error){settingsStatus(error.message);}finally{button.disabled=false;el("deleteAccountPassword").value="";}
  };
  el("restoreAccountBtn").onclick=async()=>{
    if(authBusy||!pendingRestore)return;
    const name=el("welcomeName").value.trim(),password=el("accountPassword").value;
    if(name!==pendingRestore.name||!password){el("accountStatus").textContent="أعد إدخال اسم الحساب وكلمة المرور.";return;}
    authBusy=true;el("restoreAccountBtn").disabled=true;el("enterAppBtn").disabled=true;
    try{const result=await request("account/restore",{name,password});clearSocial();adopt(result);setMode("resume");await enterGame();notify("تم استعادة حسابك وإلغاء طلب الحذف.");void promptRecovery(result,false);}
    catch(error){el("accountStatus").textContent=error.message;}finally{authBusy=false;el("restoreAccountBtn").disabled=false;el("enterAppBtn").disabled=false;}
  };
  el("authModes").addEventListener("click", event => {
    const button = event.target.closest("[data-auth-mode]");
    if (button && !authBusy) setMode(button.dataset.authMode);
  });
  // Use the game's own Arabic error feedback instead of Android/WebView validation popups.
  el("accountForm").noValidate = true;
  el("accountStatus").setAttribute("aria-live", "polite");
  function validateAccountInput(mode, name, password) {
    if (mode === "resume") return;
    if (mode === "login") {
      if (!name || !password) throw new Error("أدخل اسم الحساب وكلمة المرور.");
      return;
    }
    const normalized = name.normalize("NFKC").trim().replace(/\s+/gu, " ");
    const length = Array.from(normalized).length;
    if (length < 5) throw new Error("خطأ: الحد الأدنى للاسم 5 أحرف.");
    if (length > 20) throw new Error("خطأ: الحد الأقصى للاسم 20 حرفاً.");
    if (mode === "register") {
      if (!/^[A-Za-z][A-Za-z0-9_]{4,19}$/.test(normalized))
        throw new Error("اسم الحساب بالإنجليزية ويبدأ بحرف، ويمكن استخدام الأرقام والشرطة السفلية.");
      if (password.length < 6) throw new Error("خطأ: الحد الأدنى لكلمة المرور 6 أحرف.");
      if (password.length > 128) throw new Error("خطأ: الحد الأقصى لكلمة المرور 128 حرفاً.");
    }
  }
  async function promptRecovery(result,registration){
    const id=profile?.id,version=sessionVersion;
    const safe=()=>!!id&&profile?.id===id&&sessionVersion===version&&!result.roomId&&!document.hidden&&
      !el("appDashboard").classList.contains("hidden")&&el("appDashboard").dataset.hubActive==="hubHomePage"&&
      el("roomView").classList.contains("hidden")&&!document.querySelector("dialog[open]");
    const after=()=>{if(registration&&safe())openFirstRun();};
    const shown=await recoveryUI.maybeSetup({registration,safe,after});
    if(!shown)after();
  }
  async function submitAccount() {
    if (authBusy) return false;
    authBusy = true;
    el("enterAppBtn").disabled = true;
    el("accountStatus").style.removeProperty("color");
    el("accountStatus").textContent = "";
    try {
      const name = el("welcomeName").value.trim();
      validateAccountInput(mode, name, el("accountPassword").value);
      const wasRegistration=mode==="register";
      const freshResume=mode==="resume"&&verifiedSnapshot?.profile?.id===profile?.id&&!!profile&&Date.now()-verifiedAt<15000;
      const result = mode === "resume" ? (freshResume?verifiedSnapshot:await request("me"))
        : await request(mode, { name, password: el("accountPassword").value, ...(mode==="login"&&el("ownerCode")?.value?{ownerCode:el("ownerCode").value.trim()}:{}) });
      if(result.deletionPending){
        pendingRestore={name,deleteAfter:result.deleteAfter};el("restoreAccountBtn").hidden=false;
        el("accountStatus").textContent="الحساب بانتظار الحذف. يمكنك التراجع حتى "+new Date(result.deleteAfter).toLocaleString(document.documentElement.lang||"ar")+".";
        return false;
      }
      if (!result.profile?.registered) { resetSession(); throw new Error("انتهت الجلسة. سجّل الدخول من جديد."); }
      clearSocial();
      adopt(result,freshResume?verifiedAt:Date.now()); setMode("resume");
      await enterGame();
      if(wasRegistration)notify("أهلاً بك "+result.profile.name+" في مدينة أكوا! تم إنشاء حسابك بنجاح.");
      void promptRecovery(result,wasRegistration);
      return true;
    } catch (error) {
      if(error.code==="OWNER_MFA_REQUIRED"&&el("ownerCodeField")&&el("ownerCode")){el("ownerCodeField").hidden=false;el("ownerCode").value="";el("ownerCode").focus();}
      el("accountStatus").style.color = "#ff7585"; el("accountStatus").textContent = error.message; return false; }
    finally { authBusy = false; el("enterAppBtn").disabled = false; }
  }
  el("accountForm").addEventListener("submit", event => { event.preventDefault(); void submitAccount(); });
  async function resumeFromCinema() {
    if (mode !== "resume" || !profile?.registered) return false;
    return submitAccount();
  }

  function note(text) {
    const node = document.createElement("p");
    node.className = "empty-social"; node.textContent = text; return node;
  }
  const actions = {
    none: [["request", "إضافة صديق"]],
    incoming: [["accept", "قبول"], ["decline", "رفض"]],
    outgoing: [["cancel", "إلغاء الطلب"]],
    friend: [["chat", "محادثة خاصة"]]
  };
  let royalProfileVersion = 0;
  let royalDialog = null;
  let profileSource = null;
  const isRoyalAccount = person => person?.id === "AQ-0B4A5585" && person?.publicId === "AQ-SVQPRO";
  function closeRoyalProfile(source) {
    if(source && source!==profileSource)return;
    royalProfileVersion++;
    profileSource=null;
    if (royalDialog?.open) royalDialog.close();
  }
  function royalNode(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  async function openPlayerProfile(person, {source="friends",canOpen=()=>active}={}) {
    if (!person?.id||person.id===profile?.id||!profile?.registered||!canOpen()) return;
    const version = ++royalProfileVersion;
    profileSource=source;
    const info = await request("players/" + encodeURIComponent(person.id));
    if (version !== royalProfileVersion || !canOpen() || !profile?.registered) return;
    const royal=isRoyalAccount(info);
    if(!info.profile)throw new Error("الملف الشخصي غير متاح الآن.");
    const { xp, wins, losses, avatar:photo } = info.profile;
    if (!royalDialog) {
      royalDialog = royalNode("dialog", "aq-royal-visitor aq-player-visitor");
      royalDialog.addEventListener("close",()=>{if(!royalDialog.open){royalProfileVersion++;profileSource=null;}});
      document.body.append(royalDialog);
    }
    royalDialog.classList.toggle("aq-player-royal",royal);
    royalDialog.setAttribute("aria-label","الملف الشخصي: "+info.name);
    const avatar = royalNode("div", "aq-player-portrait", info.name.slice(0,1).toUpperCase());
    avatar.dataset.frameStyle=Object.hasOwn(window.MafiaProgressionRules.STYLE_LEVELS,info.profile.frameStyle)?info.profile.frameStyle:"classic";
    avatar.dataset.bagRing=Object.hasOwn(window.MafiaProgressionRules.STYLE_LEVELS,info.profile.ringStyle)?info.profile.ringStyle:avatar.dataset.frameStyle;
    const validPhoto=typeof photo==="string"&&/^data:image\/(jpeg|webp);base64,/.test(photo);
    if(royal||validPhoto){
      const image=royalNode("img","aq-royal-visitor-avatar");
      image.src=validPhoto?photo:"/svqpro-royal-cover-v2.png";
      image.alt="الصورة الشخصية";image.decoding="async";
      image.onerror=()=>image.remove();avatar.append(image);
    }
    // Both profile surfaces share the same compact identity, level and match-stat layout.
    const body = royalNode("div", "aq-royal-visitor-body aq-compact-profile");
    body.classList.toggle("aq-profile-founder",royal);
    body.classList.toggle("aq-profile-vip",!royal&&info.profile.royalVip===true);
    const head=royalNode("div","aq-profile-header aq-visitor-header");
    const photoShell=royalNode("div","aq-profile-avatar-shell");
    photoShell.append(avatar);
    const identity=royalNode("div","aq-profile-identity");
    const title=royalNode("strong","aq-royal-title"+(royal?" aq-royal-signature founder-name":""),info.name);
    title.dir="auto";
    identity.append(title);
    if(royal)identity.append(royalNode("small","elite-kicker","FOUNDER #0001 · DEVELOPER"));
    if(royal||info.profile.royalVip===true){
      const tag=royalNode("span","aq-royal-visitor-tag");
      tag.append(royalNode("span","aq-royal-signature",royal?"♛ IMPERIAL EDITION · المؤسس":"♛ ROYAL EDITION · VIP"));
      identity.append(tag);
    }
    const tier=window.MafiaProgressionRules.progressFor(xp),level=tier.level;
    const tags=royalNode("div","aq-profile-tags");
    const visitorRank=royalNode("span","aq-visitor-rank");
    window.rankFX.rankLabel(visitorRank,info.id,tier.style,tier.rank);
    tags.append(visitorRank);
    if(!info.profile.city?.equipped?.title&&Object.hasOwn(window.MafiaProgressionRules.STYLE_NAMES,info.profile.titleStyle)){
      const bagTitle=royalNode("span","aq-city-title-badge",window.MafiaProgressionRules.STYLE_NAMES[info.profile.titleStyle]);window.AquaCosmetics?.title(bagTitle,info.profile.titleStyle);tags.append(bagTitle);
    }
    if(info.profile.family)tags.append(royalNode("span","aq-family-badge",info.profile.family.emblem+" "+info.profile.family.name));
    if(info.profile.tournamentAward&&Date.parse(info.profile.tournamentAward.expiresAt)>Date.now()){
      avatar.classList.add("aq-champion-frame");
      tags.append(royalNode("span","aq-family-badge","♛ "+info.profile.tournamentAward.title));
    }
    identity.append(tags);
    const copy=royalNode("button","aq-profile-id");
    copy.type="button";copy.setAttribute("aria-label","نسخ معرّف اللاعب");copy.title="نسخ معرّف اللاعب";
    const id=royalNode("span","aq-royal-visitor-id",info.publicId);id.dir="ltr";
    const copyIcon=royalNode("span","aq-copy-icon");copyIcon.setAttribute("aria-hidden","true");
    copy.append(id,copyIcon);
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(info.publicId);notify("تم نسخ معرّف اللاعب");}catch{notify(info.publicId);}};
    identity.append(copy);
    head.append(photoShell,identity);
    body.append(head);
    const details=royalNode("div","aq-profile-details");
    const levelRow=royalNode("div","aq-profile-level");
    levelRow.append(royalNode("strong","","المستوى "+level),royalNode("bdi","",Number(xp||0).toLocaleString("en-US")+" XP"+(tier.maxed?" · MAX":"")));
    details.append(levelRow);
    const progress=royalNode("div","aq-visitor-progress aq-profile-track"),fill=royalNode("i");
    progress.setAttribute("role","progressbar");progress.setAttribute("aria-label","التقدم نحو المستوى التالي");
    progress.setAttribute("aria-valuemin","0");progress.setAttribute("aria-valuemax","100");
    progress.setAttribute("aria-valuenow",String(tier.percent));fill.style.width=tier.percent+"%";
    progress.append(fill);details.append(progress);
    if(!tier.maxed)details.append(royalNode("small","aq-profile-remaining","متبقي "+tier.remaining.toLocaleString("en-US")+" XP"));
    const stats=royalNode("div","aq-royal-visitor-stats aq-profile-stats");
    for(const [label,value] of [["انتصارات",wins],["خسائر",losses],["نسبة الفوز",wins+losses?Math.round(100*wins/(wins+losses))+"%":"—"]]){
      const cell=royalNode("div");
      cell.append(royalNode("strong","",value),royalNode("small","",label));
      stats.append(cell);
    }
    details.append(stats);
    // The city helper mounts only public equipped cosmetics and public reputation.
    if(window.AquaCity&&info.profile.city){
      window.AquaCity.visitor(tags,avatar,info.profile.city);
      const rep=tags.querySelector(".aq-city-rep-row");if(rep)details.append(rep);
    }
    body.append(details);
    if(window.AquaPact&&info.profile.pact){body.dataset.pactMark=String(info.profile.pact.markTier||0);body.append(window.AquaPact.visitor(info.profile.pact));}
    const actionsBox=royalNode("div","aq-profile-visitor-actions");
    const relation=royalNode("span","aq-player-relation",{friend:"صديق",outgoing:"طلب الصداقة مرسل",incoming:"طلب صداقة وارد",none:""}[info.relation]||"");
    if(info.relation!=="none")actionsBox.append(relation);
    if(info.relation==="none"||info.relation==="incoming"){
      const add=royalNode("button","aq-player-add",info.relation==="incoming"?"قبول الصداقة":"إضافة صديق");add.type="button";
      add.onclick=async()=>{add.disabled=true;try{await request("friends/"+encodeURIComponent(info.id)+"/"+(info.relation==="incoming"?"accept":"request"),{});add.textContent=info.relation==="incoming"?"تم قبول الصداقة":"تم إرسال الطلب";if(active)loadFriends().catch(()=>{});}catch(e){add.disabled=false;notify(e.message);}};
      actionsBox.append(add);
    }
    if(window.AquaCommunity){const report=royalNode("button","aq-visitor-demo","⚑ إبلاغ عن اللاعب");report.type="button";report.onclick=()=>window.AquaCommunity.openReport(info.publicId,info.name);actionsBox.append(report);}
    if(window.AquaEssential&&source!=="room"){const block=royalNode("button","aq-visitor-demo","حظر اللاعب");block.type="button";block.onclick=()=>{closeRoyalProfile();window.AquaEssential.openBlocks(info.publicId);};actionsBox.append(block);}
    const close=royalNode("button","aq-profile-visitor-close","إغلاق");close.type="button";close.onclick=()=>closeRoyalProfile();
    actionsBox.append(close);
    body.append(actionsBox);
    royalDialog.replaceChildren(body);
    if (!royalDialog.open) royalDialog.showModal();
    window.rankFX.frame(avatar,avatar.dataset.bagRing,info.id,avatar.dataset.frameStyle,info.profile.city?.equipped?.frame?.id);
  }
  function setDirectoryTab(tab, focus=false) {
    directoryTab = tab === "requests" ? "requests" : "friends";
    for (const button of el("socialDirectory").querySelectorAll("[data-friend-tab]")) {
      const selected = button.dataset.friendTab === directoryTab;
      button.setAttribute("aria-selected",String(selected));
      button.classList.toggle("active",selected);
      button.tabIndex = selected ? 0 : -1;
      if (selected && focus) button.focus();
    }
    el("friendsListPane").hidden = directoryTab !== "friends";
    el("friendsRequestsPane").hidden = directoryTab !== "requests";
  }
  function setDirectoryCounts(data) {
    el("friendsCount").textContent = data.friends.length;
    el("friendHeroCount").textContent = data.friends.length;
    el("friendRequestsCount").textContent = data.incoming.length + data.outgoing.length;
    el("friendIncomingCount").textContent = data.incoming.length;
    el("friendOutgoingCount").textContent = data.outgoing.length;
  }
  for (const tab of el("socialDirectory").querySelectorAll("[data-friend-tab]")) {
    tab.addEventListener("click",()=>setDirectoryTab(tab.dataset.friendTab));
    tab.addEventListener("keydown",event=>{
      if (!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? "friends" : event.key === "End" ? "requests" : directoryTab === "friends" ? "requests" : "friends";
      setDirectoryTab(next,true);
    });
  }
  function friendRow(person, relation) {
    rows.set(person.id, person);
    const row = document.createElement("div"); row.className = "friend-row aq-friend-card";row.dataset.relation=relation;
    const info = document.createElement("div");info.className="aq-friend-info";
    const name = document.createElement("strong"); name.textContent = person.name;name.dir="auto";name.classList.toggle("founder-name",person.id==="AQ-0B4A5585");
    const code = document.createElement("small"); code.dir = "ltr"; code.textContent = person.publicId || person.id;
    info.append(name, code);
    const buttons = document.createElement("div"); buttons.className = "friend-actions";
    const options = [["playerProfile","عرض الملف الشخصي"], ...actions[relation]];
    for (const [type, label] of options) {
      const button = document.createElement("button"); button.type = "button";
      button.dataset.socialAction = type; button.dataset.peer = person.id;
      button.className = "aq-friend-action";
      button.setAttribute("aria-label",label);button.title=label;
      if (type === "playerProfile" || type === "chat") {
        const icon=document.createElement("span");icon.dataset.aqIcon=type==="playerProfile"?"citizen":"chat";icon.setAttribute("aria-hidden","true");
        const text=document.createElement("small");text.textContent=type==="playerProfile"?"ملف":"محادثة";button.append(icon,text);
      } else button.textContent=label;
      buttons.append(button);
    }
    const portrait = document.createElement("span"); portrait.className = "aq-friend-avatar";
    portrait.textContent = (person.name || "?").slice(0, 1).toUpperCase();
    const image = document.createElement("img"); image.alt = ""; image.loading = "lazy";
    image.src = "/api/players/" + encodeURIComponent(person.id) + "/avatar";
    image.onerror = () => image.remove(); portrait.append(image);
    row.append(portrait, info, buttons); return row;
  }
  async function loadFriends() {
    const version = ++directoryVersion;
    const data = await request("friends");
    if (version !== directoryVersion || !active || !profile?.registered) return;
    setDirectoryCounts(data);
    el("friendRequests").replaceChildren(...(data.incoming.length ? data.incoming.map(p => friendRow(p, "incoming")) : [note("لا توجد طلبات واردة.")]));
    el("friendOutgoing").replaceChildren(...(data.outgoing.length ? data.outgoing.map(p => friendRow(p, "outgoing")) : [note("لا توجد طلبات صادرة.")]));
    el("friendList").replaceChildren(...(data.friends.length ? data.friends.map(p => friendRow(p, "friend")) : [note("ابحث عن صاحبك بمعرّفه لتضيفه هنا.")]));
    if(lastResult||searchMatches.length){
      const found=lastResult?[lastResult]:searchMatches;
      el("friendResult").replaceChildren(...found.map(person=>{
        const id=person.id,relation=data.friends.some(p=>p.id===id)?"friend":data.incoming.some(p=>p.id===id)?"incoming":data.outgoing.some(p=>p.id===id)?"outgoing":"none";
        return friendRow(person,relation);
      }));
    }
  }
  function views() {
    el("privateThread").hidden = !thread || !profile?.registered;
    el("socialDirectory").hidden = !profile?.registered || Boolean(thread);
  }
  function visit(visible) {
    active = visible;
    if (!active) { closeRoyalProfile(); threadVersion++; directoryVersion++; return; }
    views(); status();
    if (profile?.registered) {
      loadFriends().catch(e => status(e.message));
      if (thread) loadMessages().catch(e => status(e.message));
    }
  }
  el("friendSearchFocus").addEventListener("click",()=>el("friendId").focus());
  el("friendSearchForm").onsubmit = async event => {
    event.preventDefault(); status();
    const version = ++searchVersion;
    el("friendResult").replaceChildren(); lastResult = null;searchMatches=[];
    try {
      const query=el("friendId").value.trim(),code=query.toUpperCase();
      if(/^AQ-[0-9A-F]{8}$/.test(code)||code==="AQ-SVQPRO"){
        const person=await request("players/"+encodeURIComponent(code));if(version!==searchVersion||!active)return;
        lastResult=person;el("friendResult").replaceChildren(friendRow(person,person.relation));
      }else{
        const result=await request("players/search?q="+encodeURIComponent(query));if(version!==searchVersion||!active)return;
        searchMatches=result.players;el("friendResult").replaceChildren(...(searchMatches.length?searchMatches.map(p=>friendRow(p,p.relation)):[note("لا توجد نتائج مطابقة.")]));
      }
    } catch (error) { if (version === searchVersion) status(error.message); }
  };
  el("friendsPage").addEventListener("click", async event => {
    const button = event.target.closest("[data-social-action]");
    if (!button || button.disabled) return;
    const person = rows.get(button.dataset.peer);
    if (!person) return;
    status();
    const action = button.dataset.socialAction;
    if (action === "playerProfile") {
      button.disabled = true;
      try { await openPlayerProfile(person); } catch (error) { status(error.message); }
      finally { button.disabled = false; }
      return;
    }
    if (action === "chat") {
      thread = person; firstMessage = null; oldPage = false; pendingMessage = null;
      el("directText").value = "";
      el("directMessages").replaceChildren();
      el("dmName").textContent = person.name;el("dmName").classList.toggle("founder-name",person.id==="AQ-0B4A5585");
      views(); await loadMessages().catch(e => status(e.message)); return;
    }
    button.disabled = true;
    try { await request("friends/" + person.id + "/" + action, {}); await loadFriends(); notify(({request:"تم إرسال طلب الصداقة.",accept:"تم قبول طلب الصداقة.",decline:"تم رفض الطلب.",cancel:"تم إلغاء الطلب."})[action]||"تم تنفيذ الطلب."); }
    catch (error) { status(error.message); }
    finally { button.disabled = false; }
  });
  function bubble(message) {
    const line = document.createElement("div"); line.className = (message.sender==="AQ-0B4A5585"?"imperial-msg ":"")+"dm-line" + (message.sender === profile.id ? " mine" : "");
    line.dataset.message = message.id;
    const body = document.createElement("span"); body.textContent = message.body;
    const time = document.createElement("time"); time.dateTime = message.at;
    time.textContent = new Date(message.at).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" });
    line.append(body, time); return line;
  }
  async function loadMessages(older = false) {
    if (!thread || !active) return;
    const peer = thread.id;
    const version = ++threadVersion;
    const query = older && firstMessage ? "?before=" + firstMessage : "";
    const data = await request("messages/" + peer + query);
    if (version !== threadVersion || thread?.id !== peer || !active) return;
    const list = el("directMessages");
    const nearEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
    const previousHeight = list.scrollHeight;
    if (older) {
      const known = new Set([...list.children].map(node => node.dataset.message));
      list.prepend(...data.messages.filter(m => !known.has(m.id)).map(bubble));
      list.scrollTop += list.scrollHeight - previousHeight;
      oldPage = true;
    } else if (oldPage && list.firstElementChild?.dataset.message) {
      const known = new Set([...list.children].map(node => node.dataset.message));
      list.append(...data.messages.filter(m => !known.has(m.id)).map(bubble));
    } else {
      list.replaceChildren(...(data.messages.length ? data.messages.map(bubble) : [note("ابدأ المحادثة برسالة.")]));
    }
    firstMessage = list.firstElementChild?.dataset.message || null;
    if (older || !oldPage) el("olderMessages").hidden = !data.hasMore;
    if (!older && nearEnd) list.scrollTop = list.scrollHeight;
  }
  el("backToFriends").onclick = () => { thread = null; threadVersion++; status(); views(); loadFriends().catch(e => status(e.message)); };
  el("olderMessages").onclick = () => loadMessages(true).catch(e => status(e.message));
  el("directForm").onsubmit = async event => {
    event.preventDefault();
    const text = el("directText").value.trim();
    if (!text || !thread || sending) return;
    const peer = thread.id;
    if (!pendingMessage || pendingMessage.text !== text || pendingMessage.peer !== peer)
      pendingMessage = { text, peer, clientId: crypto.randomUUID() };
    sending = true; el("directForm").querySelector("button").disabled = true; status();
    try {
      await request("messages/" + peer, { text, clientId: pendingMessage.clientId });
      if (thread?.id === peer) {
        if (el("directText").value.trim() === text) el("directText").value = "";
        pendingMessage = null;
        await loadMessages(); el("directMessages").scrollTop = el("directMessages").scrollHeight;status("تم إرسال الرسالة.");
      }
    } catch (error) { if (thread?.id === peer) status(error.message); }
    finally { sending = false; el("directForm").querySelector("button").disabled = false; }
  };
  function socketEvent(message) {
    if (message.type === "profile_changed") refreshProfile();
    if (message.type === "friends_changed" && active) loadFriends().catch(e => status(e.message));
    if (message.type === "messages_changed" && active && thread?.id === message.peer) loadMessages().catch(e => status(e.message));
  }
  function reconnect() {
    refreshProfile({background:true});
    if (active) visit(true);
  }
  return { init, resumeFromCinema, visit, socketEvent, refreshProfile, reconnect, resetSession, openPlayerProfile, closePlayerProfile:closeRoyalProfile };
}
