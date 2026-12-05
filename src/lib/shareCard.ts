/* The share card: one period's figures as a picture, drawn on a canvas in the colours of the
 * DAW in use or of another chosen for the card, and the same figures as a few lines of text.
 * Nothing leaves the computer here. */

import { MARK_D } from "../assets/brand/markPath";
import { duration } from "./format";
import type { Translate } from "./i18n";
import type { DayTotal, StatsSummary } from "./types";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/* The card keeps the app's dark palette whatever the theme on screen, so it reads the same
 * on Discord. Only the accents follow the DAW. */
const BACKGROUND = "#15191e";
const PANEL = "#242a32";
const TEXT = "#eef1f4";
const MUTED = "#b3bcc6";
const FAINT = "#93a0ad";
const FONT = '"IBM Plex Sans", "Segoe UI", sans-serif';
const BRAND = '"Poppins", "Segoe UI", sans-serif';

/** What the comparison with the period before says. */
export type Change =
  | { kind: "percent"; value: number }
  | { kind: "new" }
  | { kind: "same" }
  /** There is no earlier period to compare with. */
  | { kind: "none" };

export function compare(now: number, before: number | null | undefined): Change {
  if (before === null || before === undefined) return { kind: "none" };
  if (before === 0) return now === 0 ? { kind: "same" } : { kind: "new" };
  const value = Math.round(((now - before) / before) * 100);
  return value === 0 ? { kind: "same" } : { kind: "percent", value };
}

/** "last 7 days", "last 12 weeks", "last year". */
export function periodLabel(rangeDays: number, t: Translate): string {
  if (rangeDays === 365) return t("stats.lastYear");
  if (rangeDays > 30) return t("stats.lastWeeks", { n: Math.round(rangeDays / 7) });
  return t("stats.lastDays", { n: rangeDays });
}

/** The figures as a few lines, ready to paste into a post. */
export function shareText(summary: StatsSummary, period: string, t: Translate): string {
  const top = summary.projects[0];
  const lines = [
    t("stats.textHeader", { period }),
    t("stats.textLine", {
      time: duration(summary.totalSeconds, t),
      sessions: summary.sessionCount,
      projects: summary.projects.length,
    }),
  ];
  if (top) lines.push(t("stats.textTop", { project: top.project, time: duration(top.seconds, t) }));
  if (summary.streak.current > 1) lines.push(t("stats.cardStreak", { n: summary.streak.current }));
  return lines.join("\n");
}

/** `09:00`, `23:00`, and `00:00` for the midnight after a day. */
export function hourLabel(value: number): string {
  return `${String(((value % 24) + 24) % 24).padStart(2, "0")}:00`;
}

export interface CardInput {
  summary: StatsSummary;
  /** Eighty-four days ending today, for the heatmap. */
  heat: DayTotal[];
  period: string;
  accent: string;
  accent2: string;
  /** The picture large and faint behind everything: the artwork of the DAW the card wears, or
   *  one of the user's own. Null when the card wears DAWcord's: the brand mark takes its place. */
  art: string | null;
  /** The artwork of the DAW of the project that got the most time, or null. */
  topArt: string | null;
  site: string;
  t: Translate;
  language: "en" | "it";
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image not loaded"));
    image.src = source;
  });
}

/** Cuts a name to the width it has, with an ellipsis. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** The Monday of the week a date is in. */
function monday(date: Date): Date {
  const result = new Date(date);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}

/** `2026-11-29`, the key the engine stores per-day totals under. */
function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export const shortName = (language: "en" | "it", part: "weekday" | "month", date: Date) =>
  new Intl.DateTimeFormat(language === "it" ? "it-IT" : "en-GB", { [part]: "short" }).format(date);

/** Which months a twelve-week grid covers: the column where each one starts and its short
 *  name. When two would sit side by side, the month with more weeks ahead is the one named. */
export function monthLabels(mondays: Date[], language: "en" | "it"): { column: number; label: string }[] {
  const columns: number[] = [];
  mondays.forEach((date, column) => {
    if (column === 0 || date.getMonth() !== mondays[column - 1].getMonth()) columns.push(column);
  });
  const kept: number[] = [];
  for (const column of columns) {
    const previous = kept.at(-1);
    if (previous !== undefined && column - previous < 2) {
      // Side by side. Keep the later month unless an earlier one is already two columns back.
      if (kept.length === 1) kept.pop();
      else continue;
    }
    kept.push(column);
  }
  return kept.map((column) => ({ column, label: shortName(language, "month", mondays[column]) }));
}

