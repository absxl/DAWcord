// Settings and About.

function themeChoices() {
  var fixed = STATE.settings.general.accentMode === "fixed";
  var choices = [{ id: "", label: t("settings.followDaw"), accent: null }].concat(THEMES);
  return choices
    .map(function (choice) {
      var id = choice.id || "auto";
      var checked = choice.id ? fixed && STATE.settings.general.fixedAccent === choice.id : !fixed;
      return (
        '<label class="theme-choice" for="accent-' + id + '"><input type="radio" class="visually-hidden" id="accent-' + id + '" name="accent" value="' + id + '"' + (checked ? " checked" : "") + ">" +
        (choice.accent ? '<span class="swatch" style="background:' + choice.accent + '" aria-hidden="true"></span>' : "") + esc(choice.label) + "</label>"
      );
    })
    .join("");
}

function pageSettings() {
  var general = STATE.settings.general;
  var appearance = rack(
    esc(t("settings.appearance")),
    '<div class="fields">' +
      fieldGroup("mode-label", t("settings.mode"), t("settings.modeHint"), seg("mode", "mode-label", [
        { value: "dark", label: t("settings.dark"), icon: "moon", checked: general.theme === "dark" },
        { value: "light", label: t("settings.light"), icon: "sun", checked: general.theme === "light" },
        { value: "system", label: t("settings.system"), icon: "monitor", checked: general.theme === "system" },
      ])) +
      fieldGroup("accent-label", t("settings.accent"), t("settings.accentHint"), '<div class="theme-choices" role="group" aria-labelledby="accent-label">' + themeChoices() + "</div>") +
      field("language", t("settings.language"), t("settings.languageHint"), '<select class="input" id="language" data-act="language"><option value="en"' + (STATE.lang === "en" ? " selected" : "") + '>English</option><option value="it"' + (STATE.lang === "it" ? " selected" : "") + ">Italiano</option></select>") +
      "</div>"
  );

  var windowRack = rack(
    esc(t("settings.windowTitle")),
    '<div class="fields">' +
      field("start-minimized", t("settings.startMinimized"), t("settings.startMinimizedHint"), switchInput("start-minimized", general.startMinimized, "switch"), true) +
      field("close-to-tray", t("settings.closeToTray"), t("settings.closeToTrayHint"), switchInput("close-to-tray", general.closeToTray, "switch"), true) +
      field("suspend-ui", t("settings.suspendUi"), t("settings.suspendUiHint"), switchInput("suspend-ui", general.suspendUi, "switch"), true) +
      field("run-at-startup", t("settings.runAtStartup"), t("settings.runAtStartupHint"), switchInput("run-at-startup", general.runAtStartup, "switch"), true) +
    "</div>"
  );

  var listening = STATE.listeningHotkey;
  var shortcut = rack(
    esc(t("settings.shortcutTitle")),
    '<div class="fields">' +
      fieldGroup("hotkey-label", t("settings.hotkey"), t("settings.hotkeyHint"), '<div class="input-row">' +
        '<button type="button" class="hotkey-field" id="hotkey" data-act="hotkey" aria-describedby="hotkey-hint"' + (listening ? ' aria-pressed="true"' : "") + ">" +
        (listening ? "<span>" + esc(t("settings.listening")) + "</span>" : general.hotkey.split("+").map(function (part) { return "<kbd>" + esc(part) + "</kbd>"; }).join("")) +
        "</button>" +
        '<button type="button" class="btn btn--ghost" data-act="reset-hotkey">' + esc(t("settings.resetHotkey")) + "</button>" +
        '<span class="field__hint" id="hotkey-hint">' + esc(t("settings.hotkeyNote")) + "</span></div>") +
    "</div>"
  );

  var daws = rack(
    esc(t("settings.dawsTitle")),
    '<div class="rack__body"><ul class="daw-list">' +
      THEMES.slice(1)
        .map(function (theme) {
          var id = theme.id;
          var on = !STATE.settings.daws.disabled.includes(id);
          return (
            "<li>" + '<img src="' + DAW_ART[id] + '" alt="">' +
            '<span class="rows__main"><span class="rows__title">' + esc(theme.label) + '</span><span class="rows__meta">' + esc(t("settings.dawMeta", { vendor: VENDORS[id], key: ASSETS[id] })) + "</span></span>" +
            switchInput("daw-" + id, on, "daw") +
            "</li>"
          );
        })
        .join("") +
      "</ul>" +
      '<div class="field__hint">' + esc(t("settings.dawsHint")) + "</div></div>"
  );

  var updates = STATE.settings.updates;
  var updateRack = rack(
    esc(t("settings.updatesTitle")),
    '<div class="fields">' +
      fieldGroup("channel-label", t("settings.channel"), t("settings.channelHint"), seg("channel", "channel-label", [
        { value: "stable", label: t("settings.stable"), checked: updates.channel === "stable" },
        { value: "beta", label: t("settings.beta"), checked: updates.channel === "beta" },
      ])) +
      field("auto-check", t("settings.autoCheck"), t("settings.autoCheckHint"), switchInput("auto-check", updates.autoCheck, "switch"), true) +
      field("check-now", t("settings.checkNow"), t("settings.checkNowHint"), '<button type="button" class="btn" data-act="check-updates">' + icon("refresh", "icon--button") + esc(t("settings.checkNowButton")) + "</button>") +
    "</div>"
  );

  var data = rack(
    esc(t("settings.dataTitle")),
    '<div class="fields">' +
      field("open-data", t("settings.dataFolder"), t("settings.dataFolderHint"), '<button type="button" class="btn" data-act="folder" data-value="data">' + icon("folder", "icon--button") + esc(t("settings.openFolder")) + "</button>") +
      field("open-logs", t("settings.logFolder"), t("settings.logFolderHint"), '<button type="button" class="btn" data-act="folder" data-value="logs">' + icon("folder", "icon--button") + esc(t("settings.openFolder")) + "</button>") +
      field("log-level", t("settings.logLevel"), t("settings.logLevelHint"), '<select class="input" id="log-level" data-act="log-level">' +
        ["error", "warn", "info", "debug"].map(function (level) { return '<option value="' + level + '"' + (general.logLevel === level ? " selected" : "") + ">" + esc(t("settings.level." + level)) + "</option>"; }).join("") +
      "</select>") +
      '<div class="field"><div class="field__label"><label class="field__name" for="log">' + esc(t("settings.logViewer")) + '</label><span class="field__hint">' + esc(t("settings.logViewerHint")) + "</span></div>" +
      '<div class="field__control"><div class="input-row"><button type="button" class="btn" data-act="refresh-log">' + icon("refresh", "icon--button") + esc(t("settings.refreshLog")) + "</button>" +
      '<button type="button" class="btn btn--ghost btn--danger" data-act="confirm" data-value="clear-log">' + esc(t("settings.clearLog")) + "</button></div>" +
      '<pre class="log" id="log">' + esc(STATE.log.join("\n")) + "</pre></div></div>" +
    "</div>",
    '<code class="num">' + esc(STATE.log.length) + " " + esc(t("settings.lines")) + "</code>"
  );

  var reset = '<div class="page__actions" style="justify-content:space-between"><span class="text-muted">' + esc(t("settings.resetHint")) + "</span>" + '<button type="button" class="btn btn--ghost btn--danger" data-act="confirm" data-value="reset">' + icon("reset", "icon--button") + esc(t("settings.reset")) + "</button></div>";

  return (
    '<div class="page narrow">' + pageHead("settings.eyebrow", "settings.title", "settings.lead") + appearance + windowRack + shortcut + daws + updateRack + data + reset + "</div>"
  );
}

