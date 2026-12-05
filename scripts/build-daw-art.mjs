// Builds the DAW artwork from the sources in design/daw-sources:
//   public/daw/*.png                      in-app preview images
//   docs/discord-assets/*.png             512 px uploads for the Discord Developer Portal
//   docs/discord-assets/upload-guide.png  which PNG to upload under which name
// Usage: node scripts/build-daw-art.mjs
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const sources = path.join(root, "design", "daw-sources");

function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

function writePng(file, png) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
  return file;
}

/// Area-average downscaling by a whole factor: every destination pixel averages the source
/// pixels it covers.
function halve(source, times) {
  let out = source;
  for (let step = 0; step < times; step += 1) {
    const size = out.width / 2;
    const next = new PNG({ width: size, height: size });
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        for (let channel = 0; channel < 4; channel += 1) {
          let sum = 0;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            sum += out.data[((y * 2 + dy) * out.width + x * 2 + dx) * 4 + channel];
          }
          next.data[(y * size + x) * 4 + channel] = Math.round(sum / 4);
        }
      }
    }
    out = next;
  }
  return out;
}

/// Lanczos overshoots a little at hard edges; byte values have to stay in range.
const clamp = (value) => Math.min(255, Math.max(0, Math.round(value)));

const sinc = (x) => (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const lanczos3 = (x) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0);

/// Lanczos enlargement by a whole factor, for a source smaller than the size needed. It works
/// on premultiplied alpha, so a transparent edge does not pick up a fringe of its neighbour.
function enlarge(source, factor) {
  const plan = (length) =>
    Array.from({ length: length * factor }, (_, out) => {
      const center = (out + 0.5) / factor - 0.5;
      const base = Math.floor(center);
      const taps = [];
      let total = 0;
      for (let at = base - 2; at <= base + 3; at += 1) {
        const weight = lanczos3(center - at);
        if (weight === 0) continue;
        taps.push([Math.min(length - 1, Math.max(0, at)), weight]);
        total += weight;
      }
      return taps.map(([at, weight]) => [at, weight / total]);
    });
  const pre = new Float32Array(source.data.length);
  for (let at = 0; at < source.data.length; at += 4) {
    const alpha = source.data[at + 3] / 255;
    for (let channel = 0; channel < 3; channel += 1) pre[at + channel] = source.data[at + channel] * alpha;
    pre[at + 3] = source.data[at + 3];
  }
  const along = (data, width, height, taps, horizontal) => {
    const outWidth = horizontal ? taps.length : width;
    const outHeight = horizontal ? height : taps.length;
    const out = new Float32Array(outWidth * outHeight * 4);
    for (let y = 0; y < outHeight; y += 1) {
      for (let x = 0; x < outWidth; x += 1) {
        for (const [at, weight] of taps[horizontal ? x : y]) {
          const from = (horizontal ? y * width + at : at * width + x) * 4;
          const to = (y * outWidth + x) * 4;
          for (let channel = 0; channel < 4; channel += 1) out[to + channel] += data[from + channel] * weight;
        }
      }
    }
    return { data: out, width: outWidth, height: outHeight };
  };
  const wide = along(pre, source.width, source.height, plan(source.width), true);
  const tall = along(wide.data, wide.width, wide.height, plan(source.height), false);
  const out = new PNG({ width: tall.width, height: tall.height });
  for (let at = 0; at < out.data.length; at += 4) {
    const alpha = Math.max(0, tall.data[at + 3]);
    out.data[at + 3] = clamp(alpha);
    for (let channel = 0; channel < 3; channel += 1) {
      out.data[at + channel] = clamp(alpha > 0 ? (tall.data[at + channel] * 255) / alpha : 0);
    }
  }
  return out;
}

const outputs = [];
/// Writes one image to both folders.
function both(name, png) {
  for (const folder of ["public/daw", "docs/discord-assets"]) {
    const file = path.join(root, folder, name);
    if (png instanceof PNG) writePng(file, png);
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png);
    }
    outputs.push(path.relative(root, file));
  }
}

// FL Studio: Image-Line's own application icon, taken from FL Studio's FL64.exe. It ships at
// 256 px at most; Discord wants 512, so it is enlarged with Lanczos.
const flOriginal = readPng(path.join(sources, "fl_studio_app_icon_256.png"));
const flStudio = enlarge(flOriginal, 2);

// Ableton Live 12 app icon, halved to 512.
const ableton = halve(readPng(path.join(sources, "ableton_live_1024.png")), 1);

// Pro Tools: vector logo, rendered at 512 with a transparent background.
const proTools = new Resvg(fs.readFileSync(path.join(sources, "pro_tools.svg"), "utf8"), {
  fitTo: { mode: "width", value: 512 },
}).render().asPng();

both("fl_studio.png", flStudio);
both("ableton_live.png", ableton);
both("pro_tools.png", proTools);

