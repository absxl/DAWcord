// Contrast check for the token pairs the UI relies on. Usage: node design/contrast.mjs
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const DARK_BLOCK = ':root,\n:root[data-mode="dark"] {';
const LIGHT_BLOCK = ':root[data-mode="light"] {';
const ACCENT_BLOCK = "/* ---- Accents";

const hex = (h) => h.replace("#", "").match(/.{2}/g).map((b) => parseInt(b, 16) / 255);
const lum = (h) => {
  const [r, g, b] = hex(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// Linear mix in sRGB: close enough to judge the LED ring, which is drawn with color-mix in oklab.
const mix = (a, b, weight) =>
  "#" +
  hex(a)
    .map((channel, index) => Math.round(255 * (channel * (1 - weight) + hex(b)[index] * weight)).toString(16).padStart(2, "0"))
    .join("");

function vars(from, to) {
  const body = css.slice(css.indexOf(from), css.indexOf(to));
  const out = {};
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)) out[name] = value;
  return out;
}

const dark = vars(DARK_BLOCK, LIGHT_BLOCK);
const light = vars(LIGHT_BLOCK, ACCENT_BLOCK);
// [fill, text on dark surfaces, label on the fill, text on light surfaces]
const accents = {
  dawcord: ["#8834f5", "#bb90ff", "#ffffff", "#6b21d4"],
  fl_studio: ["#ff7e1b", "#ff9a4d", "#1b1105", "#9a4905"],
  ableton: ["#f4bc41", "#f6c65a", "#1f1804", "#7a5600"],
  pro_tools: ["#578aae", "#7fb0d0", "#0c1620", "#2c6386"],
};

let failures = 0;
const check = (label, fg, bg, min) => {
  const r = ratio(fg, bg);
  if (r < min) failures++;
  console.log(`${r >= min ? "ok  " : "FAIL"} ${r.toFixed(2).padStart(5)}  (min ${min})  ${label}`);
};

for (const [mode, v] of [["dark", dark], ["light", light]]) {
  for (const fg of ["fg-1", "fg-2", "fg-3", "live-text", "idle-text", "warn", "danger-text"]) {
    for (const bg of ["bg-0", "bg-1", "bg-2", "bg-3"]) check(`${mode} ${fg} on ${bg}`, v[fg], v[bg], 4.5);
  }
  // A lit LED is drawn with a 1.5 px ring mixed toward the foreground colour; the ring is what
  // has to separate it from the panel.
  for (const led of ["live", "idle", "warn", "danger", "off"]) {
    check(`${mode} LED ${led} ring on bg-2 (non-text 3:1)`, mix(v[led], v["fg-1"], 0.45), v["bg-2"], 3);
  }
  for (const [name, [fill, darkText, onFill, lightText]] of Object.entries(accents)) {
    const text = mode === "dark" ? darkText : lightText;
    for (const bg of ["bg-0", "bg-1", "bg-2", "bg-3"]) check(`${mode} ${name} accent-text on ${bg}`, text, v[bg], 4.5);
    check(`${mode} ${name} label on accent fill`, onFill, fill, 4.5);
    check(`${mode} ${name} lit pad LED ring on bg-2 (non-text 3:1)`, mix(fill, v["fg-1"], 0.45), v["bg-2"], 3);
  }
}
console.log(failures ? `\n${failures} pair(s) below the minimum` : "\nall token pairs pass");
process.exit(failures ? 1 : 0);