/** Draws the card on a canvas. Waits for the fonts and the artwork, so it is complete. */
export async function drawCard(canvas: HTMLCanvasElement, input: CardInput): Promise<void> {
  await document.fonts.ready;
  const load = (source: string | null) => (source ? loadImage(source).catch(() => null) : Promise.resolve(null));
  const [art, topArt] = await Promise.all([load(input.art), load(input.topArt)]);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("this window cannot draw");
  const { summary, accent, accent2, t, language } = input;
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  ctx.clearRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Background, with the DAW's colour glowing from the left, behind the headline.
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const glow = ctx.createRadialGradient(300, 320, 0, 300, 320, 620);
  glow.addColorStop(0, `${accent}3d`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // The picture itself, large and faint behind the headline on the left: the one the card wears,
  // DAWcord's mark or the user's own. It bleeds off the bottom, so it reads as a backdrop. One
  // that is not square keeps its shape, inside the same square.
  ctx.save();
  ctx.globalAlpha = 0.15;
  if (art) {
    const fit = Math.min(650 / art.width, 650 / art.height);
    const width = art.width * fit;
    const height = art.height * fit;
    ctx.drawImage(art, 16 + (650 - width) / 2, 26 + (650 - height) / 2, width, height);
  } else {
    ctx.translate(50, 110);
    ctx.scale(560 / 180, 640 / 208);
    ctx.fillStyle = accent;
    ctx.fill(new Path2D(MARK_D));
  }
  ctx.restore();
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, CARD_WIDTH, 6);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Wordmark: the mark and the name.
  ctx.save();
  ctx.translate(64, 40);
  ctx.scale(28 / 180, 32 / 208);
  ctx.fillStyle = accent;
  ctx.fill(new Path2D(MARK_D));
  ctx.restore();
  ctx.font = `700 28px ${BRAND}`;
  ctx.fillStyle = TEXT;
  ctx.fillText("DAW", 106, 70);
  ctx.fillStyle = MUTED;
  ctx.font = `500 28px ${BRAND}`;
  ctx.fillText("cord", 106 + ctx.measureText("DAW").width, 70);

  ctx.font = `500 22px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(input.period, 64, 122);

  // The headline: the time in the studio, as large as it fits.
  const time = duration(summary.totalSeconds, t);
  let size = 128;
  ctx.font = `600 ${size}px ${FONT}`;
  while (size > 48 && ctx.measureText(time).width > 680) {
    size -= 8;
    ctx.font = `600 ${size}px ${FONT}`;
  }
  ctx.fillStyle = TEXT;
  ctx.fillText(time, 58, 270);
  ctx.font = `500 30px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(t("stats.cardInStudio"), 64, 316);

  // Three figures in a row.
  const figures: [string, string][] = [
    [String(summary.sessionCount), t("stats.sessions")],
    [String(summary.projects.length), t("stats.projects")],
    [String(summary.streak.current), t("stats.streak")],
  ];
  figures.forEach(([value, label], index) => {
    const x = 64 + index * 190;
    ctx.font = `600 44px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(value, x, 400);
    ctx.font = `600 17px ${FONT}`;
    ctx.fillStyle = FAINT;
    ctx.fillText(label.toUpperCase(), x, 430);
  });

  // The project that got the most time, with its DAW's artwork.
  const top = summary.projects[0];
  if (topArt) {
    ctx.beginPath();
    ctx.roundRect(64, 476, 64, 64, 14);
    ctx.save();
    ctx.clip();
    ctx.drawImage(topArt, 64, 476, 64, 64);
    ctx.restore();
  }
  const textX = topArt ? 148 : 64;
  ctx.font = `600 17px ${FONT}`;
  ctx.fillStyle = FAINT;
  ctx.fillText(t("stats.cardTopProject").toUpperCase(), textX, 494);
  ctx.font = `500 30px ${FONT}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(top ? fit(ctx, top.project, 430) : t("stats.none"), textX, 532);

  // ---- The right side: the last twelve weeks, then the hours of the day ----------------------

  const columns = 12;
  const cell = 20;
  const step = 25;
  const gridWidth = columns * step - 5;
  const gridX = CARD_WIDTH - 64 - gridWidth;
  const gridY = 150;
  const gridBottom = gridY + 7 * step - 5;

  // Twelve Monday-based columns, oldest first, looked up by calendar day.
  const byDay = new Map(input.heat.map((day) => [day.date, day.seconds]));
  const today = new Date();
  const todayKey = dayKey(today);
  const first = monday(today);
  first.setDate(first.getDate() - 77);
  const days = Array.from({ length: 84 }, (_, index) => {
    const date = new Date(first);
    date.setDate(date.getDate() + index);
    const key = dayKey(date);
    return { date, key, seconds: byDay.get(key) ?? 0 };
  });
  const busiest = Math.max(1, ...days.map((day) => day.seconds));

  ctx.font = `600 17px ${FONT}`;
  ctx.fillStyle = FAINT;
  ctx.fillText(t("stats.weeksTitle").toUpperCase(), gridX - 52, gridY - 20);
  // Every other day of the week, named along the left of the grid.
  ctx.textAlign = "right";
  ctx.font = `500 15px ${FONT}`;
  ctx.fillStyle = MUTED;
  [0, 2, 4].forEach((row) => {
    const name = shortName(language, "weekday", days[row].date);
    ctx.fillText(name, gridX - 12, gridY + row * step + cell / 2 + 5);
  });
  ctx.textAlign = "left";
  // The month under the first week of each month, so the grid says which months these are.
  const mondays = days.filter((_, index) => index % 7 === 0).map((day) => day.date);
  ctx.fillStyle = MUTED;
  ctx.font = `500 16px ${FONT}`;
  for (const { column, label } of monthLabels(mondays, language)) {
    ctx.fillText(label, gridX + column * step + 1, gridBottom + 24);
  }

  days.forEach((day, index) => {
    const share = day.seconds / busiest;
    const x = gridX + Math.floor(index / 7) * step;
    const y = gridY + (index % 7) * step;
    ctx.beginPath();
    ctx.roundRect(x, y, cell, cell, 5);
    ctx.fillStyle = day.seconds === 0 ? PANEL : share > 0.66 ? accent : share > 0.33 ? `${accent}cc` : `${accent}80`;
    ctx.fill();
    // Today, ringed.
    if (day.key === todayKey) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = TEXT;
      ctx.stroke();
    }
  });

  // The hours of the day, from midnight to midnight, with the times written out.
  const stripX = gridX;
  const stripY = 412;
  const stripHeight = 68;
  const slot = gridWidth / 24;
  const most = Math.max(1, ...summary.hours);
  const busiestHour = summary.hours.indexOf(Math.max(...summary.hours));
  const guides = [6, 12, 18];

  ctx.font = `600 17px ${FONT}`;
  ctx.fillStyle = FAINT;
  ctx.fillText(t("stats.hoursTitle").toUpperCase(), stripX - 52, stripY - 20);

  // Quarter-day guides and a baseline, so each bar has a time under it.
  ctx.strokeStyle = PANEL;
  ctx.lineWidth = 1;
  for (const hour of guides) {
    const x = Math.round(stripX + hour * slot) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, stripY - 6);
    ctx.lineTo(x, stripY + stripHeight);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(stripX, stripY + stripHeight + 0.5);
  ctx.lineTo(stripX + gridWidth, stripY + stripHeight + 0.5);
  ctx.stroke();

  summary.hours.forEach((seconds, hour) => {
    const height = Math.max(3, Math.round((seconds / most) * stripHeight));
    const busy = seconds > 0 && hour === busiestHour;
    ctx.fillStyle = seconds === 0 ? PANEL : busy ? accent : accent2;
    ctx.beginPath();
    const width = Math.max(2, Math.floor(slot) - 3 - (guides.includes(hour) ? 1 : 0));
    ctx.roundRect(stripX + hour * slot + 1, stripY + stripHeight - height, width, height, busy ? 3 : 2);
    ctx.fill();
  });

  ctx.font = `500 15px ${FONT}`;
  ctx.fillStyle = MUTED;
  const marks = [0, 6, 12, 18, 24];
  marks.forEach((hour, index) => {
    ctx.textAlign = index === 0 ? "left" : index === marks.length - 1 ? "right" : "center";
    const x = stripX + hour * slot;
    // The day ends at midnight: written 24:00, so the two ends do not read the same.
    const label = index === marks.length - 1 ? "24:00" : hourLabel(hour);
    ctx.fillText(label, index === 0 ? x : index === marks.length - 1 ? x - 1 : x + 3, stripY + stripHeight + 24);
  });
  ctx.textAlign = "left";

  // The hour with the most time, named, in the colour of its bar.
  if (summary.hours[busiestHour] > 0) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(stripX, 536, 12, 12, 3);
    ctx.fill();
    const span = t("stats.cardHourSpan", { from: hourLabel(busiestHour), to: hourLabel(busiestHour + 1) });
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText(t("stats.cardBusiest", { span }), stripX + 20, 548);
  }

  ctx.font = `500 20px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "right";
  ctx.fillText(input.site, CARD_WIDTH - 64, 590);
  ctx.textAlign = "left";
}
