// DAWcord website: the static assets in site/, download redirects that always point at the newest
// release, /api/latest so the page shows the real version and file sizes without going stale, and
// the installation count under /api/heartbeat, /api/forget and /api/installs.
// The page itself loads nothing from third parties; this Worker does the one piece of looking around.

import { MAX_BODY, InstallLedger, authorized, readHeartbeat, readRemoval } from "./install-ledger.js";

// The class behind the INSTALLS binding has to be an export of this module for Cloudflare to find.
export { InstallLedger };

const REPO = "absxl/DAWcord";
const RELEASES = `https://github.com/${REPO}/releases/latest`;
// The manifest every release carries for the app's own updater. A plain download: the REST API
// answers the same question, but without a token it allows 60 requests an hour per address, and a
// Worker leaves from addresses it shares with many others. So the API refused most of the time,
// and the routes sent people to the releases page instead of the file.
const MANIFEST = `https://github.com/${REPO}/releases/latest/download/latest.json`;
/** How long a resolved release is trusted before GitHub is asked again. */
const FRESH_FOR = 10 * 60 * 1000;
/** How long before GitHub is asked again after it could not answer, while an older release is
 *  still served: no request should wait on a GitHub that is down. */
const RETRY_AFTER = 60 * 1000;
const UPSTREAM = { headers: { "user-agent": "dawcord-site" } };

/** The installer of a release, by the download address the manifest gives it: the tag it was
 *  published under, and the file's name. */
const RELEASE_FILE = /\/releases\/download\/([^/]+)\/(DAWcord_.+_x64-setup\.exe)$/;

const ROUTES = {
  "/download": "installer",
  "/download/installer": "installer",
  "/download/portable": "portable",
};

/** What the app's check-ins feed, and the one address that reads it. */
const INSTALLS = new Set(["/api/heartbeat", "/api/forget", "/api/installs"]);

/** The newest release as its updater manifest describes it: the tag, the version and the two
 *  Windows files. Pure, for tests: the manifest as GitHub serves it, and nothing else. */
export function manifestSummary(manifest) {
  const version = typeof manifest?.version === "string" ? manifest.version : "";
  const url = manifest?.platforms?.["windows-x86_64"]?.url;
  const [, tag, name] = RELEASE_FILE.exec(typeof url === "string" ? url : "") ?? [];
  const assets = {};
  if (name) {
    assets.installer = { name, url };
    // The manifest carries the installer alone. The portable build sits beside it in the release
    // under the same name, as the release workflow uploads both.
    const portable = name.replace("-setup.exe", "-portable.exe");
    assets.portable = { name: portable, url: url.slice(0, -name.length) + portable };
  }
  return { tag: tag ?? "", version, assets };
}

// Remembered between requests, per isolate. Each file's size is filled in by addSizes: a number,
// or null once GitHub has been asked and would not say.
let remembered = null;

async function latestRelease() {
  if (remembered && Date.now() < remembered.until) return remembered.summary;
  try {
    const response = await fetch(MANIFEST, UPSTREAM);
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const summary = manifestSummary(await response.json());
    if (!summary.assets.installer) throw new Error("the latest release has no installer");
    remembered = { summary, until: Date.now() + FRESH_FOR };
    return summary;
  } catch (error) {
    // GitHub cannot be asked right now. What it said last still beats the releases page.
    if (!remembered) throw error;
    console.error(error);
    remembered.until = Date.now() + RETRY_AFTER;
    return remembered.summary;
  }
}

/** How many bytes a release file is, or null when GitHub will not say. A HEAD, so nothing is
 *  downloaded. */
async function fileSize(url) {
  try {
    const response = await fetch(url, { method: "HEAD", ...UPSTREAM });
    const size = response.ok ? Number(response.headers.get("content-length")) : NaN;
    return size > 0 ? size : null;
  } catch {
    return null;
  }
}

/** Fills in the size of each file, once per release. Only /api/latest asks: a download redirect
 *  must not wait for it. */
async function addSizes(assets) {
  await Promise.all(
    Object.values(assets).map(async (info) => {
      if (info.size === undefined) info.size = await fileSize(info.url);
    }),
  );
}

/** The installation count. A check-in or a removal is checked here before anything reaches the
 *  storage, so only the three fields it may hold ever get there. The count itself is read only
 *  with the key from the dashboard; without one configured, the address does not exist. */
async function installs(request, env) {
  const { pathname, searchParams } = new URL(request.url);
  const ledger = env.INSTALLS.get(env.INSTALLS.idFromName("installs"));

  if (pathname === "/api/installs") {
    if (request.method !== "GET") return new Response(null, { status: 405 });
    // The same answer for no key and for a wrong one.
    if (!(await authorized(searchParams.get("key"), env.INSTALLS_KEY))) {
      return new Response(null, { status: 404 });
    }
    try {
      const count = await ledger.fetch("https://internal/count");
      return new Response(count.body, {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    } catch (error) {
      console.error(error);
      return Response.json({ error: "unavailable" }, { status: 502 });
    }
  }

  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (Number(request.headers.get("content-length")) > MAX_BODY) {
    return new Response(null, { status: 413 });
  }
  const text = await request.text();
  const removal = pathname === "/api/forget";
  const payload = removal ? readRemoval(text) : readHeartbeat(text);
  if (!payload) return new Response(null, { status: 400 });
  const path = removal ? "/forget" : "/beat";
  await ledger.fetch(
    new Request(`https://internal${path}`, {
      method: "POST",
      body: JSON.stringify(removal ? { id: payload } : payload),
    }),
  );
  return new Response(null, { status: 204 });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/latest") {
      try {
        const { tag, version, assets } = await latestRelease();
        await addSizes(assets);
        return Response.json(
          {
            tag,
            version,
            assets: {
              installer: assets.installer
                ? { name: assets.installer.name, size: assets.installer.size }
                : null,
              portable: assets.portable
                ? { name: assets.portable.name, size: assets.portable.size }
                : null,
            },
          },
          { headers: { "cache-control": "public, max-age=300" } },
        );
      } catch (error) {
        console.error(error);
        return Response.json({ error: "unavailable" }, { status: 502 });
      }
    }

    if (INSTALLS.has(pathname)) return installs(request, env);

    const kind = ROUTES[pathname];
    // Anything that is not one of the Worker's routes is the site: let the assets answer, as
    // they did before this Worker existed.
    if (!kind) return env.ASSETS.fetch(request);
    try {
      const url = (await latestRelease()).assets[kind]?.url;
      if (url) return Response.redirect(url, 302);
    } catch (error) {
      console.error(error);
    }
    // No release yet, or GitHub cannot be asked and never could: the releases page still works.
    return Response.redirect(RELEASES, 302);
  },
};
