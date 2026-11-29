// Dashboard, Presence and Stats. Each returns the inner HTML of <main class="main">.
// Single-quoted JavaScript strings carry double-quoted HTML attributes throughout.

function pageHead(eyebrow, title, lead, aside) {
  return (
    '<header class="page__head' + (aside ? " page__head--split" : "") + '"><div>' +
    '<p class="page__eyebrow">' + esc(t(eyebrow)) + '</p><h1 class="page__title">' + esc(t(title)) + '</h1>' +
    '<p class="page__lead">' + esc(t(lead)) + '</p></div>' + (aside || '') + '</header>'
  );
}

function bindInput(id, key, value, extra) {
  extra = extra || {};
  return (
    '<input class="input' + (extra.mono ? ' input--mono' : '') + '" id="' + id + '" data-bind="' + key + '" value="' + esc(value) + '"' +
    (extra.placeholder ? ' placeholder="' + esc(t(extra.placeholder)) + '"' : '') +
    (extra.maxlength ? ' maxlength="' + extra.maxlength + '"' : '') +
    (extra.describedBy ? ' aria-describedby="' + extra.describedBy + '"' : '') + '>'
  );
}

function previewRack(showLink) {
  var connected = STATE.snap.discord.state === 'connected';
  var tools = led(connected ? 'live' : 'idle', connected) + esc(connected ? t('preview.connected', { user: STATE.snap.discord.user }) : t('lights.discordOff'));
  return (
    '<section class="rack"><header class="rack__head"><h2 class="rack__title">' + esc(t('preview.title')) + '</h2>' +
    '<div class="rack__tools">' + tools + '</div></header>' +
    '<div class="rack__body"><div data-preview>' + discordCard() + '</div>' +
    (showLink ? '<div class="preview__foot"><a class="link" href="#presence" data-act="nav" data-value="presence">' + esc(t('preview.customize')) + '</a></div>' : '') +
    '</div></section>'
  );
}

// ---- Dashboard ---------------------------------------------------------------------------------

function pageDashboard() {
  return (
    '<div class="page">' + pageHead('dash.eyebrow', 'dash.title', 'dash.lead', sessionClock()) +
    '<div class="dash">' + rackNow() + rackStatus() + '<aside class="dash__side">' + previewRack(true) + '</aside></div></div>'
  );
}

// The live session clock, top right of the Dashboard.
function sessionClock() {
  var session = STATE.snap.session;
  return (
    '<div class="session" role="group" aria-label="' + esc(t('dash.sessionTitle')) + '">' +
    '<div class="session__row"><p class="session__time num">' + clock(session.seconds) + '</p>' +
    '<button type="button" class="btn btn--ghost btn--icon" data-act="reset-timer" aria-label="' + esc(t('dash.reset')) + '" title="' + esc(t('dash.reset')) + '">' + icon('reset', 'icon--button') + '</button></div>' +
    '<p class="session__meta"><span>' + esc(session.startedAt ? t('dash.since', { time: dateLabel(session.startedAt, true) }) : t('dash.noSession')) + '</span>' +
    '<span class="num">' + esc(t('stats.today')) + ' ' + duration(STATE.stats.today) + ' · ' + esc(t('stats.thisWeek')) + ' ' + duration(STATE.stats.week) + '</span>' +
    '<a class="link" href="#stats" data-act="nav" data-value="stats">' + esc(t('stats.open')) + icon('arrow-right', 'icon--button') + '</a></p></div>'
  );
}

