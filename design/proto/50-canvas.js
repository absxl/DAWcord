// Lays out the infinite canvas: project context, design system, then every screen.
// Uses the canvas template's API (addSection, addTitle, addPage, below, rightOf, maxY).
function initDawcordCanvas(dc, api) {
  // The template's drawing API lives in its own closure and is handed in here.
  var addSection = api.addSection;
  var addTitle = api.addTitle;
  var addText = api.addText;
  var addTag = api.addTag;
  var addContextCard = api.addContextCard;
  var addDesignSystemCard = api.addDesignSystemCard;
  var addPage = api.addPage;
  var addNote = api.addNote;
  var addDiagram = api.addDiagram;
  var below = api.below;
  var rightOf = api.rightOf;
  var maxY = api.maxY;

  /* ── Row 1: PROJECT CONTEXT ── */
  addSection(40, "01 · PROJECT CONTEXT");

  const title = addTitle(100, 90, "DAWcord", { fontSize: 56, fontWeight: 700 });
  const tagline = addText(
    100,
    below(title, 12),
    "Show your DAW sessions on Discord. Rich Presence for FL Studio, Ableton Live and Pro Tools, with session statistics kept on the computer.",
    { fontSize: 15, maxWidth: 460 },
  );

  const tagsY = below(tagline, 16);
  let tag = addTag(100, tagsY, "Windows desktop");
  for (const label of ["Tauri + React", "5 screens", "4 DAW themes", "English + Italian"]) tag = addTag(rightOf(tag, 8), tagsY, label);

  const cardsY = below(tag, 24);
  const list = (items) => '<ul style="font-size:14px;line-height:1.5"><li>' + items.join("</li><li>") + "</li></ul>";
  const c1 = addContextCard(
    100,
    cardsY,
    300,
    null,
    "Who it is for",
    list([
      "Producers who want their Discord profile to show the project they are in.",
      "People who ran FL Discord RPC and want the same controls in a real window.",
      "Multi-DAW users: one app, a theme per DAW.",
    ]),
  );
  const c2 = addContextCard(
    420,
    cardsY,
    300,
    null,
    "What the old app got wrong",
    list(["A flat column of buttons: you never saw what Discord displayed.", "Session time reset at every launch.", "Custom statuses could not be added from a clean install.", "One DAW, one theme, a keyboard hook for a hotkey."]),
  );
  const c3 = addContextCard(
    740,
    cardsY,
    300,
    null,
    "Design direction",
    list(["From FL Studio: rack caption strips, step pads, channel toggles, lamps, an output meter.", "From Discord: the Rich Presence card, rebuilt 1:1 as a live preview.", "One accent at a time, taken from the DAW in use."]),
  );
  const flow = addDiagram(
    1060,
    cardsY,
    380,
    214,
    '<div style="display:grid;gap:10px;font-size:13px;color:#e8e6e3">' +
      [
        ["Dashboard", "what Discord shows now"],
        ["Presence", "templates, buttons, artwork"],
        ["Stats", "time per project and day"],
        ["Settings", "theme, startup, updates, logs"],
        ["About", "version, links, diagnostics"],
      ]
        .map(([name, note]) => '<div style="display:flex;gap:12px;align-items:baseline"><span style="font-weight:600;min-width:86px">' + name + '</span><span style="color:rgba(232,230,227,.6)">' + note + "</span></div>")
        .join("") +
      "</div>",
  );

  const notesY = maxY([c1, c2, c3, flow], 28);
  const note = (text) => '<span style="font-size:14px;line-height:1.5">' + text + "</span>";
  const n1 = addNote(100, notesY, "Accent discipline", note("At most two accent uses per screen: the selected status pad and one more. Everything else is neutral steel with green, blue and red lamps."));
  const n2 = addNote(rightOf(n1, 20), notesY, "Type", note("IBM Plex Sans on a 1.25 scale with three weights. Poppins only for the wordmark."));
  const n3 = addNote(rightOf(n2, 20), notesY, "DAW themes", note("Accent and surface tint follow the DAW in use: FL Studio orange, Ableton amber, Pro Tools steel blue, brand violet when none runs."));

  /* ── Row 2: DESIGN SYSTEM ── */
  const r2 = maxY([c1, c2, c3, flow, n1, n2, n3], 80);
  addSection(r2, "02 · DESIGN SYSTEM");
  const dsY = r2 + 60;
  const heading = (text) => '<p style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#e8e6e3;margin:0 0 14px">' + text + '</p>';

  const swatch = (name, hex) =>
    '<div class="swatch-item"><div class="swatch-circle" style="background:' + hex + ';box-shadow:inset 0 0 0 1px rgba(255,255,255,.14)"></div><div class="swatch-name">' + name + "</div><div class='swatch-hex'>" + hex + "</div></div>";
  const group = (items) => '<div class="color-swatch-group" style="flex-wrap:wrap;gap:14px 18px">' + items.join("") + "</div>";
  const colorCard = addDesignSystemCard(100, dsY, 540, null, "custom", {
    title: " ",
    html: heading("Colour: dark surfaces, text, lamps, accents") + group([
      swatch("bg-0", "#15191e"),
      swatch("bg-1", "#1c2128"),
      swatch("bg-2", "#242a32"),
      swatch("bg-3", "#2f3741"),
      swatch("bg-4", "#3a444f"),
      swatch("fg-1", "#eef1f4"),
      swatch("fg-2", "#b3bcc6"),
      swatch("fg-3", "#93a0ad"),
      swatch("live", "#5bd671"),
      swatch("idle", "#56a8f5"),
      swatch("warn", "#f4bc41"),
      swatch("danger", "#ff6b5e"),
      swatch("FL Studio", "#ff7e1b"),
      swatch("Ableton", "#f4bc41"),
      swatch("Pro Tools", "#578aae"),
      swatch("DAWcord", "#8834f5"),
    ]),
  });

  const typeCard = addDesignSystemCard(660, dsY, 400, null, "custom", {
    title: " ",
    html:
      heading("Typography: IBM Plex Sans, 1.25 scale") +
      '<div class="type-sample-group">' +
      [
        ["Display", 30, 600, "mezzanote.flp"],
        ["Title", 24, 600, "Where your time goes"],
        ["Lead", 19, 600, "Discord preview"],
        ["Body", 15, 400, "Status pads pick what the card says."],
        ["Caption", 12, 600, "NOW IN YOUR DAW"],
      ]
        .map(([name, size, weight, sample]) =>
          '<div class="type-sample-row"><span class="type-sample-meta">' + name + "<br>" + size + 'px</span><span class="type-sample-text" style="font-family:\'IBM Plex Sans\',sans-serif;font-size:' + size + "px;font-weight:" + weight + ";letter-spacing:" + (size >= 24 ? "-0.02em" : "0.08em") + '">' + sample + "</span></div>",
        )
        .join("") +
      "</div>",
  });

  const componentCard = addDesignSystemCard(1080, dsY, 560, null, "custom", { title: " ", html: heading("Components") + dc.componentsSheet() });

  /* ── Row 3: DESIGN DELIVERABLES ── */
  const r3 = maxY([colorCard, typeCard, componentCard], 80);
  addSection(r3, "03 · DESIGN DELIVERABLES");
  const pagesY = r3 + 60;

  const screens = [
    ["Dashboard · FL Studio theme", "dashboard", "fl_studio", "dark", "en", null],
    ["Dashboard · Ableton Live theme", "dashboard", "ableton", "dark", "en", null],
    ["Presence · Pro Tools theme", "presence", "pro_tools", "dark", "en", null],
    ["Stats · light theme", "stats", "fl_studio", "light", "en", null],
    ["Settings · no DAW running, brand theme", "settings", "", "dark", "en", null],
    ["About · Italian", "about", "pro_tools", "dark", "it", null],
  ];
  let x = 100;
  for (const [label, page, daw, mode, lang, accent] of screens) {
    const sheet = addPage(x, pagesY, 1120, 760, label, dc.screen(page, { daw, mode, lang, accent }));
    x = rightOf(sheet, 40);
  }
}