// ---- About -------------------------------------------------------------------------------------

var VENDORS = { fl_studio: "Image-Line", ableton: "Ableton", pro_tools: "Avid" };
var ASSETS = { fl_studio: "fl_logo", ableton: "ableton_live", pro_tools: "pro_tools" };

function diagnostics() {
  var query = STATE.diagQuery;
  var rows = query
    ? WINDOWS.filter(function (window) { return (window.exe + " " + window.class + " " + window.title).toLowerCase().includes(query.toLowerCase()); })
        .map(function (window) {
          return "<tr><td>" + esc(window.exe) + '</td><td class="text-muted">' + esc(window.class) + "</td><td>" + esc(window.title) + "</td><td>" + esc(window.visible ? t("common.yes") : t("common.no")) + "</td></tr>";
        })
        .join("")
    : "";
  var meter = STATE.snap.daw
    ? t("about.diagMeter", { daw: STATE.snap.daw.name, result: STATE.snap.transport.autoAvailable ? t("about.diagMeterOk") : t("about.diagMeterMissing") })
    : t("lights.noDaw");
  return rack(
    esc(t("about.diagTitle")),
    '<div class="rack__body" style="display:grid;gap:12px">' +
      '<p class="text-muted">' + esc(t("about.diagLead")) + "</p>" +
      '<form class="input-row" data-form="diagnose"><input class="input" id="diag-query" name="query" aria-label="' + esc(t("about.diagSearch")) + '" placeholder="' + esc(t("about.diagPlaceholder")) + '" value="' + esc(query) + '">' +
      '<button type="submit" class="btn">' + icon("search", "icon--button") + esc(t("common.search")) + "</button></form>" +
      '<p class="field__hint">' + esc(meter) + "</p>" +
      (rows
        ? '<div class="table-wrap"><table class="table"><caption class="visually-hidden">' + esc(t("about.diagTitle")) + "</caption><thead><tr><th>" + esc(t("about.colExe")) + "</th><th>" + esc(t("about.colClass")) + "</th><th>" + esc(t("about.colTitle")) + "</th><th>" + esc(t("about.colVisible")) + "</th></tr></thead><tbody>" + rows + "</tbody></table></div>"
        : "") +
      '<div class="input-row"><button type="button" class="btn" data-act="copy-report">' + icon("copy", "icon--button") + esc(t("about.copyReport")) + "</button></div>" +
    "</div>",
    '<span class="num">' + esc(t("about.version", { version: STATE.version })) + "</span>"
  );
}

