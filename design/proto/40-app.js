// State and interactions for the prototype. The React app maps each handler onto an IPC command.
// Controls update in place, so their own transition plays; only navigation redraws a page.

var DAWS = {
  fl_studio: { name: "FL Studio", vendor: "Image-Line", fileName: "mezzanote.flp", project: "mezzanote", exe: "FL64.exe", meterable: true },
  ableton: { name: "Ableton Live", vendor: "Ableton", fileName: "Sketches.als", project: "Sketches", exe: "Ableton Live 12 Suite.exe", meterable: true },
  // Pro Tools on a native ASIO driver has no Windows audio session to meter.
  pro_tools: { name: "Pro Tools", vendor: "Avid", fileName: "Podcast edit.ptx", project: "Podcast edit", exe: "Pro Tools.exe", meterable: false },
};

function defaultSettings() {
  return {
    general: { language: "en", theme: "dark", accentMode: "follow", fixedAccent: "", startMinimized: false, closeToTray: true, suspendUi: true, runAtStartup: false, hotkey: "Ctrl+Shift+F", logLevel: "info" },
    presence: {
      enabled: true,
      transport: "playing",
      status: "Sound Design",
      customStatuses: ["Focus"],
      customProjectName: "",
      customProjectEnabled: false,
      showExtension: true,
      detailsTemplate: "{project}",
      stateTemplate: "{status}",
      idleTemplate: "Idle in {daw}",
      elapsed: "session",
      largeImage: "",
      smallImagePlaying: "icon_play",
      smallImageIdle: "icon_pause",
      buttons: [
        { label: "", url: "" },
        { label: "", url: "" },
      ],
      autoIdleMinutes: 3,
    },
    discord: { assets: {} },
    daws: { disabled: [] },
    stats: {},
    updates: { autoCheck: true, channel: "stable" },
  };
}

var STATE = {
  page: "dashboard",
  lang: "en",
  now: Math.floor(Date.now() / 1000),
  level: 0.4,
  version: "2.0.0",
  discordAppName: "DAWcord",
  scenario: { daw: "fl_studio", discord: "connected", sound: "on", lang: "en", theme: "dark" },
  settings: defaultSettings(),
  addingStatus: false,
  listeningHotkey: false,
  range: 7,
  diagQuery: "",
  stats: { today: 8040, week: 32580 },
  sessionSeconds: 4380,
  activeSince: Math.floor(Date.now() / 1000) - 1620,
  update: { available: false, version: "" },
  log: [
    '2026-11-29T15:09:57Z INFO starting DAWcord version="2.0.0"',
    '2026-11-29T15:09:57Z INFO project detected daw="FL Studio" project=mezzanote',
    "2026-11-29T15:09:57Z INFO presence updated details=mezzanote.flp state=Sound Design",
    "2026-11-29T15:09:58Z INFO connected to Discord",
  ],
  demoSessions: [
    { project: "mezzanote.flp", daw: "FL Studio", start: Math.floor(Date.now() / 1000) - 1620, end: Math.floor(Date.now() / 1000) },
    { project: "geradaso.flp", daw: "FL Studio", start: Math.floor(Date.now() / 1000) - 90000, end: Math.floor(Date.now() / 1000) - 81000 },
    { project: "Sketches.als", daw: "Ableton Live", start: Math.floor(Date.now() / 1000) - 176000, end: Math.floor(Date.now() / 1000) - 169000 },
  ],
};

// What the engine would publish for the current scenario.
function buildSnapshot() {
  var scenario = STATE.scenario;
  var settings = STATE.settings;
  var base = DAWS[scenario.daw];
  var disabled = settings.daws.disabled.includes(scenario.daw);
  var daw = base && !disabled ? Object.assign({ id: scenario.daw, pid: 10388 }, base) : null;
  var meterable = !!(daw && daw.meterable);
  var mode = settings.presence.transport;
  var sound = scenario.sound === "on";
  var active = mode === "idle" ? false : mode === "playing" ? true : meterable ? sound : true;
  return {
    discord: { state: scenario.discord, user: "absol" },
    daw: daw,
    transport: { mode: mode, audible: meterable && sound, active: active, autoAvailable: meterable, idleMinutes: settings.presence.autoIdleMinutes },
    session: { startedAt: daw ? STATE.now - STATE.sessionSeconds : 0, seconds: daw ? STATE.sessionSeconds : 0 },
  };
}

