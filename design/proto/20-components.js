// Components shared by the pages. Markup and class names carry over to React one to one.

function rack(title, body, tools, extraClass) {
  return (
    '<section class="rack' + (extraClass ? " " + extraClass : "") + '"><header class="rack__head"><h2 class="rack__title">' +
    title +
    "</h2>" +
    (tools ? '<div class="rack__tools">' + tools + "</div>" : "") +
    "</header>" +
    body +
    "</section>"
  );
}

// A segmented control: native radios under styled labels.
function seg(name, labelId, options) {
  return (
    '<div class="seg" role="group" aria-labelledby="' + labelId + '">' +
    options
      .map(function (option) {
        var id = name + "-" + option.value;
        return (
          '<label class="seg__option" for="' + id + '"' + (option.title ? ' title="' + esc(option.title) + '"' : "") + ">" +
          '<input type="radio" class="visually-hidden" id="' + id + '" name="' + name + '" value="' + esc(option.value) + '"' +
          (option.checked ? " checked" : "") + (option.disabled ? " disabled" : "") +
          (option.describedBy ? ' aria-describedby="' + option.describedBy + '"' : "") + ">" +
          (option.icon ? icon(option.icon, "icon--button") : "") + esc(option.label) +
          "</label>"
        );
      })
      .join("") +
    "</div>"
  );
}

function caps(id, text) {
  return '<span class="caps" id="' + id + '">' + esc(text) + "</span>";
}

// A settings row: name and hint on the left, the control on the right.
function field(id, name, hint, control, center) {
  return (
    '<div class="field' + (center ? " field--center" : "") + '">' +
    '<label class="field__label" for="' + id + '"><span class="field__name">' + name + "</span>" +
    (hint ? '<span class="field__hint">' + hint + "</span>" : "") +
    "</label>" +
    '<div class="field__control">' + control + "</div></div>"
  );
}

// For groups of controls the label points at the group's caption instead of one input.
function fieldGroup(labelId, name, hint, control) {
  return (
    '<div class="field"><div class="field__label"><span class="field__name" id="' + labelId + '">' + name + "</span>" +
    (hint ? '<span class="field__hint">' + hint + "</span>" : "") +
    '</div><div class="field__control">' + control + "</div></div>"
  );
}

function switchInput(id, checked, act) {
  return '<input type="checkbox" class="switch" id="' + id + '" data-act="' + act + '"' + (checked ? " checked" : "") + ">";
}

// A knob drawn in SVG over a native range input, which keeps keyboard and screen-reader access.
function knob(id, value, min, max, label, describedBy) {
  var unit = (value - min) / (max - min);
  return (
    '<div class="knob" style="--value:' + unit.toFixed(3) + '">' +
    '<input type="range" class="knob__input" id="' + id + '" min="' + min + '" max="' + max + '" step="1" value="' + value + '" aria-label="' + esc(label) + '"' +
    (describedBy ? ' aria-describedby="' + describedBy + '"' : "") + ">" +
    '<svg class="knob__dial" viewBox="0 0 64 64" aria-hidden="true">' +
    '<circle class="knob__track" cx="32" cy="32" r="24" pathLength="100" stroke-dasharray="75 100" transform="rotate(135 32 32)"/>' +
    '<circle class="knob__fill" cx="32" cy="32" r="24" pathLength="100" transform="rotate(135 32 32)"/>' +
    '<circle class="knob__cap" cx="32" cy="32" r="17"/>' +
    '<ellipse class="knob__sheen" cx="27" cy="26" rx="9" ry="6"/>' +
    '<line class="knob__tick" x1="32" y1="32" x2="32" y2="18" style="transform-origin: 32px 32px; transform: rotate(calc(-135deg + var(--value, 0) * 270deg));"/>' +
    "</svg></div>"
  );
}

// The DAW's output level as a row of segments.
function meter(id) {
  var cells = "";
  var lit = Math.round(STATE.level * 24);
  for (var index = 0; index < 24; index++) cells += "<i" + (index < lit ? " data-lit" : "") + "></i>";
  return '<div class="meter" id="' + id + '" role="img" aria-label="' + esc(t("dash.meterLabel", { level: Math.round(STATE.level * 100) })) + '">' + cells + "</div>";
}

function cut(text, max) {
  return Array.from(text).length > max ? Array.from(text).slice(0, max - 1).join("") + "…" : text;
}

function fill(template, context) {
  return template.replace(/\{(project|file|status|daw|time)\}/g, function (_, key) {
    return context[key];
  });
}

function localizedStatus(status) {
  var key = "status." + status.toLowerCase().replace(/\s+/g, "-");
  var text = t(key);
  return text === key ? status : text;
}

// Mirrors the Rust presence builder so the preview shows what Discord will receive.
function computeActivity() {
  var presence = STATE.settings.presence;
  var daw = STATE.snap.daw;
  if (!daw) return null;
  var active = STATE.snap.transport.active;
  var start = !active ? 0 : presence.elapsed === "off" ? 0 : presence.elapsed === "playing" ? STATE.activeSince : STATE.snap.session.startedAt;
  var custom = presence.customProjectEnabled && presence.customProjectName.trim();
  var context = {
    project: custom ? presence.customProjectName.trim() : presence.showExtension ? daw.fileName || daw.project : daw.project,
    file: daw.fileName || daw.project,
    status: localizedStatus(presence.status),
    daw: daw.name,
    time: clock(STATE.now - start),
  };
  return {
    details: cut(fill(presence.detailsTemplate, context), 128),
    state: cut(fill(active ? presence.stateTemplate : presence.idleTemplate, context), 128),
    start: start,
    active: active,
    largeText: daw.name,
    buttons: presence.buttons.filter(function (button) {
      return button.label.trim() && /^https?:\/\//.test(button.url);
    }),
  };
}

