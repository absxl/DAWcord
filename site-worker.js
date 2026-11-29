// DAWcord website: the static assets in site/, plus two addresses that always lead to the
// newest release. The page itself loads nothing from third parties; this Worker does the one
// piece of looking around, so a visitor who clicks Download gets the file, not a file list.

const REPO = "absxl/DAWcord";
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
/// How long a resolved release is trusted before GitHub is asked again.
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

/** The download address of each kind of file in one release, as GitHub reports it. Pure, for
 *  tests: the release as the GitHub API returns it, and nothing else. */
export function downloadUrls(release) {
  const urls = {};
  for (const asset of release.assets ?? []) {
    for (const [kind, pattern] of Object.entries(KINDS)) {
      if (!urls[kind] && pattern.test(asset.name)) urls[kind] = asset.browser_download_url;
    }
  }
  return urls;
}

/// Remembered between requests, per isolate.
let remembered = null;

async function latestUrls() {
  if (remembered && Date.now() < remembered.until) return remembered.urls;
  const response = await fetch(API, {
    headers: { accept: "application/vnd.github+json", "user-agent": "dawcord-site" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const urls = downloadUrls(await response.json());
  if (!urls.installer) throw new Error("the latest release has no installer");
  remembered = { urls, until: Date.now() + FRESH_FOR };
  return urls;
}

export default {
  async fetch(request, env) {
    const kind = ROUTES[new URL(request.url).pathname];
    // Anything that is not a download is the site: let the assets answer, as they did before
    // this Worker existed.
    if (!kind) return env.ASSETS.fetch(request);
    try {
      const url = (await latestUrls())[kind];
      if (url) return Response.redirect(url, 302);
    } catch (error) {
      console.error(error);
    }
    // No release yet, or GitHub cannot be asked: the releases page still works.
    return Response.redirect(RELEASES, 302);
  },
};
