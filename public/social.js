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
  let sessionVersion = 0;
  let lastResult = null;
  const rows = new Map();

  async function request(path, body) {
    const response = await fetch("/api/" + path, body === undefined
      ? { cache: "no-store", credentials: "same-origin" }
      : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "تعذّر الاتصال بالسيرفر. حاول مجدداً.");
    return result;
  }
  function status(text = "") { el("friendsStatus").textContent = text; }
  function setMode(next) {
    mode = next;
    const saved = mode === "resume";
    const password = mode === "register" || mode === "login";
    el("authModes").hidden = saved;
    el("switchAccount").hidden = !saved;
    el("passwordField").hidden = !password;
    el("accountPassword").required = password;
    el("accountPassword").minLength = mode === "register" ? 10 : 1;
    el("accountPassword").autocomplete = mode === "register" ? "new-password" : "current-password";
    el("welcomeName").readOnly = saved;
    el("welcomeName").autocomplete = password ? "username" : "nickname";
    el("authNameLabel").textContent = mode === "login" ? "اسم الحساب" : mode === "register" ? "اسم الحساب بالإنجليزية" : "اسم اللاعب";
    el("welcomeName").pattern = mode === "register" ? "[A-Za-z][A-Za-z0-9_]{1,19}" : ".*";
    el("welcomeName").placeholder = mode === "register" ? "Anas_27" : "";
    el("welcomeName").autocapitalize = "none";
    el("welcomeName").spellcheck = false;
    el("enterAppBtn").textContent = ({ login: "تسجيل الدخول", register: "إنشاء حساب ودخول", guest: "دخول كضيف", resume: "متابعة إلى اللعبة" })[mode];
    el("accountStatus").textContent = mode === "register" ? "اسم إنجليزي مناسب للجميع، وكلمة مرور من ٦ أحرف على الأقل." : saved && profile?.registered ? (profile.publicId || profile.id) : "";
    el("accountPassword").value = "";
    for (const button of el("authModes").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.authMode === mode));
  }
  function adopt(result) {
    profile = result.profile;
    sessionVersion++;
    updateProfile(profile, result.roomId);
    if (profile) el("welcomeName").value = profile.name;
  }
  async function init() {
    try {
      const result = await request("me");
      adopt(result);
      setMode(profile ? "resume" : localStorage.getItem("mafiaAquaName") ? "guest" : "login");
    } catch {
      setMode("login");
      el("accountStatus").textContent = "تعذّر تحميل الحساب. يمكنك المحاولة مجدداً.";
    } finally { el("enterAppBtn").disabled = false; }
  }
  async function refreshProfile() {
    const version = sessionVersion;
    try {
      const result = await request("me");
      if (version !== sessionVersion) return;
      if (profile && result.profile?.id !== profile.id) return resetSession();
      if (profile && result.profile?.id === profile.id) {
        profile = result.profile;
        updateProfile(profile, result.roomId);
      }
    } catch { /* The next reconnect or profile visit retries. */ }
  }
  function clearSocial() {
    searchVersion++; directoryVersion++; threadVersion++;
    rows.clear(); thread = null; lastResult = null; firstMessage = null; pendingMessage = null;
    for (const id of ["friendResult","friendRequests","friendList","directMessages"]) el(id).replaceChildren();
    el("friendId").value = ""; el("directText").value = ""; status();
  }
  function resetSession() {
    clearSocial();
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
  el("upgradeGuest").onclick = () => {
    active = false; showWelcome(); setMode("register");
    el("welcomeName").focus();
  };
  el("authModes").addEventListener("click", event => {
    const button = event.target.closest("[data-auth-mode]");
    if (button && !authBusy) setMode(button.dataset.authMode);
  });
  el("accountForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (authBusy) return;
    authBusy = true;
    el("enterAppBtn").disabled = true;
    el("accountStatus").textContent = "";
    try {
      const name = el("welcomeName").value.trim();
      const result = mode === "resume" ? await request("me")
        : await request(mode, { name, ...(mode === "guest" ? {} : { password: el("accountPassword").value }) });
      if (!result.profile) { resetSession(); throw new Error("انتهت الجلسة. سجّل الدخول من جديد."); }
      clearSocial();
      adopt(result); setMode("resume");
      await enterGame();
    } catch (error) { el("accountStatus").textContent = error.message; }
    finally { authBusy = false; el("enterAppBtn").disabled = false; }
  });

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
  function friendRow(person, relation) {
    rows.set(person.id, person);
    const row = document.createElement("div"); row.className = "friend-row";
    const info = document.createElement("div");
    const name = document.createElement("strong"); name.textContent = person.name;
    const code = document.createElement("small"); code.dir = "ltr"; code.textContent = person.publicId || person.id;
    info.append(name, code);
    const buttons = document.createElement("div"); buttons.className = "friend-actions";
    for (const [type, label] of actions[relation]) {
      const button = document.createElement("button"); button.type = "button";
      button.dataset.socialAction = type; button.dataset.peer = person.id;
      button.textContent = label; buttons.append(button);
    }
    row.append(info, buttons); return row;
  }
  async function loadFriends() {
    const version = ++directoryVersion;
    const data = await request("friends");
    if (version !== directoryVersion || !active || !profile?.registered) return;
    const requests = [...data.incoming.map(p => friendRow(p, "incoming")), ...data.outgoing.map(p => friendRow(p, "outgoing"))];
    el("friendRequests").replaceChildren(...(requests.length ? requests : [note("لا توجد طلبات معلّقة.")]));
    el("friendList").replaceChildren(...(data.friends.length ? data.friends.map(p => friendRow(p, "friend")) : [note("ابحث عن صاحبك بمعرّفه لتضيفه هنا.")]));
    if (lastResult) {
      const id = lastResult.id;
      const relation = data.friends.some(p => p.id === id) ? "friend" : data.incoming.some(p => p.id === id) ? "incoming" : data.outgoing.some(p => p.id === id) ? "outgoing" : "none";
      el("friendResult").replaceChildren(friendRow(lastResult, relation));
    }
  }
  function views() {
    el("guestSocial").hidden = Boolean(profile?.registered);
    el("privateThread").hidden = !thread || !profile?.registered;
    el("socialDirectory").hidden = !profile?.registered || Boolean(thread);
  }
  function visit(visible) {
    active = visible;
    if (!active) { threadVersion++; directoryVersion++; return; }
    views(); status();
    if (profile?.registered) {
      loadFriends().catch(e => status(e.message));
      if (thread) loadMessages().catch(e => status(e.message));
    }
  }
  el("friendSearchForm").onsubmit = async event => {
    event.preventDefault(); status();
    const version = ++searchVersion;
    el("friendResult").replaceChildren(); lastResult = null;
    try {
      const person = await request("players/" + encodeURIComponent(el("friendId").value.trim().toUpperCase()));
      if (version !== searchVersion || !active) return;
      lastResult = person; el("friendResult").replaceChildren(friendRow(person, person.relation));
    } catch (error) { if (version === searchVersion) status(error.message); }
  };
  el("friendsPage").addEventListener("click", async event => {
    const button = event.target.closest("[data-social-action]");
    if (!button || button.disabled) return;
    const person = rows.get(button.dataset.peer);
    if (!person) return;
    status();
    const action = button.dataset.socialAction;
    if (action === "chat") {
      thread = person; firstMessage = null; oldPage = false; pendingMessage = null;
      el("directText").value = "";
      el("directMessages").replaceChildren();
      el("dmName").textContent = person.name;
      views(); await loadMessages().catch(e => status(e.message)); return;
    }
    button.disabled = true;
    try { await request("friends/" + person.id + "/" + action, {}); await loadFriends(); }
    catch (error) { status(error.message); }
    finally { button.disabled = false; }
  });
  function bubble(message) {
    const line = document.createElement("div"); line.className = "dm-line" + (message.sender === profile.id ? " mine" : "");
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
        await loadMessages(); el("directMessages").scrollTop = el("directMessages").scrollHeight;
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
    refreshProfile();
    if (active) visit(true);
  }
  return { init, visit, socketEvent, refreshProfile, reconnect, resetSession };
}
