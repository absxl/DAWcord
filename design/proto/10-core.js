// Shared helpers for the prototype. The build wraps every design/proto file in one IIFE.
// The React app re-implements these in TypeScript; the markup and class names carry over.

var ICONS = __ICONS__;
var STRINGS = __STRINGS__;
var IMAGES = __IMAGES__;
var MARK_D = "__MARK_D__";

var PRESETS = ["Creating", "Mixing", "Mastering", "Sound Design", "Arranging", "Composing", "Producing", "Editing"];

var THEMES = [
  { id: "dawcord", label: "DAWcord", accent: "#8834f5" },
  { id: "fl_studio", label: "FL Studio", accent: "#ff7e1b" },
  { id: "ableton", label: "Ableton Live", accent: "#f4bc41" },
  { id: "pro_tools", label: "Pro Tools", accent: "#578aae" },
];

var DAW_ART = { fl_studio: IMAGES.fl_studio, ableton: IMAGES.ableton_live, pro_tools: IMAGES.pro_tools };

function esc(value) {
  return String(value).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

function t(key, params) {
  var table = STRINGS[STATE.lang] || STRINGS.en;
  var text = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : STRINGS.en[key] || key;
  if (params) {
    Object.keys(params).forEach(function (name) {
      text = text.split("{" + name + "}").join(params[name]);
    });
  }
  return text;
}

function icon(name, extra) {
  var glyph = ICONS[name];
  if (!glyph) throw new Error("missing icon " + name);
  var cls = "icon" + (glyph.fill ? " icon--fill" : "") + (extra ? " " + extra : "");
  var width = glyph.width ? ' stroke-width="' + glyph.width + '"' : "";
  return '<svg class="' + cls + '" viewBox="0 0 24 24" aria-hidden="true"' + width + ">" + glyph.d.map(function (d) { return '<path d="' + d + '"/>'; }).join("") + "</svg>";
}

function mark(className) {
  return '<svg class="' + className + '" viewBox="0 0 180 208" aria-hidden="true"><path fill-rule="evenodd" d="' + MARK_D + '"/></svg>';
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

// 3723 -> "1:02:03", 100 -> "1:40"
function clock(seconds) {
  var total = Math.max(0, Math.floor(seconds));
  var h = Math.floor(total / 3600);
  var m = Math.floor((total % 3600) / 60);
  var s = total % 60;
  return h > 0 ? h + ":" + pad2(m) + ":" + pad2(s) : m + ":" + pad2(s);
}

// 8040 -> "2h 14m", 2700 -> "45m", 30 -> "30s"
function duration(seconds) {
  var total = Math.max(0, Math.floor(seconds));
  var h = Math.floor(total / 3600);
  var m = Math.floor((total % 3600) / 60);
  if (h > 0) return t("units.hoursMinutes", { h: h, m: m });
  if (m > 0) return t("units.minutes", { m: m });
  return t("units.seconds", { s: total });
}

function dateLabel(timestamp, withTime) {
  var locale = STATE.lang === "it" ? "it-IT" : "en-GB";
  var options = withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { weekday: "short", day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(locale, options).format(new Date(timestamp * 1000));
}

// A lamp. The state is always also written in text next to it.
// The prototype keeps its scenario switcher below the window instead of over it.
function enablePrototypeFrame() {
  document.body.classList.add("prototype");
}

function led(kind, on) {
  return '<span class="led' + (kind ? " led--" + kind : "") + '"' + (on ? " data-on" : "") + "></span>";
}

function themeOf(id) {
  return THEMES.find(function (theme) { return theme.id === id; }) || THEMES[0];
}