function resolvedMode() {
  var theme = STATE.settings.general.theme;
  return theme === "system" ? "dark" : theme;
}

function resolvedAccent() {
  var general = STATE.settings.general;
  if (general.accentMode === "fixed") return general.fixedAccent || "dawcord";
  return STATE.snap && STATE.snap.daw ? STATE.snap.daw.id : "dawcord";
}

var PAGES = { dashboard: pageDashboard, presence: pagePresence, stats: pageStats, settings: pageSettings, about: pageAbout };

function applyTheme() {
  document.documentElement.dataset.mode = resolvedMode();
  document.documentElement.dataset.accent = resolvedAccent();
}

function recalculate() {
  STATE.snap = buildSnapshot();
  STATE.activity = computeActivity();
  applyTheme();
}

// The lamps in the sidebar and the shortcut chip follow the state without redrawing the page.
function refreshChrome() {
  recalculate();
  document.getElementById("sidebar").innerHTML = sidebar();
  document.getElementById("titlebar").innerHTML = titlebar();
}

function render() {
  recalculate();
  document.getElementById("sidebar").innerHTML = sidebar();
  document.getElementById("titlebar").innerHTML = titlebar();
  document.getElementById("main").innerHTML = PAGES[STATE.page]();
  renderScenarios();
}

// Only the card is redrawn when a control changes; `enter` lets it settle in.
function refreshPreview(enter) {
  recalculate();
  document.querySelectorAll("[data-preview]").forEach(function (slot) {
    slot.innerHTML = discordCard();
    slot.classList.toggle("is-enter", !!enter);
  });
}

function syncPadLamps() {
  document.querySelectorAll(".pad").forEach(function (pad) {
    var input = pad.querySelector("input");
    var lamp = pad.querySelector(".led");
    if (!input || !lamp) return;
    if (input.checked) lamp.setAttribute("data-on", "");
    else lamp.removeAttribute("data-on");
  });
}

function setPath(object, path, value) {
  var keys = path.split(".");
  var last = keys.pop();
  var target = keys.reduce(function (current, key) { return current[key]; }, object);
  target[last] = value;
}

function toast(text) {
  var region = document.getElementById("toasts");
  var node = document.createElement("div");
  node.className = "toast";
  node.setAttribute("role", "status");
  node.textContent = text;
  region.appendChild(node);
  setTimeout(function () { node.remove(); }, 3200);
}

var CONFIRMATIONS = {
  "clear-stats": ["stats.clearTitle", "stats.clearBody", "stats.clear"],
  reset: ["settings.resetTitle", "settings.resetBody", "settings.reset"],
  "clear-log": ["settings.clearLogTitle", "settings.clearLogBody", "settings.clearLog"],
};

function openConfirm(kind) {
  var texts = CONFIRMATIONS[kind];
  var overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML =
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">' +
    rack(esc(t(texts[0])), '<div class="modal__body"><p id="confirm-body">' + esc(t(texts[1])) + "</p></div>") +
    '<div class="modal__actions"><button type="button" class="btn btn--ghost" data-modal="cancel">' + esc(t("common.cancel")) + "</button>" +
    '<button type="button" class="btn btn--ghost btn--danger" data-modal="ok">' + esc(t(texts[2])) + "</button></div></div>";
  document.body.appendChild(overlay);
  var done = function (ok) {
    closeOverlay(overlay);
    if (!ok) return;
    if (kind === "reset") STATE.settings = defaultSettings();
    if (kind === "clear-log") STATE.log = [];
    if (kind === "clear-stats") STATE.stats = { today: 0, week: 0 };
    toast(t("common.done"));
    setTimeout(render, 180);
  };
  overlay.addEventListener("click", function (event) {
    var button = event.target.closest("[data-modal]");
    if (button) done(button.dataset.modal === "ok");
    else if (event.target === overlay) done(false);
  });
  overlay.addEventListener("keydown", function (event) {
    if (event.key === "Escape") done(false);
  });
  overlay.querySelector("[data-modal='cancel']").focus();
}

