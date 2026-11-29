// Generates every raster icon from the vector brand mark: `npm run icons`
// (add --compare <path to original symbol png> to print the shape match and a diff image).
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const tauriIcons = path.join(root, "src-tauri", "icons");
const trayDir = path.join(tauriIcons, "tray");
const publicBrand = path.join(root, "public", "brand");
const srcBrand = path.join(root, "src", "assets", "brand");

// The mark, traced from the DAWcord asset pack into a 180 x 208 box (clockwise from the top-left corner).
const OUTLINE = [
  "M18 1",
  "C95 1 178 20 178 101",
  "C178 192 99 207 26 207",
  "C22 207 18 205.5 16.5 203",
  "Q6 184 1 164",
  "L1 157",
  "C4 154.5 12 152.5 21 150.5",
  "C25 149.5 27 147 27 143",
  "L27 62",
  "C25 59.5 16 57.5 9 55.5",
  "C3 54 0 52 0 47.5",
  "Q0 44.5 1.5 41.5",
  "L13 6",
  "C13.5 3.5 15.5 1 18 1",
  "Z",
].join("");

// [x, y, width, height, radius]
const BARS = [
  [39.5, 90.5, 13, 32, 6.5],
  [64.5, 76.5, 13, 60, 6.5],
  [88.5, 52.5, 15, 108, 7.5],
  [113.5, 76.5, 14, 60, 7],
  [138.5, 90.5, 14, 32, 7],
];
// Three thicker bars read better once the mark is under ~40 px.
const SMALL_BARS = [
  [50, 82, 20, 48, 10],
  [78, 52, 24, 108, 12],
  [110, 82, 20, 48, 10],
];

const MARK_W = 180;
const MARK_H = 208;

function rrect([x, y, w, h, r]) {
  const hw = w - 2 * r;
  const hh = h - 2 * r;
  const a = `${r} ${r} 0 0 1`;
  return `M${x + r} ${y}h${hw}a${a} ${r} ${r}v${hh}a${a} ${-r} ${r}h${-hw}a${a} ${-r} ${-r}v${-hh}a${a} ${r} ${-r}z`;
}

function markPath(bars) {
  return OUTLINE + bars.map(rrect).join("");
}

function render(svg, width) {
  return new Resvg(svg, { fitTo: { mode: "width", value: width } }).render();
}

