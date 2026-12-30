import { afterEach, describe, expect, it, vi } from "vitest";
import { manifestSummary } from "./site-worker.js";

const GITHUB = "https://github.com/absxl/DAWcord";
const MANIFEST = `${GITHUB}/releases/latest/download/latest.json`;
const RELEASES = `${GITHUB}/releases/latest`;
const INSTALLER = `${GITHUB}/releases/download/v2.2.1/DAWcord_2.2.1_x64-setup.exe`;
const PORTABLE = `${GITHUB}/releases/download/v2.2.1/DAWcord_2.2.1_x64-portable.exe`;

const SAMPLE_MANIFEST = {
  version: "2.2.1",
  pub_date: "2026-12-29T21:17:26.370Z",
  platforms: {
    "windows-x86_64": {
      signature: "dW50cnVzdGVkIGNvbW1lbnQ6",
      url: INSTALLER,
    },
  },
  notes: "### Added",
};

describe("site-worker manifest helpers", () => {
  it("reads the tag, the version and the installer from an updater manifest", () => {
    expect(manifestSummary(SAMPLE_MANIFEST)).toEqual({
      tag: "v2.2.1",
      version: "2.2.1",
      assets: {
        installer: { name: "DAWcord_2.2.1_x64-setup.exe", url: INSTALLER },
        portable: { name: "DAWcord_2.2.1_x64-portable.exe", url: PORTABLE },
      },
    });
  });

  it("handles missing or malformed manifests gracefully", () => {
    expect(manifestSummary(null)).toEqual({ tag: "", version: "", assets: {} });
    expect(manifestSummary({ version: "2.2.1" })).toEqual({ tag: "", version: "2.2.1", assets: {} });
    // Whatever the manifest calls it, a file that is not the installer is not one.
    const other = { platforms: { "windows-x86_64": { url: `${GITHUB}/releases/download/v2.2.1/other.exe` } } };
    expect(manifestSummary(other).assets).toEqual({});
  });
});

const SITE = "https://dawcord.carletti.work";
const ENV = { ASSETS: { fetch: async (request) => new Response(`asset ${new URL(request.url).pathname}`) } };

/** A fresh copy of the Worker, so nothing it remembered in an earlier test carries over, in
 *  front of a GitHub that answers from this test alone: from the manifest, or not at all. */
async function start({ manifest = SAMPLE_MANIFEST, sizes = {}, down = false } = {}) {
  const state = { down };
  const asked = [];
  vi.resetModules();
  vi.stubGlobal("fetch", async (input, init) => {
    asked.push(`${init?.method ?? "GET"} ${input}`);
    if (state.down) return new Response(null, { status: 500 });
    if (input === MANIFEST) return Response.json(manifest);
    const size = sizes[input];
    return size ? new Response(null, { headers: { "content-length": String(size) } }) : new Response(null, { status: 404 });
  });
  const worker = (await import("./site-worker.js")).default;
  const get = (path) => worker.fetch(new Request(SITE + path), ENV);
  return {
    get,
    asked,
    setDown: (down) => {
      state.down = down;
    },
    redirect: async (path) => {
      const response = await get(path);
      return [response.status, response.headers.get("location")];
    },
  };
}

describe("site-worker routes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("sends each download to the file of the newest release, asking GitHub once", async () => {
    const { redirect, asked } = await start();
    expect(await redirect("/download")).toEqual([302, INSTALLER]);
    expect(await redirect("/download/installer")).toEqual([302, INSTALLER]);
    expect(await redirect("/download/portable")).toEqual([302, PORTABLE]);
    // Read once and remembered, and never held up by a question about a file's size.
    expect(asked).toEqual([`GET ${MANIFEST}`]);
  });

  it("tells the page the version, the file names and their sizes, once per release", async () => {
    const { get, asked } = await start({ sizes: { [INSTALLER]: 3480734, [PORTABLE]: 8216576 } });
    expect(await (await get("/api/latest")).json()).toEqual({
      tag: "v2.2.1",
      version: "2.2.1",
      assets: {
        installer: { name: "DAWcord_2.2.1_x64-setup.exe", size: 3480734 },
        portable: { name: "DAWcord_2.2.1_x64-portable.exe", size: 8216576 },
      },
    });
    await get("/api/latest");
    expect(asked).toHaveLength(3);
  });

  it("leaves a size out when GitHub will not say, so the page keeps its own", async () => {
    const { get } = await start();
    const { assets } = await (await get("/api/latest")).json();
    expect(assets.installer.name).toBe("DAWcord_2.2.1_x64-setup.exe");
    expect(assets.installer.size).toBeNull();
  });

  it("falls back to the releases page while GitHub cannot be asked", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { get, redirect } = await start({ down: true });
    expect(await redirect("/download/installer")).toEqual([302, RELEASES]);
    expect((await get("/api/latest")).status).toBe(502);
  });

  it("keeps to the last release it was told while GitHub cannot be asked", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { get, redirect, setDown, asked } = await start();
    expect(await redirect("/download/installer")).toEqual([302, INSTALLER]);
    setDown(true);
    // Ten minutes later it asks again, is refused, and still has the file.
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    expect(await redirect("/download/installer")).toEqual([302, INSTALLER]);
    expect(asked).toEqual([`GET ${MANIFEST}`, `GET ${MANIFEST}`]);
    expect((await get("/api/latest")).status).toBe(200);
  });

  it("leaves everything that is not a download to the assets", async () => {
    const { get } = await start();
    expect(await (await get("/guide")).text()).toBe("asset /guide");
  });
});
