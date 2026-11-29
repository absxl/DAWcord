// Static renders for the infinite canvas: one screen in a given state, and a sheet of components.

// Renders a screen frozen in a scenario, without disturbing the prototype's own state.
function screen(page, options) {
  var general = STATE.settings.general;
  var saved = { page: STATE.page, lang: STATE.lang, theme: general.theme, accentMode: general.accentMode, fixedAccent: general.fixedAccent, daw: STATE.scenario.daw, snap: STATE.snap, activity: STATE.activity };

  STATE.page = page;
  STATE.lang = options.lang || "en";
  general.theme = options.mode || "dark";
  if (options.daw !== undefined) STATE.scenario.daw = options.daw;
  if (options.accent) {
    general.accentMode = "fixed";
    general.fixedAccent = options.accent;
  }
  STATE.snap = buildSnapshot();
  STATE.activity = computeActivity();
  STATE.addingStatus = false;
  STATE.listeningHotkey = false;

  var html =
    '<div class="dawcord-page" data-mode="' + resolvedMode() + '" data-accent="' + resolvedAccent() + '" style="height:100%;display:grid">' +
    '<div class="app" style="height:760px">' + titlebar() + '<div class="shell">' + sidebar() + '<main class="main">' + PAGES[page]() + "</main></div></div></div>";

  STATE.page = saved.page;
  STATE.lang = saved.lang;
  general.theme = saved.theme;
  general.accentMode = saved.accentMode;
  general.fixedAccent = saved.fixedAccent;
  STATE.scenario.daw = saved.daw;
  STATE.snap = saved.snap;
  STATE.activity = saved.activity;
  return html;
}

// The building blocks side by side.
function componentsSheet() {
  var saved = STATE.snap;
  STATE.snap = buildSnapshot();
  var pad = function (label, selected) {
    return '<label class="pad"><input type="radio" class="visually-hidden" name="sheet-status"' + (selected ? " checked" : "") + ">" + '<span class="led"' + (selected ? " data-on" : "") + "></span>" + '<span class="pad__label">' + label + "</span></label>";
  };
  var html =
    '<div class="dawcord-page" data-mode="dark" data-accent="fl_studio" style="display:grid;gap:14px;padding:4px">' +
    '<div class="pads" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + pad("Mixing", true) + pad("Mastering", false) +
    '<button type="button" class="pad pad--add">' + icon("plus", "icon--button") + "Add status</button></div>" +
    '<div class="input-row"><span class="visually-hidden" id="sheet-transport">Transport</span>' +
    seg("sheet-transport", "sheet-transport", [
      { value: "playing", label: "Playing", icon: "play", checked: true },
      { value: "auto", label: "Auto", icon: "sparkle" },
      { value: "idle", label: "Idle", icon: "pause" },
    ]) +
    '<input type="checkbox" class="switch" checked aria-label="On"><input type="checkbox" class="switch" aria-label="Off"></div>' +
    '<div class="input-row"><button type="button" class="btn btn--primary">Check for updates</button><button type="button" class="btn">Export CSV</button><button type="button" class="btn btn--ghost btn--danger">Clear statistics</button></div>' +
    '<div class="input-row" aria-label="Lamps">' + led("accent", true) + led("live", true) + led("idle", true) + led("warn", true) + led("danger", true) + led(null, false) +
    '<button type="button" class="toggle-row" aria-pressed="true"><span class="led led--live" data-on></span>' + icon("power") + "Activity on Discord</button></div>" +
    '<div class="input-row">' + knob("sheet-knob", 3, 1, 30, "Auto idle") + meter("sheet-meter") + '<input class="input input--mono" value="{project} · {status}" aria-label="Template"></div>' +
    '<label class="field__label" for="sheet-select"><span class="field__name">Language</span><span class="field__hint">Interface and preset statuses.</span></label>' +
    '<select class="input" id="sheet-select" style="max-width:220px"><option>English</option><option>Italiano</option></select>' +
  "</div>";
  STATE.snap = saved;
  return html;
}
