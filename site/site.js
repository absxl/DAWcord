// DAWcord website interactions: live DAW accent + Dark/OLED/Light mode switching, hero session &
// Discord preview, compact interactive stats sandbox, tabbed real screenshots gallery, subtle hero
// waveform, self-hosted Lenis smooth scrolling, smooth FAQ accordions, and /api/latest hydration.
"use strict";

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const FINE_POINTER = window.matchMedia("(pointer: fine)").matches;
const root = document.documentElement;
root.classList.add("js");

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// ---- Example profiles per DAW -------------------------------------------------------------------

const PROFILES = {
  fl_studio: {
    name: "FL Studio",
    project: "Houdini.flp",
    alias: "Unreleased Track #4",
    art: "img/daw/fl_studio.png",
    baseSeconds: 3 * 60 + 47,
    minutes: 14 * 60 + 37,
    sessions: 31,
    projects: 5,
    streak: 5,
    change: 19,
    bars: [0.18, 0.14, 0.28, 0.22, 0.64, 0.34, 0.96],
  },
  ableton: {
    name: "Ableton Live",
    project: "Sketch.als",
    alias: "Live Set 2026",
    art: "img/daw/ableton_live.png",
    baseSeconds: 1 * 60 + 22,
    minutes: 11 * 60 + 52,
    sessions: 24,
    projects: 4,
    streak: 4,
    change: 8,
    bars: [0.35, 0.2, 0.48, 0.3, 0.16, 0.42, 0.88],
  },
  pro_tools: {
    name: "Pro Tools",
    project: "Session.ptx",
    alias: "Client Vocal Mix",
    art: "img/daw/pro_tools.png",
    baseSeconds: 2 * 60 + 15,
    minutes: 8 * 60 + 6,
    sessions: 17,
    projects: 3,
    streak: 3,
    change: -6,
    bars: [0.54, 0.76, 0.38, 0.68, 0.25, 0.14, 0.52],
  },
  dawcord: {
    name: "FL Studio",
    project: "Houdini.flp",
    alias: "Unreleased Track #4",
    art: "img/daw/fl_studio.png",
    baseSeconds: 3 * 60 + 47,
    minutes: 14 * 60 + 37,
    sessions: 31,
    projects: 5,
    streak: 5,
    change: 19,
    bars: [0.18, 0.14, 0.28, 0.22, 0.64, 0.34, 0.96],
  },
};

const ACCENT_NAMES = {
  fl_studio: "FL Studio",
  ableton: "Ableton Live",
  pro_tools: "Pro Tools",
  dawcord: "DAWcord",
};

const MODE_LABELS = {
  dark: { label: "Dark", themeColor: "#15191e" },
  oled: { label: "OLED", themeColor: "#000000" },
  light: { label: "Light", themeColor: "#e7eaee" },
};

// ---- Helpers ------------------------------------------------------------------------------------

const DAY = 86400;
const TODAY = Math.floor(Date.now() / 1000 / DAY) * DAY;
const fmtShort = (ts) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(ts * 1000));
const hmin = (minutes) => {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
};

const values = new WeakMap();
const frames = new WeakMap();

function count(node, to, write, duration = 700) {
  if (!node) return;
  cancelAnimationFrame(frames.get(node));
  const from = values.get(node) ?? 0;
  values.set(node, to);
  if (REDUCED) {
    write(to);
    return;
  }
  const started = performance.now();
  const step = (now) => {
    const share = clamp((now - started) / duration, 0, 1);
    write(from + (to - from) * (1 - Math.pow(1 - share, 3)));
    if (share < 1) frames.set(node, requestAnimationFrame(step));
  };
  frames.set(node, requestAnimationFrame(step));
}

// ---- Subtle waveform behind the hero ------------------------------------------------------------

