// Builds the two design deliverables from the app's own sources, so the design and the
// product cannot drift apart:
//   prototypes/<NAME>-interactive-prototype.html   every screen, working, standalone
//   prototypes/<NAME>-infinite-canvas.html        context, design system, screens
// Usage: node design/build.mjs [<path to the design skill's adapt-canvas.mjs>]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const text = (file) => fs.readFileSync(path.join(root, file), "utf8");
const dataUri = (file, mime) => `data:${mime};base64,${fs.readFileSync(path.join(root, file)).toString("base64")}`;

const NAME = "V1 DAWcord";
const outDir = path.join(root, "prototypes");
const prototypeFile = path.join(outDir, `${NAME}-interactive-prototype.html`);
const canvasFile = path.join(outDir, `${NAME}-infinite-canvas.html`);

const FONTS = [
  ["IBM Plex Sans", 400, "node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2"],
  ["IBM Plex Sans", 500, "node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2"],
  ["IBM Plex Sans", 600, "node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2"],
  ["Poppins", 500, "node_modules/@fontsource/poppins/files/poppins-latin-500-normal.woff2"],
  ["Poppins", 700, "node_modules/@fontsource/poppins/files/poppins-latin-700-normal.woff2"],
];
const fontFaces = FONTS.map(
  ([family, weight, file]) =>
    `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(${dataUri(file, "font/woff2")}) format("woff2")}`,
).join("\n");

const css = ["tokens", "base", "components", "pages"].map((name) => text(`src/styles/${name}.css`)).join("\n");
const images = Object.fromEntries(["fl_studio", "ableton_live", "pro_tools"].map((name) => [name, dataUri(`public/daw/${name}.png`, "image/png")]));
const mark = /export const MARK_D = "([^"]+)"/.exec(text("src/assets/brand/markPath.ts"))[1];
const icons = JSON.parse(text("design/icons.json"));
delete icons._comment;
const strings = { en: JSON.parse(text("src/i18n/en.json")), it: JSON.parse(text("src/i18n/it.json")) };

// The prototype logic is plain script fragments sharing one scope; the build wraps them.
function protoSource() {
  const files = ["10-core.js", "20-components.js", "30-pages-a.js", "30-pages-b.js", "40-app.js"];
  const body = files
    .map((file) => {
      const source = text(`design/proto/${file}`);
      // Only the standalone prototype boots itself; the canvas calls the renderers directly.
      return file === "40-app.js" ? source.replace(/\nboot\(\);\s*$/, "\n") : source;
    })
    .join("\n\n")
    .replace("__ICONS__", () => JSON.stringify(icons))
    .replace("__STRINGS__", () => JSON.stringify(strings))
    .replace("__IMAGES__", () => JSON.stringify(images))
    .replace("__MARK_D__", () => mark);
  const canvasHelpers = text("design/proto/50-canvas.js");
  const sheet = text("design/proto/60-sheet.js");
  return `function createDawcord() {
  "use strict";
${body}
${sheet}
${canvasHelpers}
  return { PAGES, STATE, THEMES, PRESETS, sidebar, titlebar, buildSnapshot, computeActivity, resolvedAccent, screen, componentsSheet, initDawcordCanvas, boot };
}`;
}

// Fail here, with a line number, rather than shipping a script that throws in the browser.
new Function(protoSource());

fs.mkdirSync(outDir, { recursive: true });

// ---- Interactive prototype -------------------------------------------------------------------

const prototypeHtml = `<!doctype html>
<html lang="en" data-zcode-design>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${NAME} · interactive prototype</title>
<style>
${fontFaces}
${css}
</style>
</head>
<body>
<script>
${protoSource()}
createDawcord().boot();
</script>
</body>
</html>
`;
fs.writeFileSync(prototypeFile, prototypeHtml);
console.log(path.relative(root, prototypeFile), `${(prototypeHtml.length / 1024).toFixed(0)} KB`);

// ---- Infinite canvas -------------------------------------------------------------------------

const adapt = process.argv[2];
if (!adapt) {
  console.log("infinite canvas skipped: pass the path to adapt-canvas.mjs to build it");
  process.exit(0);
}

fs.rmSync(canvasFile, { force: true });
execFileSync(process.execPath, [adapt, canvasFile], { stdio: ["ignore", "ignore", "ignore"] });
let canvas = fs.readFileSync(canvasFile, "utf8");

function swap(before, after) {
  if (canvas.split(before).length !== 2) throw new Error(`canvas anchor must occur exactly once: ${before.slice(0, 60)}`);
  canvas = canvas.replace(before, () => after);
}

// Styles apply to page content only, never to the canvas chrome: every token is scoped.
const scopedCss = css
  .replace(/:root/g, ".dawcord-page")
  .replace(/html,\nbody \{[^}]*\}\n/, "")
  .replace(/\nbody \{/, "\n.dawcord-page {");
swap("<html lang=\"en\">", '<html lang="en" data-zcode-design>');
swap("</style>", `${fontFaces}\n${scopedCss}\n</style>`);

const stringsStart = canvas.indexOf("const UI_STRINGS = {");
const stringsEnd = canvas.indexOf("\n  };\n\n  // Chrome strings", stringsStart);
if (stringsStart < 0 || stringsEnd < 0) throw new Error("canvas UI_STRINGS block not found");
canvas =
  canvas.slice(0, stringsStart) +
  `const UI_STRINGS = {
    docTitle: '${NAME} · infinite canvas',
    zoom: { zoomIn: 'Zoom in', zoomOut: 'Zoom out', reset: 'Reset view' },
    kbdHints: [['Scroll', 'pan'], ['Ctrl / ⌘ + Scroll', 'zoom'], ['Ctrl / ⌘ + Z', 'undo']],
    sections: { context: '01 · PROJECT CONTEXT', designSystem: '02 · DESIGN SYSTEM', deliverables: '03 · DESIGN DELIVERABLES' },
  };` +
  canvas.slice(stringsEnd + "\n  };".length);

const demoStart = canvas.indexOf("  function initDemo() {");
const demoEnd = canvas.indexOf("\n\n  initDemo();", demoStart);
if (demoStart < 0 || demoEnd < 0) throw new Error("canvas initDemo block not found");
canvas = canvas.slice(0, demoStart) + "  function initDemo() {\n    window.__dawcord.initDawcordCanvas(window.__dawcord, window.canvas);\n  }" + canvas.slice(demoEnd);

swap("<script>\n(() => {", `<script>\n${protoSource()}\nwindow.__dawcord = createDawcord();\n</script>\n<script>\n(() => {`);

fs.writeFileSync(canvasFile, canvas);
console.log(path.relative(root, canvasFile), `${(canvas.length / 1024).toFixed(0)} KB`);