function rackNow() {
  var snap = STATE.snap;
  var daw = snap.daw;
  var transport = snap.transport;
  var autoUsable = transport.autoAvailable || transport.mode === 'auto';
  var identity = daw
    ? '<div class="now"><img class="now__art" src="' + DAW_ART[daw.id] + '" alt=""><div><p class="now__name">' + esc(daw.fileName || daw.project) + '</p>' +
      '<p class="now__meta"><span>' + esc(daw.name) + '</span><span>' + esc(daw.vendor) + '</span></p></div></div>'
    : '<div class="now"><span class="now__placeholder">' + mark('now__mark') + '</span><div><p class="now__name">' + esc(t('dash.waiting')) + '</p>' +
      '<p class="now__meta">' + esc(t('dash.waitingHint')) + '</p></div></div>';
  var on = STATE.settings.presence.enabled;
  var hint = transport.autoAvailable ? t('transport.autoHint', { minutes: transport.idleMinutes }) : t('transport.autoUnavailable');
  var body =
    '<div class="rack__body"><div class="now-row">' + identity +
    '<div class="now__controls">' +
    '<div class="control control--transport">' + caps('transport-label', t('dash.transport')) +
    seg('transport', 'transport-label', [
      { value: 'playing', label: t('transport.playing'), icon: 'play', checked: transport.mode === 'playing' },
      { value: 'auto', label: t('transport.auto'), icon: 'sparkle', checked: transport.mode === 'auto', disabled: !autoUsable, describedBy: 'auto-help' },
      { value: 'idle', label: t('transport.idle'), icon: 'pause', checked: transport.mode === 'idle' },
    ]) + meter('meter') + '</div>' +
    '<div class="control">' + caps('activity-label', t('dash.activity')) +
    '<input type="checkbox" class="switch" id="activity" data-act="activity" aria-labelledby="activity-label"' + (on ? ' checked' : '') + '></div>' +
    '</div></div>' +
    '<p class="field__hint" id="auto-help">' + esc(hint) + '</p></div>';
  var tools = daw ? led('live', true) + '<span>' + esc(t('dash.detected')) + '</span>' : '';
  return rack(esc(t('dash.nowTitle')), body, tools);
}

function rackStatus() {
  return rack(esc(t('dash.statusTitle')), '<div class="rack__body"><div class="pads" role="group" aria-label="' + esc(t('dash.statusTitle')) + '">' + statusPads() + '</div></div>', '', 'rack--wide');
}

function statusPads() {
  var presence = STATE.settings.presence;
  var status = presence.status;
  var padFor = function (name, removable) {
    var selected = name === status;
    var label =
      '<label class="pad"><input type="radio" class="visually-hidden" name="status" value="' + esc(name) + '"' + (selected ? ' checked' : '') + '>' +
      '<span class="led"' + (selected ? ' data-on' : '') + '></span><span class="pad__label">' + esc(localizedStatus(name)) + '</span></label>';
    if (!removable) return label;
    return (
      '<div class="pad__item">' + label + '<button type="button" class="pad__remove" data-act="remove-status" data-value="' + esc(name) + '" aria-label="' + esc(t('presence.removeStatus', { name: name })) + '">' + icon('close', 'icon--button') + '</button></div>'
    );
  };
  var pads =
    PRESETS.map(function (name) { return padFor(name, false); }).join('') +
    presence.customStatuses.map(function (name) { return padFor(name, true); }).join('');
  if (STATE.addingStatus) {
    pads +=
      '<form class="pad pad--form" data-form="add-status"><input class="input" id="new-status" name="status" aria-label="' + esc(t('presence.newStatus')) + '" placeholder="' + esc(t('presence.newStatus')) + '" maxlength="40" autocomplete="off">' +
      '<button type="submit" class="btn btn--primary">' + esc(t('common.add')) + '</button>' +
      '<button type="button" class="btn btn--ghost" data-act="cancel-status">' + esc(t('common.cancel')) + '</button></form>';
  } else if (presence.customStatuses.length < 3) {
    pads += '<button type="button" class="pad pad--add" data-act="add-status">' + icon('plus', 'icon--button') + esc(t('presence.addStatus')) + '</button>';
  }
  return pads;
}

// ---- Presence ----------------------------------------------------------------------------------

function templateField(id, key, label, hint) {
  var value = STATE.settings.presence[key];
  var length = Array.from(value).length;
  return (
    '<div class="field"><label class="field__label" for="' + id + '"><span class="field__name">' + esc(t(label)) + '</span><span class="field__hint">' + esc(t(hint)) + '</span></label>' +
    '<div class="field__control"><div class="input-row">' + bindInput(id, 'presence.' + key, value, { mono: true, maxlength: 160, describedBy: id + '-count' }) +
    '<span class="input-suffix num" id="' + id + '-count" data-count-for="' + id + '">' + length + ' / 128</span></div>' +
    '<span class="field__hint text-warn" data-warning-for="' + id + '"' + (length > 128 ? '' : ' hidden') + '>' + esc(t('presence.tooLong')) + '</span></div></div>'
  );
}