const wave = (() => {
  const canvas = document.querySelector(".hero__wave");
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const spacing = 22;
  const bar = 4;
  let width = 0;
  let height = 0;
  let scale = 0;
  let accent = "#ff7e1b";
  let accent2 = "#bdc7db";
  let raf = 0;
  let mouse = -1;
  let changingUntil = 0;

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const s = Math.min(1.5, window.devicePixelRatio || 1);
    if (w === width && h === height && s === scale) return false;
    width = w;
    height = h;
    scale = s;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return true;
  }

  function readColours() {
    const style = getComputedStyle(root);
    accent = style.getPropertyValue("--accent").trim() || accent;
    accent2 = style.getPropertyValue("--accent-2").trim() || accent2;
  }

  function draw(time) {
    const t = time / 1000;
    if (time < changingUntil) readColours();
    ctx.clearRect(0, 0, width, height);
    const middle = height * 0.44;
    for (let x = 8; x < width; x += spacing) {
      const phase = x / width;
      const swell =
        (0.5 + 0.5 * Math.sin(phase * Math.PI * 5 + t * 0.75)) *
        (0.55 + 0.45 * Math.sin(phase * Math.PI * 2 - t * 0.45));
      const flicker = 0.86 + 0.14 * Math.sin(phase * 39 + t * 1.8);
      let reach = (0.04 + swell * 0.14) * flicker;
      if (mouse >= 0) {
        const distance = Math.abs(x - mouse) / width;
        reach *= 1 + 0.9 * Math.exp(-distance * distance * 55);
      }
      const each = Math.max(3, reach * height * 0.46);
      const deep = Math.round(x / spacing) % 6 === 3;
      ctx.fillStyle = deep ? accent2 : accent;
      ctx.globalAlpha = deep ? 0.28 : 0.18;
      ctx.beginPath();
      ctx.roundRect(x, middle - each, bar, each * 2, bar / 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function loop(time) {
    draw(time);
    raf = requestAnimationFrame(loop);
  }
  function still() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  resize();
  readColours();
  if (REDUCED) {
    draw(4.2);
  } else {
    new IntersectionObserver((entries) => {
      const visible = entries[0].isIntersecting && !document.hidden;
      if (visible && !raf) raf = requestAnimationFrame(loop);
      if (!visible) still();
    }).observe(canvas);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) still();
      else if (!raf) raf = requestAnimationFrame(loop);
    });
    canvas.parentElement.addEventListener("pointermove", (event) => {
      mouse = event.clientX - canvas.getBoundingClientRect().left;
    });
    canvas.parentElement.addEventListener("pointerleave", () => {
      mouse = -1;
    });
  }

  const resized = () => {
    if (resize()) draw(REDUCED ? 4.2 : performance.now());
  };
  if ("ResizeObserver" in window) new ResizeObserver(resized).observe(canvas);
  else window.addEventListener("resize", resized);

  return {
    recolour() {
      if (REDUCED) {
        requestAnimationFrame(() => {
          readColours();
          draw(4.2);
        });
        return;
      }
      changingUntil = performance.now() + 600;
    },
  };
})();

// ---- Synchronized theme (accent + mode + status) & hero stage -----------------------------------

const state = {
  accent: "fl_studio",
  mode: "dark",
  status: "Mixing",
  presenceMode: "playing",
};

const heroSwitchBtns = [...document.querySelectorAll(".daw-switch__btn")];
const heroPill = document.querySelector(".daw-switch__pill");
const heroBars = document.querySelector("[data-hero-bars]");
const heroHours = document.querySelector("[data-hero-hours]");
const heroMins = document.querySelector("[data-hero-mins]");
const heroSessions = document.querySelector("[data-hero-sessions]");
const heroStreak = document.querySelector("[data-hero-streak]");
const heroProjects = document.querySelector("[data-hero-projects]");
const heroChange = document.querySelector("[data-hero-change]");
const weekRange = document.querySelector("[data-week-range]");

if (weekRange) weekRange.textContent = `${fmtShort(TODAY - 6 * DAY)} – Today`;

if (heroBars) {
  for (let i = 0; i < 7; i++) {
    const bar = document.createElement("i");
    if (i === 6) bar.dataset.today = "";
    heroBars.append(bar);
  }
}

function moveHeroPill() {
  if (!heroPill) return;
  const active = heroSwitchBtns.find((b) => b.dataset.accentPick === state.accent);
  if (!active) {
    heroPill.style.opacity = "0";
    return;
  }
  heroPill.style.opacity = "1";
  heroPill.style.width = `${active.offsetWidth}px`;
  heroPill.style.height = `${active.offsetHeight}px`;
  heroPill.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
}

const STARTED_AT = Date.now();

function currentElapsedSeconds(profile) {
  return profile.baseSeconds + Math.floor((Date.now() - STARTED_AT) / 1000);
}

function formatClock(totalSeconds, paddedMinutes) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const ss = String(s).padStart(2, "0");
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  return `${paddedMinutes ? String(m).padStart(2, "0") : m}:${ss}`;
}

