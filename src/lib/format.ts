/* Numbers on screen: timers, durations, dates. All in the UI language. */

import type { Translate } from "./i18n";

const pad2 = (value: number) => String(value).padStart(2, "0");

/** 3723 -> "1:02:03", 100 -> "1:40". Like Discord's own elapsed display. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(secs)}` : `${minutes}:${pad2(secs)}`;
}

/** 8040 -> "2h 14m", 2700 -> "45m", 30 -> "30s". */
export function duration(seconds: number, t: Translate): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return t("units.hoursMinutes", { h: hours, m: minutes });
  if (minutes > 0) return t("units.minutes", { m: minutes });
  return t("units.seconds", { s: total });
}

/** Short local date, with the time of day when `withTime`. */
export function dateLabel(timestamp: number, language: "en" | "it", withTime = false): string {
  const locale = language === "it" ? "it-IT" : "en-GB";
  const options: Intl.DateTimeFormatOptions = withTime
    ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }
    : { weekday: "short", day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(locale, options).format(new Date(timestamp * 1000));
}

/** A local calendar day as `YYYY-MM-DD`, the key the engine stores per-day totals under. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Local midnight of a `YYYY-MM-DD` day, as a Unix time. */
export function fromDayKey(key: string): number {
  return new Date(`${key}T00:00:00`).getTime() / 1000;
}