function appIconSvg(size, simple) {
  const scale = simple ? 0.5 : 0.45;
  const x = (192 - MARK_W * scale) / 2;
  const y = (192 - MARK_H * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 192 192">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1C1C21"/><stop offset="1" stop-color="#070708"/></linearGradient></defs>
  <rect width="192" height="192" rx="43" fill="url(#bg)"/>
  <rect x="1" y="1" width="190" height="190" rx="42" fill="none" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2"/>
  <path transform="translate(${x} ${y}) scale(${scale})" fill="#FFFFFF" fill-rule="evenodd" d="${markPath(simple ? SMALL_BARS : BARS)}"/>
</svg>`;
}

const TRAY_STATES = {
  playing: "#3BD26B",
  idle: "#3B9EFF",
  off: "#8A8F98",
  error: "#FF5555",
};

// 32 px tray icon: the bare mark plus a status LED. `light` is the glyph for a dark taskbar.
function traySvg(glyph, dot) {
  const scale = 0.15;
  const x = (32 - MARK_W * scale) / 2 - 0.5;
  const y = (32 - MARK_H * scale) / 2 - 1.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <path transform="translate(${x} ${y}) scale(${scale})" fill="${glyph}" fill-rule="evenodd" d="${markPath(SMALL_BARS)}"/>
  <circle cx="26" cy="26.5" r="5.5" fill="#0B0B0C" fill-opacity="0.92"/>
  <circle cx="26" cy="26.5" r="4" fill="${dot}"/>
</svg>`;
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
}

function buildIco(entries) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = head.length + dir.length;
  entries.forEach((e, i) => {
    const o = i * 16;
    const dim = e.size === 256 ? 0 : e.size;
    dir.writeUInt8(dim, o);
    dir.writeUInt8(dim, o + 1);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(e.png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += e.png.length;
  });
  return Buffer.concat([head, dir, ...entries.map((e) => e.png)]);
}

function compare(originalPath) {
  const rendered = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="208" viewBox="0 0 180 208"><path fill="#fff" fill-rule="evenodd" d="${markPath(BARS)}"/></svg>`,
    MARK_W,
  );
  const original = PNG.sync.read(fs.readFileSync(originalPath));
  if (original.width !== rendered.width || original.height !== rendered.height) {
    throw new Error(`size mismatch: original ${original.width}x${original.height}, render ${rendered.width}x${rendered.height}`);
  }
  const w = rendered.width;
  const h = rendered.height;
  let both = 0;
  let either = 0;
  const out = new PNG({ width: w * 3, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = original.data[i * 4 + 3] > 127;
      const b = rendered.pixels[i * 4 + 3] > 127;
      if (a && b) both++;
      if (a || b) either++;
      for (const [panel, value] of [[0, a], [1, b]]) {
        const o = (y * w * 3 + x + panel * w) * 4;
        out.data[o] = out.data[o + 1] = out.data[o + 2] = value ? 255 : 24;
        out.data[o + 3] = 255;
      }
      const o = (y * w * 3 + x + 2 * w) * 4;
      const red = a && !b;
      const blue = b && !a;
      out.data[o] = red ? 255 : 24;
      out.data[o + 1] = 24;
      out.data[o + 2] = blue ? 255 : 24;
      out.data[o + 3] = 255;
    }
  }
  const iou = both / either;
  const diff = path.join(root, ".tools", "brand-compare.png");
  fs.mkdirSync(path.dirname(diff), { recursive: true });
  fs.writeFileSync(diff, PNG.sync.write(out));
  return { iou, diff };
}

const outputs = [];
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoEntries = icoSizes.map((size) => ({ size, png: Buffer.from(render(appIconSvg(size, size <= 32), size).asPng()) }));
outputs.push(write(path.join(tauriIcons, "icon.ico"), buildIco(icoEntries)));
for (const [name, size] of [["16x16.png", 16], ["32x32.png", 32], ["64x64.png", 64], ["128x128.png", 128], ["128x128@2x.png", 256], ["icon.png", 512]]) {
  outputs.push(write(path.join(tauriIcons, name), render(appIconSvg(size, size <= 32), size).asPng()));
}
outputs.push(write(path.join(publicBrand, "app-icon.png"), render(appIconSvg(256, false), 256).asPng()));

for (const [variant, glyph] of [["light", "#FFFFFF"], ["dark", "#141416"]]) {
  for (const [state, dot] of Object.entries(TRAY_STATES)) {
    outputs.push(write(path.join(trayDir, `tray-${variant}-${state}.png`), render(traySvg(glyph, dot), 32).asPng()));
  }
}

// The React side inlines the same paths so the brand stays crisp at any DPI.
outputs.push(
  write(
    path.join(srcBrand, "markPath.ts"),
    [
      "// Generated by scripts/build-icons.mjs - do not edit by hand.",
      `export const MARK_VIEWBOX = "0 0 ${MARK_W} ${MARK_H}";`,
      `export const MARK_D = "${markPath(BARS)}";`,
      `export const MARK_D_SIMPLE = "${markPath(SMALL_BARS)}";`,
      "",
    ].join("\n"),
  ),
);

for (const file of outputs) console.log(path.relative(root, file));

const compareFlag = process.argv.indexOf("--compare");
if (compareFlag !== -1) {
  const original = process.argv[compareFlag + 1];
  const { iou, diff } = compare(original);
  console.log(`\nshape match vs original: IoU ${(iou * 100).toFixed(2)}% (diff image: ${path.relative(root, diff)})`);
}