function syncElapsedClocks() {
  const profile = PROFILES[state.accent] ?? PROFILES.fl_studio;
  const secs = currentElapsedSeconds(profile);
  const shortText = formatClock(secs, true);
  const longText = `${formatClock(secs, false)} elapsed`;

  for (const el of document.querySelectorAll("[data-sync-elapsed]")) el.textContent = shortText;
  for (const el of document.querySelectorAll("[data-sync-elapsed-long]")) el.textContent = longText;

  const presenceEm = document.querySelector("#presence-demo-time em");
  if (presenceEm && state.presenceMode !== "idle") {
    presenceEm.textContent = longText;
  }
}

function renderPresenceDemo() {
  const profile = PROFILES[state.accent] ?? PROFILES.fl_studio;
  const line1 = document.getElementById("presence-demo-line1");
  const line2 = document.getElementById("presence-demo-line2");
  const timeEl = document.getElementById("presence-demo-time");
  if (!line1 || !line2 || !timeEl) return;

  const longText = `${formatClock(currentElapsedSeconds(profile), false)} elapsed`;
  if (state.presenceMode === "playing") {
    line1.textContent = profile.project;
    line2.textContent = `${state.status} · Audio detected`;
    timeEl.dataset.idle = "false";
    timeEl.querySelector("em").textContent = longText;
  } else if (state.presenceMode === "idle") {
    line1.textContent = profile.project;
    line2.textContent = "Idle · No audio for 2 min";
    timeEl.dataset.idle = "true";
    timeEl.querySelector("em").textContent = "Paused";
  } else {
    line1.textContent = profile.alias;
    line2.textContent = "Working on something new";
    timeEl.dataset.idle = "false";
    timeEl.querySelector("em").textContent = longText;
  }
}

function updateModeLabel() {
  const el = document.querySelector("[data-mode-label]");
  if (!el) return;
  const modeInfo = MODE_LABELS[state.mode] ?? MODE_LABELS.dark;
  el.textContent = `${modeInfo.label} · ${ACCENT_NAMES[state.accent] ?? "FL Studio"}`;
}

