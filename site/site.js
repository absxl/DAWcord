// DAWcord website. The DAW switcher changes the accent of the whole page, exactly as the app
// does. Everything else here is motion: a glide to the scrolling (Lenis, self-hosted), a
// waveform breathing behind the hero, sections arriving as you reach them, and small replies
// from the things you touch. All of it steps aside for reduced motion.
"use strict";

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const FINE_POINTER = window.matchMedia("(pointer: fine)").matches;
document.documentElement.classList.add("js");

const DAWS = {
  fl_studio: { shot: "img/dashboard-fl-studio.png", art: "img/daw/fl_studio.png", name: "FL Studio", project: "Houdini.flp" },
  ableton: { shot: "img/dashboard-ableton-live.png", art: "img/daw/ableton_live.png", name: "Ableton Live", project: "Sketch.als" },
  pro_tools: { shot: "img/dashboard-pro-tools.png", art: "img/daw/pro_tools.png", name: "Pro Tools", project: "Session.ptx" },
};

const root = document.documentElement;
const shot = document.querySelector(".window__shot");
const chips = [...document.querySelectorAll(".switch__chip")];

// ---- The waveform behind the hero ---------------------------------------------------------------

const wave = (() => {
  const canvas = document.querySelector(".hero__wave");
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const spacing = 22;
  const bar = 5;
  let width = 0;
  let height = 0;
  let scale = 0;
  let accent = "#8834f5";
  let accent2 = "#a1affd";
  let raf = 0;
  let mouse = -1;

  // The bitmap is sized from the box site.css gives the canvas, never the other way round.
  // Returns whether anything changed.
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    // 1.5x is as sharp as a soft background needs, and keeps the bitmap small on a 4K screen.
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

  // Mirrored bars around the middle, undulating: two slow sines carrying a third, quicker one.
  function draw(time) {
    const t = time / 1000;
    ctx.clearRect(0, 0, width, height);
    const middle = height * 0.52;
    for (let x = 8; x < width; x += spacing) {
      const phase = x / width;
      const swell =
        (0.5 + 0.5 * Math.sin(phase * Math.PI * 5.2 + t * 0.85)) *
        (0.55 + 0.45 * Math.sin(phase * Math.PI * 2.1 - t * 0.55));
      const flicker = 0.85 + 0.15 * Math.sin(phase * 41 + t * 2.1);
      let reach = (0.05 + swell * 0.17) * flicker;
      if (mouse >= 0) {
        const distance = Math.abs(x - mouse) / width;
        reach *= 1 + 1.1 * Math.exp(-distance * distance * 55);
      }
      const each = Math.max(3, reach * height * 0.5);
      const deep = Math.round(x / spacing) % 6 === 3;
      ctx.fillStyle = deep ? accent2 : accent;
      ctx.globalAlpha = deep ? 0.3 : 0.2;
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
    // It only breathes while someone can see it.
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
  // Redrawn whenever the box changes: a resized window, or the hero growing as its fonts arrive.
  const resized = () => {
    if (resize()) draw(REDUCED ? 4.2 : performance.now());
  };
  if ("ResizeObserver" in window) {
    new ResizeObserver(resized).observe(canvas);
  } else {
    window.addEventListener("resize", resized);
  }

  return {
    // Called when the DAW switcher changes the accent.
    recolour() {
      readColours();
      if (REDUCED) draw(4.2);
    },
  };
})();

// ---- The switcher and its sliding pill ------------------------------------------------------------

const pill = document.querySelector(".switch__pill");

function movePill(chip) {
  if (!pill) return;
  pill.style.width = `${chip.offsetWidth}px`;
  pill.style.height = `${chip.offsetHeight}px`;
  pill.style.transform = `translate(${chip.offsetLeft}px, ${chip.offsetTop}px)`;
}

function choose(id) {
  const daw = DAWS[id];
  if (!daw) return;
  root.dataset.accent = id;
  const active = chips.find((chip) => chip.dataset.daw === id) ?? chips[0];
  for (const chip of chips) chip.setAttribute("aria-pressed", String(chip === active));
  movePill(active);
  if (wave) wave.recolour();

  // The next picture is swapped in once it is on screen, behind a short fade.
  shot.dataset.changing = "";
  const next = new Image();
  next.onload = () => {
    shot.src = daw.shot;
    shot.alt = `DAWcord in ${daw.name}, showing the project ${daw.project} and the Discord card`;
    delete shot.dataset.changing;
  };
  next.src = daw.shot;

  document.getElementById("demo-art").src = daw.art;
  document.getElementById("demo-daw").textContent = daw.name;
  document.getElementById("demo-project").textContent = daw.project;
}

const pressed = () => chips.find((chip) => chip.getAttribute("aria-pressed") === "true") ?? chips[0];
for (const chip of chips) chip.addEventListener("click", () => choose(chip.dataset.daw));
movePill(pressed());
window.addEventListener("resize", () => movePill(pressed()));
// A chip is one width until its web font arrives and another after, and the page's script runs
// first, so the pill is placed again once the fonts are in.
document.fonts.ready.then(() => movePill(pressed()));

// ---- The glide -----------------------------------------------------------------------------------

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
    // A number, not the element: the glide goes to an exact place, clear of the header
    // (its 64 px, the same as scroll-padding-top in site.css, plus a little air).
    const to = target ? target.getBoundingClientRect().top + window.scrollY - 88 : 0;
    if (lenis) lenis.scrollTo(to, { duration: 1.1 });
    else if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
    history.pushState(null, "", href);
  });
}

