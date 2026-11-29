import { describe, expect, it } from "vitest";

import { translate } from "./i18n";
import { compare, hourLabel, monthLabels, periodLabel, shareText } from "./shareCard";
import type { StatsSummary } from "./types";

const t = translate("en");

const summary = {
  rangeDays: 7,
  totalSeconds: 52_200,
  activeSeconds: 40_000,
  sessionCount: 23,
  projects: [
    { daw: "FL Studio", project: "mezzanote.flp", seconds: 32_700, activeSeconds: 30_000, sessions: 12 },
    { daw: "Ableton Live", project: "Sketch", seconds: 19_500, activeSeconds: 10_000, sessions: 11 },
  ],
  streak: { current: 5, longest: 9 },
} as StatsSummary;

describe("comparing with the period before", () => {
  it("gives the change in percent, rounded", () => {
    expect(compare(120, 100)).toEqual({ kind: "percent", value: 20 });
    expect(compare(90, 100)).toEqual({ kind: "percent", value: -10 });
  });

  it("calls a figure new when there was nothing before", () => {
    expect(compare(5, 0)).toEqual({ kind: "new" });
    expect(compare(0, 0)).toEqual({ kind: "same" });
  });

  it("says nothing when there is no earlier period", () => {
    expect(compare(5, null)).toEqual({ kind: "none" });
    expect(compare(5, undefined)).toEqual({ kind: "none" });
  });
});

describe("the share text", () => {
  it("names the period", () => {
    expect(periodLabel(7, t)).toBe("last 7 days");
    expect(periodLabel(84, t)).toBe("last 12 weeks");
    expect(periodLabel(365, t)).toBe("last year");
  });

  it("recaps the figures in a few lines", () => {
    expect(shareText(summary, "last 7 days", t)).toBe(
      [
        "In the studio, last 7 days (DAWcord)",
        "14h 30m across 23 sessions, 2 projects",
        "Top project: mezzanote.flp (9h 5m)",
        "5-day streak",
      ].join("\n"),
    );
  });

  it("leaves the streak out when there is none worth mentioning", () => {
    expect(shareText({ ...summary, streak: { current: 1, longest: 1 } }, "last 7 days", t).split("\n")).toHaveLength(3);
  });
});

describe("the months under a twelve-week grid", () => {
  const mondays = (start: string) => {
    const [year, month, day] = start.split("-").map(Number);
    return Array.from({ length: 12 }, (_, column) => {
      const date = new Date(year, month - 1, day + 7 * column);
      return date;
    });
  };

  it("names the first column and every month change", () => {
    // Mondays from 15 September 2025: October starts in column 3, November in column 7.
    const labels = monthLabels(mondays("2025-09-15"), "en");
    expect(labels).toEqual([
      { column: 0, label: "Sept" },
      { column: 3, label: "Oct" },
      { column: 7, label: "Nov" },
      { column: 11, label: "Dec" },
    ]);
  });

  it("lets the month with more weeks ahead win when two sit side by side", () => {
    // The first column is the last week of October: November gets the name.
    expect(monthLabels(mondays("2025-10-27"), "en")[0]).toEqual({ column: 1, label: "Nov" });
    // A December of one week, then January, February and March as usual.
    expect(monthLabels(mondays("2025-12-29"), "en")).toEqual([
      { column: 1, label: "Jan" },
      { column: 5, label: "Feb" },
      { column: 9, label: "Mar" },
    ]);
  });

  it("speaks the interface language", () => {
    expect(monthLabels(mondays("2025-09-15"), "it").map((entry) => entry.label)).toEqual(["set", "ott", "nov", "dic"]);
  });
});

describe("hours on the card", () => {
  it("are written around the clock, midnight after a day included", () => {
    expect(hourLabel(9)).toBe("09:00");
    expect(hourLabel(23)).toBe("23:00");
    expect(hourLabel(24)).toBe("00:00");
  });
});
