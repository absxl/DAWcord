// Release helpers, for the release workflow and for publishing by hand.
//
//   node scripts/release.mjs check <tag>                    the tag, the three version numbers and the changelog agree
//   node scripts/release.mjs notes <version>                prints that version's changelog section
//   node scripts/release.mjs manifest <version> <nsis-dir>  prints the update manifest for a built bundle
//
// Everything is read from the repository; nothing is written.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

function cargo() {
  const text = read("src-tauri/Cargo.toml");
  const field = (name) => {
    const match = text.match(new RegExp(`^${name}\\s*=\\s*"([^"]+)"`, "m"));
    if (!match) throw new Error(`Cargo.toml has no "${name}"`);
    return match[1];
  };
  return { version: field("version"), repository: field("repository") };
}

/** The version numbers that all have to say the same thing. */
export function versions() {
  return {
    cargo: cargo().version,
    tauri: JSON.parse(read("src-tauri/tauri.conf.json")).version,
    npm: JSON.parse(read("package.json")).version,
  };
}

/** The changelog section of one version, without its heading. It ends at the next heading or
 *  at the link references at the bottom of the file, which are for the changelog page only. */
export function notes(version) {
  const text = read("CHANGELOG.md");
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start < 0) throw new Error(`CHANGELOG.md has no section for ${version}`);
  const end = lines.findIndex(
    (line, index) => index > start && (/^## \[/.test(line) || /^\[[^\]]+\]:\s/.test(line)),
  );
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
  if (!body) throw new Error(`the changelog section for ${version} is empty`);
  return body;
}

/** The update manifest for a bundle that was built and signed. */
export function manifest(version, nsisDir) {
  // `tauri build` signs the installer itself: the `.sig` sits next to it.
  const name = `DAWcord_${version}_x64-setup.exe`;
  const signature = readFileSync(join(nsisDir, `${name}.sig`), "utf8").trim();
  const base = `${cargo().repository}/releases/download/v${version}`;
  return {
    version,
    pub_date: new Date().toISOString(),
    platforms: {
      "windows-x86_64": { signature, url: `${base}/${name}` },
    },
    notes: notes(version),
  };
}

function check(tag) {
  const version = tag.replace(/^v/, "");
  const all = versions();
  for (const [source, value] of Object.entries(all)) {
    if (value !== version) throw new Error(`${source} says ${value}, the tag says ${version}`);
  }
  notes(version);
  const prerelease = version.includes("-");
  console.log(`ok: ${tag} matches every version number and the changelog${prerelease ? " (a pre-release)" : ""}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "check" && args.length === 1) check(args[0]);
  else if (command === "notes" && args.length === 1) process.stdout.write(notes(args[0]) + "\n");
  else if (command === "manifest" && args.length === 2) process.stdout.write(JSON.stringify(manifest(args[0], args[1]), null, 2) + "\n");
  else {
    console.error("usage: release.mjs check <tag> | notes <version> | manifest <version> <nsis-dir>");
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