// A dialog leaves with a short fade, and is removed even when motion is reduced.
function closeOverlay(overlay) {
  if (overlay.dataset.closing) return;
  overlay.dataset.closing = "1";
  overlay.classList.add("is-closing");
  var finish = function () { overlay.remove(); };
  overlay.addEventListener("animationend", finish, { once: true });
  setTimeout(finish, 400);
}

var CHANGELOG = ["2.0.0 · Complete rewrite · DAW themes, session statistics, Ableton Live and Pro Tools"];

function openChangelog() {
  var overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML =
    '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="changelog-title">' +
    rack(esc(t("about.changelog")), '<div class="modal__body">' + CHANGELOG.map(function (entry) { return "<p>" + esc(entry) + "</p>"; }).join("") + "</div>") +
    '<div class="modal__actions"><button type="button" class="btn" data-modal="close">' + esc(t("common.close")) + "</button></div></div>";
  document.body.appendChild(overlay);
  overlay.addEventListener("click", function (event) {
    if (event.target === overlay || event.target.closest("[data-modal]")) closeOverlay(overlay);
  });
  overlay.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeOverlay(overlay);
  });
  overlay.querySelector("[data-modal]").focus();
}

function addStatus(name) {
  var list = STATE.settings.presence.customStatuses;
  name = name.trim();
  if (!name || list.includes(name) || PRESETS.includes(name) || list.length >= 3) {
    toast(t("presence.statusRejected"));
    return;
  }
  list.push(name);
  STATE.settings.presence.status = name;
  STATE.addingStatus = false;
  render();
}

function updateMeter() {
  var meterNode = document.getElementById("meter");
  if (!meterNode) return;
  var lit = STATE.snap.transport.audible ? Math.round(STATE.level * 24) : 0;
  Array.from(meterNode.children).forEach(function (cell, index) {
    if (index < lit) cell.setAttribute("data-lit", "");
    else cell.removeAttribute("data-lit");
  });
  meterNode.setAttribute("aria-label", t("dash.meterLabel", { level: Math.round(STATE.level * 100) }));
}

function tick() {
  STATE.now += 1;
  if (STATE.snap.daw) STATE.sessionSeconds += 1;
  STATE.snap = buildSnapshot();
  var time = document.querySelector(".session__time");
  if (time) time.textContent = clock(STATE.sessionSeconds);
  var previews = document.querySelectorAll(".dc__time span:last-child");
  if (STATE.activity && previews.length) {
    STATE.activity = computeActivity();
    previews.forEach(function (node) { node.textContent = clock(STATE.now - STATE.activity.start) + " " + t("preview.elapsed"); });
  }
  if (STATE.scenario.sound === "on" && STATE.snap.transport.audible) {
    STATE.level = Math.min(1, Math.max(0, STATE.level + (Math.random() - 0.5) * 0.18));
    updateMeter();
  }
}

// ---- Scenario switcher (prototype only) --------------------------------------------------------

function scenarioSelect(label, key, options) {
  return (
    "<label>" + esc(label) + '<select data-scenario="' + key + '">' +
    options.map(function (option) { return '<option value="' + option[0] + '"' + (String(STATE.scenario[key]) === option[0] ? " selected" : "") + ">" + esc(option[1]) + "</option>"; }).join("") +
    "</select></label>"
  );
}

function renderScenarios() {
  document.getElementById("scenarios").innerHTML =
    scenarioSelect("DAW", "daw", [["fl_studio", "FL Studio"], ["ableton", "Ableton Live"], ["pro_tools", "Pro Tools"], ["", "None"]]) +
    scenarioSelect("Discord", "discord", [["connected", "Connected"], ["disconnected", "Off"]]) +
    scenarioSelect("Sound", "sound", [["on", "Playing"], ["off", "Silent"]]) +
    scenarioSelect("Lang", "lang", [["en", "English"], ["it", "Italiano"]]) +
    scenarioSelect("Theme", "theme", [["dark", "Dark"], ["light", "Light"]]);
}

// ---- Events -------------------------------------------------------------------------------------