// ---- Arriving as you reach it ----------------------------------------------------------------------

const revealables = document.querySelectorAll("[data-reveal]");
for (const group of document.querySelectorAll("[data-reveal-group]")) {
  const children = group.querySelectorAll(":scope > [data-reveal]");
  children.forEach((child, index) => child.style.setProperty("--stagger", `${Math.min(index * 70, 420)}ms`));
}
if (REDUCED || !("IntersectionObserver" in window)) {
  for (const element of revealables) element.classList.add("is-in");
} else {
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        seen.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.15 },
  );
  for (const element of revealables) seen.observe(element);
}

// ---- Parallax and the reading progress --------------------------------------------------------------

const progress = document.querySelector(".nav__progress");
const layers = REDUCED ? [] : [...document.querySelectorAll("[data-parallax]")];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function onScroll() {
  if (progress) {
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.transform = `scaleX(${scrollable > 0 ? clamp(window.scrollY / scrollable, 0, 1) : 0})`;
  }
  for (const layer of layers) {
    const box = layer.parentElement.getBoundingClientRect();
    const offset = clamp((box.top + box.height / 2 - window.innerHeight / 2) * (parseFloat(layer.dataset.parallax) || 0), -36, 36);
    layer.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
  }
}

if (layers.length || progress) {
  let waiting = false;
  window.addEventListener(
    "scroll",
    () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        onScroll();
      });
    },
    { passive: true },
  );
  onScroll();
}

// ---- The section you are in -------------------------------------------------------------------------

const navLinks = new Map([...document.querySelectorAll(".nav__links a")].map((link) => [link.getAttribute("href").slice(1), link]));
if (navLinks.size && "IntersectionObserver" in window) {
  const current = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const link = navLinks.get(entry.target.id);
        if (!link) continue;
        if (entry.isIntersecting) {
          for (const other of navLinks.values()) other.removeAttribute("aria-current");
          link.setAttribute("aria-current", "true");
        }
      }
    },
    { rootMargin: "-45% 0px -50% 0px" },
  );
  for (const id of navLinks.keys()) {
    const section = document.getElementById(id);
    if (section) current.observe(section);
  }
}

// ---- The ticker --------------------------------------------------------------------------------------

const ticker = document.querySelector(".ticker__track");
if (ticker && !REDUCED) {
  const group = ticker.querySelector(".ticker__group");
  const copy = group.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  ticker.appendChild(copy);
}

// ---- Numbers that count up ---------------------------------------------------------------------------

const counters = document.querySelectorAll("[data-count]");
if (counters.length && !REDUCED && "IntersectionObserver" in window) {
  const counted = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        counted.unobserve(entry.target);
        const node = entry.target;
        const to = Number(node.dataset.count) || 0;
        const started = performance.now();
        const step = (now) => {
          const share = clamp((now - started) / 900, 0, 1);
          const eased = 1 - Math.pow(1 - share, 3);
          node.textContent = String(Math.round(to * eased));
          if (share < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    },
    { threshold: 0.6 },
  );
  for (const node of counters) counted.observe(node);
}

// ---- Things that reply to the cursor ------------------------------------------------------------------

if (FINE_POINTER && !REDUCED) {
  const frame = document.querySelector(".window");
  const stage = frame?.closest(".hero__visual");
  if (frame && stage) {
    stage.addEventListener("pointermove", (event) => {
      const box = frame.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - 0.5;
      const y = (event.clientY - box.top) / box.height - 0.5;
      frame.style.transform = `perspective(1100px) rotateX(${(-y * 3).toFixed(2)}deg) rotateY(${(x * 4).toFixed(2)}deg)`;
    });
    stage.addEventListener("pointerleave", () => {
      frame.style.transform = "";
    });
  }

  for (const button of document.querySelectorAll("[data-magnetic]")) {
    button.addEventListener("pointermove", (event) => {
      const box = button.getBoundingClientRect();
      const x = (event.clientX - box.left - box.width / 2) * 0.16;
      const y = (event.clientY - box.top - box.height / 2) * 0.2;
      button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
    button.addEventListener("pointerleave", () => {
      button.style.transform = "";
    });
  }
}

// ---- Questions that open and close smoothly ------------------------------------------------------------

if (!REDUCED) {
  for (const item of document.querySelectorAll("details")) {
    item.querySelector("summary")?.addEventListener("click", (event) => {
      // A closed details does not render its answer, so there is nothing to animate from:
      // open it held shut for one frame, then let it unfold.
      if (!item.open) {
        event.preventDefault();
        item.classList.add("opening");
        item.open = true;
        requestAnimationFrame(() => requestAnimationFrame(() => item.classList.remove("opening")));
        return;
      }
      // Closing: let the answer fold up first, then let the browser hide it.
      event.preventDefault();
      item.classList.add("closing");
      setTimeout(() => {
        item.open = false;
        item.classList.remove("closing");
      }, 280);
    });
  }
}
