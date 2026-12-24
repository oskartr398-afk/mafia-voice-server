(() => {
  const $ = id => document.getElementById(id);
  const savedId = localStorage.getItem("mafiaAquaPlayerId") || crypto.randomUUID();
  localStorage.setItem("mafiaAquaPlayerId", savedId);
  let ws, room = null, playerId = savedId, myName = "", micOn = false, toastTimer;
  const savedName = localStorage.getItem("mafiaAquaName") || "";
  let reconnectTimer = null;
  const roleInfo = {
    mafia:["♠","المافيا","أنت من المافيا. اختروا ضحية سراً، وحاولوا إقناع المدينة أنكم أبرياء."],
    doctor:["✚","الطبيب","كل ليلة اختر لاعباً لتحميه من محاولة القتل. يمكنك حماية نفسك."],
    detective:["⌕","المحقق","كل ليلة افحص لاعباً لتعرف إن كان من المافيا. النتيجة سرية لك وحدك."],
    citizen:["◈","مواطن","لا تملك قدرة ليلية. ناقش، حلّل، وصوّت لإخراج المافيا."]
  };
  function toast(message) {
    $("toast").textContent = message; $("toast").classList.remove("hidden");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.add("hidden"), 3200);
  }
  function send(type, data={}) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return toast("الاتصال غير جاهز، حاول مرة ثانية.");
    ws.send(JSON.stringify({ type, playerId, roomId: room?.id || $("roomCode").value.trim(), ...data }));
  }
  function connect() {
    return new Promise((resolve,reject) => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(proto + "//" + location.host);
      ws.onopen = () => {
        $("connectionLabel").textContent = "متصل"; $("connectionLabel").previousElementSibling.classList.add("on");
        const savedRoom = localStorage.getItem("mafiaAquaRoom");
        if (savedRoom) ws.send(JSON.stringify({type:"join_room",playerId,roomId:savedRoom,name:localStorage.getItem("mafiaAquaName")||"لاعب"}));
        resolve();
      };
      ws.onerror = () => reject(new Error("تعذر الاتصال بالسيرفر."));
      ws.onclose = () => {
        $("connectionLabel").textContent = "انقطع الاتصال"; $("connectionLabel").previousElementSibling.classList.remove("on");
        if (localStorage.getItem("mafiaAquaRoom")) {
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => ensureConnection().catch(()=>{}), 1800);
        }
      };
      ws.onmessage = event => {
        let msg; try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.type === "room_state") { room = msg.room; localStorage.setItem("mafiaAquaRoom",room.id); showRoom(); render(); }
        if (msg.type === "error") { toast(msg.message); if (localStorage.getItem("mafiaAquaRoom") && $("welcomeView").classList.contains("hidden") && $("roomView").classList.contains("hidden")) { localStorage.removeItem("mafiaAquaRoom"); $("homeView").classList.remove("hidden"); } }
        if (msg.type === "private_result") toast(msg.text);
      };
    });
  }
  async function ensureConnection() { if (ws && ws.readyState === WebSocket.OPEN) return; await connect(); }
  function enterRoom() { $("welcomeView").classList.add("hidden"); $("homeView").classList.add("hidden"); $("roomView").classList.remove("hidden"); }
  function showRoom() { enterRoom(); $("roomCodeLabel").textContent = room.id; }
  function render() {
    if (!room) return;
    const me = room.players.find(p => p.id === playerId);
    const isHost = room.hostId === playerId;
    const phaseNames = { lobby:"ردهة الانتظار", night:"الليل · الأدوار السرية", day:"النهار · النقاش والتصويت", ended:"انتهت اللعبة" };
    $("phaseLabel").textContent = phaseNames[room.phase] || room.phase;
    $("roomSub").textContent = room.phase === "lobby" ? "شارك الرمز مع أصدقائك وانتظر انضمامهم." : "الجولة " + room.round + " · " + (room.phase === "night" ? "المدينة نائمة..." : room.phase === "day" ? "وقت النقاش والتصويت" : room.winner === "town" ? "انتصار أهل المدينة" : "انتصار المافيا");
    $("playerCount").textContent = room.players.length + "/" + room.settings.maxPlayers;
    $("playersGrid").innerHTML = room.players.map(p => {
      const label = p.id === playerId ? "أنت" : p.isHost ? "المضيف" : p.connected ? "متصل" : "غير متصل";
      return '<div class="player-card '+(p.id===playerId?'me ':'')+(!p.alive?'dead':'')+'"><span class="status '+(!p.connected?'off':'')+'"></span><div class="avatar">'+esc(p.name.slice(0,1).toUpperCase())+'</div><b>'+esc(p.name)+'</b><small>'+label+'</small></div>';
    }).join("");
    $("hostControls").classList.toggle("hidden", !isHost);
    $("startBtn").classList.toggle("hidden", room.phase !== "lobby");
    $("nextBtn").classList.toggle("hidden", !["night","day"].includes(room.phase) || !isHost);
    $("restartBtn").classList.toggle("hidden", room.phase !== "ended" || !isHost);
    $("startBtn").disabled = room.players.length < 4;
    const role = room.myRole;
    updatePhaseClock();
    $("roleCard").classList.toggle("hidden", !role);
    if (role && roleInfo[role]) {
      $("roleIcon").textContent=roleInfo[role][0]; $("roleName").textContent=roleInfo[role][1]; $("roleDesc").textContent=roleInfo[role][2];
    }
    renderActions(me);
    $("eventLog").innerHTML = room.log.slice().reverse().map(e=>'<p>'+esc(e.text)+'<time>'+new Date(e.at).toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"})+'</time></p>').join("");
    $("chatMessages").innerHTML = room.chat.map(m=>'<div class="chat-line '+(m.playerId===playerId?'me':'')+'"><b>'+esc(m.name)+'</b>'+esc(m.message)+'</div>').join("");
    $("chatMessages").scrollTop=$("chatMessages").scrollHeight;
  }
  function renderActions(me) {
    const area=$("actionArea");
    if (!room || room.phase==="lobby") { area.innerHTML='<p class="muted">تحتاجون 4 لاعبين على الأقل. المضيف يبدأ عندما تكونون جاهزين.</p>'; return; }
    if (room.phase==="ended") { area.innerHTML='<div class="action-title">🏆 '+(room.winner==="town"?"فاز أهل المدينة!":"فازت المافيا!")+'</div>'; return; }
    if (!me || !me.alive) { area.innerHTML='<p class="muted">تم إقصاؤك. تابع مجريات اللعبة بصمت.</p>'; return; }
    const role=room.myRole;
    let action=null,title="";
    if (room.phase==="night") {
      action={mafia:"kill",doctor:"protect",detective:"inspect"}[role];
      title=({mafia:"اختروا هدف المافيا",doctor:"اختر لاعباً لتحميه",detective:"اختر لاعباً للتحقيق معه"})[role] || "أنت مواطن — انتظر شروق الشمس";
    } else { action="vote"; title="صوّت لإخراج لاعب من المدينة"; }
    if (!action) { area.innerHTML='<p class="muted">'+title+'</p>'; return; }
    const alreadyActed = action === "vote" ? Boolean(room.myVoteTarget) : Boolean(room.myAction);
    const targets=room.players.filter(p=>p.alive && p.id!==playerId && !(role==="mafia" && p.isMafia));
    area.innerHTML='<div class="action-title">'+title+'</div><div class="target-list">'+targets.map(p=>'<button class="target-btn" data-target="'+p.id+'" '+(alreadyActed?'disabled':'')+' >'+esc(p.name)+'</button>').join("")+'</div>';
    area.querySelectorAll("[data-target]").forEach(btn=>btn.addEventListener("click",()=>{
      send(action==="vote"?"vote":"night_action", { action, targetId:btn.dataset.target });
      toast(action==="vote"?"تم تسجيل تصويتك.":"تم إرسال اختيارك السري.");
      area.querySelectorAll("button").forEach(b=>b.disabled=true);
    }));
  }
  function updatePhaseClock() {
    const el=$("phaseClock"); if(!el || !room) return;
    if(!room.phaseEndsAt || !["night","day"].includes(room.phase)){el.textContent="--:--";el.classList.remove("urgent");return;}
    const seconds=Math.max(0,Math.ceil((room.phaseEndsAt-Date.now())/1000));
    el.textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
    el.classList.toggle("urgent",seconds<=10);
  }
  setInterval(updatePhaseClock,250);
  function esc(value) { return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  $("createBtn").addEventListener("click", async()=>{
    myName=$("playerName").value.trim()||"المضيف"; localStorage.setItem("mafiaAquaName",myName); localStorage.removeItem("mafiaAquaRoom");
    try { await ensureConnection(); send("create_room",{name:myName,settings:{maxPlayers:Number($("maxPlayers").value)||10,private:true}}); }
    catch(e){toast(e.message);}
  });
  $("joinBtn").addEventListener("click", async()=>{
    myName=$("playerName").value.trim()||"لاعب"; localStorage.setItem("mafiaAquaName",myName); localStorage.removeItem("mafiaAquaRoom");
    const code=$("roomCode").value.trim().toUpperCase();
    if(!code) return toast("اكتب رمز الغرفة أولاً.");
    try { await ensureConnection(); send("join_room",{roomId:code,name:myName}); }
    catch(e){toast(e.message);}
  });
  $("copyCodeBtn").addEventListener("click",async()=>{
    try { await navigator.clipboard.writeText(room.id); toast("تم نسخ رمز الغرفة: "+room.id); }
    catch { toast("رمز الغرفة: "+room.id); }
  });
  $("leaveBtn").addEventListener("click",()=>{send("leave_room");room=null;localStorage.removeItem("mafiaAquaRoom");$("roomView").classList.add("hidden");$("homeView").classList.remove("hidden");});
  $("startBtn").addEventListener("click",()=>send("start_game"));
  $("nextBtn").addEventListener("click",()=>send("host_next"));
  $("restartBtn").addEventListener("click",()=>send("restart"));
  $("chatForm").addEventListener("submit",e=>{e.preventDefault();const message=$("chatInput").value.trim();if(message){send("chat",{message});$("chatInput").value="";}});
  $("soundBtn").addEventListener("click",()=>toast("الصوت الجماعي المباشر غير متاح بعد بهذه النسخة."));
  $("playerName").value=savedName;
  $("welcomeName").value=savedName;
  $("enterAppBtn").addEventListener("click", async()=>{
    const name=$("welcomeName").value.trim();
    if(!name) return toast("اكتب اسمك أولاً حتى يتعرف عليك أصدقاؤك.");
    myName=name;
    localStorage.setItem("mafiaAquaName",name);
    $("playerName").value=name;
    $("welcomeView").classList.add("hidden");
    if(localStorage.getItem("mafiaAquaRoom")) {
      try { await ensureConnection(); }
      catch(e) { $("homeView").classList.remove("hidden"); toast("تعذر استعادة الغرفة. يمكنك إنشاء غرفة أو الانضمام برمز."); }
    } else {
      $("homeView").classList.remove("hidden");
    }
  });
})();