function onClick(event) {
  var target = event.target.closest("[data-act]");
  if (!target) return;
  var act = target.dataset.act;
  var value = target.dataset.value;
  var settings = STATE.settings;
  switch (act) {
    case "nav":
      event.preventDefault();
      STATE.page = value;
      history.replaceState(null, "", "#" + value);
      document.getElementById("main").scrollTop = 0;
      render();
      break;
    case "activity":
      settings.presence.enabled = target.checked;
      refreshChrome();
      refreshPreview(true);
      break;
    case "add-status":
      STATE.addingStatus = true;
      render();
      document.getElementById("new-status").focus();
      break;
    case "cancel-status":
      STATE.addingStatus = false;
      render();
      break;
    case "remove-status":
      settings.presence.customStatuses = settings.presence.customStatuses.filter(function (name) { return name !== value; });
      if (settings.presence.status === value) settings.presence.status = PRESETS[1];
      render();
      break;
    case "reset-timer":
      STATE.sessionSeconds = 0;
      STATE.activeSince = STATE.now;
      document.querySelector(".session__time").textContent = clock(0);
      toast(t("dash.timerReset"));
      break;
    case "token": {
      var field = document.activeElement && document.activeElement.matches("[data-bind]") ? document.activeElement : document.querySelector("[id^='tpl-']");
      if (!field) break;
      var start = field.selectionStart;
      field.value = field.value.slice(0, start) + value + field.value.slice(field.selectionEnd);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.focus();
      field.setSelectionRange(start + value.length, start + value.length);
      break;
    }
    case "window":
      toast(t("prototype.window", { action: value }));
      break;
    case "link":
      toast(t("prototype.link", { name: value }));
      break;
    case "export":
      toast(t("stats.exported", { format: value.toUpperCase() }));
      break;
    case "confirm":
      openConfirm(value);
      break;
    case "check-updates":
      STATE.update = { available: true, version: "2.0.1" };
      if (STATE.page === "about") render();
      toast(t("about.updateAvailable", { version: "2.0.1" }));
      break;
    case "changelog":
      openChangelog();
      break;
    case "copy-report": {
      var original = target.innerHTML;
      target.innerHTML = icon("check", "icon--button") + esc(t("about.reportCopied"));
      setTimeout(function () { if (target.isConnected) target.innerHTML = original; }, 1800);
      break;
    }
    case "folder":
      toast(t("prototype.folder"));
      break;
    case "refresh-log":
      STATE.log.push(new Date().toISOString().slice(0, 19) + "Z INFO log refreshed");
      render();
      break;
    case "hotkey":
      STATE.listeningHotkey = true;
      render();
      document.getElementById("hotkey").focus();
      break;
    case "reset-hotkey":
      settings.general.hotkey = "Ctrl+Shift+F";
      render();
      break;
    default:
      // Checkboxes and selects carrying a data-act are handled by their change event.
      if (target.tagName !== "INPUT" && target.tagName !== "SELECT") throw new Error("unknown action " + act);
  }
}

function onChange(event) {
  var input = event.target;
  var settings = STATE.settings;
  if (input.name === "status") {
    settings.presence.status = input.value;
    syncPadLamps();
    refreshChrome();
    refreshPreview(true);
  } else if (input.name === "transport") {
    settings.presence.transport = input.value;
    STATE.snap = buildSnapshot();
    var hint = document.getElementById("auto-help");
    if (hint) hint.textContent = STATE.snap.transport.autoAvailable ? t("transport.autoHint", { minutes: STATE.snap.transport.idleMinutes }) : t("transport.autoUnavailable");
    refreshChrome();
    refreshPreview(true);
  } else if (input.name === "mode") {
    settings.general.theme = input.value;
    applyTheme();
  } else if (input.name === "accent") {
    settings.general.accentMode = input.value === "auto" ? "follow" : "fixed";
    settings.general.fixedAccent = input.value === "auto" ? "" : input.value;
    applyTheme();
  } else if (input.name === "elapsed") {
    settings.presence.elapsed = input.value;
    refreshPreview(true);
  } else if (input.name === "range") {
    STATE.range = Number(input.value);
    render();
  } else if (input.name === "channel") {
    settings.updates.channel = input.value;
  } else if (input.dataset.act === "activity") {
    settings.presence.enabled = input.checked;
    refreshChrome();
    refreshPreview(true);
  } else if (input.dataset.act === "switch") {
    // A checkbox carries its own new state and changes nothing else on its page.
    var camel = function (id) { return id.split("-").map(function (word, index) { return index ? word[0].toUpperCase() + word.slice(1) : word; }).join(""); };
    if (input.id === "auto-check") settings.updates.autoCheck = input.checked;
    else settings.general[camel(input.id)] = input.checked;
  } else if (input.dataset.act === "daw") {
    var id = input.id.slice(4);
    settings.daws.disabled = input.checked ? settings.daws.disabled.filter(function (disabled) { return disabled !== id; }) : settings.daws.disabled.concat(id);
    refreshChrome();
    refreshPreview(true);
  } else if (input.dataset.act === "language") {
    STATE.lang = input.value;
    render();
  } else if (input.dataset.act === "log-level") {
    settings.general.logLevel = input.value;
  }
}

