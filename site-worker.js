// DAWcord website: the static assets in site/, download redirects that always point at the newest
// release, and /api/latest so the page shows the real version and file sizes without going stale.
// The page itself loads nothing from third parties; this Worker does the one piece of looking around.

const REPO = "absxl/DAWcord";
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
/** How long a resolved release is trusted before GitHub is asked again. */
const FRESH_FOR = 10 * 60 * 1000;

/** The files the routes stand for. The version inside the name is whatever the release says. */
const KINDS = {
  installer: /^DAWcord_.+_x64-setup\.exe$/,
  portable: /^DAWcord_.+_x64-portable\.exe$/,
};

const ROUTES = {
  "/download": "installer",
  "/download/installer": "installer",
  "/download/portable": "portable",
};

/** The version and matched Windows assets in one release, as GitHub reports it. Pure, for tests. */
export function releaseSummary(release) {
  const tag = typeof release?.tag_name === "string" ? release.tag_name : "";
  const version = tag.replace(/^v/i, "");
  const assets = {};
  for (const asset of release?.assets ?? []) {
    for (const [kind, pattern] of Object.entries(KINDS)) {
      if (!assets[kind] && pattern.test(asset.name)) {
        assets[kind] = {
          name: asset.name,
          size: typeof asset.size === "number" ? asset.size : null,
          url: asset.browser_download_url,
        };
      }
    }
  }
  return { tag, version, assets };
}

/** The download address of each kind of file in one release, as GitHub reports it. Pure, for
 *  tests: the release as the GitHub API returns it, and nothing else. */
export function downloadUrls(release) {
  const { assets } = releaseSummary(release);
  const urls = {};
  for (const [kind, info] of Object.entries(assets)) {
    if (info?.url) urls[kind] = info.url;
  }
  return urls;
}

// Remembered between requests, per isolate.
let remembered = null;

async function latestRelease() {
  if (remembered && Date.now() < remembered.until) return remembered.summary;
  const response = await fetch(API, {
    headers: { accept: "application/vnd.github+json", "user-agent": "dawcord-site" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const summary = releaseSummary(await response.json());
  if (!summary.assets.installer?.url) throw new Error("the latest release has no installer");
  remembered = { summary, until: Date.now() + FRESH_FOR };
  return summary;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/latest") {
      try {
        const { tag, version, assets } = await latestRelease();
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

    const kind = ROUTES[pathname];
    // Anything that is not a download is the site: let the assets answer, as they did before
    // this Worker existed.
    if (!kind) return env.ASSETS.fetch(request);
    try {
      const url = (await latestRelease()).assets[kind]?.url;
      if (url) return Response.redirect(url, 302);
    } catch (error) {
      console.error(error);
    }
    // No release yet, or GitHub cannot be asked: the releases page still works.
    return Response.redirect(RELEASES, 302);
  },
};