function applyAccent(id, animateStats = true) {
  const profile = PROFILES[id];
  if (!profile) return;
  state.accent = id;
  root.dataset.accent = id;

  for (const btn of document.querySelectorAll("[data-accent-pick]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.accentPick === id));
  }
  moveHeroPill();
  if (wave) wave.recolour();

  for (const img of document.querySelectorAll("[data-sync-art]")) img.src = profile.art;
  for (const el of document.querySelectorAll("[data-sync-daw]")) el.textContent = profile.name;
  for (const el of document.querySelectorAll("[data-sync-project]")) el.textContent = profile.project;
  syncElapsedClocks();

  const writeClock = (mins) => {
    if (heroHours) heroHours.textContent = String(Math.floor(mins / 60));
    if (heroMins) heroMins.textContent = String(Math.floor(mins % 60)).padStart(2, "0");
  };
  if (animateStats) {
    count(heroHours, profile.minutes, writeClock, 700);
    count(heroSessions, profile.sessions, (v) => (heroSessions.textContent = String(Math.round(v))), 600);
    count(heroStreak, profile.streak, (v) => (heroStreak.textContent = String(Math.round(v))), 600);
  } else {
    writeClock(profile.minutes);
    if (heroSessions) heroSessions.textContent = String(profile.sessions);
    if (heroStreak) heroStreak.textContent = String(profile.streak);
  }
  if (heroProjects) heroProjects.textContent = `${profile.projects} projects`;
  if (heroChange) {
    heroChange.textContent = `${profile.change < 0 ? "−" : "+"}${Math.abs(profile.change)}% vs. prior`;
    heroChange.dataset.direction = profile.change < 0 ? "down" : "up";
  }
  if (heroBars) {
    [...heroBars.children].forEach((bar, i) => bar.style.setProperty("--h", String(profile.bars[i])));
  }

  renderPresenceDemo();
  updateModeLabel();
}

function applyMode(mode) {
  const info = MODE_LABELS[mode];
  if (!info) return;
  state.mode = mode;
  root.dataset.mode = mode;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute("content", info.themeColor);
  for (const btn of document.querySelectorAll("[data-mode-pick]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.modePick === mode));
  }
  if (wave) wave.recolour();
  updateModeLabel();
}

function applyStatus(status) {
  state.status = status;
  for (const el of document.querySelectorAll("[data-sync-status]")) el.textContent = status;
  for (const btn of document.querySelectorAll("[data-status-pick]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.statusPick === status));
  }
  const chip = document.querySelector("[data-custom-state]");
  if (chip) chip.dataset.idle = String(status === "Idle");
  renderPresenceDemo();
}

for (const btn of document.querySelectorAll("[data-accent-pick]")) {
  btn.addEventListener("click", () => applyAccent(btn.dataset.accentPick, true));
}
for (const btn of document.querySelectorAll("[data-mode-pick]")) {
  btn.addEventListener("click", () => applyMode(btn.dataset.modePick));
}
for (const btn of document.querySelectorAll("[data-status-pick]")) {
  btn.addEventListener("click", () => applyStatus(btn.dataset.statusPick));
}
for (const btn of document.querySelectorAll("[data-presence-mode]")) {
  btn.addEventListener("click", () => {
    state.presenceMode = btn.dataset.presenceMode;
    for (const other of document.querySelectorAll("[data-presence-mode]")) {
      other.setAttribute("aria-pressed", String(other === btn));
    }
    renderPresenceDemo();
  });
}

applyAccent("fl_studio", false);
setInterval(() => {
  if (!document.hidden) syncElapsedClocks();
}, 1000);
window.addEventListener("resize", moveHeroPill);
document.fonts?.ready.then(moveHeroPill);

// ---- Compact interactive stats sandbox (#statistics) --------------------------------------------

(() => {
  const section = document.getElementById("statistics");
  if (!section) return;

  const DAW_LIST = [
    { weight: 1, quiet: 0.16, seed: 11, projects: [["Houdini.flp", 12], ["Midnight EP", 9], ["Sunset Groove", 6], ["Analog Dreams", 4], ["Rework v2", 3]] },
    { weight: 0.72, quiet: 0.24, seed: 23, projects: [["Sketch.als", 10], ["Field Notes", 7], ["Loop Study", 5], ["Basement Tape", 4]] },
    { weight: 0.5, quiet: 0.3, seed: 37, projects: [["Session.ptx", 10], ["Vocal Comp", 7], ["Drum Edit", 5], ["Mix Prep", 3]] },
  ];

  const prng = (seed) => () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const SPAN_DAYS = 740;
  const SHAPE = [0.45, 0.95, 1.0, 0.9, 1.05, 1.25, 1.0];
  const sessions = [];
  for (const [index, daw] of DAW_LIST.entries()) {
    const rnd = prng(daw.seed);
    const bag = daw.projects.flatMap(([name, weight]) => Array(weight).fill(name));
    for (let back = SPAN_DAYS - 1; back >= 0; back--) {
      const day = new Date((TODAY - back * DAY) * 1000);
      const growth = 0.55 + 0.5 * ((SPAN_DAYS - back) / SPAN_DAYS);
      const weight = SHAPE[day.getDay()] * growth * (0.5 + rnd()) * daw.weight;
      if (rnd() < daw.quiet || weight < 0.5) continue;
      const minutes = Math.round(40 + weight * 95);
      const parts = minutes > 150 ? 2 + Math.floor(rnd() * 3) : minutes > 70 ? 1 + Math.floor(rnd() * 2) : 1;
      for (let at = 0; at < parts; at++) {
        sessions.push({
          dayKey: Math.floor((TODAY - back * DAY) / DAY),
          daw: index,
          project: bag[Math.floor(rnd() * bag.length)],
          minutes: Math.max(15, Math.round((minutes / parts) * (0.7 + rnd() * 0.6))),
          playing: 0.75 + rnd() * 0.2,
        });
      }
    }
  }

  const todayKey = Math.floor(TODAY / DAY);

  const collect = (back, span, daw) => {
    const lo = todayKey - (back + span) + 1;
    const hi = todayKey - back + 1;
    const out = { total: 0, active: 0, count: 0, days: new Map(), projects: new Set() };
    for (const s of sessions) {
      if (s.dayKey < lo || s.dayKey >= hi || (daw >= 0 && s.daw !== daw)) continue;
      out.total += s.minutes;
      out.active += Math.round(s.minutes * s.playing);
      out.count += 1;
      out.days.set(s.dayKey, (out.days.get(s.dayKey) ?? 0) + s.minutes);
      out.projects.add(s.project);
    }
    return out;
  };

  const changeLine = (now, before) => {
    if (!before) return { text: "No prior period", dir: "flat" };
    const pct = Math.round(((now - before) / before) * 100);
    if (!pct) return { text: "Same as prior", dir: "flat" };
    return { text: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs. prior`, dir: pct > 0 ? "up" : "down" };
  };

  const bars = section.querySelector("[data-stat-bars]");
  const barsNote = section.querySelector("[data-bars-note]");
  const barsFrom = section.querySelector("[data-bars-from]");
  const kpis = new Map([...section.querySelectorAll("[data-kpi]")].map((n) => [n.dataset.kpi, n]));
  const deltas = new Map([...section.querySelectorAll("[data-kpi-delta]")].map((n) => [n.dataset.kpiDelta, n]));

  const setKpi = (name, to, write, change) => {
    const el = kpis.get(name);
    if (el) count(el, to, (v) => write(el, v), 750);
    const d = deltas.get(name);
    if (d) {
      d.textContent = change.text;
      d.dataset.direction = change.dir;
    }
  };

  const sandboxState = { range: 7, daw: -1 };

  const render = () => {
    const { range, daw } = sandboxState;
    const cur = collect(0, range, daw);
    const prev = collect(range, range, daw);

    setKpi("total", cur.total, (n, v) => (n.textContent = hmin(v)), changeLine(cur.total, prev.total));
    setKpi("active", cur.active, (n, v) => (n.textContent = hmin(v)), changeLine(cur.active, prev.active));
    setKpi("sessions", cur.count, (n, v) => (n.textContent = String(Math.round(v))), changeLine(cur.count, prev.count));
    setKpi("projects", cur.projects.size, (n, v) => (n.textContent = String(Math.round(v))), changeLine(cur.projects.size, prev.projects.size));

    const weekly = range > 120;
    let pts;
    let from;
    if (weekly) {
      pts = Array(52).fill(0);
      for (const [key, minutes] of cur.days) pts[Math.min(51, Math.floor((todayKey - key) / 7))] += minutes;
      pts.reverse();
      from = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }).format(
        new Date((TODAY - 51 * 7 * DAY) * 1000),
      );
    } else {
      pts = [];
      for (let back = range - 1; back >= 0; back--) pts.push(cur.days.get(todayKey - back) ?? 0);
      from = fmtShort(TODAY - (range - 1) * DAY);
    }

    if (bars) {
      const best = Math.max(0, ...pts);
      bars.innerHTML = "";
      bars.classList.toggle("bars--dense", weekly || pts.length > 35);
      const nodes = pts.map((minutes, i) => {
        const bar = document.createElement("i");
        bar.style.setProperty("--h", "0");
        bar.style.setProperty("--i", String(Math.min(i, 12)));
        bars.append(bar);
        return { bar, share: best ? Math.max(minutes / best, 0.03) : 0.03 };
      });
      const grow = () => nodes.forEach(({ bar, share }) => bar.style.setProperty("--h", String(share)));
      if (REDUCED) grow();
      else requestAnimationFrame(() => requestAnimationFrame(grow));
      if (barsNote) barsNote.textContent = best ? `Peak ${weekly ? "week" : "day"}: ${hmin(best)}` : "No sessions";
      if (barsFrom) barsFrom.textContent = from;
    }
  };

  for (const chip of section.querySelectorAll("[data-range]")) {
    chip.addEventListener("click", () => {
      sandboxState.range = Number(chip.dataset.range);
      for (const other of section.querySelectorAll("[data-range]")) {
        other.setAttribute("aria-pressed", String(other === chip));
      }
      render();
    });
  }
  for (const chip of section.querySelectorAll("[data-daw-filter]")) {
    chip.addEventListener("click", () => {
      sandboxState.daw = chip.dataset.dawFilter === "all" ? -1 : Number(chip.dataset.dawFilter);
      for (const other of section.querySelectorAll("[data-daw-filter]")) {
        other.setAttribute("aria-pressed", String(other === chip));
      }
      render();
    });
  }

  let drawn = false;
  const init = () => {
    if (drawn) return;
    drawn = true;
    render();
  };
  if (REDUCED || !("IntersectionObserver" in window)) init();
  else {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          init();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(section);
  }
})();

// ---- Real screenshots tabbed gallery (#screens) -------------------------------------------------

(() => {
  const img = document.getElementById("screen-img");
  const caption = document.getElementById("screen-caption");
  const subsWrap = document.querySelector("[data-screen-subs]");
  const tabs = [...document.querySelectorAll("[data-screen-tab]")];
  if (!img || !caption || !subsWrap || !tabs.length) return;

  const SCREENS = {
    dashboard: {
      caption: "Live session status, active DAW accent, and an exact preview of your Discord Rich Presence card.",
      items: [
        { label: "FL Studio", src: "img/dashboard-fl-studio.png", alt: "DAWcord Dashboard themed in FL Studio orange with a live Discord card preview" },
        { label: "Ableton Live", src: "img/dashboard-ableton-live.png", alt: "DAWcord Dashboard themed in Ableton Live amber" },
        { label: "Pro Tools", src: "img/dashboard-pro-tools.png", alt: "DAWcord Dashboard themed in Pro Tools steel blue" },
      ],
    },
    stats: {
      caption: "Compare hours across 7 days, 30 days, 12 weeks, or a year — with streaks, records, and searchable sessions.",
      items: [
        { label: "Statistics", src: "img/stats.png", alt: "DAWcord Statistics page showing studio hours, heatmap, records, and project breakdown" },
      ],
    },
    presence: {
      caption: "Customize templates with {project}, {status}, and {time}, add up to two buttons, and tune Auto audio detection.",
      items: [
        { label: "Presence", src: "img/presence.png", alt: "DAWcord Presence editor with status templates and button configuration" },
      ],
    },
    themes: {
      caption: "Switch cleanly between Dark, pure-black OLED, and Light themes — or follow Windows automatically.",
      items: [
        { label: "OLED", src: "img/dashboard-oled.png", alt: "DAWcord Dashboard in pure-black OLED theme" },
        { label: "Light", src: "img/settings-light.png", alt: "DAWcord Settings page in the light theme" },
      ],
    },
  };

  let activeTab = "dashboard";
  let activeIndex = 0;

  function showImage(item) {
    if (img.getAttribute("src") === item.src) return;
    if (REDUCED) {
      img.src = item.src;
      img.alt = item.alt;
      return;
    }
    img.classList.add("is-swapping");
    const swap = () => {
      img.src = item.src;
      img.alt = item.alt;
      img.classList.remove("is-swapping");
    };
    setTimeout(swap, 120);
  }

  function renderGallery() {
    const group = SCREENS[activeTab];
    if (!group) return;
    for (const tab of tabs) tab.setAttribute("aria-selected", String(tab.dataset.screenTab === activeTab));
    caption.textContent = group.caption;

    subsWrap.innerHTML = "";
    if (group.items.length > 1) {
      group.items.forEach((item, index) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip";
        btn.textContent = item.label;
        btn.setAttribute("aria-pressed", String(index === activeIndex));
        btn.addEventListener("click", () => {
          activeIndex = index;
          renderGallery();
        });
        subsWrap.append(btn);
      });
    }
    showImage(group.items[activeIndex] ?? group.items[0]);
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      activeTab = tab.dataset.screenTab;
      activeIndex = 0;
      renderGallery();
    });
  }
  renderGallery();
})();

// ---- Live release metadata from Cloudflare Worker (/api/latest) ---------------------------------

(() => {
  const RELEASE = "https://github.com/absxl/DAWcord/releases/latest";
  const FILE = /^DAWcord_.+_x64-(setup|portable)\.exe$/;
  const fmtMB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  fetch("/api/latest", { headers: { accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || !data.version) return;
      const tag = data.tag || `v${data.version}`;
      for (const el of document.querySelectorAll("[data-latest-version]")) el.textContent = tag;
      for (const kind of ["installer", "portable"]) {
        const asset = data.assets?.[kind];
        if (!asset) continue;
        // The page's own links lead to the files of the release it was written for. A newer
        // release moves them, so a click never opens an old installer.
        if (FILE.test(asset.name)) {
          for (const el of document.querySelectorAll(`[data-dl="${kind}"]`)) {
            el.href = `${RELEASE}/download/${asset.name}`;
          }
        }
        if (asset.name) {
          for (const el of document.querySelectorAll(`[data-dl-name="${kind}"]`)) el.textContent = asset.name;
        }
        if (typeof asset.size === "number" && asset.size > 0) {
          for (const el of document.querySelectorAll(`[data-dl-size="${kind}"]`)) el.textContent = fmtMB(asset.size);
        }
      }
    })
    .catch(() => {
      // Static fallback numbers stay in place when served without the Worker or offline.
    });
})();

// ---- Self-hosted Lenis smooth scrolling & anchor links ------------------------------------------

let lenis = null;
if (!REDUCED && window.Lenis) {
  lenis = new window.Lenis({ autoRaf: true });
}

for (const link of document.querySelectorAll('a[href^="#"], a[href="/"], a[href="./"]')) {
  const href = link.getAttribute("href");
  const target = href === "/" || href === "./" ? null : document.querySelector(href);
  if (href.length > 1 && !target) continue;
  link.addEventListener("click", (event) => {
    event.preventDefault();
    if (target && target.tagName === "DETAILS" && !target.open) target.open = true;
    const to = target ? target.getBoundingClientRect().top + window.scrollY - 84 : 0;
    if (lenis) lenis.scrollTo(to, { duration: 1.0 });
    else if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
    history.pushState(null, "", href);
  });
}

// ---- Scroll reveal, reading progress, parallax & active nav link --------------------------------

const revealables = document.querySelectorAll("[data-reveal]");
for (const group of document.querySelectorAll("[data-reveal-group]")) {
  group.querySelectorAll(":scope > [data-reveal]").forEach((child, i) => {
    child.style.setProperty("--stagger", `${Math.min(i * 65, 360)}ms`);
  });
}

if (REDUCED || !("IntersectionObserver" in window)) {
  for (const el of revealables) el.classList.add("is-in");
} else {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        revealObserver.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -6% 0px", threshold: 0.08 },
  );
  for (const el of revealables) revealObserver.observe(el);
}

const progress = document.querySelector(".nav__progress");
const layers = REDUCED ? [] : [...document.querySelectorAll("[data-parallax]")];

function onScroll() {
  if (progress) {
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.transform = `scaleX(${scrollable > 0 ? clamp(window.scrollY / scrollable, 0, 1) : 0})`;
  }
  for (const layer of layers) {
    const box = layer.parentElement.getBoundingClientRect();
    const offset = clamp(
      (box.top + box.height / 2 - window.innerHeight / 2) * (parseFloat(layer.dataset.parallax) || 0),
      -28,
      28,
    );
    layer.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
  }
}

if (progress || layers.length) {
  let pending = false;
  window.addEventListener(
    "scroll",
    () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        onScroll();
      });
    },
    { passive: true },
  );
  onScroll();
}

const navLinks = new Map(
  [...document.querySelectorAll(".nav__links a")].map((link) => [link.getAttribute("href").slice(1), link]),
);
if (navLinks.size && "IntersectionObserver" in window) {
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const other of navLinks.values()) other.removeAttribute("aria-current");
        const match = navLinks.get(entry.target.id);
        if (match) match.setAttribute("aria-current", "true");
      }
    },
    { rootMargin: "-42% 0px -52% 0px" },
  );
  for (const id of navLinks.keys()) {
    const sec = document.getElementById(id);
    if (sec) spy.observe(sec);
  }
  for (const sel of [".hero", ".strip", "#roadmap", "#download", ".closing"]) {
    const el = document.querySelector(sel);
    if (el) spy.observe(el);
  }
}

// ---- Subtle magnetic buttons --------------------------------------------------------------------

if (FINE_POINTER && !REDUCED) {
  for (const button of document.querySelectorAll("[data-magnetic]")) {
    button.addEventListener("pointermove", (event) => {
      const box = button.getBoundingClientRect();
      const x = (event.clientX - box.left - box.width / 2) * 0.12;
      const y = (event.clientY - box.top - box.height / 2) * 0.16;
      button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
    button.addEventListener("pointerleave", () => {
      button.style.transform = "";
    });
  }
}

// ---- Smooth FAQ accordion folding ---------------------------------------------------------------

if (!REDUCED) {
  for (const item of document.querySelectorAll("details")) {
    item.querySelector("summary")?.addEventListener("click", (event) => {
      if (!item.open) {
        event.preventDefault();
        item.classList.add("opening");
        item.open = true;
        requestAnimationFrame(() => requestAnimationFrame(() => item.classList.remove("opening")));
        return;
      }
      event.preventDefault();
      item.classList.add("closing");
      setTimeout(() => {
        item.open = false;
        item.classList.remove("closing");
      }, 260);
    });
  }
}
