(() => {
  const $ = id => document.getElementById(id);
  const gameFx=window.createMafiaGameFx();
  const progressionRules=window.MafiaProgressionRules;
  const safeStyle=v=>Object.hasOwn(progressionRules.STYLE_LEVELS,v)?v:"classic";
  let ws, room = null, playerId = "", myName = "", micOn = false, toastTimer;
  let connecting = null;
  let pendingEndTurn = "";let roleRevealKey="";
  let currentProfile = null;
  const roomKey = () => "mafiaAquaRoom:" + playerId;
  let localMicStream = null, localCameraStream = null, holdingTalk = false, micRequest = false, cameraRequest = false, cameraOn = false;
  let voiceContext = null;
  const voiceOutputs = new Map();
  const peers = new Map(), pendingIce = new Map(), remoteStreams = new Map();
  const signalChains = new Map(), repairAfter = new Map(), videoProgress = new Map(), voiceProgress = new Map(), retiredAttempts = new Map();
  const defaultIceServers = [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }];
  let mediaReady=false, mediaEpoch=0, cameraWanted=false, cameraRetryAt=0, cameraMutedAt=0;
  let localVideoProgress=null, cameraLite=false;
  let reconnectDelay=1000, cameraAnnouncedAt=0;
  const savedName = localStorage.getItem("mafiaAquaName") || "";
  let reconnectTimer = null, pingTimer = null;
  let incomingInvite=null,inviteGeneration=0;
  const roleInfo = {
    mafia:["briefcase","مساعد المافيا","تصوّت نهاراً دون قدرة إقصاء مستقلة. إذا أُقصي شيخ المافيا، يتولى مساعد واحد الإقصاء كل ليلة."],
    silencer:["muted","مافيا التسكيت","سكّت لاعباً واحداً كل ليلة، حتى نفسك. يستمر التسكيت طوال النهار القادم."],
    sniper:["fedora","شيخ المافيا","اختَر لاعباً من خارج المافيا لإقصائه كل ليلة، أو أجّل الاختيار. إذا أُقصيت تنتقل المهمة إلى مساعد واحد."],
    joker:["flag","الجوكر","عطّل قدرة لاعب لليلة واحدة، مرة واحدة في المباراة. أنت مع المدينة."],
    doctor:["medical","الطبيب","كل ليلة اختر شخصاً واحداً لتحميه من ضربة المافيا، ويمكنك حماية نفسك."],
    citizen_sniper:["target","قناص الصالحين","طلقة واحدة طوال المباراة، لها أولوية الإقصاء في ليلتها. إذا استهدفت فرداً من المافيا يُقصى وحده، وإذا استهدفت مواطناً تُقصيان معاً."],
    elder:["shield","عمدة الصالحين","اكشف بطاقتك قبل التصويت ليُحتسب صوتك بثلاثة أصوات."],
    citizen:["citizen","مواطن","حلّل كلام اللاعبين وحدد المشتبه بانتمائهم للمافيا وصوّت لإقصائهم."]
  };
  function toast(message) {
    window.MafiaAudio?.cue("notice");
    $("toast").textContent = message; $("toast").classList.remove("hidden");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.add("hidden"), 3200);
  }
  function send(type, data={}) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return toast("الاتصال غير جاهز، حاول مرة ثانية.");
    ws.send(JSON.stringify({ type, roomId: room?.id || $("roomCode").value.trim(), ...data }));
  }
  function currentWorldSubscription(){
    if(document.hidden||!$("roomView").classList.contains("hidden")||$("appDashboard").classList.contains("hidden"))return "summary";
    const active=$("appDashboard").dataset.hubActive;
    return active==="globalChatPage"?"chat":(active==="roomsPage"||(active==="worldPlayPage"&&!$("arenaRooms").hidden))?"rooms":"summary";
  }
  let lastSubscriptionSocket=null,lastWorldSubscription=null;
  function updateWorldSubscription(){
    const subscription=currentWorldSubscription();
    if(ws?.readyState!==WebSocket.OPEN||(lastSubscriptionSocket===ws&&lastWorldSubscription===subscription))return;
    send("world_subscribe",{subscription});lastSubscriptionSocket=ws;lastWorldSubscription=subscription;
  }
  document.addEventListener("visibilitychange",updateWorldSubscription);
  $("arenaModes").addEventListener("aq:arena-tab",()=>{mountRoomDirectory();updateWorldSubscription();});
  function mountRoomDirectory(){
    const inline=$("appDashboard").dataset.hubActive==="worldPlayPage"&&!$("arenaRooms").hidden;
    const slot=$(inline?"arenaDirectorySlot":"fullDirectorySlot");
    if($("worldPanel").parentElement!==slot)slot.append($("worldPanel"));
  }
  function connect() {
    return new Promise((resolve,reject) => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(proto + "//" + location.host);
      ws = socket;
      $("connectionLabel").textContent="جارٍ الاتصال…";
      $("connectionLabel").previousElementSibling.classList.remove("on");
      const timeout=setTimeout(()=>{
        if(socket.readyState===WebSocket.CONNECTING){reject(new Error("استغرق الاتصال بالسيرفر وقتاً طويلاً."));socket.close();}
      },12000);
      ws.onopen = () => {
        clearTimeout(timeout);
        if (socket !== ws) { socket.close(); reject(new Error("تغيّرت الجلسة.")); return; }
        reconnectDelay=1000;
        $("connectionLabel").textContent = "متصل"; $("connectionLabel").previousElementSibling.classList.add("on");
        const savedName = myName || localStorage.getItem("mafiaAquaName") || "";
        if (savedName) ws.send(JSON.stringify({type:"world_join",playerId,name:savedName,subscription:currentWorldSubscription()}));
        ws.send(JSON.stringify({type:"ping",clientSentAt:performance.now()}));
        clearInterval(pingTimer); pingTimer=setInterval(()=>{if(!document.hidden&&ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:"ping",clientSentAt:performance.now()}));},15000);
        social.reconnect();
        const savedRoom = room?.id || localStorage.getItem(roomKey());
        if (savedRoom) ws.send(JSON.stringify({type:"join_room",playerId,roomId:savedRoom,name:localStorage.getItem("mafiaAquaName")||"لاعب"}));
        resolve();
      };
      ws.onerror = () => {clearTimeout(timeout);reject(new Error("تعذر الاتصال بالسيرفر."));try{socket.close();}catch{}};
      ws.onclose = event => {
        clearTimeout(timeout);
        reject(new Error("انقطع الاتصال بالسيرفر."));
        if (socket !== ws) return;
        updateArenaOnline(null);
        if (event.code === 4001) { social.resetSession(); toast(event.reason==="Account suspended"?"تم إيقاف حسابك بواسطة الإدارة.":"انتهت الجلسة. سجّل الدخول مجدداً."); return; }
        mediaReady=false; mediaEpoch++; holdingTalk=false; micOn=false; window.MafiaAudio?.mic(false); localMicStream?.getAudioTracks().forEach(t=>t.enabled=false); pauseCamera(); clearPeers(); if(room)render();
        clearInterval(pingTimer); $("serverPing").textContent="PING -- ms"; $("hubPing").textContent="-- ms";
        $("connectionLabel").textContent = "انقطع الاتصال"; $("connectionLabel").previousElementSibling.classList.remove("on");
        if (currentProfile && (room || $("welcomeView").classList.contains("hidden"))) {
          clearTimeout(reconnectTimer);
          scheduleReconnect();
        }
      };
      ws.onmessage = event => {
        let msg; try { msg = JSON.parse(event.data); } catch { return; }
        if (socket !== ws) return;
        social.socketEvent(msg);
        supportPanel.socketEvent(msg);essential.socketEvent(msg);
        if(msg.type==="room_removed"){closeRoomUtility();setNightCurtainVisible(false);resetMedia();room=null;essential.roomState(null);window.AquaModes?.room(null);localStorage.removeItem(roomKey());$("roomCode").value="";showHubDestination("roomsPage");toast(msg.reason||"تم إخراجك من الغرفة.");return;}
        if (msg.type === "room_state") { if($("incomingInviteDialog").open)$("incomingInviteDialog").close(); if(room?.id!==msg.room.id){clearRoomPasswords();roleRevealKey="";resetMedia();closeRoomUtility();social.closePlayerProfile("room");} room = msg.room; mediaReady=true; reconnectDelay=1000; localStorage.setItem(roomKey(),room.id); showRoom(); render(); }
        if(msg.type==="room_invite")showIncomingInvite(msg);
        if(msg.type==="blocks_changed"&&incomingInvite?.senderId===msg.peer)incomingDialog.close();
        if(msg.type==="room_invite_sent"){toast("تم إرسال الدعوة لصديقك.");$("inviteFriendsStatus").textContent="تم إرسال الدعوة.";}
        if (msg.type === "world_state") { renderWorld(msg.world); if (refreshTimer) finishWorldRefresh(true); }
        if (msg.type === "pong") { const ms=Math.max(0,Math.round(performance.now()-Number(msg.clientSentAt||0))); $("serverPing").textContent="PING "+ms+" ms"; $("hubPing").textContent=ms+" ms"; $("hubPing").classList.toggle("ping-good",ms<100); $("hubPing").classList.toggle("ping-high",ms>=180); }
        if (msg.type === "error" && String(msg.code||"").startsWith("ROOM_PASSWORD_")) {
          if(msg.roomId){setNightCurtainVisible(false);resetMedia();room=null;window.AquaModes?.room(null);localStorage.removeItem(roomKey());$("roomView").classList.add("hidden");showRoomSetup("join");$("roomCode").value=msg.roomId;}
          const field=$(msg.roomId?"roomJoinPassword":"roomCreatePassword");
          field.setAttribute("aria-invalid","true");field.focus();toast(msg.message);return;
        }
        if(msg.type==="error"&&msg.code==="MAINTENANCE"){window.AquaMaintenance?.show(msg.message);return;}
        if (msg.type === "error") { setNightCurtainVisible(!!room&&room.phase==="night"&&!room.nightVisible&&!room.spectator); if (String(msg.message).includes("الغرفة غير موجودة")) { setNightCurtainVisible(false);resetMedia();room=null;window.AquaModes?.room(null);localStorage.removeItem(roomKey());$("roomCode").value="";showHubDestination("roomsPage");toast("انتهت صلاحية الغرفة. أنشئ غرفة جديدة أو أدخل رمزاً صالحاً.");return;} toast(msg.message); if (localStorage.getItem(roomKey()) && $("welcomeView").classList.contains("hidden") && $("roomView").classList.contains("hidden")) { localStorage.removeItem(roomKey()); showHubDestination("roomsPage"); } }
        if (msg.type === "play_moderation") {
          if (msg.blocked) {
            setNightCurtainVisible(false);
            resetMedia();
            room=null;window.AquaModes?.room(null);localStorage.removeItem(roomKey());
            $("remoteAudio").replaceChildren();$("roomCode").value="";
            $("roomView").classList.add("hidden");$("homeView").classList.add("hidden");$("appDashboard").classList.remove("hidden");
            setHubPage("hubHomePage");toast(msg.suspended?"تم إيقاف حسابك بواسطة الإدارة.":"تم حظرك من اللعب بواسطة الإدارة.");
          }else toast("تم فك الحظر عن اللعب.");
        }
        if (msg.type === "private_result") toast(msg.text);
        if (msg.type === "rtc_signal") handleRtcSignal(msg).catch(()=>{});
      };
    });
  }
  function scheduleReconnect(){
    clearTimeout(reconnectTimer);
    if(!currentProfile||!$("welcomeView").classList.contains("hidden")||ws?.readyState===WebSocket.OPEN)return;
    reconnectTimer=setTimeout(()=>ensureConnection().catch(()=>scheduleReconnect()),reconnectDelay+Math.floor(Math.random()*500));
    reconnectDelay=Math.min(reconnectDelay*2,8000);
  }
  async function ensureConnection() {
    if (ws?.readyState === WebSocket.OPEN) return;
    if (!currentProfile?.registered) throw new Error("سجّل الدخول بحسابك أولاً.");
    if (!connecting) {
      const pending = connect();
      connecting = pending;
      try { await pending; } finally { if (connecting === pending) connecting = null; }
    } else await connecting;
  }
  function enterRoom() { $("appDashboard").classList.add("hidden"); $("welcomeView").classList.add("hidden"); $("homeView").classList.add("hidden"); $("roomView").classList.remove("hidden"); updateWorldSubscription(); }
  let remoteMuted=false;
  function showRoom() { enterRoom(); $("roomCodeLabel").textContent = room.id; }
  function updateArenaOnline(count) {
    const live = Number.isSafeInteger(count) && count >= 0;
    $("arenaOnline").dataset.live = String(live);
    $("worldOnlineCount").textContent = live ? String(count) : "—";
  }
  let latestPublicRooms=[],lastWorldRoomsKey=null;
  function renderRoomDirectory(){
    const rooms=window.AquaSearch.rooms(latestPublicRooms,{language:$("roomLanguageFilter").value,seats:$("roomCapacityFilter").value,order:$("roomOrderFilter").value});
    $("worldRooms").innerHTML = rooms.length ? rooms.map(item =>
      '<button type="button" class="world-room-item" data-world-room="'+esc(item.id)+'"><span class="world-room-icon"><img src="/arena-art/room-door.webp" alt="" loading="lazy"></span><span class="aq-world-room-info"><b>'+esc(window.AquaModes?.modeName(item.mode)||"غرفة عامة")+'</b><small>'+esc(({ar:'العربية',en:'English',tr:'Türkçe',fr:'Français',de:'Deutsch'})[item.language]||'العربية')+(item.matchBand!=null?' · مستوى '+(item.matchBand*20+1)+'–'+(item.matchBand*20+20):'')+' · بانتظار لاعبين</small></span><span class="aq-world-room-occupancy" dir="ltr"><i data-aq-icon="friends" aria-hidden="true"></i>'+Number(item.players)+' / '+Number(item.maxPlayers)+'</span><strong>انضم</strong></button>'
    ).join("") : '<div class="world-empty aq-arena-empty"><img src="/arena-art/room-gate.webp" alt="" loading="lazy"><b>'+(latestPublicRooms.length?"لا توجد غرف مطابقة للاختيارات الحالية.":"لا توجد غرف عامة متاحة الآن.")+'</b><small>'+(latestPublicRooms.length?"غيّر خيارات البحث أو حدّث القائمة.":"أنشئ غرفة خاصة أو ادخل برمز غرفة أحد أصدقائك.")+'</small></div>';
  }
  for(const id of ["roomLanguageFilter","roomCapacityFilter","roomOrderFilter"])$(id).addEventListener("change",renderRoomDirectory);
  let lastWorldChatKey=null;
  function renderWorld(world) {
    if(!world)return;updateArenaOnline(world.onlineCount);
    if(Array.isArray(world.publicRooms)){const key=JSON.stringify(world.publicRooms);if(key!==lastWorldRoomsKey){latestPublicRooms=world.publicRooms;lastWorldRoomsKey=key;renderRoomDirectory();}}
    if(!Array.isArray(world.messages))return;
    const messages=world.messages, messageKey=JSON.stringify(messages);
    if(messageKey===lastWorldChatKey)return;lastWorldChatKey=messageKey;
    $("worldChatMessages").innerHTML = messages.length ? messages.map(item =>
      '<div class="world-chat-line"><i class="aq-chat-avatar" aria-hidden="true">'+esc((item.name||"?").slice(0,1).toUpperCase())+(item.playerId?'<img alt="" loading="lazy" src="/api/players/'+encodeURIComponent(item.playerId)+'/avatar">':'')+'</i><div class="aq-chat-bubble '+(item.playerId==="AQ-0B4A5585"?"imperial-msg":"")+'"><b>'+esc(item.name)+'</b><span>'+esc(item.message)+'</span><time>'+new Date(item.at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})+'</time></div></div>'
    ).join("") : '<div class="world-empty">مرحباً بك في العالم! كن أول من يرسل رسالة.</div>';
    $("worldChatMessages").querySelectorAll(".aq-chat-avatar img").forEach(img=>{
      img.addEventListener("load",()=>img.classList.add("loaded"),{once:true});
      img.addEventListener("error",()=>img.remove(),{once:true});
      if(img.complete && img.naturalWidth) img.classList.add("loaded");
    });
    $("worldChatMessages").scrollTop = $("worldChatMessages").scrollHeight;
  }

  let legacyStats = null;
  try { legacyStats = JSON.parse(localStorage.getItem("mafiaStats") || "null"); } catch { /* Old installations may have no profile. */ }
  if (!localStorage.getItem("mafiaLegacyName") && savedName && (legacyStats || localStorage.getItem("mafiaAvatar"))) {
    localStorage.setItem("mafiaLegacyName", savedName);
  }
  const photoKey = () => "mafiaAvatar:" + playerId;
  // A cosmetic signature for the registered owner; never infer it from a typed username.
  const ownerProfileStyle = document.createElement("style");
  ownerProfileStyle.textContent = `
    #eliteProfile.aq-royal-profile {
      border: 2px solid transparent;
      border-radius: 24px;
      background: radial-gradient(ellipse at 95% 4%, #683b25 0%, transparent 52%),
        radial-gradient(ellipse at 0% 100%, #073d52 0%, transparent 55%),
        linear-gradient(135deg,#17101d,#061523) padding-box,
        linear-gradient(130deg,#8e5b25,#ffe2a0 28%,#b47b36 48%,#fff2bf 70%,#986022) border-box;
      box-shadow: 0 0 0 3px #d5a35532, 0 0 28px #e8b35b45, inset 0 0 30px #d3912524;
    }
    #eliteProfile.aq-royal-profile .elite-header { gap: 16px; padding: 24px 18px 18px; }
    #eliteProfile.aq-royal-profile .elite-avatar {
      border: 3px solid #ffe4a1;
      background: linear-gradient(140deg,#40281e,#102c40);
      box-shadow: 0 0 0 4px #96601f, 0 0 0 6px #ffd98a, 0 0 26px #efb74c90;
    }
    #eliteProfile.aq-royal-profile #profileAvatarFallback { color:#ffe9b4; text-shadow:0 0 14px #eeb94e; }
    #eliteProfile.aq-royal-profile #profileName { color:#fff0c5; text-shadow:0 0 15px #e5a84c80; }
    #eliteProfile .aq-royal-badge[hidden] { display:none!important; }
    #eliteProfile.aq-royal-profile .aq-royal-badge {
      display:inline-flex; align-items:center; justify-self:start; direction:ltr;
      width:max-content; max-width:100%; padding:4px 9px;
      border:1px solid #f4c86c; border-radius:7px;
      background:linear-gradient(120deg,#422020,#17182b);
      color:#ffdf98; font-size:10px; font-weight:800; letter-spacing:.6px;
      box-shadow:0 0 12px #ecae363b; white-space:normal;
    }
    #eliteProfile.aq-royal-profile .elite-stats div {
      border-color:#d5a35560; background:linear-gradient(145deg,#b7873726,#10233780);
    }
    #eliteProfile.aq-royal-profile .elite-stats strong { color:#ffe4a4; }
    #eliteProfile.aq-royal-profile .elite-button { border-color:#d5a35585; color:#ffe4a4; }
    #eliteProfile.aq-royal-profile .elite-track i { background:linear-gradient(90deg,#bb7830,#ffedac); }
    #eliteProfile.aq-royal-profile .elite-kicker { color:#f2c979; }
    /* A red highlight travels across the actual letters, not the whole screen. */
    .aq-royal-signature,
    #eliteProfile.aq-royal-profile #profileName,
    #eliteProfile.aq-royal-profile #profileId {
      display:inline-block; color:#ffe4a1;
      background-image:linear-gradient(105deg,#e5b66c 0%,#ffeec6 33%,#ff233e 45%,#fff1e9 50%,#ff2446 54%,#ffeec6 67%,#e5b66c 100%);
      background-size:300% 100%; background-position:100% 50%;
      -webkit-background-clip:text; background-clip:text; -webkit-text-fill-color:transparent;
      direction:ltr; text-shadow:none; filter:drop-shadow(0 0 4px #f1354260);
      animation:aqRoyalRedSweep 2.8s ease-in-out infinite alternate;
    }
    #eliteProfile.aq-royal-profile #profileName { max-width:100%; }
    #eliteProfile.aq-royal-profile .aq-royal-badge { border-color:#f7b75e; }
    @keyframes aqRoyalRedSweep { from { background-position:100% 50%; } to { background-position:0% 50%; } }
    /* The room state contains canonical server-authenticated player IDs, shared by every viewer. */
    #roomView #playersGrid .player-card.aq-royal-player > b {
      color:#ff4260;
      font-weight:800;
      background-image:linear-gradient(105deg,#ff3156 0%,#ff3156 34%,#ff8b98 43%,#fff5ee 50%,#ff263f 57%,#ff3156 66%,#ff3156 100%);
      background-size:300% 100%;
      background-position:100% 50%;
      -webkit-background-clip:text;
      background-clip:text;
      -webkit-text-fill-color:transparent;
      text-shadow:none;
      filter:drop-shadow(0 1px 2px #070914) drop-shadow(0 0 4px #ff204e80);
      animation:aqRoyalRedSweep 2.8s ease-in-out infinite alternate;
    }
    @media(prefers-reduced-motion:reduce) {
      #roomView #playersGrid .player-card.aq-royal-player > b { animation:none; background-position:50% 50%; }
    }
    @media(prefers-reduced-motion:reduce) {
      .aq-royal-signature,#eliteProfile.aq-royal-profile #profileName,#eliteProfile.aq-royal-profile #profileId {
        animation:none; background-position:50% 50%; 
      }
    }
    .aq-royal-visitor {
      position:fixed; inset:0; margin:auto; width:min(92vw,440px); max-height:88dvh;
      padding:0; overflow:auto; border:2px solid #edc47b; border-radius:22px;
      background:linear-gradient(145deg,#27161c,#091a29); color:#f6f2ea;
      box-shadow:0 0 35px #c53e4950;
    }
    .aq-royal-visitor:not([open]) { display:none; }
    .aq-royal-visitor::backdrop { background:#050a13c9; }
    .aq-royal-visitor .aq-royal-visitor-avatar { display:block; width:84px; height:84px; object-fit:cover; border-radius:50%; border:3px solid #ffe4a1; box-shadow:0 0 0 3px #96601f,0 0 18px #efb74c80; }
    .aq-royal-visitor .aq-royal-visitor-body { padding:17px; text-align:center; display:grid; gap:10px; justify-items:center; }
    .aq-royal-visitor .aq-royal-title { font-size:28px; font-weight:800; }
    .aq-royal-visitor .aq-royal-visitor-id { font-size:13px; }
    .aq-royal-visitor .aq-royal-visitor-tag { border:1px solid #e9c479; padding:5px 12px; border-radius:7px; font-size:12px; }
    .aq-royal-visitor .aq-royal-visitor-stats { width:100%; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; }
    .aq-royal-visitor .aq-royal-visitor-stats div { padding:10px 3px; border:1px solid #b9955077; border-radius:10px; background:#122331; display:grid; gap:4px; }
    .aq-royal-visitor .aq-royal-visitor-stats strong { color:#ffe4a1; font-size:18px; }
    .aq-royal-visitor .aq-royal-visitor-stats small { font-size:11px; color:#c5cbd5; }
    .aq-royal-visitor button { padding:10px 20px; border:1px solid #e9c479; border-radius:9px; background:#101b29; color:#ffe4a1; cursor:pointer; }
  `;
  document.head.append(ownerProfileStyle);
  const ownerProfileBadge = document.createElement("span");
  ownerProfileBadge.className = "aq-royal-badge";
  const ownerProfileBadgeText = document.createElement("span");
  ownerProfileBadgeText.className = "aq-royal-signature";
  ownerProfileBadgeText.textContent = "♛ ROYAL EDITION · VIP";
  ownerProfileBadge.append(ownerProfileBadgeText);
  ownerProfileBadge.hidden = true;
  $("eliteProfile").querySelector(".elite-kicker").after(ownerProfileBadge);
  function renderOwnerProfile(profile) {
    const isOwner = profile?.registered === true && profile.id === "AQ-0B4A5585" &&
      profile.publicId === "AQ-SVQPRO";
    const hasRoyalEdition = isOwner || (profile?.registered === true && profile.royal_vip === true);
    $("eliteProfile").classList.toggle("aq-royal-profile", hasRoyalEdition);
    ownerProfileBadge.hidden = !hasRoyalEdition;
    $("eliteProfile").classList.toggle("aq-profile-founder",isOwner);
    $("profilePage").classList.toggle("founder-diamond",isOwner);
    $("profileName").classList.toggle("founder-name",isOwner);
    $("eliteProfile").querySelector(".elite-kicker").hidden=!isOwner;
    ownerProfileBadgeText.textContent=isOwner?"♛ IMPERIAL EDITION · المؤسس":"♛ ROYAL EDITION · VIP";
  }
  // This panel is only a UI convenience; the API verifies the authenticated owner separately.
  const ownerAdmin = (() => {
    const isOwner = () => currentProfile?.registered === true &&
      currentProfile.id === "AQ-0B4A5585" && currentProfile.publicId === "AQ-SVQPRO";
    const style = document.createElement("style");
    style.textContent = `
      .aq-admin-open { width:100%; margin:12px 0; padding:13px; border:1px solid #d5a355; border-radius:12px; color:#ffe1a0; background:#152333; font-weight:700; }
      .aq-admin-open[hidden] { display:none!important; }
      .aq-admin-dialog { position:fixed; inset:0; margin:auto; width:min(94vw,600px); max-height:88dvh; overflow:auto; padding:16px; border:1px solid #e9c479; border-radius:18px; color:#eef6ff; background:#0b1524; }
      .aq-admin-dialog:not([open]) { display:none; }
      .aq-admin-dialog::backdrop { background:#030710d9; }
      .aq-admin-dialog header,.aq-admin-search,.aq-admin-paging,.aq-admin-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .aq-admin-dialog header { justify-content:space-between; }
      .aq-admin-dialog h2 { font-size:20px; margin:0; color:#ffe1a0; }
      .aq-admin-dialog button { border:1px solid #70849a; background:#14283a; color:#f3faff; border-radius:8px; padding:8px 11px; cursor:pointer; font:inherit; }
      .aq-admin-dialog button:disabled { opacity:.45; }
      .aq-admin-dialog button.aq-admin-danger { border-color:#ff6574; color:#ff9da7; }
      .aq-admin-counts { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin:14px 0; }
      .aq-admin-counts div { border:1px solid #324d63; border-radius:10px; padding:10px; display:grid; text-align:center; gap:4px; background:#122132; }
      .aq-admin-counts strong { font-size:22px; color:#ffe1a0; }
      .aq-admin-counts small,.aq-admin-player small { color:#b5c5d5; }
      .aq-admin-search input { flex:1; min-width:90px; padding:10px; border:1px solid #406078; border-radius:8px; background:#0a1c2a; color:white; }
      .aq-admin-player { display:grid; gap:8px; background:#132132; padding:12px; border:1px solid #31495d; border-radius:10px; margin:8px 0; overflow-wrap:anywhere; }
      .aq-admin-player strong { font-size:16px; }
      .aq-admin-player small { display:block; }
      .aq-admin-paging { justify-content:space-between; margin-top:12px; }
      .aq-admin-status { color:#ffb5ab; min-height:1.4em; margin:8px 0; }
    `;
    document.head.append(style);
    const button = document.createElement("button");
    button.type = "button"; button.className = "aq-admin-open";
    button.textContent = "⚙ لوحة إدارة اللاعبين"; button.hidden = true;
    $("profilePage").querySelector(".aq-profile-admin-tools").prepend(button);
    const dialog = document.createElement("dialog"); dialog.className = "aq-admin-dialog";
    dialog.dir = "rtl"; dialog.setAttribute("aria-label", "لوحة إدارة اللاعبين");
    dialog.innerHTML = '<header><h2>إدارة اللاعبين</h2><button type="button" data-admin-close>إغلاق</button></header><div class="aq-admin-counts"></div><form class="aq-admin-search"><input type="search" placeholder="البحث بالاسم أو الآيدي" maxlength="40" aria-label="بحث اللاعبين"><button type="submit">بحث</button></form><p class="aq-admin-status" aria-live="polite"></p><div class="aq-admin-list"></div><div class="aq-admin-paging"><button type="button" data-admin-prev>السابق</button><span data-admin-page></span><button type="button" data-admin-next>التالي</button></div>';
    document.body.append(dialog);
    const el = selector => dialog.querySelector(selector);
    let page = 0, query = "", generation = 0, mutating = false;
    function node(tag, value) { const e=document.createElement(tag); if (value !== undefined) e.textContent=String(value); return e; }
    function close() { generation++; if (dialog.open) dialog.close(); el(".aq-admin-list").replaceChildren(); el(".aq-admin-counts").replaceChildren(); }
    async function api(path, body) {
      const response = await fetch("/api/admin/" + path, body === undefined
        ? { credentials:"same-origin", cache:"no-store" }
        : { method:"POST", credentials:"same-origin", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
      const result = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(result.error || "تعذّر الوصول إلى لوحة الإدارة.");
      return result;
    }
    function status(message) { el(".aq-admin-status").textContent=message; }
    function renderPlayer(p) {
      const row=node("div"); row.className="aq-admin-player";
      row.append(node("strong",p.name),node("small",(p.publicId||p.id)+" · "+(p.registered?"مسجّل":"ضيف")),
        node("small","المستوى "+progressionRules.levelOf(p.xp)+" · XP "+p.xp+" · "+p.wins+" فوز / "+p.losses+" خسارة"),
        node("small",p.owner?"حساب المالك":p.suspended?"حساب موقوف":p.play_banned?"محظور من اللعب":"نشط"));
      if (!p.owner) {
        const actions=node("div"); actions.className="aq-admin-actions";
        for (const [action,label,danger] of [[p.play_banned?"unban_play":"ban_play",p.play_banned?"فك حظر اللعب":"حظر اللعب",!p.play_banned],[p.suspended?"restore":"suspend",p.suspended?"إعادة تفعيل الحساب":"إيقاف الحساب",!p.suspended]]) {
          const b=node("button",label); b.type="button"; if(danger)b.className="aq-admin-danger";
          b.onclick=async()=>{
            if(mutating||!isOwner()||!dialog.open)return;
            if(danger&&!window.confirm(label+" — "+p.name+"؟"))return;
            mutating=true; b.disabled=true;
            try { await api("players/"+encodeURIComponent(p.id)+"/moderate",{action}); if(dialog.open){await load();status("تم تنفيذ الإجراء بنجاح.");} }
            catch(e){if(dialog.open)status(e.message);}
            finally {mutating=false;b.disabled=false;}
          };
          actions.append(b);
        }
        row.append(actions);
      }
      return row;
    }
    async function load() {
      if(!isOwner()||!dialog.open)return;
      const version=++generation; status("جارٍ تحميل الحسابات…");
      try {
        const data=await api("players?q="+encodeURIComponent(query)+"&page="+page);
        if(version!==generation||!dialog.open||!isOwner())return;
        const counts=el(".aq-admin-counts"); counts.replaceChildren();
        for(const [label,key] of [["كل الحسابات","total"],["المسجّلة","registered"],["الضيوف","guests"],["حظر اللعب","banned"],["الموقوفة","suspended"]]){
          const tile=node("div");tile.append(node("strong",data.counts[key]),node("small",label));counts.append(tile);
        }
        el(".aq-admin-list").replaceChildren(...data.players.map(renderPlayer));
        el("[data-admin-page]").textContent="صفحة "+(data.page+1);
        el("[data-admin-prev]").disabled=page===0;el("[data-admin-next]").disabled=!data.hasMore;
        status(data.players.length?"":"لا توجد حسابات مطابقة.");
      }catch(e){if(version===generation&&dialog.open)status(e.message);}
    }
    const auditButton=node("button","سجل تعديلات الإدارة");auditButton.type="button";el(".aq-admin-search").after(auditButton);
    const auditDialog=node("dialog");auditDialog.className="aq-admin-dialog";auditDialog.dir="rtl";const auditHeader=node("header"),auditTitle=node("h2","سجل التعديلات"),auditClose=node("button","إغلاق"),auditList=node("div"),auditPaging=node("div"),auditPrev=node("button","السابق"),auditNext=node("button","التالي");auditPaging.className="aq-admin-paging";auditHeader.append(auditTitle,auditClose);auditPaging.append(auditPrev,auditNext);auditDialog.append(auditHeader,auditList,auditPaging);document.body.append(auditDialog);let auditPage=0;
    const auditActions={ban_play:"حظر اللعب",unban_play:"فك حظر اللعب",suspend:"إيقاف الحساب",restore:"إعادة تفعيل الحساب",announce:"نشر إعلان",report_close:"إغلاق بلاغ",tournament_create:"إنشاء بطولة",tournament_close:"إغلاق تسجيل البطولة",tournament_reopen:"إعادة فتح التسجيل",tournament_cancel:"إلغاء البطولة",tournament_launch:"تفعيل البطولة",maintenance:"تغيير حالة الصيانة",recovery_approve:"موافقة استرداد",recovery_reject:"رفض استرداد",recovery_completed:"استرداد الحساب"};
    async function loadAudit(){if(!isOwner()||!auditDialog.open)return;auditList.replaceChildren(node("p","جارٍ تحميل السجل…"));try{const d=await api("audit?page="+auditPage);if(!isOwner()||!auditDialog.open)return;auditList.replaceChildren();if(!d.entries.length)auditList.append(node("p","لا توجد تعديلات مسجلة في هذه الصفحة."));for(const e of d.entries){const row=node("article");row.className="aq-admin-player";row.append(node("strong",auditActions[e.action]||e.action),node("small","المنفّذ: "+e.actor_id+" · الهدف: "+e.target_ref),node("small",window.AquaTime.display(e.created_at,document.documentElement.lang||"ar")));if(e.before_state||e.after_state)row.append(node("small","قبل: "+JSON.stringify(e.before_state||{})),node("small","بعد: "+JSON.stringify(e.after_state||{})));auditList.append(row);}auditPrev.disabled=auditPage===0;auditNext.disabled=!d.hasMore;}catch(e){auditList.replaceChildren(node("p",e.message));}}
    auditButton.onclick=()=>{if(!isOwner())return;auditPage=0;auditDialog.showModal();loadAudit();};auditClose.onclick=()=>auditDialog.close();auditPrev.onclick=()=>{if(auditPage>0){auditPage--;loadAudit();}};auditNext.onclick=()=>{auditPage++;loadAudit();};dialog.addEventListener("close",()=>{if(auditDialog.open)auditDialog.close();});
    const usageButton=node("button","إحصاءات الزيارات");usageButton.type="button";el(".aq-admin-search").after(usageButton);
    const usageDialog=node("dialog");usageDialog.className="aq-admin-dialog";usageDialog.dir="rtl";const usageHeader=node("header"),usageClose=node("button","إغلاق"),usageBody=node("div");usageHeader.append(node("h2","إحصاءات الاستخدام"),usageClose);usageDialog.append(usageHeader,node("p","آخر 30 يوماً · بيانات مجمعة اختيارية. المغادرة تعني إغلاق التطبيق أو انتقاله للخلفية، وليست عدداً فريداً للاعبين."),usageBody);document.body.append(usageDialog);
    const pageNames={hubHomePage:"الرئيسية",profilePage:"ملفي",worldPlayPage:"ساحة اللعب",roomsPage:"الغرف",globalChatPage:"الدردشة",friendsPage:"الأصدقاء",gameRulesPage:"دليل اللعبة",progressionPage:"التقدم والترتيب",communityPage:"العائلات والموسم",pactPage:"عهد أكوا",cityPage:"مدينة أكوا",officialPage:"البطولة",tournamentAdminPage:"إدارة البطولة",homeView:"إنشاء أو دخول غرفة",roomView:"المباراة"};
    usageButton.onclick=async()=>{if(!isOwner())return;usageDialog.showModal();usageBody.replaceChildren(node("p","جارٍ تحميل الإحصاءات…"));try{const d=await api("usage");if(!isOwner()||!usageDialog.open)return;usageBody.replaceChildren();if(!d.pages.length)usageBody.append(node("p","لا توجد بيانات اختيارية بعد."));for(const p of d.pages){const row=node("div");row.className="aq-admin-player";row.append(node("strong",pageNames[p.page]||p.page),node("small",p.views+" فتح · "+p.exits+" مغادرة"));usageBody.append(row);}}catch(e){usageBody.replaceChildren(node("p",e.message));}};usageClose.onclick=()=>usageDialog.close();dialog.addEventListener("close",()=>{if(usageDialog.open)usageDialog.close();});
    const maintenanceButton=node("button","إدارة وضع الصيانة");maintenanceButton.type="button";el(".aq-admin-search").after(maintenanceButton);
    const maintDialog=node("dialog");maintDialog.className="aq-admin-dialog";maintDialog.dir="rtl";const maintHeader=node("header"),maintClose=node("button","إغلاق"),maintStatus=node("p"),maintForm=node("form"),maintLabel=node("label","تفعيل الصيانة للمباريات الجديدة "),maintToggle=node("input"),maintMessage=node("textarea"),maintSave=node("button","حفظ حالة الصيانة");maintToggle.type="checkbox";maintLabel.append(maintToggle);maintMessage.maxLength=240;maintMessage.rows=3;maintMessage.placeholder="رسالة الصيانة";maintMessage.setAttribute("aria-label","رسالة الصيانة");maintSave.type="submit";maintHeader.append(node("h2","وضع الصيانة"),maintClose);maintForm.append(maintLabel,maintMessage,maintSave);maintDialog.append(maintHeader,node("p","لا يقطع هذا الوضع المباريات الجارية؛ يوقف إنشاء مباريات جديدة حتى تعيد تفعيلها."),maintForm,maintStatus);document.body.append(maintDialog);
    maintenanceButton.onclick=async()=>{if(!isOwner())return;maintDialog.showModal();maintSave.disabled=true;maintStatus.textContent="جارٍ التحميل…";try{const d=await api("maintenance");maintToggle.checked=d.enabled;maintMessage.value=d.message;maintStatus.textContent=d.enabled?"الصيانة مفعّلة":"اللعب متاح";maintSave.disabled=false;}catch(e){maintStatus.textContent=e.message;}};maintClose.onclick=()=>maintDialog.close();dialog.addEventListener("close",()=>{if(maintDialog.open)maintDialog.close();});maintForm.onsubmit=async e=>{e.preventDefault();if(!isOwner()||maintSave.disabled)return;if(maintToggle.checked&&!confirm("تفعيل الصيانة؟ لن تبدأ مباريات جديدة."))return;maintSave.disabled=true;try{const d=await api("maintenance",{enabled:maintToggle.checked,message:maintMessage.value});maintStatus.textContent=d.enabled?"تم تفعيل الصيانة.":"تم إيقاف الصيانة وفتح اللعب.";window.AquaMaintenance?.update(d);}catch(e){maintStatus.textContent=e.message;}finally{maintSave.disabled=false;}};
    window.AquaRecovery.installAdmin({parent:dialog,anchor:el(".aq-admin-search"),api,isOwner});
    window.AquaServerMonitor?.installAdmin({parent:dialog,anchor:el(".aq-admin-search"),api,isOwner});
    const exportButton=node("button","حفظ ملف اللاعبين (Excel / CSV)");exportButton.type="button";
    el(".aq-admin-search").after(exportButton);
    exportButton.onclick=async()=>{
      if(!isOwner()||exportButton.disabled)return;exportButton.disabled=true;status("جارٍ تجهيز وحفظ الملف…");
      try{
        const result=await window.AquaAdminExport.savePlayers({cap:window.Capacitor,fetcher:window.fetch.bind(window),doc:document,urls:window.URL,delay:window.setTimeout.bind(window)});
        if(isOwner()&&dialog.open)status(result.message);
      }catch(e){if(isOwner()&&dialog.open)status(e.message||"تعذّر حفظ الملف.");}finally{exportButton.disabled=false;}
    };
    el("[data-admin-close]").onclick=close;
    dialog.addEventListener("close",()=>{generation++;el(".aq-admin-list").replaceChildren();el(".aq-admin-counts").replaceChildren();});
    el(".aq-admin-search").onsubmit=e=>{e.preventDefault();query=el(".aq-admin-search input").value.trim();page=0;load();};
    el("[data-admin-prev]").onclick=()=>{if(page>0){page--;load();}};
    el("[data-admin-next]").onclick=()=>{page++;load();};
    button.onclick=()=>{if(!isOwner())return;query="";page=0;el(".aq-admin-search input").value="";if(!dialog.open)dialog.showModal();load();};
    return { sync(){button.hidden=!isOwner();if(!isOwner())close();}, close };
  })();
  const supportPanel = createSupportPanel({getProfile:()=>currentProfile});
  function renderProfile() {
    window.AquaPact?.profile(currentProfile);window.AquaCity?.profile(currentProfile);window.AquaHome?.profile(currentProfile);
    renderOwnerProfile(currentProfile);
    window.rankFX.profile(currentProfile);window.AquaModes?.profile(currentProfile);
    ownerAdmin.sync();
    supportPanel.sync();
    const { xp = 0, wins = 0, losses = 0 } = currentProfile || {};
    const progress=progressionRules.progressFor(xp),level=progress.level;
    $("eliteRank").dataset.rank=progress.style;
    const portrait=document.querySelector(".elite-avatar");
    portrait.dataset.frameStyle=safeStyle(currentProfile?.frame_style);
    portrait.dataset.bagRing=safeStyle(currentProfile?.ring_style||currentProfile?.frame_style);
    const badge=$("profileBagTitle"),selectedTitle=currentProfile?.title_style;
    badge.hidden=!selectedTitle||!!currentProfile?.city?.equipped?.title;
    badge.textContent=progressionRules.STYLE_NAMES[selectedTitle]||"";window.AquaCosmetics?.title(badge,badge.hidden?null:selectedTitle);
    window.rankFX.rankLabel($("eliteRank"),currentProfile?.id,progress.style,progress.rank);
    $("eliteProgress").style.width = progress.percent + "%";
    $("eliteWins").textContent = wins;
    $("eliteLosses").textContent = losses;
    $("eliteRate").textContent = wins + losses ? Math.round(100 * wins / (wins + losses)) + "%" : "—";
    $("profileName").textContent = currentProfile?.name || "لاعب";
    $("profileId").textContent = currentProfile?.publicId || playerId;
    $("profileLevel").textContent = "المستوى " + level;
    $("profileXp").textContent = xp.toLocaleString("en-US") + " XP" + (progress.maxed?" · MAX":"");
    $("profileRemaining").hidden = progress.maxed;
    $("profileRemaining").textContent = progress.maxed?"":"متبقي "+progress.remaining.toLocaleString("en-US")+" XP";
    $("eliteProgress").parentElement.setAttribute("aria-valuenow",String(progress.percent));
    const showLegacy = Boolean(legacyStats && (legacyStats.xp || legacyStats.wins || legacyStats.losses) && localStorage.getItem("mafiaLegacyOwner") === playerId);
    $("legacyStats").hidden = !showLegacy;
    if (showLegacy) $("legacyStats").textContent = "سجل هذا الجهاز قبل التحديث · " + (legacyStats.wins || 0) + " فوز · " + (legacyStats.losses || 0) + " خسارة · " + (legacyStats.xp || 0) + " XP";
    const photo = currentProfile?.avatar || (playerId && localStorage.getItem(photoKey()));
    $("profileAvatar").hidden = !photo;
    $("profileAvatarFallback").hidden = Boolean(photo);
    if (photo) $("profileAvatar").src = photo;
    else $("profileAvatar").removeAttribute("src");
  }
  $("eliteCopy").onclick = async () => {
    const publicId = currentProfile?.publicId || playerId;
    try { await navigator.clipboard.writeText(publicId); toast("تم نسخ معرّف اللاعب"); }
    catch { toast(publicId); }
  };
  $("profileAudioOpen").addEventListener("click",()=>{const d=$("profileAudioDialog");if(!d.open)d.showModal();});
  $("musicPreference").checked=localStorage.getItem("mafiaMusic")!=="off";$("musicPreference").onchange=()=>localStorage.setItem("mafiaMusic",$("musicPreference").checked?"on":"off");
  let avatarSaving=false;
  async function saveProfileAvatar(avatar,account){
    if(avatarSaving)throw new Error("انتظر اكتمال حفظ الصورة الحالية.");
    if(account!==playerId||!currentProfile?.registered)throw new Error("سجّل الدخول من جديد.");
    avatarSaving=true;
    try{
      const response=await fetch("/api/profile/avatar",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({avatar})});
      if(!response.ok)throw new Error((await response.json().catch(()=>({}))).error||"تعذّر حفظ الصورة.");
      if(account!==playerId)return;
      try{localStorage.setItem(photoKey(),avatar);}catch(_){}
      currentProfile={...currentProfile,avatar};renderProfile();toast("تم حفظ الصورة الشخصية");
    }finally{avatarSaving=false;}
  }
  $("profilePhoto").onchange=()=>{
    const input=$("profilePhoto"),f=input.files[0],account=playerId;input.value="";
    if(!f||!f.type.startsWith("image/")||!currentProfile?.registered)return;
    const url=URL.createObjectURL(f),img=new Image();
    img.onload=async()=>{try{
      if(account!==playerId)return;
      const cv=document.createElement("canvas");cv.width=cv.height=128;const d=Math.min(img.width,img.height);
      cv.getContext("2d").drawImage(img,(img.width-d)/2,(img.height-d)/2,d,d,0,0,128,128);
      await saveProfileAvatar(cv.toDataURL("image/webp",.82).startsWith("data:image/webp;")?cv.toDataURL("image/webp",.82):cv.toDataURL("image/jpeg",.8),account);
    }catch(e){toast(e.message||"تعذّر حفظ الصورة.");}finally{URL.revokeObjectURL(url);}};
    img.onerror=()=>{URL.revokeObjectURL(url);toast("الصورة غير صالحة.");};img.src=url;
  };
  const avatarGallery=window.createAquaAvatarGallery?.({getProfile:()=>currentProfile,saveAvatar:saveProfileAvatar,pickFile:()=>$("profilePhoto").click(),toast});
  $("profileAvatarPicker").onclick=()=>avatarGallery?avatarGallery.open():$("profilePhoto").click();
  renderProfile();
  function syncRankArrivals(grid){
    const crowned=[];
    for(const seat of grid.querySelectorAll(".player-card[data-player]")){
      const p=room.players.find(x=>x.id===seat.dataset.player);
      if(!p||p.bot)continue;
      const tier=safeStyle(p.entryStyle),key=room.id+":"+tier;
      if(!p.connected){delete seat.dataset.arrived;continue;}
      if(seat.dataset.arrived===key)continue;
      seat.dataset.arrived=key;
      seat.querySelector(".aq-rank-ring")?.remove();
      const ring=document.createElement("span");
      ring.className="aq-rank-ring";ring.setAttribute("aria-hidden","true");
      ring.dataset.tier=tier;
      if(tier==="legendary"){
        const crown=document.createElement("i");crown.textContent="♛";ring.append(crown);
        if(room.phase==="lobby")crowned.push(p.name);
      }
      seat.append(ring);
    }
    if(crowned.length&&!globalThis.rankFX)toast("وصل صاحب عرش الخلود · "+crowned.join("، "));
  }
  function render() {
    if (!room) return;
    const me = room.players.find(p => p.id === playerId);
    const isHost = room.hostId === playerId;
    $("roomView").dataset.phase=room.phase;
    gameFx.update(room);window.AquaCommunity?.summary(room);essential.roomState(room);
    if(room.phase==="ended"){const finished=room.gameId;window.AquaAds?.completed(room,currentProfile,()=>room?.phase==="ended"&&room.gameId===finished&&!document.hidden);}
    if(room.phase==="lobby")roleRevealKey="";
    if(room.myRole&&room.phase!=="ended"){const key=room.id+"|"+room.myRole;if(key!==roleRevealKey){roleRevealKey=key;const card=$("roleCard");card.classList.remove("aq-role-reveal");void card.offsetWidth;card.classList.add("aq-role-reveal");}}
    const phaseNames = { lobby:"ردهة الانتظار", night:"الليل · الأدوار السرية", recap:room.nightReport?.kind==="ballot"?"نتيجة التصويت الحاسم":"شروق الشمس · نتائج الليلة", discussion:"النهار · النقاش", defense:"فرصة التبرير", day:room.ballotStage===3?"التصويت الحاسم":room.ballotStage===2?"إعادة التصويت":"التصويت الأول", ended:"انتهت اللعبة" };
    $("phaseLabel").textContent = phaseNames[room.phase] || room.phase;
    $("roomSub").textContent = room.phase === "lobby" ? "شارك الرمز مع أصدقائك وانتظر انضمامهم." : "الجولة " + room.round + " · " + (room.phase === "night" ? "المدينة نائمة..." : room.phase === "recap" ? "الحكم يعلن نتائج الليلة" : room.phase === "discussion" ? "وقت النقاش" : room.phase === "defense" ? "فرصة التبرير" : room.phase === "day" ? "وقت التصويت" : room.winner==="draw"?"تعادل":room.winner === "town" ? "انتصار أهل المدينة" : "انتصار المافيا");
    $("playerCount").textContent = room.players.length + "/" + room.settings.maxPlayers;
    $("trainingTools").hidden=!room.training;
    const endTurn=$("endTurnBtn");
    endTurn.hidden=!room.canEndTurn;
    endTurn.disabled=pendingEndTurn===speechTurnKey(room);
    $("nightCurtainTrainingRestart").hidden=!room.training;
    $("copyCodeBtn").hidden=!!room.training||!!room.official||!!room.championLounge;
    renderReferee(me);
    if(!roomProfileAllowed())social.closePlayerProfile("room");
    const grid = $("playersGrid");
    const markup=room.players.map(p=>{
      const label=p.revealedRole?roleInfo[p.revealedRole]?.[1]:p.silenced?"مكتوم":room.speakerId===p.id?"دور الحديث":p.isMafia&&p.id!==playerId?roleInfo[p.teammateRole]?.[1]||"زميل المافيا":room.phase==="lobby"?(!p.connected?"غير متصل":p.ready?"جاهز":"بانتظار الجاهزية"):p.id===playerId?"أنت":p.isHost?"المضيف":p.connected?"متصل":"غير متصل";
      const tone=((Number(p.seat)||1)-1)%8, eligible=seatEligible(p), selected=(room.phase==="day"?room.myVoteTarget:room.myAction?.targetId)===p.id, concealed=room.phase==="night"&&["intro","meeting"].includes(room.nightStep)&&!p.isMafia;
      const extra=(["day","defense"].includes(room.phase)?'<span class="aq-seat-votes">✓ '+(room.voteCounts?.[p.id]||0)+'</span>':"")+(p.revealedRole?'<span class="aq-seat-role" data-role="'+esc(p.revealedRole)+'"><i></i><b>'+esc(roleInfo[p.revealedRole]?.[1]||"")+'</b></span>':"");
      const seatClasses=["player-card","tone-"+tone,!p.bot&&"aq-frame-"+safeStyle(p.frameStyle),!p.bot&&"aq-entry-"+safeStyle(p.entryStyle),p.id===playerId&&"me",p.bot&&"aq-bot-seat",!p.alive&&"dead",p.micOn&&"speaking",p.id==="AQ-0B4A5585"&&"aq-royal-player",eligible&&"aq-seat-target",selected&&"aq-seat-selected",room.speakerId===p.id&&"aq-speaker",room.phase==="defense"&&room.defenseCandidates?.includes(p.id)&&"aq-defendant",concealed&&"aq-seat-concealed",roomProfileAllowed(p)&&"aq-profile-seat"].filter(Boolean).join(" ");
      return '<div class="'+seatClasses+'" data-player="'+p.id+'" '+((eligible||roomProfileAllowed(p))?'role="button" tabindex="0"':'')+'><span class="aq-seat-number">'+p.seat+'</span><div class="aq-seat-extra">'+extra+'</div><span class="status '+(!p.connected?'off':'')+'"></span><div class="avatar"><span class="aq-seat-initial">'+esc(p.name.slice(0,1).toUpperCase())+'</span>'+(!p.bot?'<img class="aq-seat-photo" alt="" loading="lazy" src="'+("/api/players/"+encodeURIComponent(p.id)+"/avatar")+'">':"")+'</div><div class="aq-camera-surface" aria-hidden="true"><video class="remote-video" id="video-'+p.id+'" autoplay playsinline muted></video></div><b>'+esc(p.name)+'</b><small>'+esc(p.micOn?"🎙 يتحدث الآن":label)+'</small></div>';
    }).join("");
    if(grid.dataset.markup !== markup){
      const template=document.createElement("template"); template.innerHTML=markup;
      const existing=new Map(Array.from(grid.children).map(el=>[el.dataset.player,el]));
      for(const fresh of Array.from(template.content.children)){const old=existing.get(fresh.dataset.player);if(old){const live=old.classList.contains("camera-live");old.className=fresh.className;old.classList.toggle("camera-live",live);old.querySelector(".status").className=fresh.querySelector(".status").className;for(const tag of [".aq-seat-initial",":scope > b","small",".aq-seat-number"])old.querySelector(tag).textContent=fresh.querySelector(tag).textContent;old.querySelector(".aq-seat-extra").replaceChildren(...fresh.querySelector(".aq-seat-extra").childNodes);for(const attr of ["role","tabindex"]){if(fresh.hasAttribute(attr))old.setAttribute(attr,fresh.getAttribute(attr));else old.removeAttribute(attr);}existing.delete(fresh.dataset.player);}else grid.append(fresh);}
      for(const old of existing.values())old.remove();grid.dataset.markup=markup;
    }
    syncRankArrivals(grid);
    window.rankFX.room(room,playerId);window.AquaModes?.room(room);
    grid.querySelectorAll(".empty-seat").forEach(el=>el.remove());
    const capacity=room.settings.maxPlayers;
    grid.dataset.capacity=String(capacity);
    grid.dataset.crowded=String(capacity>=13);
    grid.style.setProperty("--seat-size",(capacity<=12?21-(capacity-6)*.75:16.5-(capacity-12)*.5)+"%");
    grid.style.setProperty("--camera-size",(capacity<=12?21-(capacity-6)*.75:16.5-(capacity-12)*.5)+"%");
    const seatColors=["#ff3159","#24b9ff","#37f58b","#ffce42","#b56cff","#ff873b","#00f5df","#ff79ce","#a8ef42","#777bff","#ffb8a1","#e5f5ff","#76bbaf","#d4aaff","#ffaf55","#81b8fe"];const place=(el,seat)=>{el.dataset.seatNumber=String(seat);el.style.setProperty("--seat-voice",seatColors[(seat-1)%seatColors.length]||seatColors[0]);const a=(seat-1)*2*Math.PI/capacity-Math.PI/2;el.style.left=(50+42*Math.cos(a))+"%";el.style.top=(50+42*Math.sin(a))+"%";};
    grid.dataset.capacity=capacity;
    for(const p of room.players){const el=Array.from(grid.children).find(e=>e.dataset.player===p.id);if(el)place(el,Number(p.seat)||room.players.indexOf(p)+1);}
    for(let seat=1;seat<=capacity;seat++){if(room.players.some((p,i)=>(Number(p.seat)||i+1)===seat))continue;const el=document.createElement("div");el.className="empty-seat";el.textContent="+";el.setAttribute("aria-label","مقعد فارغ "+seat);place(el,seat);grid.append(el);}
    updateCameraPreference();
    for(const p of room.players)updateSeatVideo(p.id);
    $("hostControls").classList.toggle("hidden", !isHost);
    $("startBtn").classList.toggle("hidden", room.phase !== "lobby");
    $("nextBtn").classList.add("hidden");
    $("nextBtn").disabled=true;
    $("hostControls").classList.toggle("hidden", !isHost || room.championLounge || !["lobby","ended"].includes(room.phase));
    $("restartBtn").classList.toggle("hidden", room.phase !== "ended" || !isHost || !!room.official&&room.official.leg!==1);
    $("restartBtn").textContent=room.official?"الجولة الثانية: تبديل الأدوار":"إعادة المباراة";
    $("roomReconnectNotice").hidden=mediaReady;
    const canInvite=mediaReady&&room.phase==="lobby"&&!room.training&&!room.official&&!room.championLounge&&room.players.length<capacity&&(!room.settings.private||isHost);
    $("inviteFriendsBtn").hidden=!canInvite;
    if(!canInvite&&$("inviteFriendsDialog").open)$("inviteFriendsDialog").close();
    $("botStartBtn").hidden=!(isHost && !room.official && !room.championLounge && room.settings.mode!=="pro" && room.settings.private && room.phase==="lobby" && room.players.length>=2 && room.players.length<capacity && room.players.every(x=>x.connected&&!x.bot));
    $("startBtn").disabled = !mediaReady||room.players.length<6||(["pro","official"].includes(room.settings.mode)&&room.players.length!==room.settings.maxPlayers)||room.players.some(p=>!p.connected||(!room.training&&!p.ready));
    $("botStartBtn").disabled=!mediaReady||room.players.some(p=>!p.connected||!p.ready);
    const role = room.myRole;
    updatePhaseClock();
    $("roleCard").classList.toggle("hidden", !role);
    if(!role && !$("roomRolePage").hidden)closeRoomUtility();
    if (role && roleInfo[role]) {
      $("roleCard").dataset.role=role;
      $("roleCard").dataset.cardStyle=safeStyle(currentProfile?.card_style);
      $("roomRolePage").dataset.cardStyle=safeStyle(currentProfile?.card_style);
      $("roleIcon").textContent=""; $("roleIcon").dataset.aqIcon=roleInfo[role][0]; $("roleName").textContent=roleInfo[role][1]; $("roleDesc").textContent=roleInfo[role][2];
    }
    const investigations=$("investigationResults");
    investigations.classList.toggle("hidden",!["elder","citizen_sniper","sniper","mafia"].includes(role));
    investigations.textContent=role==="elder"?(room.elderRevealed?"تم كشف بطاقتك · تصويتك بثلاثة أصوات":"بطاقتك سرية حتى تقرر كشفها"):room.shotUsed?"تم استخدام الطلقة":"الطلقة متاحة إذا جاء دورك";
    $("elderRevealBtn").hidden=!room.canReveal;
    $("roleDetailsBtn").textContent=room.canReveal?"كشف البطاقة ›":"التفاصيل ›";
    renderActions(me);
    const speak=canSpeak();
    updateCameraUI();
    renderNightCurtain(room);
    if(!speak){holdingTalk=false;micOn=false;window.MafiaAudio?.mic(false);localMicStream?.getAudioTracks().forEach(t=>t.enabled=false);$("pushToTalk").classList.remove("pressed");refreshSenders();}
    $("pushToTalk").disabled = !speak;
    $("chatInput").disabled = !mediaReady||(!room.spectator&&(!me || (!me.alive && room.phase!=="ended") || ["night","recap","day"].includes(room.phase) || room.phase==="discussion"&&!room.canSpeak || room.phase==="defense"&&!room.canDefendText));
    $("chatForm").querySelector("button").disabled=$("chatInput").disabled;
    $("roomChatStatus").hidden=!$("chatInput").disabled;
    $("voiceTitle").textContent = micOn ? "الميكروفون مفتوح" : room.spectator?"صوت المقصيين فقط":"الصوت الجماعي";
    $("roomChatBtn").querySelector("b").textContent=room.spectator?"دردشة المقصيين":"الدردشة";
    $("voiceHint").textContent = !speak ? "الحكم أغلق الميكروفون في هذه المرحلة" : micOn ? "أنت تتحدث الآن — ارفع إصبعك للكتم" : "اضغط باستمرار للتحدث";
    $("voiceDot").classList.toggle("active", micOn);
    $("pushToTalk").classList.toggle("active", micOn);
    $("pushToTalk").setAttribute("aria-pressed", String(micOn));
    syncPeers();
    refreshRemoteAudio();
    $("eventLog").innerHTML = room.log.slice().reverse().map(e=>'<p>'+esc(e.text)+'<time>'+new Date(e.at).toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"})+'</time></p>').join("");
    if(room.missedTurns>=2&&me?.alive&&room.phase!=="lobby"&&room.phase!=="ended")$("voiceHint").textContent+=" · فاتتك اختيارات، تابع دورك.";
    const chatList=$("chatMessages"), chatAtBottom=chatList.scrollHeight-chatList.scrollTop-chatList.clientHeight<40;
    const chatMarkup = (room.spectator?room.spectatorChat||[]:room.chat).map(m=>'<div class="chat-line '+(m.playerId===playerId?'me':'')+(m.playerId==="AQ-0B4A5585"?" imperial-msg":"")+'"><b>'+esc(m.name)+'</b>'+esc(m.message)+'</div>').join("");
    if(chatList.innerHTML!==chatMarkup){chatList.innerHTML=chatMarkup;if(chatAtBottom)chatList.scrollTop=chatList.scrollHeight;}
    fitRoomTable();
  }

  const utilityDialog=$("roomUtilityDialog");
  function closeRoomUtility(){
    if(!utilityDialog.open)return;
    if(typeof utilityDialog.close==="function")utilityDialog.close();
    else utilityDialog.removeAttribute("open");
  }
  function openRoomUtility(page){
    if(!room||$("roomView").classList.contains("hidden")||!$("nightCurtain").hidden)return;
    if(holdingTalk||micOn)stopTalking();
    const isChat=page==="chat", isRole=page==="role";
    if(isRole&&!room.myRole)return;
    $("roomLogPage").hidden=page!=="log";
    $("roomChatPage").hidden=!isChat;
    $("roomRolePage").hidden=!isRole;
    $("roomUtilityTitle").textContent=isRole?($("roleName").textContent||"هويتك السرية"):isChat?(room.spectator?"دردشة المقصيين":"الدردشة"):"سجل المدينة";
    if(!utilityDialog.open){
      if(typeof utilityDialog.showModal==="function")utilityDialog.showModal();
      else utilityDialog.setAttribute("open","");
    }
    $("roomUtilityClose").focus();
    if(isChat)$("chatMessages").scrollTop=$("chatMessages").scrollHeight;
  }
  $("roomLogBtn").addEventListener("click",()=>openRoomUtility("log"));
  $("roomChatBtn").addEventListener("click",()=>openRoomUtility("chat"));
  $("roleDetailsBtn").addEventListener("click",()=>openRoomUtility("role"));
  $("roomUtilityClose").addEventListener("click",closeRoomUtility);
  utilityDialog.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();closeRoomUtility();}});
  new MutationObserver(()=>{if($("roomView").classList.contains("hidden")){closeRoomUtility();social.closePlayerProfile("room");}}).observe($("roomView"),{attributes:true,attributeFilter:["class"]});

  // Keep the entire board in the available phone viewport, leaving a usable
  // minimum table size on unusually short screens (normal scroll still works).
  let tableFitFrame=0;
  function fitRoomTable(){
    if(tableFitFrame)return;
    tableFitFrame=requestAnimationFrame(()=>{
      tableFitFrame=0;
      const view=$("roomView"), wrap=view.querySelector(".aq-table-wrap"), panel=view.querySelector(".game-grid");
      if(view.classList.contains("hidden")||!view.clientHeight||!wrap||!panel)return;
      const style=getComputedStyle(view);
      const padding=(parseFloat(style.paddingTop)||0)+(parseFloat(style.paddingBottom)||0);
      let available=view.clientHeight-padding-(panel.offsetHeight-wrap.offsetHeight)-2;
      // A full-height panel contains flexible whitespace; measuring its total
      // height would count that whitespace as fixed UI and keep the board small.
      if(window.matchMedia("(max-width:760px)").matches){
        const players=wrap.closest(".players-panel"), referee=wrap.parentElement;
        const px=(value)=>parseFloat(value)||0;
        const outer=(el)=>{
          if(!el||getComputedStyle(el).display==="none")return 0;
          const s=getComputedStyle(el);
          return el.offsetHeight+px(s.marginTop)+px(s.marginBottom);
        };
        const chrome=(el)=>{
          const s=getComputedStyle(el);
          return px(s.paddingTop)+px(s.paddingBottom)+px(s.borderTopWidth)+px(s.borderBottomWidth);
        };
        if(players&&referee){
          const fixed=[...players.children].filter(el=>el!==referee).reduce((sum,el)=>sum+outer(el),0)
            +[...referee.children].filter(el=>el!==wrap).reduce((sum,el)=>sum+outer(el),0);
          available=view.clientHeight-padding-chrome(panel)-chrome(players)-chrome(referee)-fixed-20;
        }
      }
      const size=Math.max(250,Math.min(580,Math.floor(available)));
      if(wrap.style.getPropertyValue("--aq-table-fit")!==size+"px")wrap.style.setProperty("--aq-table-fit",size+"px");
    });
  }
  window.addEventListener("resize",fitRoomTable);
  if(typeof ResizeObserver==="function"){
    const fitObserver=new ResizeObserver(fitRoomTable);
    for(const selector of ["#roomView",".aq-room-strip","#roleCard","#actionArea",".aq-referee-details","#trainingTools","#refereeStages",".voice-panel"]){
      const el=document.querySelector(selector);if(el)fitObserver.observe(el);
    }
  }
  function canSpeak(){return Boolean(mediaReady&&room?.canSpeak);}
  function seatEligible(p){if(!room||!p?.alive||!room.players.find(x=>x.id===playerId)?.alive)return false;const action=room.phase==="day"?"vote":room.myNightAction;if(action==="vote"&&room.official?.myTeamIds.includes(p.id))return false;if(!action||room.phase==="day"&&room.myVoteCast||room.phase==="night"&&room.myAction||room.phase==="day"&&Array.isArray(room.voteCandidates)&&!room.voteCandidates.includes(p.id))return false;return (p.id!==playerId||["protect","silence"].includes(action))&&!(action==="kill"&&p.isMafia);}
  let pendingSeat="";
  function selectSeat(id){const p=room?.players.find(x=>x.id===id);if(!seatEligible(p))return;const key=room.id+":"+room.round+":"+room.phase+":"+room.nightStep+":"+room.ballotStage;if(pendingSeat===key)return;pendingSeat=key;setTimeout(()=>{if(pendingSeat===key)pendingSeat="";},1800);send(room.phase==="day"?"vote":"night_action",{action:room.phase==="day"?"vote":room.myNightAction,targetId:id,round:room.round,phase:room.phase,ballot:room.ballotStage});}
  function roomProfileAllowed(p){
    return !!room&&["lobby","discussion","defense","ended"].includes(room.phase)&&(!p||(!p.bot&&p.id!==playerId));
  }
  function tapRoomSeat(id){
    const person=room?.players.find(p=>p.id===id);
    if(seatEligible(person))return selectSeat(id);
    if(roomProfileAllowed(person)&&person){
      if(holdingTalk||micOn)stopTalking();
      const roomId=room.id;
      social.openPlayerProfile(person,{source:"room",canOpen:()=>room?.id===roomId&&roomProfileAllowed(person)&&room.players.some(p=>p.id===id)}).catch(e=>toast(e.message));
    }
  }
  $("playersGrid").addEventListener("load",e=>{if(e.target.classList?.contains("aq-seat-photo"))e.target.classList.add("loaded");},true);
  $("playersGrid").addEventListener("click",e=>{const seat=e.target.closest("[data-player]");if(seat)tapRoomSeat(seat.dataset.player);});
  $("playersGrid").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){const seat=e.target.closest("[data-player]");if(seat){e.preventDefault();tapRoomSeat(seat.dataset.player);}}});
  function setNightCurtainVisible(visible){
    $("nightCurtain").hidden=!visible;
    $("roomView").inert=!!visible;
  }
  function renderNightCurtain(state){
    const waiting=state.phase==="night"&&!state.nightVisible&&!state.spectator;
    setNightCurtainVisible(waiting);
    if(!waiting)return;
    closeRoomUtility();
    const title=state.nightIntro?"يتم تعريف المافيا على بعضها":"المدينة نائمة · انتظر دورك";
    const content=$("nightCurtainText");
    if(content.dataset.aqNightText!==title){content.dataset.aqNightText=title;content.textContent=title;}
    const info=roleInfo[state.myRole];
    $("nightCurtainRoleCard").hidden=!info;
    const role=$("nightCurtainRole");
    const name=info?.[1]||"";
    if(role.dataset.aqNightRole!==name){role.dataset.aqNightRole=name;role.textContent=name;}
    $("nightCurtainRoleIcon").textContent=""; $("nightCurtainRoleIcon").dataset.aqIcon=info?.[0]||"";
  }
  function renderReferee(me){
    const stages={lobby:["بانتظار اللاعبين","تحتاج الغرفة إلى ستة لاعبين متصلين على الأقل. المضيف يبدأ المباراة."],
      night:["الجولة "+room.round+" · حلّ الليل","أصحاب الأدوار الخاصة ينفذون مهامهم سراً. الحكم ينهي الليل عند اكتمال المهام أو انتهاء الوقت."],
      recap:room.nightReport?.kind==="ballot"?["نتيجة التصويت","استمع إلى إعلان الحكم قبل إقصاء المقعد."]:["نتائج الليلة "+room.round,"استمع إلى إعلان الحكم قبل بدء النقاش."],
      discussion:["الجولة "+room.round+" · دور الحديث",room.canSpeak?"دورك الآن! تحدث قبل انتهاء الوقت.":"استمع إلى صاحب المقعد الذي يتحدث حتى انتهاء وقته."],
      defense:["فرصة التبرير",room.canSpeak?"دورك: حاول إقناع اللاعبين بتغيير أصواتهم.":room.canDefendText?"دورك: دافع عن نفسك كتابةً لأنك مسكّت.":"استمع إلى دفاع صاحب المقعد قبل إعادة التصويت."],
      day:[room.ballotStage===3?"التصويت الحاسم":room.ballotStage===2?"إعادة التصويت":"التصويت الأول",room.ballotStage===3?"اختَر من المقاعد المتعادلة فقط، أو امتنع.":room.ballotStage===2?"يمكنك تغيير اختيارك بعد سماع الدفاع.":"صوّت للاعب واحد أو امتنع. لا إقصاء قبل الدفاع."],
      ended:[room.winner==="draw"?"تعادل الفريقين":room.winner==="town"?"انتصار أهل المدينة":"انتصار المافيا","انتهت المباراة. ظهرت أدوار اللاعبين على الطاولة."]};
    let [title,instruction]=stages[room.phase]||stages.lobby;
    if(room.phase==="night"){const desc={intro:["تعريف فريق المافيا","تعرّف إلى فريقك خلال 10 ثوانٍ."],meeting:["اجتماع المافيا","تحدثوا سراً وخططوا مع فريقكم."],joker:["دور الجوكر","عطّل قدرة لاعب في هذه الليلة مرة واحدة في المباراة."],silence:["دور مافيا التسكيت","اختر لاعباً واحداً لتسكيت صوته طوال النهار، ويمكنك اختيار نفسك."],kill:["اختيار هدف المافيا","اضغط على المقعد المستهدف. النتيجة تظهر عند شروق الشمس."],protect:["دور الطبيب","اضغط على مقعد لتحميه، ويمكن حماية نفسك."],citizen_shot:["دور قناص الصالحين","اختر مقعداً من المافيا أو أجّل الطلقة. إذا اخترت من الصالحين تُقصيان معاً."]}[room.nightStep];if(desc)[title,instruction]=desc;}
    $("refereePanel").dataset.stage=room.phase;
    if($("refereeTitle").textContent!==title)$("refereeTitle").textContent=title;
    if($("refereeInstruction").textContent!==instruction)$("refereeInstruction").textContent=instruction;
    const notice=room.referee?.notice||"";
    if($("refereeNotice").textContent!==notice)$("refereeNotice").textContent=notice;
    $("refereeNotice").hidden=!notice;
    $("refereeStages").querySelectorAll("[data-stage]").forEach(el=>{el.classList.toggle("active",el.dataset.stage===room.phase);if(el.dataset.stage===room.phase)el.setAttribute("aria-current","step");else el.removeAttribute("aria-current");});
  }
  function renderActions(me) {
    const area=$("actionArea");
    if(room?.phase==="lobby"&&room.lobby){essential.lobby(area,room,me);return;}
    if(!room||room.phase==="lobby"){area.innerHTML=room?.training?'<p class="muted">المقاعد ممتلئة بلاعبين آليين. اضغط ابدأ اللعبة.</p>':'<p class="muted">تحتاجون 6 لاعبين على الأقل.</p>';return;}
    if(room.phase==="ended"){area.innerHTML='<div class="action-title">🏆 '+(room.winner==="draw"?"تعادل الفريقان":room.winner==="town"?"فاز أهل المدينة!":"فازت المافيا!")+'</div>';return;}
    if(room.phase==="recap"){area.innerHTML='<div class="action-title">'+(room.nightReport?.kind==="ballot"?"⚖ الحكم يعلن نتيجة التصويت":"☀ الحكم يعلن نتائج الليلة")+'</div>';return;}
    if(!me?.alive){area.innerHTML='<p class="muted">تم إقصاؤك. يمكنك التحدث إلى المقصيين فقط.</p>';return;}
    if(room.phase==="defense"){area.innerHTML='<div class="aq-defense-banner"><strong>⚖ فرصة التبرير</strong><p>'+(room.canSpeak?"دورك الآن، تحدث للدفاع عن نفسك.":room.canDefendText?"أنت مسكّت: يمكنك الدفاع كتابةً في الدردشة.":"استمع إلى اللاعب صاحب أعلى الأصوات.")+'</p></div>';return;}
    if(room.phase==="discussion"){area.innerHTML='<div class="action-title">'+(me.silenced?"🔇 تم تسكيتك لهذا النهار":room.canSpeak?"🎙 دورك في الحديث":"استمع إلى صاحب دور الحديث")+'</div>';return;}
    const action=room.phase==="day"?"vote":room.myNightAction,acted=room.phase==="day"?room.myVoteCast:room.myAction;
    if(acted){area.innerHTML='<div class="aq-action-done">✓ تم تسجيل اختيارك</div>';return;}
    if(!action){area.innerHTML='<p class="muted">'+(room.nightStep==="intro"||room.nightStep==="meeting"?"تواصل مع فريق المافيا فقط.":"انتظر انتهاء المرحلة.")+'</p>';return;}
    const title={vote:room.ballotStage===3?"صوّت لأحد المتعادلين":room.ballotStage===2?"أعد التصويت بعد الدفاع":"اضغط على مقعد للتصويت",kill:"اضغط على مقعد لاختيار الهدف",protect:"اضغط على مقعد للحماية",citizen_shot:"اضغط على مقعد للقنص أو أجّل الطلقة",silence:"اضغط على مقعد للتسكيت",joker:"اضغط على مقعد لتعطيل قدرته"}[action];
    area.innerHTML='<div class="action-title">'+title+(action==="vote"?' · '+room.voteCount+'/'+room.referee.living:'')+'</div><p class="muted">اختيار واحد مؤكد لكل دور.</p>'+(action==="vote"?'<button class="target-btn aq-abstain">امتناع عن التصويت</button>':room.canDefer?'<button class="target-btn aq-defer">تأجيل الطلقة</button>':"");
    const abstain=area.querySelector(".aq-abstain");if(abstain)abstain.onclick=()=>{abstain.disabled=true;send("vote",{abstain:true,round:room.round,phase:room.phase,ballot:room.ballotStage});};
    const defer=area.querySelector(".aq-defer");if(defer)defer.onclick=()=>{defer.disabled=true;send("night_action",{action:room.myNightAction,defer:true,round:room.round,phase:room.phase});};
  }
  function mediaAllowedHere(id){return Boolean(mediaReady&&room?.mediaIds?.includes(id));}
  function mayHear(id){return mediaAllowedHere(id)&&(room.spectator||room.phase==="lobby"||room.phase==="night"&&["intro","meeting"].includes(room.nightStep)||["discussion","defense"].includes(room.phase)&&room.speakerId===id);}
  function playMedia(el){if(el?.paused&&!el.mafiaPlayPending){
    try{el.mafiaPlayPending=true;Promise.resolve(el.play()).catch(()=>{}).finally(()=>{el.mafiaPlayPending=false;});}
    catch{el.mafiaPlayPending=false;}
  }}
  function disconnectVoice(id){
    const output=voiceOutputs.get(id);if(!output)return;
    voiceOutputs.delete(id);try{output.gain.gain.value=0;output.source.disconnect();output.gain.disconnect();}catch{}
  }
  // Prime the output during a real tap. Web Audio can play subsequently arriving
  // RTC streams without relying on a separate autoplay gesture for each player.
  function unlockVoice(){
    if(!currentProfile?.registered)return;
    try{
      if(!voiceContext||voiceContext.state==="closed"){
        for(const id of [...voiceOutputs.keys()])disconnectVoice(id);
        const Context=window.AudioContext||window.webkitAudioContext;
        voiceContext=new Context();
        voiceContext.onstatechange=()=>refreshRemoteAudio();
      }
      if(voiceContext.state!=="running")voiceContext.resume().then(refreshRemoteAudio).catch(()=>{});
    }catch{}
    refreshRemoteAudio();
    if(room)for(const p of room.players)updateSeatVideo(p.id);
  }
  function refreshVoiceUnlock(){
    const button=$("voiceUnlockBtn");if(!button)return;
    button.hidden=remoteMuted||![...$("remoteAudio").querySelectorAll("audio")].some(audio=>
      mayHear(audio.id.slice(6))&&audio.mafiaPlaybackBlocked&&!(voiceContext?.state==="running"&&voiceOutputs.has(audio.id.slice(6))));
  }
  function refreshRemoteAudio(){
    for(const id of voiceProgress.keys())if(!voiceExpected(id))voiceProgress.delete(id);
    for(const audio of $("remoteAudio").querySelectorAll("audio")){
      const id=audio.id.slice(6),allowed=!remoteMuted&&mayHear(id);
      let output=voiceOutputs.get(id);
      if(output&&output.stream!==audio.srcObject){disconnectVoice(id);output=null;}
      if(voiceContext?.state==="running"&&audio.srcObject&&!output){
        try{
          const source=voiceContext.createMediaStreamSource(audio.srcObject),gain=voiceContext.createGain();
          gain.gain.value=0;source.connect(gain);gain.connect(voiceContext.destination);
          output={source,gain,stream:audio.srcObject};voiceOutputs.set(id,output);
        }catch{}
      }
      if(output)output.gain.gain.value=allowed&&voiceContext?.state==="running"?1:0;
      // Never let HTML audio and Web Audio play the same track simultaneously.
      const throughContext=!!output&&voiceContext?.state==="running";
      audio.muted=!allowed||throughContext;
      if(throughContext){audio.mafiaPlaybackBlocked=false;if(!audio.paused)audio.pause();}
      else if(allowed&&audio.paused&&!audio.mafiaPlayPending){
        try{
          audio.mafiaPlayPending=true;
          Promise.resolve(audio.play()).then(()=>{audio.mafiaPlaybackBlocked=false;}).catch(()=>{audio.mafiaPlaybackBlocked=true;}).finally(()=>{audio.mafiaPlayPending=false;refreshVoiceUnlock();});
        }catch{audio.mafiaPlayPending=false;audio.mafiaPlaybackBlocked=true;}
      }
    }
    refreshVoiceUnlock();
  }
  function cancelVideoFrame(video){
    video.mafiaFrameTicket=(video.mafiaFrameTicket||0)+1;
    if(video.mafiaFrameCallback!=null&&typeof video.cancelVideoFrameCallback==="function"){
      try{video.cancelVideoFrameCallback(video.mafiaFrameCallback);}catch{}
    }
    video.mafiaFrameCallback=null;
  }
  function watchVideoFrame(video,id,stream){
    if(typeof video.requestVideoFrameCallback!=="function")return false;
    if(video.mafiaFrameCallback!=null)return true;
    const ticket=video.mafiaFrameTicket||0;
    try{
      video.mafiaFrameCallback=video.requestVideoFrameCallback(()=>{
        if((video.mafiaFrameTicket||0)!==ticket)return;
        video.mafiaFrameCallback=null;
        if(video.srcObject!==stream||!stream)return;
        video.mafiaFrameReady=video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0;updateSeatVideo(id);
      });
      return true;
    }catch{video.mafiaFrameCallback=null;return false;}
  }
  function updateSeatVideo(id){
    const video=$("video-"+id);if(!video)return;
    const seat=video.closest?.(".player-card");
    const p=room?.players.find(x=>x.id===id);
    const requested=id===playerId?!!(mediaReady&&room?.canCamera&&cameraOn):!!(mediaAllowedHere(id)&&p?.cameraOn);
    const candidate=requested?(id===playerId?localCameraStream:remoteStreams.get(id)):null;
    const track=candidate?.getVideoTracks().find(t=>t.readyState==="live");
    const stream=track?candidate:null;
    if(!video.mafiaEvents&&video.addEventListener){
      video.mafiaEvents=true;
      for(const event of ["loadeddata","playing","resize","canplay"])video.addEventListener(event,()=>{
        if(video.srcObject&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
          updateSeatVideo(id);
        }
      });
      video.addEventListener("emptied",()=>{cancelVideoFrame(video);video.mafiaFrameReady=false;updateSeatVideo(id);});
    }
    if(video.srcObject!==stream){
      cancelVideoFrame(video);video.mafiaFrameReady=false;
      video.classList.remove("visible");seat?.classList.remove("camera-live");
      video.muted=true;video.playsInline=true;video.autoplay=true;video.srcObject=stream;
    }
    // Keep a transiently muted RTC track attached. Reassigning srcObject each
    // time a packet gap mutes the track restarts the decoder and causes black video.
    if(track?.muted){if(video.mafiaFrameReady||video.mafiaFrameCallback!=null)cancelVideoFrame(video);video.mafiaFrameReady=false;}
    const decoded=!!stream&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0;
    if(stream&&!track.muted&&!video.mafiaFrameReady){
      if(!watchVideoFrame(video,id,stream)&&decoded)video.mafiaFrameReady=true;
    }
    const visible=Boolean(decoded&&video.mafiaFrameReady&&!track.muted);
    video.classList.toggle("aq-media-attached",!!stream);
    video.classList.toggle("visible",visible);seat?.classList.toggle("camera-live",visible);
    if(stream)playMedia(video);else cancelVideoFrame(video);
    if(id===playerId&&room)updateCameraUI();
  }
  function dropPeer(id){
    const pc=peers.get(id);peers.delete(id);
    if(pc){
      if(ownAttempt(pc)!=="legacy"){
        const retired=retiredAttempts.get(id)||new Set();retired.add(ownAttempt(pc));
        if(retired.size>8)retired.delete(retired.values().next().value);retiredAttempts.set(id,retired);
      }
      pc.ontrack=pc.onicecandidate=pc.onconnectionstatechange=pc.oniceconnectionstatechange=null;pc.close();}
    pendingIce.delete(id);remoteStreams.delete(id);videoProgress.delete(id);voiceProgress.delete(id);
    disconnectVoice(id);const audio=$("audio-"+id);if(audio){audio.muted=true;audio.srcObject=null;audio.remove();}updateSeatVideo(id);refreshVoiceUnlock();
  }
  function clearPeers(){
    for(const id of [...peers.keys()])dropPeer(id);
    pendingIce.clear();remoteStreams.clear();repairAfter.clear();signalChains.clear();videoProgress.clear();voiceProgress.clear();
    for(const id of [...voiceOutputs.keys()])disconnectVoice(id);
    $("remoteAudio").replaceChildren();refreshVoiceUnlock();
  }
  function resetMedia(){
    window.rankFX.room(null);
    mediaReady=false;mediaEpoch++;cameraWanted=false;cameraLite=false;cameraRetryAt=0;cameraMutedAt=0;holdingTalk=micOn=false;
    if(localMicStream)localMicStream.getTracks().forEach(t=>t.stop());
    localMicStream=null;pauseCamera();clearPeers();retiredAttempts.clear();
  }
  function signalPeer(id,signal){
    if(mediaAllowedHere(id)&&ws?.readyState===WebSocket.OPEN)send("rtc_signal",{targetId:id,signal});
  }
  function offerer(id){return playerId.localeCompare(id)<0;}
  function currentPeer(id,pc){return mediaAllowedHere(id)&&peers.get(id)===pc&&pc.signalingState!=="closed";}
  function ownAttempt(pc){return pc.mafiaAttempt;}
  function queueIce(id,attempt,candidate){
    let attempts=pendingIce.get(id);
    if(!attempts){attempts=new Map();pendingIce.set(id,attempts);}
    if(!attempts.has(attempt)){if(attempts.size>=4)attempts.delete(attempts.keys().next().value);attempts.set(attempt,[]);}
    const queue=attempts.get(attempt);if(queue.length<64)queue.push(candidate);
  }
  async function drainIce(id,pc){
    const queue=pendingIce.get(id)?.get(ownAttempt(pc))||[];
    pendingIce.delete(id);
    for(const candidate of queue){if(!currentPeer(id,pc))return;try{await pc.addIceCandidate(candidate);}catch{}}
  }
  function requestRepair(id,pc,force=false){
    if(!mediaAllowedHere(id)||pc&&peers.get(id)!==pc)return;
    const now=Date.now();
    if(!force&&now<(repairAfter.get(id)||0))return;
    repairAfter.set(id,now+4000);
    if(offerer(id)){
      if(pc)dropPeer(id);
      createPeer(id).catch(()=>{});
    }else{
      signalPeer(id,{repair:true,attempt:pc?ownAttempt(pc):""});
      if(pc)dropPeer(id);
    }
  }
  function syncPeers(){
    const ids=mediaReady?(room?.mediaIds||[]):[];
    for(const id of [...peers.keys()])if(!ids.includes(id))dropPeer(id);
    for(const id of [...pendingIce.keys()])if(!ids.includes(id))pendingIce.delete(id);
    for(const id of [...repairAfter.keys()])if(!ids.includes(id))repairAfter.delete(id);
    for(const id of ids)if(!peers.has(id)&&offerer(id)&&Date.now()>=(repairAfter.get(id)||0))createPeer(id).catch(()=>{});
  }
  async function createPeer(id,attempt=null){
    if(!mediaAllowedHere(id)||peers.has(id)||!window.RTCPeerConnection)return null;
    if(!attempt&&!offerer(id))return null;
    const pc=new RTCPeerConnection({iceServers:room.iceServers?.length?room.iceServers:defaultIceServers});
    pc.mafiaAttempt=attempt||crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
    pc.mafiaBorn=Date.now();pc.mafiaBadSince=0;
    peers.set(id,pc);
    repairAfter.set(id,Date.now()+4000);
    try{
      if(!attempt){
        pc.addTransceiver("audio",{direction:"sendrecv"});
        pc.addTransceiver("video",{direction:"sendrecv"});
      }
      pc.onicecandidate=e=>{if(e.candidate&&currentPeer(id,pc))signalPeer(id,{attempt:ownAttempt(pc),candidate:e.candidate});};
      pc.ontrack=e=>{
        if(!currentPeer(id,pc))return;
        const track=e.track,stream=new MediaStream([track]);
        if(track.kind==="audio"){
          let audio=$("audio-"+id);
          if(!audio){audio=document.createElement("audio");audio.id="audio-"+id;audio.autoplay=true;audio.playsInline=true;audio.muted=true;audio.volume=1;$("remoteAudio").appendChild(audio);}
          if(audio.srcObject!==stream){disconnectVoice(id);audio.srcObject=stream;}refreshRemoteAudio();
          track.onunmute=track.onmute=()=>{if(currentPeer(id,pc))refreshRemoteAudio();};
        }else{
          remoteStreams.set(id,stream);videoProgress.delete(id);updateSeatVideo(id);
          track.onunmute=track.onmute=()=>{if(currentPeer(id,pc))updateSeatVideo(id);};
        }
        track.onended=()=>{if(currentPeer(id,pc))requestRepair(id,pc);};
      };
      const health=()=>{
        if(!currentPeer(id,pc))return;
        const bad=["failed","disconnected"].includes(pc.connectionState)||["failed","disconnected"].includes(pc.iceConnectionState);
        if(bad){pc.mafiaBadSince||=Date.now();if(pc.connectionState==="failed"||pc.iceConnectionState==="failed")requestRepair(id,pc);}
        else pc.mafiaBadSince=0;
      };
      pc.onconnectionstatechange=pc.oniceconnectionstatechange=health;
      if(!attempt){
        await attachLocalMedia(pc);
        if(!currentPeer(id,pc))return null;
        preferVideoCodec(pc);
        await pc.setLocalDescription(await pc.createOffer());
        if(currentPeer(id,pc))signalPeer(id,{attempt:ownAttempt(pc),description:pc.localDescription});
      }
      return pc;
    }catch(e){if(currentPeer(id,pc))dropPeer(id);return null;}
  }
  function handleRtcSignal(msg){
    const id=msg.from;if((msg.roomId&&msg.roomId!==room?.id)||!mediaAllowedHere(id))return Promise.resolve();
    const epoch=mediaEpoch;
    const chain=(signalChains.get(id)||Promise.resolve()).catch(()=>{}).then(async()=>{
      if(epoch!==mediaEpoch||!mediaAllowedHere(id))return;
      const signal=msg.signal||{};let pc=peers.get(id);
      if(signal.repair){
        if(offerer(id)&&(!pc||!signal.attempt||signal.attempt===ownAttempt(pc))&&(!pc||Date.now()-pc.mafiaBorn>3000))requestRepair(id,pc);
        return;
      }
      // Accept signals from older app versions while they reload; new versions use an attempt ID.
      const attempt=typeof signal.attempt==="string"&&signal.attempt.length<=100?signal.attempt:(pc?ownAttempt(pc):"legacy");
      if(retiredAttempts.get(id)?.has(attempt))return;
      if(signal.description?.type==="offer"){
        if(offerer(id))return;
        if(pc&&ownAttempt(pc)!==attempt){
          const early=pendingIce.get(id)?.get(attempt);dropPeer(id);if(early)pendingIce.set(id,new Map([[attempt,early]]));pc=null;
        }
        if(!pc)pc=await createPeer(id,attempt);
        if(!pc||!currentPeer(id,pc)||pc.signalingState!=="stable")return;
        await pc.setRemoteDescription(signal.description);
        if(!currentPeer(id,pc))return;
        await drainIce(id,pc);
        for(const t of pc.getTransceivers())if(!t.stopped)t.direction="sendrecv";
        await attachLocalMedia(pc);
        if(!currentPeer(id,pc))return;
        preferVideoCodec(pc);
        await pc.setLocalDescription(await pc.createAnswer());
        if(currentPeer(id,pc)){signalPeer(id,{attempt:ownAttempt(pc),description:pc.localDescription});void attachLocalMedia(pc).catch(()=>{});}
      }else if(signal.description?.type==="answer"){
        if(!pc||!offerer(id)||ownAttempt(pc)!==attempt||pc.signalingState!=="have-local-offer")return;
        await pc.setRemoteDescription(signal.description);if(currentPeer(id,pc)){await drainIce(id,pc);void attachLocalMedia(pc).catch(()=>{});}
      }else if(signal.candidate){
        if(pc&&ownAttempt(pc)===attempt&&pc.remoteDescription){try{await pc.addIceCandidate(signal.candidate);}catch{}}
        else queueIce(id,attempt,signal.candidate);
      }
    }).catch(()=>{const pc=peers.get(id);if(epoch===mediaEpoch&&pc&&mediaAllowedHere(id))requestRepair(id,pc);});
    signalChains.set(id,chain);chain.finally(()=>{if(signalChains.get(id)===chain)signalChains.delete(id);});return chain;
  }
  function preferVideoCodec(pc){
    try{
      const codecs=window.RTCRtpReceiver?.getCapabilities?.("video")?.codecs;
      if(!codecs?.some(c=>c.mimeType.toLowerCase()==="video/vp8"))return;
      const order=[...codecs.filter(c=>c.mimeType.toLowerCase()==="video/vp8"),...codecs.filter(c=>c.mimeType.toLowerCase()!=="video/vp8")];
      mediaTransceiver(pc,"video")?.setCodecPreferences?.(order);
    }catch{}
  }
  function mediaTransceiver(pc,kind){
    const matches=pc.getTransceivers().filter(t=>!t.stopped&&t.receiver.track.kind===kind);
    return matches.find(t=>t.mid!==null&&t.currentDirection==="sendrecv")||matches.find(t=>t.mid!==null)||matches[0];
  }
  function attachLocalMedia(pc){
    // A single per-peer queue avoids a camera toggle racing SDP or another replaceTrack.
    const task=(pc.mafiaAttach||Promise.resolve()).catch(()=>{}).then(async()=>{
      if(pc.signalingState==="closed")return;
      for(const kind of ["audio","video"]){
        const stream=kind==="audio"?localMicStream:localCameraStream;
        const allowed=kind==="audio"?canSpeak():mediaReady&&room?.canCamera&&cameraOn;
        const track=allowed?stream?.getTracks().find(t=>t.kind===kind&&t.readyState==="live"):null;
        const t=mediaTransceiver(pc,kind);
        if(t&&t.sender.track!==(track||null))await t.sender.replaceTrack(track||null);
        if(kind==="video"&&track&&t&&t.sender.getParameters&&t.sender.setParameters&&pc.signalingState==="stable"&&pc.remoteDescription&&!pc.mafiaVideoBudget){
          try{
            const params=t.sender.getParameters();
            if(params.encodings?.length){for(const enc of params.encodings){enc.maxBitrate=220000;enc.maxFramerate=15;}
              await t.sender.setParameters(params);pc.mafiaVideoBudget=true;}
          }catch{}
        }
      }
    });
    pc.mafiaAttach=task;return task;
  }
  function refreshSenders(){
    for(const [id,pc] of peers)attachLocalMedia(pc).catch(()=>{if(currentPeer(id,pc))requestRepair(id,pc);});
  }
  async function startTalking(){
    if(holdingTalk||!canSpeak())return;
    window.MafiaAudio?.cue("mic");holdingTalk=true;unlockVoice();refreshRemoteAudio();
    const button=$("pushToTalk");button.classList.add("pressed");button.setAttribute("aria-pressed","true");
    // A second real press during the first permission prompt must not be lost.
    // The pending acquisition checks the latest held state before transmitting.
    if(micRequest)return;
    micRequest=true;const epoch=mediaEpoch;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("المتصفح لا يدعم الميكروفون.");
      if(localMicStream?.getAudioTracks().some(t=>t.readyState==="live"&&t.muted)){
        localMicStream.getTracks().forEach(t=>t.stop());localMicStream=null;
      }
      if(!localMicStream?.getAudioTracks().some(t=>t.readyState==="live")){
        const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
        stream.getAudioTracks().forEach(t=>t.enabled=false);
        if(epoch!==mediaEpoch||!mediaReady){stream.getTracks().forEach(t=>t.stop());return;}
        localMicStream=stream;
        for(const t of stream.getAudioTracks()){
          t.onended=()=>{if(localMicStream===stream){localMicStream=null;stopTalking();}};
          t.onmute=()=>{if(localMicStream===stream&&micOn){stopTalking();toast("توقف الميكروفون مؤقتاً. اضغط مجدداً للتحدث.");}};
        }
      }
      const track=localMicStream.getAudioTracks().find(t=>t.readyState==="live");
      if(!track||track.muted)throw new Error("الميكروفون غير متاح حالياً. حاول مجدداً.");
      if(epoch!==mediaEpoch||!holdingTalk||!canSpeak()){if(epoch===mediaEpoch&&mediaReady&&!holdingTalk)toast("الميكروفون جاهز. اضغط باستمرار للتحدث.");return;}
      window.MafiaAudio?.mic(true);track.enabled=true;micOn=true;refreshSenders();send("toggle_mic",{micOn:true});render();
    }catch(e){
      if(epoch===mediaEpoch){stopTalking();toast(e.name==="NotAllowedError"?"اسمح باستخدام الميكروفون من الإعدادات.":"تعذر تشغيل الميكروفون: "+e.message);}
    }finally{
      micRequest=false;
      // If the player switched rooms while the permission dialog was open,
      // never reuse that capture; only acquire again for a current held press.
      if(epoch!==mediaEpoch&&holdingTalk&&canSpeak()){holdingTalk=false;void startTalking();}
    }
  }
  function pauseCamera(){
    cameraOn=false;cameraMutedAt=0;localVideoProgress=null;
    const stream=localCameraStream;localCameraStream=null;
    stream?.getTracks().forEach(t=>{t.enabled=false;t.stop();});
    $("localCamera").srcObject=null;$("localCameraWrap").classList.add("hidden");
    refreshSenders();updateSeatVideo(playerId);
  }
  function updateCameraUI(){
    const button=$("cameraBtn"),allowed=!!(mediaReady&&room?.canCamera);
    button.disabled=!allowed&&!cameraWanted;
    button.classList.toggle("active",cameraOn);button.setAttribute("aria-pressed",String(cameraWanted));
    button.querySelector("b").textContent=cameraWanted?"إيقاف الكاميرا":"تشغيل الكاميرا";
    $("cameraHint").textContent=!allowed?(cameraWanted?"متوقفة مؤقتاً بأمر الحكم":"الكاميرا محجوبة"):cameraOn?($("video-"+playerId)?.classList.contains?.("visible")?"الكاميرا تعمل":"جارٍ عرض الكاميرا…"):cameraWanted?"جارٍ استعادة الكاميرا...":"الكاميرا مغلقة";
  }
  function updateCameraPreference(){
    if(!mediaReady||!room?.canCamera){
      if(cameraOn||localCameraStream)pauseCamera();
    }else if(cameraOn&&!room.players.find(p=>p.id===playerId)?.cameraOn&&Date.now()-cameraAnnouncedAt>3000){
      cameraAnnouncedAt=Date.now();send("toggle_camera",{cameraOn:true});
    }else if(cameraWanted&&!cameraOn&&!cameraRequest&&!document.hidden&&Date.now()>=cameraRetryAt){
      openCamera(false);
    }
    updateCameraUI();
  }
  function cameraConstraints(lite){
    return {facingMode:"user",width:{ideal:lite?480:640},height:{ideal:lite?360:480},frameRate:lite?{ideal:12}:{ideal:15,max:20}};
  }
  async function captureCamera(epoch){
    try{return await navigator.mediaDevices.getUserMedia({video:cameraConstraints(cameraLite),audio:false});}
    catch(e){
      if(cameraLite||!["OverconstrainedError","NotReadableError","AbortError"].includes(e.name)||epoch!==mediaEpoch||!cameraWanted||!mediaReady||!room?.canCamera)throw e;
      cameraLite=true;
      return navigator.mediaDevices.getUserMedia({video:cameraConstraints(true),audio:false});
    }
  }
  async function openCamera(manual){
    if(cameraRequest||!cameraWanted||!mediaReady||!room?.canCamera)return;
    cameraRequest=true;const epoch=mediaEpoch;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("الكاميرا تحتاج اتصالاً آمناً.");
      const stream=await captureCamera(epoch);
      const track=stream.getVideoTracks()[0];
      if(!track||epoch!==mediaEpoch||!cameraWanted||!mediaReady||!room?.canCamera){
        stream.getTracks().forEach(t=>t.stop());return;
      }
      localCameraStream=stream;track.enabled=true;cameraOn=true;cameraRetryAt=0;
      track.onmute=track.onunmute=()=>{if(localCameraStream===stream)updateSeatVideo(playerId);};
      track.onended=()=>{
        if(localCameraStream!==stream)return;
        pauseCamera();cameraRetryAt=Date.now()+1500;
        if(mediaReady&&room?.canCamera)send("toggle_camera",{cameraOn:false});
        updateCameraUI();
      };
      refreshSenders();cameraAnnouncedAt=Date.now();send("toggle_camera",{cameraOn:true});render();
    }catch(e){
      if(epoch!==mediaEpoch)return;
      cameraRetryAt=Date.now()+5000;
      if(["NotAllowedError","NotFoundError","SecurityError"].includes(e.name))cameraWanted=false;
      if(manual||!cameraWanted)toast(e.name==="NotAllowedError"?"اسمح بالوصول إلى الكاميرا من إعدادات الجهاز.":"تعذر تشغيل الكاميرا: "+e.message);
    }finally{cameraRequest=false;updateCameraUI();}
  }
  function toggleCamera(){
    if(cameraWanted){
      cameraWanted=false;pauseCamera();if(mediaReady&&room)send("toggle_camera",{cameraOn:false});updateCameraUI();return;
    }
    if(!mediaReady||!room?.canCamera)return;
    cameraWanted=true;cameraLite=false;cameraRetryAt=0;updateCameraUI();openCamera(true);
  }
  function voiceExpected(id){
    return !document.hidden&&!remoteMuted&&mayHear(id)&&Boolean(room?.players.find(p=>p.id===id)?.micOn);
  }
  function checkVoiceHealth(id,pc){
    if(!voiceExpected(id)){voiceProgress.delete(id);return;}
    if(typeof pc.getStats!=="function"||pc.mafiaVoiceStatsPending)return;
    pc.mafiaVoiceStatsPending=true;
    Promise.resolve().then(()=>pc.getStats()).then(stats=>{
      if(!currentPeer(id,pc)||!voiceExpected(id))return;
      let packets=0,bytes=0;
      stats.forEach(report=>{if(report.type==="inbound-rtp"&&(report.kind==="audio"||report.mediaType==="audio")){packets+=Number(report.packetsReceived)||0;bytes+=Number(report.bytesReceived)||0;}});
      const now=Date.now(),prev=voiceProgress.get(id);
      if(!prev||prev.packets!==packets||prev.bytes!==bytes){voiceProgress.set(id,{packets,bytes,at:now});return;}
      // Detect a connected transport that stopped delivering voice packets,
      // independently of camera status. Silence still sends RTP or voice DTX;
      // a generous timeout avoids repairing on brief network interruptions.
      if(now-prev.at>=15000){voiceProgress.delete(id);requestRepair(id,pc);}
    }).catch(()=>{}).finally(()=>{pc.mafiaVoiceStatsPending=false;});
  }
  function checkMediaHealth(){
    if(!mediaReady||!room)return;
    if(document.hidden)voiceProgress.clear();
    syncPeers();refreshRemoteAudio();updateCameraPreference();
    const now=Date.now();
    for(const id of room.mediaIds||[]){
      const pc=peers.get(id);
      if(!pc){if(!offerer(id))requestRepair(id,null);continue;}
      const connected=pc.connectionState==="connected"||["connected","completed"].includes(pc.iceConnectionState);
      if(!connected&&(pc.mafiaBadSince&&now-pc.mafiaBadSince>6500||now-pc.mafiaBorn>18000)){
        requestRepair(id,pc);continue;
      }
      if(connected)checkVoiceHealth(id,pc);else voiceProgress.delete(id);
      if(document.hidden||!room.players.find(p=>p.id===id)?.cameraOn){videoProgress.delete(id);continue;}
      updateSeatVideo(id);
      const video=$("video-"+id);if(!connected||!video)continue;
      const time=video.srcObject?video.currentTime:-1,prev=videoProgress.get(id);
      if(!prev||time!==prev.time)videoProgress.set(id,{time,at:now});
      else if(now-prev.at>18000){videoProgress.delete(id);requestRepair(id,pc);}
    }
    const track=localCameraStream?.getVideoTracks()[0];
    if(cameraOn&&track?.muted&&!document.hidden){
      cameraMutedAt||=now;if(now-cameraMutedAt>10000){cameraLite=true;pauseCamera();cameraRetryAt=now+1000;send("toggle_camera",{cameraOn:false});}
    }else cameraMutedAt=0;
    if(cameraOn&&track&&!document.hidden){
      updateSeatVideo(playerId);
      const video=$("video-"+playerId);
      const time=video?.srcObject?video.currentTime:-1;
      if(!localVideoProgress||time!==localVideoProgress.time)localVideoProgress={time,at:now};
      else if(now-localVideoProgress.at>18000){
        cameraLite=true;pauseCamera();cameraRetryAt=now+1500;send("toggle_camera",{cameraOn:false});
      }
    }else localVideoProgress=null;
  }
  setInterval(checkMediaHealth,2500);
  document.addEventListener("pointerdown",unlockVoice,{passive:true,capture:true});
  document.addEventListener("click",unlockVoice,{passive:true});
  $("voiceUnlockBtn").addEventListener("click",unlockVoice);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){if(currentProfile&&$("welcomeView").classList.contains("hidden")&&ws?.readyState!==WebSocket.OPEN)scheduleReconnect();checkMediaHealth();}});
  window.addEventListener("online",()=>{if(currentProfile&&$("welcomeView").classList.contains("hidden")&&ws?.readyState!==WebSocket.OPEN)scheduleReconnect();checkMediaHealth();});
  $("cameraBtn").addEventListener("click",toggleCamera);
  function stopTalking() {
    holdingTalk=false;window.MafiaAudio?.mic(false);
    $("pushToTalk").classList.remove("pressed");
    $("pushToTalk").setAttribute("aria-pressed","false");
    if(localMicStream) localMicStream.getAudioTracks().forEach(t=>t.enabled=false);
    refreshSenders();
    if(micOn){micOn=false;send("toggle_mic",{micOn:false});if(room)render();}
  }
  const ptt=$("pushToTalk");
  ptt.addEventListener("pointerdown",e=>{if(ptt.disabled)return;e.preventDefault();try{ptt.setPointerCapture(e.pointerId);}catch{}startTalking();});
  ["pointerup","pointercancel","lostpointercapture"].forEach(type=>ptt.addEventListener(type,stopTalking));
  window.addEventListener("blur",stopTalking);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stopTalking();});
  document.addEventListener("keydown",e=>{if(e.code==="Space"&&!e.repeat&&!["INPUT","TEXTAREA","BUTTON"].includes(document.activeElement?.tagName)){e.preventDefault();startTalking();}});
  document.addEventListener("keyup",e=>{if(e.code==="Space")stopTalking();});
  function updatePhaseClock() {
    const el=$("phaseClock"); if(!el || !room) return;
    if(!room.phaseEndsAt || !["night","recap","discussion","defense","day"].includes(room.phase)){el.textContent="--:--";$("refereeClock").textContent="--:--";el.classList.remove("urgent");return;}
    const seconds=Math.max(0,Math.ceil((room.phaseEndsAt-Date.now())/1000));
    el.textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
    $("refereeClock").textContent=el.textContent;
    el.classList.toggle("urgent",seconds<=10);
    gameFx.tick(room,seconds);
  }
  setInterval(updatePhaseClock,250);
  function esc(value) { return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  const validRoomPassword=value=>value.length===4&&/^[A-Za-z0-9]{4}$/.test(value);
  function clearRoomPasswords(){
    for(const id of ["roomCreatePassword","roomJoinPassword"]){
      const field=$(id);field.value="";field.type="password";field.removeAttribute("aria-invalid");
      const toggle=document.querySelector('[data-room-password-toggle="'+id+'"]');
      toggle.textContent="إظهار";toggle.setAttribute("aria-pressed","false");
    }
  }
  function checkRoomPassword(field, optional=false){
    const value=field.value;
    if((optional&&!value)||validRoomPassword(value))return true;
    field.setAttribute("aria-invalid","true");field.focus();toast("كلمة مرور الغرفة: 4 حروف إنجليزية أو أرقام.");return false;
  }
  document.querySelectorAll("[data-room-password-toggle]").forEach(button=>{
    const field=$(button.dataset.roomPasswordToggle);
    button.onclick=()=>{const show=field.type==="password";field.type=show?"text":"password";button.textContent=show?"إخفاء":"إظهار";button.setAttribute("aria-pressed",String(show));};
    field.addEventListener("input",()=>field.removeAttribute("aria-invalid"));
    field.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();$(field.id==="roomCreatePassword"?"createBtn":"joinBtn").click();}});
  });
  $("createBtn").addEventListener("click", async()=>{
    const field=$("roomCreatePassword");if(!checkRoomPassword(field))return;
    const roomPassword=field.value.toUpperCase();
    myName=$("playerName").value.trim()||"المضيف"; localStorage.setItem("mafiaAquaName",myName); localStorage.removeItem(roomKey());
    try { await ensureConnection(); send("create_room",{name:myName,roomPassword,settings:{maxPlayers:Number($("maxPlayers").value)||6,private:true,mode:window.AquaModes.privateMode(),language:localStorage.getItem("aqLanguage")||"ar"}}); }
    catch(e){toast(e.message);}
  });
  async function startTraining(){
    const buttons=[$("trainingBtn"),$("openTrainingSetupBtn")];if(buttons.some(btn=>btn.disabled))return;
    buttons.forEach(btn=>btn.disabled=true);
    try{await ensureConnection();const role=$("trainingRole").value,min={mafia:7,silencer:10,sniper:6,joker:12}[role]||6,maxPlayers=Math.max(min,Number($("maxPlayers").value)||6);localStorage.removeItem(roomKey());send("create_training",{settings:{maxPlayers},role});}
    catch(e){toast(e.message);}finally{setTimeout(()=>buttons.forEach(btn=>btn.disabled=false),1500);}
  }
  $("trainingBtn").addEventListener("click",startTraining);
  $("openTrainingSetupBtn").addEventListener("click",startTraining);
  $("elderRevealBtn").onclick=()=>{if(room?.canReveal)send("reveal_elder");};
  function speechTurnKey(r){return r?[r.id,r.round,r.phase,r.speakerId,r.phaseEndsAt].join(":"):"";}
  $("endTurnBtn").onclick=()=>{
    if(!room?.canEndTurn||room.speakerId!==playerId)return;
    const key=speechTurnKey(room);
    if(pendingEndTurn===key)return;
    pendingEndTurn=key;$("endTurnBtn").disabled=true;
    const request={round:room.round,phase:room.phase,phaseEndsAt:room.phaseEndsAt};
    stopTalking();send("end_turn",request);
    setTimeout(()=>{if(pendingEndTurn===key){pendingEndTurn="";if(room)render();}},1500);
  };
  const restartTraining=()=>{const game=room?.gameId,id=currentProfile?.id;const safe=()=>room?.gameId===game&&room?.phase==="ended"&&currentProfile?.id===id&&!document.hidden&&!document.querySelector("dialog[open]");if(window.AquaAds?.beforeTrainingRestart)window.AquaAds.beforeTrainingRestart(room,currentProfile,safe,()=>send("training_restart"));else send("training_restart");};
  $("trainingRestart").onclick=restartTraining;
  $("nightCurtainTrainingRestart").onclick=restartTraining;
  $("roomCode").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("roomJoinPassword").focus();}});
  $("joinPasteCode").addEventListener("click",async()=>{
    const input=$("roomCode");
    try{
      if(!navigator.clipboard?.readText)throw Error("Clipboard unavailable");
      const code=(await navigator.clipboard.readText()).trim().toUpperCase();
      if($("homeView").classList.contains("hidden")||$("homeView").dataset.setupMode!=="join")return;
      if(!/^[A-Z0-9-]{1,12}$/.test(code)){toast("انسخ رمز الغرفة فقط ثم اضغط لصق.");input.focus();return;}
      input.value=code;input.focus();
    }catch{if(!$("homeView").classList.contains("hidden")&&$("homeView").dataset.setupMode==="join"){input.focus();toast("اضغط مطولاً على حقل الرمز للصق من الحافظة.");}}
  });
  $("joinBrowseRooms").addEventListener("click",()=>{clearRoomPasswords();showHubDestination("roomsPage");});
  $("joinCreateRoom").addEventListener("click",()=>{clearRoomPasswords();showRoomSetup("create");});
  $("joinBtn").addEventListener("click", async()=>{
    myName=$("playerName").value.trim()||"لاعب"; localStorage.setItem("mafiaAquaName",myName); localStorage.removeItem(roomKey());
    const code=$("roomCode").value.trim().toUpperCase();
    if(!code) return toast("اكتب رمز الغرفة أولاً.");
    const field=$("roomJoinPassword");if(!checkRoomPassword(field,true))return;
    const roomPassword=field.value.toUpperCase();
    try { await ensureConnection(); send("join_room",{roomId:code,name:myName,roomPassword}); }
    catch(e){toast(e.message);}
  });
  const inviteDialog=$("inviteFriendsDialog"),incomingDialog=$("incomingInviteDialog");
  inviteDialog.addEventListener("close",()=>{inviteGeneration++;$("inviteFriendsList").replaceChildren();});
  $("inviteFriendsClose").onclick=()=>inviteDialog.close();
  $("inviteFriendsBtn").onclick=async()=>{
    if(!room||room.phase!=="lobby"||$("inviteFriendsBtn").hidden)return;
    const g=++inviteGeneration,roomId=room.id,list=$("inviteFriendsList"),status=$("inviteFriendsStatus");
    list.replaceChildren();status.textContent="جاري تحميل الأصدقاء…";if(!inviteDialog.open)inviteDialog.showModal();
    try{
      const response=await fetch("/api/friends",{credentials:"same-origin",cache:"no-store"});const data=await response.json();if(!response.ok)throw Error(data.error||"تعذر تحميل الأصدقاء.");
      if(g!==inviteGeneration||room?.id!==roomId||!inviteDialog.open)return;
      const friends=(data.friends||[]).filter(p=>!room.players.some(x=>x.id===p.id));status.textContent=friends.length?"اختر صديقاً متصلاً. الدعوة صالحة لدقيقتين.":"لا يوجد أصدقاء متاحون للدعوة.";
      for(const p of friends){const row=document.createElement("div"),name=document.createElement("strong"),b=document.createElement("button");row.className="aq-invite-row";name.textContent=p.name;b.type="button";b.textContent="دعوة";b.onclick=()=>{if(room?.id!==roomId||room.phase!=="lobby")return;b.disabled=true;send("invite_friend",{targetId:p.id});setTimeout(()=>{b.disabled=false;},30000);};row.append(name,b);list.append(row);}
    }catch(e){if(g===inviteGeneration)status.textContent=e.message;}
  };
  function showIncomingInvite(msg){
    if(room||!currentProfile||!$("welcomeView").classList.contains("hidden")||typeof msg.token!=="string"||Date.now()>=msg.expiresAt)return;
    incomingInvite=msg;$("incomingInviteFrom").textContent=msg.from;
    $("incomingInviteDetails").textContent=(msg.private?"غرفة خاصة":"غرفة عامة")+" · "+msg.roomId;
    if(!incomingDialog.open)incomingDialog.showModal();
    window.MafiaAudio?.cue("notice");
  }
  incomingDialog.addEventListener("close",()=>{incomingInvite=null;});
  $("incomingInviteDismiss").onclick=$("incomingInviteDecline").onclick=()=>incomingDialog.close();
  $("incomingInviteAccept").onclick=async()=>{
    const invite=incomingInvite;if(!invite||Date.now()>=invite.expiresAt){incomingDialog.close();return toast("انتهت صلاحية الدعوة.");}
    incomingDialog.close();
    if(room)return toast("غادر غرفتك الحالية أولاً.");
    try{await ensureConnection();if(!room)send("join_room",{roomId:invite.roomId,inviteToken:invite.token,name:myName});}catch(e){toast(e.message);}
  };
  $("copyCodeBtn").addEventListener("click",async()=>{
    try { await navigator.clipboard.writeText(room.id); toast("تم نسخ رمز الغرفة: "+room.id); }
    catch { toast("رمز الغرفة: "+room.id); }
  });
  $("leaveBtn").addEventListener("click",()=>{const departed=room,account=currentProfile;const destination=room?.official||room?.championLounge?"officialPage":room?.training?"worldPlayPage":"roomsPage";closeRoomUtility();setNightCurtainVisible(false);stopTalking();resetMedia();$("playersGrid").querySelectorAll("[data-arrived]").forEach(el=>delete el.dataset.arrived);send("leave_room");room=null;essential.roomState(null);window.AquaModes?.room(null);localStorage.removeItem(roomKey());showHubDestination(destination);window.AquaAds?.afterLeave(departed,account,()=>!room&&currentProfile?.id===account?.id&&!document.hidden&&!$("appDashboard").classList.contains("hidden")&&!document.querySelector("dialog[open]"));const slot=$("matchAdSlot");slot.replaceChildren();if(destination==="roomsPage"&&departed?.phase==="ended"&&!departed.spectator)window.AquaAds?.mountExtra(slot,"match",{ownerId:account?.id,reference:departed.gameId,retryEmpty:true,safe:()=>!room&&currentProfile?.id===account?.id&&!$("roomsPage").classList.contains("hidden")&&!$("appDashboard").classList.contains("hidden"),refresh:()=>social.refreshProfile()});});
  $("botStartBtn").onclick=()=>send("start_with_bots");
  $("startBtn").addEventListener("click",()=>send("start_game"));
  $("nextBtn").addEventListener("click",()=>send("host_next"));
  $("restartBtn").addEventListener("click",()=>send("restart"));
  $("chatForm").addEventListener("submit",e=>{e.preventDefault();if($("chatInput").disabled)return;const message=$("chatInput").value.trim();if(message){send("chat",{message});$("chatInput").value="";}});
  $("worldChatForm").addEventListener("submit",e=>{
    e.preventDefault();
    const message=$("worldChatInput").value.trim();
    if(!message)return;
    send("world_chat",{message});
    $("worldChatInput").value="";
  });
  $("quickMatchBtn").addEventListener("click",async()=>{
    myName=myName||localStorage.getItem("mafiaAquaName")||"لاعب";
    try{await ensureConnection();send("quick_match",{name:myName,settings:{...essential.matchSettings(),mode:window.AquaModes.selectedMode()}});}
    catch(error){toast("تعذر الاتصال بالعالم. حاول مرة أخرى.");}
  });
  let refreshTimer = null, refreshLabel = "";
  function finishWorldRefresh(ok) {
    if (!refreshTimer) return;
    clearTimeout(refreshTimer); refreshTimer = null;
    const btn = $("refreshWorldBtn");
    btn.disabled = false; btn.textContent = refreshLabel;
    btn.removeAttribute("aria-busy");
    toast(ok ? "تم تحديث الغرف العامة" : "تعذر تحديث قائمة الغرف.");
  }
  $("refreshWorldBtn").addEventListener("click",async()=>{
    if (refreshTimer) return;
    const btn = $("refreshWorldBtn");
    refreshLabel = btn.textContent;
    btn.disabled = true; btn.textContent = "↻ جارٍ التحديث...";
    btn.setAttribute("aria-busy","true");
    refreshTimer = setTimeout(()=>finishWorldRefresh(false),10000);
    try {
      await ensureConnection();
      if (refreshTimer) send("world_list");
    } catch(error){finishWorldRefresh(false);}
  });
  $("worldRooms").addEventListener("click",async event=>{
    const button=event.target.closest("[data-world-room]");
    if(!button)return;
    myName=myName||localStorage.getItem("mafiaAquaName")||"لاعب";
    try{await ensureConnection();send("join_room",{roomId:button.dataset.worldRoom,name:myName});}
    catch(error){toast("تعذر دخول الغرفة العامة.");}
  });
  $("soundBtn").addEventListener("click",async()=>{
    if(!room)return;
    remoteMuted=!remoteMuted;
    const btn=$("soundBtn");btn.textContent=remoteMuted?"🔇":"🔊";btn.setAttribute("aria-pressed",String(remoteMuted));btn.title=remoteMuted?"تشغيل أصوات اللاعبين":"كتم أصوات اللاعبين";
    refreshRemoteAudio();
    toast(remoteMuted?"تم كتم أصوات اللاعبين":"تم تشغيل أصوات اللاعبين");
  });
  function setHubPage(pageId,detail,back=false){
    renderProfile();
    const allowed=["hubHomePage","profilePage","worldPlayPage","roomsPage","globalChatPage","friendsPage","gameRulesPage","progressionPage","communityPage","pactPage","cityPage","officialPage","tournamentAdminPage"];
    const target=pageId==="tournamentAdminPage"&&currentProfile?.id!=="AQ-0B4A5585"?"officialPage":allowed.includes(pageId)?pageId:"hubHomePage";
    if(!back)rememberHubDetail();
    const previous=hubSnapshot();
    const next={page:target,detail:detail||hubDefaultDetail(target)};
    if(!back){
      if(target==="hubHomePage")hubTrail.length=0;
      else if(previous&&!sameHub(previous,next)){
        rememberHubVisit(previous,next);
      }
    }
    allowed.forEach(id=>$(id).classList.toggle("hidden",id!==target));
    document.querySelectorAll("[data-hub-page]").forEach(button=>{
      if(button.classList.contains("hub-nav-item")){
        const main=target==="pactPage"?"cityPage":(target==="roomsPage"||target==="worldPlayPage")?"hubHomePage":target==="progressionPage"&&(!detail||["rank","style"].includes(detail))?"communityPage":target;
        const selected=button.dataset.hubPage===main;
        button.classList.toggle("active",selected);
        if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
      }
    });
    $("appDashboard").dataset.hubActive=target;mountRoomDirectory();window.AquaModes?.visit(target);
    social.visit(target === "friendsPage");
    progression.visit(target==="progressionPage",detail);window.AquaCommunity?.visit(target==="communityPage",detail);window.AquaPact?.visit(target==="pactPage");window.AquaCity?.visit(target==="cityPage",detail);
    if ((target === "hubHomePage" || target === "profilePage") && currentProfile) social.refreshProfile({background:target==="hubHomePage"});
    updateWorldSubscription();
    if(target==="worldPlayPage"||target==="pactPage"||target==="cityPage") $("appDashboard").scrollTop=0;

    hubEntry=hubSnapshot()||next;
    window.scrollTo({top:0,behavior:"instant"});
  }
  // In-game history is independent of the WebView's page-load history.
  const hubTrail=[];
  let hubEntry=null;
  function hubDefaultDetail(page){return ({cityPage:"home",communityPage:"families",progressionPage:"rank"})[page];}
  function hubSnapshot(){
    const page=$("appDashboard").dataset.hubActive;
    if(!page)return null;
    const detailKey=({cityPage:"cityView",communityPage:"communityActive",progressionPage:"progressActive"})[page];
    return {page,detail:detailKey?$(page).dataset[detailKey]||hubDefaultDetail(page):undefined};
  }
  function sameHub(a,b){return !!a&&!!b&&a.page===b.page&&a.detail===b.detail;}
  function rememberHubVisit(previous,next){
    if(sameHub(hubTrail.at(-1),next))hubTrail.pop();
    else if(!sameHub(hubTrail.at(-1),previous)){hubTrail.push(previous);if(hubTrail.length>40)hubTrail.shift();}
  }
  function rememberHubDetail(){
    const here=hubSnapshot();
    if(here&&hubEntry?.page===here.page&&!sameHub(hubEntry,here)){
      rememberHubVisit(hubEntry,here);hubEntry=here;
    }
  }
  function backHub(){
    rememberHubDetail();
    const here=hubSnapshot();
    if(!here||here.page==="hubHomePage")return;
    let previous;
    do {previous=hubTrail.pop();} while(previous&&sameHub(previous,here));
    setHubPage(previous?.page||"hubHomePage",previous?.detail,true);
  }
  function openRankProfile(node) {
    const id=node?.dataset.profileId,sourcePage=$("appDashboard").dataset.hubActive;
    if(!id||!currentProfile?.registered||!["communityPage","progressionPage"].includes(sourcePage))return;
    if(id===(currentProfile.publicId||currentProfile.id))return showHubDestination("profilePage");
    social.openPlayerProfile({id},{source:"rank",canOpen:()=>!$("appDashboard").classList.contains("hidden")&&$("appDashboard").dataset.hubActive===sourcePage}).catch(e=>toast(e.message));
  }
  $("appDashboard").addEventListener("keydown",event=>{
    const rankRow=event.target.closest("[data-profile-id]");
    if(rankRow&&(event.key==="Enter"||event.key===" ")){event.preventDefault();openRankProfile(rankRow);}
  });
  $("appDashboard").addEventListener("click",event=>{
    const ranked=event.target.closest("[data-profile-id]");
    if(ranked){openRankProfile(ranked);return;}
    const button=event.target.closest("[data-hub-page]");
    if(button){setHubPage(button.dataset.hubPage,button.dataset.cityTarget||button.dataset.communityTarget||button.dataset.progressTarget);return;}
  });
  function showHubDestination(pageId,detail){
    $("welcomeView").classList.add("hidden");
    $("homeView").classList.add("hidden");
    $("roomView").classList.add("hidden");
    $("appDashboard").classList.remove("hidden");
    setHubPage(pageId,detail);
  }
  let setupReturnPage="roomsPage";
  function showRoomSetup(mode){
    setupReturnPage=$("appDashboard").dataset.hubActive==="worldPlayPage"?"worldPlayPage":"roomsPage";
    const kind=["create","join","training"].includes(mode)?mode:"create";
    $("homeView").dataset.setupMode=kind;
    $("setupModeMark").dataset.aqIcon={create:"families",join:"city",training:"target"}[kind];
    $("setupHeading").textContent={create:"إنشاء غرفة خاصة",join:"دخول برمز الغرفة",training:"تدريب فردي"}[kind];
    $("roomCapacityPanel").hidden=kind==="join";
    $("setupCreatePanel").hidden=kind!=="create";
    $("setupJoinPanel").hidden=kind!=="join";
    $("setupTrainingPanel").hidden=kind!=="training";
    $("appDashboard").classList.add("hidden");
    $("homeView").classList.remove("hidden");updateWorldSubscription();
    $("homeView").scrollTop=0;
    window.scrollTo({top:0,behavior:"instant"});
  }
  $("openLobbyBtn").addEventListener("click",()=>showHubDestination("worldPlayPage"));
  $("backDashboardBtn").addEventListener("click",()=>{clearRoomPasswords();showHubDestination($("homeView").dataset.setupMode==="training"?"worldPlayPage":setupReturnPage);});
  $("openPrivateRoomBtn").addEventListener("click",()=>showRoomSetup("create"));
  $("openJoinRoomBtn").addEventListener("click",()=>showRoomSetup("join"));
  // Inline training uses the same submit routine as the existing setup form.
  $("arenaCreatePrivateBtn")?.addEventListener("click",()=>showRoomSetup("create"));
  $("arenaJoinCodeBtn")?.addEventListener("click",()=>showRoomSetup("join"));
  $("resumeRoomBtn").addEventListener("click",async()=>{
    try {
      await ensureConnection();
      const saved = localStorage.getItem(roomKey());
      if (saved) send("join_room", { roomId: saved });
      else toast("ما عندك غرفة محفوظة.");
    }
    catch(e) { toast("تعذر استعادة الغرفة السابقة. يمكنك إنشاء غرفة جديدة."); }
  });
  const seatNames=Object.fromEntries(Array.from({length:11},(_,i)=>[i+6,(i+6)+(i+6<=10?" لاعبين":" لاعباً")]));
  function chooseSeats(value){
    const n=Number(value),count=Number.isInteger(n)&&n>=6&&n<=16?n:6;
    $("maxPlayers").value=String(count);
    $("seatSummary").textContent=seatNames[count]||seatNames[6];
    document.querySelectorAll(".seat-option").forEach(button=>{
      const active=Number(button.dataset.seats)===count;
      button.classList.toggle("selected",active);
      button.setAttribute("aria-pressed",active?"true":"false");
    });
  }
  $("seatPicker").addEventListener("click",event=>{
    const button=event.target.closest(".seat-option");
    if(!button)return;
    chooseSeats(button.dataset.seats);
  });
  const arenaRoleMinimum={mafia:7,silencer:10};
  function syncTrainingRole(){
    const selected=$("trainingRole").value;
    document.querySelectorAll("[data-training-role]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.trainingRole===selected)));
  }
  $("arenaSeatPicker").addEventListener("click",event=>{
    const button=event.target.closest("[data-seats]");if(!button)return;
    chooseSeats(button.dataset.seats);
    if(Number(button.dataset.seats)<(arenaRoleMinimum[$("trainingRole").value]||6)){$("trainingRole").value="random";syncTrainingRole();}
  });
  $("arenaRolePicker").addEventListener("click",event=>{
    const button=event.target.closest("[data-training-role]");if(!button)return;
    const role=button.dataset.trainingRole,min=arenaRoleMinimum[role]||6;
    $("trainingRole").value=role;
    if(Number($("maxPlayers").value)<min)chooseSeats(min);
    syncTrainingRole();
  });
  $("trainingRole").addEventListener("change",syncTrainingRole);
  chooseSeats($("maxPlayers").value);syncTrainingRole();
  $("playerName").value=savedName;
  $("welcomeName").value=savedName;
  function showWelcome() {
    hubTrail.length=0;hubEntry=null;
    progression.reset();gameFx.reset();window.AquaCommunity?.reset();roleRevealKey="";if(inviteDialog.open)inviteDialog.close();if(incomingDialog.open)incomingDialog.close();
    clearTimeout(reconnectTimer); clearInterval(pingTimer);
    const oldSocket = ws; ws = null; connecting = null;
    if (oldSocket) oldSocket.close();
    resetMedia();
    room = null;essential.roomState(null);window.AquaModes?.room(null);
    setNightCurtainVisible(false);
    $("remoteAudio").replaceChildren();
    $("connectionLabel").textContent = "غير متصل";
    $("connectionLabel").previousElementSibling.classList.remove("on");
    for (const id of ["homeView","appDashboard","roomView"]) $(id).classList.add("hidden");
    $("welcomeView").classList.remove("hidden");
  }
  function updateProfile(profile, savedRoom) {
    profile = profile?.registered ? profile : null;
    if(currentProfile?.id!==profile?.id){window.AquaBag?.close();$("matchAdSlot")?.replaceChildren();}
    currentProfile = profile; playerId = profile?.id || ""; myName = profile?.name || "";essential.profile();window.AquaAnalytics?.account(profile?.id||null);
    if (profile) {
      if (!localStorage.getItem("mafiaLegacyOwner") && myName === localStorage.getItem("mafiaLegacyName") && (legacyStats || localStorage.getItem("mafiaAvatar"))) {
        localStorage.setItem("mafiaLegacyOwner", playerId);
        const oldPhoto = localStorage.getItem("mafiaAvatar");
        if (oldPhoto) localStorage.setItem(photoKey(), oldPhoto);
      }
      localStorage.setItem("mafiaAquaName", myName);
      if (savedRoom) localStorage.setItem(roomKey(), savedRoom);
      else if (!room) localStorage.removeItem(roomKey());
      $("resumeRoomBtn").classList.toggle("hidden", !localStorage.getItem(roomKey()));
    }
    $("playerName").value = myName;
    renderProfile();
  }
  async function enterGame() {
    if(!currentProfile?.registered)throw new Error("سجّل الدخول بحسابك أولاً.");
    $("welcomeView").classList.add("hidden");
    $("homeView").classList.add("hidden");
    $("appDashboard").classList.remove("hidden");
    setHubPage("hubHomePage");
    window.dispatchEvent(new Event("aq:entered"));
    const owner=currentProfile.id;
    if(localStorage.getItem(roomKey()))toast("جاري استعادة مقعدك السابق…");
    void ensureConnection().then(()=>{
      if(currentProfile?.id===owner&&$("welcomeView").classList.contains("hidden"))send("world_list");
    }).catch(()=>{
      if(currentProfile?.id===owner&&$("welcomeView").classList.contains("hidden")){
        $("connectionLabel").textContent="جارٍ إعادة الاتصال…";
        scheduleReconnect();
      }
    });
  }
  const essential=window.createAquaEssential({getProfile:()=>currentProfile,getRoom:()=>room,send,toast,navigate:(page,detail)=>{if(room)return toast("غادر الغرفة قبل الانتقال إلى القوائم.");showHubDestination(page,detail);},train:role=>{showRoomSetup("training");$("trainingRole").value=role;},roleInfo});
  window.AquaEssential=essential;
  window.AquaModes=window.createAquaModes({getProfile:()=>currentProfile,getRoom:()=>room,send,ensureConnection,navigate:page=>{if(room)return toast("غادر الغرفة الحالية أولاً.");showHubDestination(page);},toast,roleInfo});
  let lastLobbyInteraction=Date.now();
  for(const event of ["pointerdown","keydown"])document.addEventListener(event,()=>{lastLobbyInteraction=Date.now();},{passive:true});
  setInterval(()=>{if(room?.phase==="lobby"&&mediaReady&&!document.hidden&&Date.now()-lastLobbyInteraction<120000)send("lobby_keepalive");},30000);
  const social = createAccountPanel({ enterGame, showWelcome, updateProfile, notify: toast });
  window.AquaCitySocial?.configure({saveAvatar:saveProfileAvatar,refreshProfile:()=>social.refreshProfile()});
  const progression=window.createProgressionPanel({getProfile:()=>currentProfile,refreshProfile:()=>social.refreshProfile(),notify:toast});
  const bag=window.createAquaBag({getProfile:()=>currentProfile,refreshProfile:()=>social.refreshProfile(),notify:toast,navigate:()=>showHubDestination("progressionPage","style")});
  $("openBag").onclick=()=>bag.open();
  setHubPage("hubHomePage");
  // These existing modules switch their internal sections without setHubPage().
  // Track their actual destinations as well, so Back works through nested tabs.
  const hubDetailsObserver=new MutationObserver(()=>{
    if(!$("appDashboard").classList.contains("hidden"))rememberHubDetail();
  });
  for(const [id,attribute] of [["cityPage","data-city-view"],["communityPage","data-community-active"],["progressionPage","data-progress-active"]]){
    hubDetailsObserver.observe($(id),{attributes:true,attributeFilter:[attribute]});
  }

  const initialAccount = social.init();
  window.aqEnterFromCinema = async () => { await initialAccount; return social.resumeFromCinema(); };
  // Called by Android's system Back gesture/button. Never reload the WebView,
  // disconnect the socket, sign out, or abandon an ongoing match.
  function visible(id){const e=$(id);return !!e&&!e.hidden&&!e.classList.contains("hidden");}
  window.aqHandleBack = () => {
    const dialogs=[...document.querySelectorAll("dialog[open]")];
    const top=document.activeElement?.closest?.("dialog[open]")||dialogs.at(-1);
    if(top){
      if(typeof top.requestClose==="function")top.requestClose();
      else if(top.dispatchEvent(new Event("cancel",{cancelable:true}))&&top.open){
        if(typeof top.close==="function")top.close();else top.removeAttribute("open");
      }
      return true;
    }
    if(visible("cinemaIntro")){
      if(visible("cinemaSettingsPanel"))$("cinemaSettingsClose").click();
      else if(visible("cinemaExitPanel"))$("cinemaExitClose").click();
      return true;
    }
    if(visible("aqLanguageMenu")){$("aqLanguageToggle").click();return true;}
    if(visible("roomView")){
      if(room?.phase==="lobby"||room?.phase==="ended"){
        if(window.confirm("هل تريد مغادرة الغرفة والرجوع إلى القائمة؟"))$("leaveBtn").click();
      }else toast("أنت داخل مباراة. استخدم زر مغادرة الغرفة إذا أردت الخروج منها.");
      return true;
    }
    if(visible("homeView")){$("backDashboardBtn").click();return true;}
    if(visible("appDashboard")){
      const here=hubSnapshot();
      if(here?.page==="friendsPage"){
        if(visible("privateThread")){$("backToFriends").click();return true;}
        if(visible("friendsRequestsPane")){$("friendsListTab").click();return true;}
      }
      backHub();
      return true;
    }
    // The entrance/account screen is a safe root, not an implicit exit/logout.
    return true;
  };
})();