// A replica of the Discord Rich Presence block, in Discord's own palette.
function discordCard() {
  var daw = STATE.snap.daw;
  var head = STATE.discordAppName
    ? '<div class="dc__game"><span class="dc__appicon" aria-hidden="true"></span><span>' + esc(STATE.discordAppName) + "</span>" + icon("more") + "</div>"
    : "";
  var empty = function (text) {
    return '<div class="dc"><div class="dc__section">' + esc(t("preview.section")) + "</div>" + head + '<div class="dc__empty">' + esc(text) + "</div></div>";
  };
  if (!daw) return empty(t("preview.noDaw"));
  if (!STATE.settings.presence.enabled) return empty(t("preview.off"));

  var activity = STATE.activity;
  var art = DAW_ART[daw.id];
  var buttons = activity.buttons
    .map(function (button) {
      return '<span class="dc__button">' + esc(cut(button.label, 31)) + "</span>";
    })
    .join("");
  var time = activity.start
    ? '<div class="dc__time"><span class="dc__small">' + icon(activity.active ? "play" : "pause") + "</span><span>" + clock(STATE.now - activity.start) + " " + esc(t("preview.elapsed")) + "</span></div>"
    : "";
  return (
    '<div class="dc"><div class="dc__section">' + esc(t("preview.section")) + "</div>" + head +
    '<div class="dc__card"><img class="dc__art" src="' + art + '" alt=""><div>' +
    '<div class="dc__details">' + esc(activity.details) + '</div><div class="dc__state">' + esc(activity.state) + "</div>" + time +
    "</div></div>" + (buttons ? '<div class="dc__buttons">' + buttons + "</div>" : "") +
    "</div>"
  );
}

// ---- Chrome: title bar and sidebar -------------------------------------------------------------

function titlebar() {
  var windowButton = function (act, glyph, label) {
    return '<button type="button" class="window-button' + (act === "close" ? " window-button--close" : "") + '" data-act="window" data-value="' + act + '" aria-label="' + esc(label) + '">' + icon(glyph) + "</button>";
  };
  var key = STATE.settings.general.hotkey.split("+");
  return (
    '<header class="titlebar"><div class="brand">' + mark("brand__mark") + '<span class="brand__word"><b>DAW</b><span>cord</span></span></div>' +
    '<div class="titlebar__drag"></div>' +
    '<span class="hotkey-chip">' + icon("keyboard") + key.map(function (part) { return "<kbd>" + esc(part) + "</kbd>"; }).join("") + "</span>" +
    '<div class="window-buttons">' + windowButton("minimize", "minimize", t("window.minimize")) + windowButton("maximize", "maximize", t("window.maximize")) + windowButton("close", "close", t("window.close")) + '</div><div class="titlebar__edge" aria-hidden="true"></div></header>'
  );
}

function sidebar() {
  var items = [
    ["dashboard", "home", "nav.dashboard"],
    ["presence", "waveform", "nav.presence"],
    ["stats", "chart", "nav.stats"],
    ["settings", "gear", "nav.settings"],
    ["about", "info", "nav.about"],
  ];
  var snap = STATE.snap;
  var connected = snap.discord.state === "connected";
  var active = STATE.settings.presence.enabled && !!snap.daw;
  return (
    '<nav class="sidebar" aria-label="' + esc(t("nav.label")) + '"><ul class="nav">' +
    items
      .map(function (item) {
        var current = STATE.page === item[0];
        return (
          '<li><a href="#' + item[0] + '" class="nav__link" data-act="nav" data-value="' + item[0] + '"' + (current ? ' aria-current="page"' : "") + ">" +
          icon(item[1]) + "<span>" + esc(t(item[2])) + "</span>" + led("accent", current) + "</a></li>"
        );
      })
      .join("") +
    "</ul>" +
    '<div class="sidebar__foot"><ul class="lights" aria-label="' + esc(t("lights.label")) + '">' +
    "<li>" + led(connected ? "live" : "idle", connected) + "<span>" + esc(connected ? t("lights.discordOn", { user: snap.discord.user }) : t("lights.discordOff")) + "</span></li>" +
    "<li>" + led("live", !!snap.daw) + "<span" + (snap.daw ? ' title="' + esc(snap.daw.name + " · " + (snap.daw.fileName || snap.daw.project)) + '"' : "") + ">" + esc(snap.daw ? snap.daw.name + " · " + (snap.daw.fileName || snap.daw.project) : t("lights.noDaw")) + "</span></li>" +
    "<li>" + led("live", active) + "<span>" + esc(active ? t("lights.on", { status: localizedStatus(STATE.settings.presence.status) }) : t("lights.off")) + "</span></li>" +
    "</ul>" + sidebarLinks() + "</nav>"
  );
}

// The three outgoing links, reachable from every screen.
function sidebarLinks() {
  var links = [
    ["discord", "chat", "links.discord"],
    ["donate", "heart", "links.donate"],
    ["updates", "refresh", "links.updates"],
  ];
  return (
    '<div class="sidebar__links">' +
    links
      .map(function (link) {
        return '<button type="button" class="btn btn--ghost btn--icon" data-act="link" data-value="' + link[0] + '" aria-label="' + esc(t(link[2])) + '" title="' + esc(t(link[2])) + '">' + icon(link[1]) + "</button>";
      })
      .join("") +
    "</div>"
  );
}