// Window titles seen on real systems, for the diagnostics demo.
var WINDOWS = [
  { exe: "FL64.exe", class: "TFruityLoopsMainForm", title: "mezzanote.flp - FL Studio 2024", visible: true },
  { exe: "FL64.exe", class: "TPluginForm", title: "Fruity Parametric EQ 2 - Master", visible: false },
  { exe: "Ableton Live 12 Suite.exe", class: "Ableton Live Window Class", title: "Sketches.als - Ableton Live 12 Suite", visible: true },
  { exe: "Pro Tools.exe", class: "MainEditor", title: "Podcast edit.ptx - Pro Tools 2024.10.0", visible: true },
  { exe: "chrome.exe", class: "Chrome_WidgetWin_1", title: "Tips - FL Studio 20 basics - YouTube", visible: true },
];

function pageAbout() {
  var links = [
    ["repo", "external", "about.github"],
    ["discord", "chat", "links.discord"],
    ["donate", "heart", "links.donate"],
    ["privacy", "shield", "about.privacy"],
    ["terms", "file-text", "about.terms"],
  ];
  var update = STATE.update;
  return (
    '<div class="page narrow">' + pageHead("about.eyebrow", "about.title", "about.lead") +
    '<section class="rack"><div class="rack__body hero">' + mark("hero__mark") + "<div>" +
    '<p class="hero__word"><b>DAW</b><span>cord</span></p><p class="hero__tagline">' + esc(t("about.tagline")) + "</p>" +
    '<p class="text-faint num">' + esc(t("about.version", { version: STATE.version })) + " · " + esc(t(STATE.settings.updates.channel === "beta" ? "settings.beta" : "settings.stable")) + "</p>" +
    "</div></div></section>" +
    rack(
      esc(t("about.updateTitle")),
      '<div class="rack__body" style="display:grid;gap:12px"><p class="input-row">' + led(update.available ? "warn" : "live", true) + "<span>" + esc(update.available ? t("about.updateAvailable", { version: update.version }) : t("about.upToDate")) + "</span></p>" +
      '<div class="links"><button type="button" class="btn btn--primary" data-act="check-updates">' + icon("refresh", "icon--button") + esc(t("settings.checkNowButton")) + "</button>" +
      '<button type="button" class="btn" data-act="changelog">' + esc(t("about.changelog")) + "</button></div></div>"
    ) +
    rack(esc(t("about.linksTitle")), '<div class="rack__body links">' + links.map(function (link) { return '<button type="button" class="btn" data-act="link" data-value="' + link[0] + '">' + icon(link[1], "icon--button") + esc(t(link[2])) + "</button>"; }).join("") + "</div>") +
    diagnostics() +
    rack(
      esc(t("about.licensesTitle")),
      '<div class="rack__body" style="display:grid;gap:8px"><p class="text-muted">' + esc(t("about.licenseText")) + "</p>" +
      '<p class="field__hint">' + esc(t("about.trademarks")) + "</p></div>"
    ) +
    "</div>"
  );
}