function onInput(event) {
  var input = event.target;
  if (input.id === "auto-idle") {
    STATE.settings.presence.autoIdleMinutes = Number(input.value);
    input.parentElement.style.setProperty("--value", ((input.value - 1) / 29).toFixed(3));
    var label = document.querySelector("[data-knob-value='auto-idle']");
    if (label) label.textContent = t("units.minutes", { m: input.value });
    return;
  }
  if (!input.dataset.bind) return;
  setPath(STATE.settings, input.dataset.bind, input.value);
  var counter = document.querySelector("[data-count-for='" + input.id + "']");
  if (counter) {
    var length = Array.from(input.value).length;
    counter.textContent = length + " / 128";
    var warning = document.querySelector("[data-warning-for='" + input.id + "']");
    if (warning) warning.hidden = length <= 128;
  }
  refreshPreview(false);
}

function onSubmit(event) {
  var form = event.target.closest("[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "add-status") addStatus(form.elements.status.value);
  if (form.dataset.form === "diagnose") {
    STATE.diagQuery = form.elements.query.value.trim();
    render();
  }
}

function onKeyDown(event) {
  if (!STATE.listeningHotkey) {
    if (event.key === "Escape" && STATE.addingStatus) {
      STATE.addingStatus = false;
      render();
    }
    return;
  }
  event.preventDefault();
  if (event.key === "Escape") {
    STATE.listeningHotkey = false;
    render();
    return;
  }
  var parts = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.shiftKey) parts.push("Shift");
  if (event.altKey) parts.push("Alt");
  var named = { Backspace: "Backspace", Space: "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
  var key = event.key.length === 1 ? event.key.toUpperCase() : named[event.key];
  if (key && parts.length) {
    STATE.settings.general.hotkey = parts.concat(key).join("+");
    STATE.listeningHotkey = false;
    render();
  }
}

function boot() {
  var page = location.hash.slice(1);
  if (PAGES[page]) STATE.page = page;
  STATE.snap = buildSnapshot();
  enablePrototypeFrame();
  document.body.innerHTML =
    '<div class="app"><div id="titlebar"></div><div class="shell"><div id="sidebar"></div><main class="main" id="main"></main></div></div>' +
    '<div class="toasts" id="toasts"></div><div class="scenarios" id="scenarios" role="group" aria-label="Prototype scenarios"></div>';
  render();
  setInterval(tick, 1000);
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  document.addEventListener("input", onInput);
  document.addEventListener("submit", onSubmit);
  document.addEventListener("keydown", onKeyDown);
  document.getElementById("scenarios").addEventListener("change", function (event) {
    var select = event.target.closest("[data-scenario]");
    if (!select) return;
    STATE.scenario[select.dataset.scenario] = select.value;
    if (select.dataset.scenario === "lang") STATE.lang = select.value;
    if (select.dataset.scenario === "theme") STATE.settings.general.theme = select.value;
    STATE.sessionSeconds = 4380;
    render();
  });
  window.addEventListener("hashchange", function () {
    var next = location.hash.slice(1);
    if (PAGES[next]) {
      STATE.page = next;
      render();
    }
  });
}
