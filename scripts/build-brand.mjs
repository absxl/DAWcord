// Builds the brand pieces the README and the website use, from the app's own sources:
//   docs/brand/dawcord-mark.svg    the badge, for the website
//   docs/brand/dawcord-icon.svg    the badge on its dark rounded square, for favicons
//   docs/icons/<name>.svg          monoline glyphs in the brand colour, for feature lists
// Usage: node scripts/build-brand.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const icons = JSON.parse(fs.readFileSync(path.join(root, "design/icons.json"), "utf8"));
const accent = "#8834f5";
// The badge, as `npm run icons` traced it from the author's artwork.
const markSource = fs.readFileSync(path.join(root, "src/assets/brand/markPath.ts"), "utf8");
const MARK_D = /export const MARK_D = "([^"]+)"/.exec(markSource)?.[1];
if (!MARK_D) throw new Error("MARK_D not found in src/assets/brand/markPath.ts");

/** The glyphs the feature lists use. */
const FEATURE_ICONS = [
  "waveform",
  "palette",
  "sparkle",
  "sliders",
  "chart",
  "share",
  "power",
  "shield",
  "download",
  "moon",
  "box",
  "keyboard",
  "coffee",
  "code",
];

const outputs = [];
const write = (file, text) => {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  outputs.push(file);
};

write(
  "docs/brand/dawcord-mark.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 208" width="180" height="208" role="img" aria-label="DAWcord">
  <path fill="${accent}" fill-rule="evenodd" d="${MARK_D}"/>
</svg>
`,
);

write(
  "docs/brand/dawcord-icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 208 208" width="208" height="208" role="img" aria-label="DAWcord">
  <rect width="208" height="208" rx="46" fill="#15191e"/>
  <g transform="translate(14 0)">
    <path fill="${accent}" fill-rule="evenodd" d="${MARK_D}"/>
  </g>
</svg>
`,
);

for (const name of FEATURE_ICONS) {
  const glyph = icons[name];
  if (!glyph) throw new Error(`missing icon ${name}`);
  const paths = glyph.d.map((d) => `  <path d="${d}"/>`).join("\n");
  const fill = glyph.fill ? ` fill="${accent}" stroke="none"` : ` fill="none" stroke="${accent}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"`;
  write(
    `docs/icons/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24"${fill} aria-hidden="true">
${paths}
</svg>
`,
  );
}

for (const file of outputs) console.log(file);