// The small corner icons, drawn in DAWcord's own style: a dark rounded square with the
// brand-green glyph, legible at the 40 px size Discord shows them at. A user's own
// application needs these two uploads as well, or the corner icon vanishes.
const glyph = (inner) =>
  new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
      <rect width="512" height="512" rx="96" fill="#232327" stroke="#2C2C31" stroke-width="6"/>
      ${inner}
    </svg>`,
  ).render().asPng();
const iconPlay = glyph(
  '<path d="M205 168 L352 256 L205 344 Z" fill="#3BD26B" stroke="#3BD26B" stroke-width="28" stroke-linejoin="round"/>',
);
const iconPause = glyph(
  '<g fill="#3BD26B"><rect x="172" y="156" width="64" height="200" rx="20"/><rect x="276" y="156" width="64" height="200" rx="20"/></g>',
);
for (const [name, png] of [["icon_play.png", iconPlay], ["icon_pause.png", iconPause]]) {
  const file = path.join(root, "docs", "discord-assets", name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  outputs.push(path.relative(root, file));
}

// The sheet that says which PNG goes under which name in the Discord Developer Portal.
const daws = [
  { name: "FL Studio", vendor: "Image-Line", key: "fl_logo", accent: "#FF7E1B", png: PNG.sync.write(flStudio), note: "Replace the one on your app, same name" },
  { name: "Ableton Live", vendor: "Ableton", key: "ableton_live", accent: "#F4BC41", png: PNG.sync.write(ableton), note: "Upload this PNG" },
  { name: "Pro Tools", vendor: "Avid", key: "pro_tools", accent: "#578AAE", png: proTools, note: "Upload this PNG" },
];
const card = (daw, index) => {
  const x = 56 + index * 454;
  return `
  <g>
    <rect x="${x}" y="150" width="420" height="404" rx="18" fill="#1B1B1F" stroke="#2C2C31"/>
    <path d="M${x + 18} 150 H${x + 402}" stroke="${daw.accent}" stroke-width="3" stroke-linecap="round"/>
    <rect x="${x + 130}" y="182" width="160" height="160" rx="22" fill="#232327"/>
    <image x="${x + 130}" y="182" width="160" height="160" href="data:image/png;base64,${daw.png.toString("base64")}"/>
    <text x="${x + 210}" y="392" text-anchor="middle" font-size="25" font-weight="600" fill="#F2F2F4">${daw.name}</text>
    <text x="${x + 210}" y="418" text-anchor="middle" font-size="15" fill="#9A9AA3">${daw.vendor}</text>
    <text x="${x + 210}" y="454" text-anchor="middle" font-size="12" font-weight="600" letter-spacing="1.2" fill="#7C7C86">ASSET KEY</text>
    <rect x="${x + 120}" y="468" width="180" height="50" rx="8" fill="#121214" stroke="${daw.accent}"/>
    <text x="${x + 210}" y="500" text-anchor="middle" font-size="20" font-family="Consolas, monospace" fill="#FFFFFF">${daw.key}</text>
    <text x="${x + 210}" y="536" text-anchor="middle" font-size="14" font-weight="600" fill="#3BD26B">${daw.note}</text>
  </g>`;
};
const guide = new Resvg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="990" font-family="Segoe UI, sans-serif">
    <rect width="1440" height="990" fill="#121214"/>
    <text x="56" y="66" font-size="13" font-weight="700" letter-spacing="2" fill="#8834F5">DAWCORD</text>
    <text x="56" y="104" font-size="32" font-weight="700" fill="#F2F2F4">Discord Rich Presence art</text>
    <text x="56" y="131" font-size="16" fill="#B4B4BC">Upload these images once. DAWcord refers to each one by the key shown here.</text>
    ${daws.map(card).join("")}
    <rect x="56" y="564" width="1328" height="74" rx="14" fill="#1B1B1F" stroke="#2C2C31"/>
    <text x="82" y="596" font-size="16" font-weight="600" fill="#F2F2F4">Small images (the corner icon)</text>
    <text x="82" y="621" font-size="14" fill="#9A9AA3">Upload these to your own app too. DAWcord uses them for Playing and Idle.</text>
    <image x="620" y="579" width="44" height="44" href="data:image/png;base64,${iconPlay.toString("base64")}"/>
    <text x="676" y="606" font-size="17" font-family="Consolas, monospace" fill="#3BD26B">icon_play</text>
    <image x="820" y="579" width="44" height="44" href="data:image/png;base64,${iconPause.toString("base64")}"/>
    <text x="876" y="606" font-size="17" font-family="Consolas, monospace" fill="#3BD26B">icon_pause</text>
    <rect x="56" y="666" width="646" height="268" rx="16" fill="#1B1B1F" stroke="#2C2C31"/>
    <text x="84" y="708" font-size="18" font-weight="700" fill="#F2F2F4">How to upload</text>
    ${[
      "Open discord.com/developers/applications and pick your DAWcord app.",
      "In the left menu choose Rich Presence, then Art Assets.",
      "Click Add Image(s) and pick the PNG from docs\\discord-assets.",
      "Type the key exactly as shown on the card above.",
      "Click Save Changes. New art shows up within a minute or two.",
    ]
      .map(
        (line, index) => `
      <circle cx="94" cy="${744 + index * 38}" r="11" fill="#8834F5"/>
      <text x="94" y="${749 + index * 38}" text-anchor="middle" font-size="12" font-weight="700" fill="#FFFFFF">${index + 1}</text>
      <text x="122" y="${749 + index * 38}" font-size="15" fill="#D4D4DA">${line}</text>`,
      )
      .join("")}
    <rect x="738" y="666" width="646" height="268" rx="16" fill="#1B1B1F" stroke="#2C2C31"/>
    <text x="766" y="708" font-size="18" font-weight="700" fill="#F2F2F4">Good to know</text>
    ${[
      "Square images, 512 × 512 px or larger.",
      "Keys are lowercase letters, digits and underscores. Discord lowercases every name you type.",
      "The colour bar above each card is the theme DAWcord takes from that DAW.",
      "FL Studio, Ableton Live and Pro Tools are trademarks of their makers.",
    ]
      .map(
        (line, index) => `
      <circle cx="778" cy="${745 + index * 40}" r="3.5" fill="#8834F5"/>
      <text x="798" y="${750 + index * 40}" font-size="15" fill="#D4D4DA">${line}</text>`,
      )
      .join("")}
  </svg>`,
).render().asPng();
fs.writeFileSync(path.join(root, "docs", "discord-assets", "upload-guide.png"), guide);
outputs.push("docs/discord-assets/upload-guide.png");

for (const file of outputs) console.log(file);
