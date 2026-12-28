/* Home weather and continuous pre-match menu music. No RTC tracks are modified. */
(function () {
  "use strict";
  const home = document.getElementById("hubHomePage");
  const dashboard = document.getElementById("appDashboard");
  const intro = document.getElementById("cinemaIntro");
  const room = document.getElementById("roomView");
  const setup = document.getElementById("homeView");
  const welcome = document.getElementById("welcomeView");
  const hero = home && home.querySelector(".dashboard-hero");
  const canvas = hero && hero.querySelector(".aq-home-weather canvas");
  if (!canvas || !dashboard) return;
  const ctx = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const music = window.AquaMenuTrack || new Audio("/cinema/fx/noir-menu-v1.mp3");
  music.loop = true;
  if (!window.AquaMenuTrack) music.preload = "none";
  music.volume = 0.40;
  let running = false, frame = 0, previous = 0, width = 0, height = 0, drops = [], active = false, attempted = false;
  const shown = el => !!el && !el.hidden && !el.classList.contains("hidden");
  const isVisible = () => !document.hidden && shown(dashboard) && shown(home) && (!intro || intro.hidden);
  let startRequested = false, wasInRoom = false, startPage = "";
  const startButtons = new Set(["quickMatchBtn","startBtn","botStartBtn","trainingBtn","restartBtn","trainingRestart","nightCurtainTrainingRestart"]);
  function menuEligible() {
    const inRoom = shown(room);
    if (wasInRoom && !inRoom) startRequested = false;
    // Leaving a room or navigating away from a pending match permits the music again.
    if (!inRoom && shown(dashboard) && dashboard.dataset.hubActive !== startPage) startRequested = false;
    wasInRoom = inRoom;
    return !document.hidden && (!intro || intro.hidden) && !startRequested &&
      (inRoom ? room.dataset.phase === "lobby" : shown(dashboard) || shown(setup) || shown(welcome));
  }
  const soundEnabled = () => localStorage.getItem("mafiaMusic") !== "off";
  const resetDrop = (d, initial) => {
    d.x = Math.random() * (width + 80);
    d.y = initial ? Math.random() * height : -Math.random() * 70 - 10;
    d.length = 9 + Math.random() * 23;
    d.speed = 210 + Math.random() * 230;
    d.opacity = 0.12 + Math.random() * 0.34;
    d.weight = 0.55 + Math.random() * 0.65;
  };
  function resize() {
    if (!ctx || !running) return;
    width = hero.clientWidth; height = hero.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    drops = Array.from({length: Math.max(30, Math.min(72, Math.round(width * height / 4800)))}, () => {
      const d = {}; resetDrop(d, true); return d;
    });
  }
  function render(now) {
    if (!running) return;
    frame = requestAnimationFrame(render);
    const elapsed = now - previous;
    if (elapsed < 30) return;
    const dt = Math.min(elapsed, 80) / 1000;
    previous = now;
    ctx.clearRect(0,0,width,height);
    ctx.lineCap = "round";
    for (const d of drops) {
      d.x -= d.speed * dt * 0.13;
      d.y += d.speed * dt;
      if (d.y > height + 32 || d.x < -20) resetDrop(d, false);
      ctx.beginPath();
      ctx.strokeStyle = "rgba(176,215,242," + d.opacity + ")";
      ctx.lineWidth = d.weight;
      ctx.moveTo(d.x,d.y);
      ctx.lineTo(d.x + d.length * 0.13,d.y - d.length);
      ctx.stroke();
    }
  }
  function startWeather() {
    if (running || !ctx || reduced.matches) return;
    running = true; resize(); previous = performance.now();
    frame = requestAnimationFrame(render);
  }
  function stopWeather() {
    if (!running) return;
    running = false; cancelAnimationFrame(frame);
    ctx.clearRect(0,0,width,height);
  }
  function trySound(force) {
    if (!active || !soundEnabled()) {music.pause(); attempted = false; return;}
    if (!music.paused || (attempted && !force)) return;
    attempted = true;
    music.play().then(() => {if (!active || !soundEnabled()) music.pause();}).catch(() => {});
  }
  function sync() {
    const visible = isVisible();
    if (visible && !reduced.matches) startWeather(); else stopWeather();
    // The intro owns the same track until it closes; never interrupt it here.
    if (intro && !intro.hidden) return;
    const eligible = menuEligible();
    if (eligible !== active) {active = eligible; attempted = false;}
    trySound(false);
  }
  const observer = new MutationObserver(sync);
  for (const el of [dashboard,home,intro,room,setup,welcome]) if (el) observer.observe(el,{attributes:true,attributeFilter:["class","hidden","style","data-phase","data-hub-active"]});
  document.addEventListener("click",event=>{
    const button=event.target.closest?.("button");
    if (!button || button.disabled || !startButtons.has(button.id)) return;
    startRequested=true;startPage=dashboard.dataset.hubActive;active=false;attempted=false;
    music.pause();try{music.currentTime=0;}catch{}
  },{capture:true});
  document.addEventListener("visibilitychange",sync);
  document.addEventListener("change",() => queueMicrotask(sync));
  window.addEventListener("storage",sync);
  window.addEventListener("aq:entered",() => queueMicrotask(sync));
  window.addEventListener("resize",resize,{passive:true});
  if (window.ResizeObserver) new ResizeObserver(resize).observe(hero);
  if (reduced.addEventListener) reduced.addEventListener("change",sync);
  document.addEventListener("pointerup",() => {sync();if (!intro || intro.hidden) trySound(true);},{passive:true});
  document.addEventListener("keydown",() => {sync();if (!intro || intro.hidden) trySound(true);});
  window.addEventListener("pagehide",()=>{active=false;attempted=false;music.pause();stopWeather();});
  window.addEventListener("pageshow",sync);
  sync();
})();
