import { describe, expect, it } from "vitest";
import { downloadUrls, releaseSummary } from "./site-worker.js";

const SAMPLE_RELEASE = {
  tag_name: "v2.0.2",
  assets: [
    {
      name: "DAWcord_2.0.2_x64-setup.exe",
      size: 3565158,
      browser_download_url: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-setup.exe",
    },
    {
      name: "DAWcord_2.0.2_x64-portable.exe",
      size: 8493465,
      browser_download_url: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-portable.exe",
    },
    {
      name: "latest.json",
      size: 512,
      browser_download_url: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/latest.json",
    },
  ],
};

describe("site-worker release helpers", () => {
  it("extracts version, tag, filenames, sizes, and URLs", () => {
    const summary = releaseSummary(SAMPLE_RELEASE);
    expect(summary.tag).toBe("v2.0.2");
    expect(summary.version).toBe("2.0.2");
    expect(summary.assets.installer).toEqual({
      name: "DAWcord_2.0.2_x64-setup.exe",
      size: 3565158,
      url: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-setup.exe",
    });
    expect(summary.assets.portable).toEqual({
      name: "DAWcord_2.0.2_x64-portable.exe",
      size: 8493465,
      url: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-portable.exe",
    });
  });

  it("keeps downloadUrls backwards compatible", () => {
    expect(downloadUrls(SAMPLE_RELEASE)).toEqual({
      installer: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-setup.exe",
      portable: "https://github.com/absxl/DAWcord/releases/download/v2.0.2/DAWcord_2.0.2_x64-portable.exe",
    });
  });

  it("handles missing or malformed releases gracefully", () => {
    expect(releaseSummary(null)).toEqual({ tag: "", version: "", assets: {} });
    expect(downloadUrls({ assets: [] })).toEqual({});
  });
});
