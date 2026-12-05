// Gathers what the website takes from the app: its design tokens, its fonts and its pictures.
// The page itself, site/index.html, site/site.css and site/site.js, is written by hand.
// Usage: node scripts/build-site.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const site = path.join(root, "site");

const FONTS = [
  "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2",
  "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2",
  "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2",
  "@fontsource/poppins/files/poppins-latin-500-normal.woff2",
  "@fontsource/poppins/files/poppins-latin-700-normal.woff2",
];

const PICTURES = [
  ["public/brand/app-icon.png", "img/app-icon.png"],
  ["public/daw/fl_studio.png", "img/daw/fl_studio.png"],
  ["public/daw/ableton_live.png", "img/daw/ableton_live.png"],
  ["public/daw/pro_tools.png", "img/daw/pro_tools.png"],
  ["docs/screenshots/dashboard.png", "img/dashboard-fl-studio.png"],
  ["docs/screenshots/dashboard-ableton.png", "img/dashboard-ableton-live.png"],
  ["docs/screenshots/dashboard-pro-tools.png", "img/dashboard-pro-tools.png"],
  ["docs/screenshots/dashboard-oled.png", "img/dashboard-oled.png"],
  ["docs/screenshots/settings-light.png", "img/settings-light.png"],
  ["docs/screenshots/presence.png", "img/presence.png"],
  ["docs/screenshots/stats.png", "img/stats.png"],
  ["docs/screenshots/share-card.png", "img/share-card.png"],
  // The custom artwork guide, site/guide.html. The three DAW pictures it offers for upload are
  // the same files as img/daw/.
  ["docs/screenshots/discord-application.png", "img/discord-application.png"],
  ["docs/discord-assets/icon_play.png", "img/art/icon_play.png"],
  ["docs/discord-assets/icon_pause.png", "img/art/icon_pause.png"],
];

const copies = [];
const copy = (from, to) => {
  const target = path.join(site, to);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, from), target);
  copies.push(to);
};

copy("src/styles/tokens.css", "tokens.css");
for (const font of FONTS) copy(`node_modules/${font}`, `fonts/${path.basename(font)}`);
copy("node_modules/lenis/dist/lenis.min.js", "vendor/lenis.min.js");
for (const [from, to] of PICTURES) copy(from, to);
for (const icon of fs.readdirSync(path.join(root, "docs/icons"))) copy(`docs/icons/${icon}`, `img/icons/${icon}`);
copy("docs/brand/dawcord-mark.svg", "img/dawcord-mark.svg");
copy("docs/brand/dawcord-icon.svg", "img/dawcord-icon.svg");

// Cloudflare Workers reads these like Pages would.
const text = (name, content) => {
  fs.writeFileSync(path.join(site, name), content);
  copies.push(name);
};
text(
  "_headers",
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/fonts/*
  Cache-Control: public, max-age=31536000, immutable
/img/*
  Cache-Control: public, max-age=31536000, immutable
/vendor/*
  Cache-Control: public, max-age=31536000, immutable
`,
);

console.log(`${copies.length} files in site/`);