function pagePresence() {
  var presence = STATE.settings.presence;
  var tokens = ['{project}', '{file}', '{status}', '{daw}', '{time}']
    .map(function (token) { return '<button type="button" class="chip" data-act="token" data-value="' + token + '">' + token + '</button>'; })
    .join('');

  var message = rack(
    esc(t('presence.messageTitle')),
    '<div class="rack__body" style="display:grid;gap:8px"><span class="field__hint">' + esc(t('presence.tokensHint')) + '</span><div class="chips">' + tokens + '</div></div>' +
      '<div class="fields fields--stacked">' + templateField('tpl-details', 'detailsTemplate', 'presence.details', 'presence.detailsHint') +
      templateField('tpl-state', 'stateTemplate', 'presence.state', 'presence.stateHint') +
      templateField('tpl-idle', 'idleTemplate', 'presence.idle', 'presence.idleHint') + '</div>'
  );

  var name = rack(
    esc(t('presence.nameTitle')),
    '<div class="fields fields--stacked">' +
      field('custom-enabled', t('presence.customName'), t('presence.customNameHint'), switchInput('custom-enabled', presence.customProjectEnabled, 'switch'), true) +
      field('custom-name', t('presence.customNameValue'), t('presence.customNameValueHint'), bindInput('custom-name', 'presence.customProjectName', presence.customProjectName, { placeholder: 'presence.customNamePlaceholder', maxlength: 80 })) +
      field('show-extension', t('presence.extension'), t('presence.extensionHint'), switchInput('show-extension', presence.showExtension, 'switch'), true) +
    '</div>'
  );

  var rows = presence.customStatuses
    .map(function (name) {
      return (
        '<li><span class="rows__main"><span class="rows__title">' + esc(name) + '</span></span>' +
        '<button type="button" class="btn btn--icon btn--ghost" data-act="remove-status" data-value="' + esc(name) + '" aria-label="' + esc(t('presence.removeStatus', { name: name })) + '">' + icon('trash', 'icon--button') + '</button></li>'
      );
    })
    .join('');
  var full = presence.customStatuses.length >= 3;
  var custom = rack(
    esc(t('presence.customTitle')),
    '<div class="rack__body"><div class="field__control">' +
      (rows ? '<ul class="rows">' + rows + '</ul>' : '<p class="text-muted">' + esc(t('presence.noCustom')) + '</p>') +
      (full
        ? '<p class="text-muted">' + esc(t('presence.customFull')) + '</p>'
        : '<form class="input-row" data-form="add-status"><input class="input" id="new-status" name="status" aria-label="' + esc(t('presence.newStatus')) + '" placeholder="' + esc(t('presence.newStatus')) + '" maxlength="40" autocomplete="off">' +
          '<button type="submit" class="btn">' + icon('plus', 'icon--button') + esc(t('common.add')) + '</button></form>') +
    '</div></div>',
    presence.customStatuses.length + ' / 3'
  );

  var buttons = rack(
    esc(t('presence.buttonsTitle')),
    '<div class="fields fields--stacked">' +
      [0, 1]
        .map(function (index) {
          var button = presence.buttons[index] || { label: '', url: '' };
          return (
            field('btn-label-' + index, t('presence.buttonLabel', { number: index + 1 }), t('presence.buttonLabelHint'), bindInput('btn-label-' + index, 'buttons.' + index + '.label', button.label, { maxlength: 31, placeholder: 'presence.buttonLabelPlaceholder' })) +
            field('btn-url-' + index, t('presence.buttonUrl', { number: index + 1 }), t('presence.buttonUrlHint'), bindInput('btn-url-' + index, 'buttons.' + index + '.url', button.url, { mono: true, maxlength: 512, placeholder: 'https://' }))
          );
        })
        .join('') +
    '</div>'
  );

  var art = rack(
    esc(t('presence.artTitle')),
    '<div class="fields fields--stacked">' +
      field('large-image', t('presence.largeImage'), t('presence.largeImageHint'), bindInput('large-image', 'presence.largeImage', presence.largeImage, { mono: true, maxlength: 512, placeholder: 'fl_logo' })) +
      field('small-playing', t('presence.smallPlaying'), t('presence.smallImageHint'), bindInput('small-playing', 'presence.smallImagePlaying', presence.smallImagePlaying, { mono: true, maxlength: 64 })) +
      field('small-idle', t('presence.smallIdle'), t('presence.smallImageHint'), bindInput('small-idle', 'presence.smallImageIdle', presence.smallImageIdle, { mono: true, maxlength: 64 })) +
      fieldGroup('elapsed-label', t('presence.elapsed'), t('presence.elapsedHint'), seg('elapsed', 'elapsed-label', [
        { value: 'session', label: t('elapsed.session'), checked: presence.elapsed === 'session' },
        { value: 'playing', label: t('elapsed.playing'), checked: presence.elapsed === 'playing' },
        { value: 'off', label: t('elapsed.off'), checked: presence.elapsed === 'off' },
      ])) +
      '<div class="field"><div class="field__label"><label class="field__name" for="auto-idle">' + esc(t('presence.autoIdle')) + '</label><span class="field__hint">' + esc(t('presence.autoIdleHint')) + '</span></div>' +
      '<div class="field__control"><div class="input-row">' + knob('auto-idle', presence.autoIdleMinutes, 1, 30, t('presence.autoIdle')) +
      '<span class="input-suffix num" data-knob-value="auto-idle">' + esc(t('units.minutes', { m: presence.autoIdleMinutes })) + '</span></div></div></div>' +
    '</div>'
  );

  return (
    '<div class="page">' + pageHead('presence.eyebrow', 'presence.title', 'presence.lead') +
    '<div class="with-preview"><div class="stack">' + message + name + custom + buttons + art + '</div>' +
    '<aside class="sticky">' + previewRack(false) + '</aside></div></div>'
  );
}

// ---- Stats -------------------------------------------------------------------------------------

// Demo data for the prototype. The app shows real sessions.
function statsData(range) {
  var days = [];
  var seed = 7;
  var random = function () {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  for (var back = 364; back >= 0; back--) {
    var date = new Date(today);
    date.setDate(date.getDate() - back);
    var weekend = date.getDay() === 0 || date.getDay() === 6;
    days.push({ ts: date.getTime() / 1000, seconds: back === 0 ? STATE.stats.today : Math.round((weekend ? 2.4 : 1.4) * 3600 * (0.15 + random() * 1.2)) });
  }
  return days.slice(-range);
}

// Steps by calendar days: a fixed 86 400 s step drifts by an hour across a DST change.
function addDays(date, count) {
  var result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
}

function pageStats() {
  var range = STATE.range;
  var days = statsData(range);
  var total = days.reduce(function (sum, day) { return sum + day.seconds; }, 0);

  // Daily bars for the short ranges, weekly bars for the long ones.
  var perBar = range <= 30 ? 1 : 7;
  var barsData = [];
  for (var index = 0; index < days.length; index += perBar) {
    var bucket = days.slice(index, index + perBar);
    barsData.push({ ts: bucket[0].ts, seconds: bucket.reduce(function (sum, day) { return sum + day.seconds; }, 0) });
  }
  var max = Math.max.apply(null, barsData.map(function (bar) { return bar.seconds; }));
  var bars = barsData
    .map(function (bar, position) {
      var today = position === barsData.length - 1;
      return '<i' + (today ? ' data-today' : '') + ' style="height:' + Math.max(2, Math.round((bar.seconds / max) * 118)) + 'px" title="' + esc(dateLabel(bar.ts) + ' · ' + duration(bar.seconds)) + '"></i>';
    })
    .join('');

  // Twelve Monday-based columns, oldest first, for the heatmap.
  var now = new Date();
  now.setHours(0, 0, 0, 0);
  var firstMonday = addDays(now, -77 - ((now.getDay() + 6) % 7));
  var cellDays = [];
  for (var cell = 0; cell < 84; cell++) cellDays.push(addDays(firstMonday, cell).getTime() / 1000);
  var cellSeconds = cellDays.map(function (ts) {
    var entry = days.find(function (day) { return day.ts === ts; });
    return entry ? entry.seconds : 0;
  });
  var busy = Math.max.apply(null, cellSeconds);
  var heat = cellSeconds
    .map(function (seconds, cell) {
      var level = seconds === 0 ? 0 : seconds > busy * 0.66 ? 4 : seconds > busy * 0.33 ? 3 : seconds > busy * 0.12 ? 2 : 1;
      return '<i' + (level ? ' data-level="' + level + '"' : '') + ' title="' + esc(dateLabel(cellDays[cell]) + ' · ' + (seconds ? duration(seconds) : t('stats.none'))) + '"></i>';
    })
    .join('');

  var projects = [
    { name: 'mezzanote.flp', seconds: Math.round(total * 0.46) },
    { name: 'geradaso.flp', seconds: Math.round(total * 0.27) },
    { name: 'Sketches.als', seconds: Math.round(total * 0.17) },
    { name: 'Podcast edit.ptx', seconds: Math.round(total * 0.1) },
  ];
  var projectRows = projects
    .map(function (project) {
      return (
        '<div class="bar-row"><span class="bar-row__name">' + esc(project.name) + '</span><span class="bar-row__track" aria-hidden="true"><i style="width:' + Math.round((project.seconds / projects[0].seconds) * 100) + '%"></i></span>' +
        '<span class="num text-muted">' + duration(project.seconds) + '</span></div>'
      );
    })
    .join('');

  var sessionRows = STATE.demoSessions
    .map(function (session) {
      return (
        '<tr><td>' + esc(session.project) + '</td><td class="text-muted">' + esc(session.daw) + '</td><td class="num">' + esc(dateLabel(session.start, true)) + '</td>' +
        '<td class="num">' + duration(session.end - session.start) + '</td></tr>'
      );
    })
    .join('');
  var sessionCount = days.reduce(function (sum, day) { return sum + (day.seconds ? 1 + Math.floor(day.seconds / 5400) : 0); }, 0);

  var ranges = [
    { value: '7', label: t('stats.days', { n: 7 }) },
    { value: '30', label: t('stats.days', { n: 30 }) },
    { value: '84', label: t('stats.weeks', { n: 12 }) },
    { value: '365', label: t('stats.year') },
  ].map(function (option) {
    option.checked = String(range) === option.value;
    return option;
  });

  return (
    '<div class="page">' + pageHead('stats.eyebrow', 'stats.title', 'stats.lead') +
    '<div class="page__actions"><span class="visually-hidden" id="range-label">' + esc(t('stats.range')) + '</span>' + seg('range', 'range-label', ranges) +
    '<button type="button" class="btn" data-act="export" data-value="csv">' + icon('download', 'icon--button') + esc(t('stats.exportCsv')) + '</button>' +
    '<button type="button" class="btn" data-act="export" data-value="json">' + icon('download', 'icon--button') + esc(t('stats.exportJson')) + '</button>' +
    '<button type="button" class="btn btn--ghost btn--danger" data-act="confirm" data-value="clear-stats">' + esc(t('stats.clear')) + '</button></div>' +
    '<div class="kpis">' +
    kpi('stats.total', duration(total)) + kpi('stats.activeTime', duration(Math.round(total * 0.72))) + kpi('stats.sessions', String(sessionCount)) + kpi('stats.projects', String(projects.length)) +
    '</div>' +
    '<div class="stats-grid">' +
    rack(esc(t('stats.barsTitle')), '<div class="rack__body"><div class="bars" role="img" aria-label="' + esc(t('stats.barsLabel', { n: barsData.length, best: duration(max) })) + '">' + bars + '</div><div class="axis"><span>' + esc(dateLabel(barsData[0].ts)) + '</span><span>' + esc(t('stats.today')) + '</span></div></div>') +
    rack(esc(t('stats.weeksTitle')), '<div class="rack__body"><div class="heat" role="img" aria-label="' + esc(t('stats.heatLabel')) + '">' + heat + '</div><div class="axis" style="max-width:201px"><span>' + esc(t('stats.weeksAgo', { n: 11 })) + '</span><span>' + esc(t('stats.thisWeek')) + '</span></div></div>') +
    '</div>' +
    rack(esc(t('stats.projectsTitle')), '<div class="rack__body">' + projectRows + '</div>') +
    rack(esc(t('stats.recentTitle')), '<div class="rack__body table-wrap"><table class="table"><caption class="visually-hidden">' + esc(t('stats.recentTitle')) + '</caption><thead><tr><th>' + esc(t('stats.project')) + '</th><th>' + esc(t('stats.daw')) + '</th><th class="num">' + esc(t('stats.started')) + '</th><th class="num">' + esc(t('stats.duration')) + '</th></tr></thead><tbody>' + sessionRows + '</tbody></table></div>') +
    '<p class="field__hint">' + esc(t('stats.demo')) + '</p>' +
    '</div>'
  );
}

function kpi(label, value) {
  return '<div class="kpi"><span class="kpi__label">' + esc(t(label)) + '</span><span class="kpi__value">' + esc(value) + '</span></div>';
}
