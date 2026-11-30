/* Stats: where the time goes, with the period before to compare against, records, and the
 * sessions. Everything is read from the local database. */

import { useEffect, useState } from "react";

import { api, message } from "../lib/api";
import { dayKey, dateLabel, duration, fromDayKey } from "../lib/format";
import { useT } from "../lib/i18n";
import { compare, hourLabel as hour, monthLabels, periodLabel, shortName, type Change } from "../lib/shareCard";
import { useModel, useToast } from "../lib/store";
import type { DayTotal, SessionSort, SessionsPage, StatsSummary } from "../lib/types";
import { Icon } from "../components/Brand";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Rack, RackBody, Seg } from "../components/Controls";
import { ShareDialog } from "./Share";

const RANGES = ["7", "30", "84", "365"] as const;
type Range = (typeof RANGES)[number];
/** The heatmap always shows twelve weeks, whatever the range above it. */
const HEAT_DAYS = 84;
const PAGE_SIZE = 50;

interface Bar {
  /** Local midnight of the first day in the bar. */
  ts: number;
  seconds: number;
}

/** Daily bars for the short ranges, weekly bars for the long ones. */
function bucket(days: DayTotal[], range: Range): Bar[] {
  const perBar = Number(range) <= 30 ? 1 : 7;
  const bars: Bar[] = [];
  for (let index = 0; index < days.length; index += perBar) {
    const slice = days.slice(index, index + perBar);
    bars.push({ ts: fromDayKey(slice[0].date), seconds: slice.reduce((sum, day) => sum + day.seconds, 0) });
  }
  return bars;
}

/** `N days`, or `1 day`. */
function daysLabel(count: number, t: ReturnType<typeof useT>): string {
  return count === 1 ? t("stats.oneDay") : t("stats.days", { n: count });
}


export function StatsPage() {
  const { boot, language } = useModel();
  const toast = useToast();
  const t = useT();
  const [range, setRange] = useState<Range>("7");
  const [daw, setDaw] = useState<string | null>(null);
  const [summary, setSummary] = useState<StatsSummary | null>(null);
  const [heat, setHeat] = useState<DayTotal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [text, setText] = useState("");
  const [sort, setSort] = useState<SessionSort>("newest");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [page, setPage] = useState<SessionsPage | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);

  const reload = () => setVersion((count) => count + 1);

  useEffect(() => {
    api.stats(Number(range), daw).then(
      (result) => {
        setSummary(result);
        setError(null);
      },
      (reason) => setError(message(reason)),
    );
  }, [range, daw, version]);

  useEffect(() => {
    api.stats(HEAT_DAYS, daw).then(
      (result) => setHeat(result.days),
      () => setHeat([]),
    );
  }, [daw, version]);

  // The search waits a moment, so one does not query on every letter.
  useEffect(() => {
    const timer = setTimeout(() => {
      api.sessions({ text: text.trim() || null, daw, sort, limit, offset: 0 }).then(setPage, (reason) => toast(message(reason), "danger"));
    }, 250);
    return () => clearTimeout(timer);
  }, [text, daw, sort, limit, version, toast]);

  if (error) {
    return (
      <div className="page">
        <p className="page__lead">{t("stats.lead")}</p>
        <p className="text-danger">{error}</p>
      </div>
    );
  }
  if (!summary) return null;

  const bars = bucket(summary.days, range);
  const longest = Math.max(1, ...bars.map((bar) => bar.seconds));

  // Twelve Monday-based columns, oldest first. Dates are calendar days, never fixed second steps.
  const now = new Date();
  const first = new Date(now);
  first.setDate(first.getDate() - 77 - ((first.getDay() + 6) % 7));
  const byDay = new Map(heat.map((day) => [day.date, day.seconds]));
  const cells = Array.from({ length: 84 }, (_, cell) => {
    const date = new Date(first);
    date.setDate(date.getDate() + cell);
    return { ts: date.getTime() / 1000, seconds: byDay.get(dayKey(date)) ?? 0 };
  });
  const busiest = Math.max(1, ...cells.map((cell) => cell.seconds));
  const level = (seconds: number) => (seconds === 0 ? 0 : seconds > busiest * 0.66 ? 4 : seconds > busiest * 0.33 ? 3 : seconds > busiest * 0.12 ? 2 : 1);
  // The grid says which days and which months it shows: every other weekday down the side,
  // each month under the week it starts in, and a ring on today.
  const weekday = (row: number) => {
    const date = new Date(first);
    date.setDate(date.getDate() + row);
    return date;
  };
  const months = monthLabels(
    Array.from({ length: 12 }, (_, column) => weekday(column * 7)),
    language,
  );
  const todayKey = dayKey(now);

  const hasTime = summary.totalSeconds > 0;
  const busiestHour = summary.hours.indexOf(Math.max(...summary.hours));
  const longestDay = summary.days.reduce((best, day) => (day.seconds > best.seconds ? day : best), summary.days[0]);
  const artOf = (name: string) => boot?.daws.find((entry) => entry.name === name)?.art;
  const sortOf = (column: "started" | "duration") =>
    column === "started"
      ? sort === "newest"
        ? "descending"
        : sort === "oldest"
          ? "ascending"
          : "none"
      : sort === "longest"
        ? "descending"
        : sort === "shortest"
          ? "ascending"
          : "none";

  const exportAs = async (format: "csv" | "json") => {
    try {
      const path = await api.exportStats(format, Number(range));
      if (path) toast(t("stats.exported", { format: format.toUpperCase() }));
    } catch (reason) {
      toast(message(reason), "danger");
    }
  };

  const importBackup = async () => {
    try {
      const report = await api.importStats();
      // Null is a cancelled dialog, not an empty backup.
      if (report) {
        toast(t("stats.imported", { imported: report.imported, skipped: report.skipped }));
        reload();
      }
    } catch (reason) {
      toast(message(reason), "danger");
    }
  };

  // A header that sorts by its column: the first click takes its natural order, the next one
  // turns it around, the one after that starts over.
  const sortButton = (label: string, column: "started" | "duration") => {
    const active = sortOf(column) !== "none";
    const descending = sortOf(column) === "descending";
    const natural: SessionSort = column === "started" ? "newest" : "longest";
    const reversed: SessionSort = column === "started" ? "oldest" : "shortest";
    return (
      <button
        type="button"
        className={`table__sort${active ? " table__sort--active" : ""}`}
        onClick={() => setSort(active && descending ? reversed : natural)}
      >
        {label}
        <span className="table__arrow" aria-hidden="true">
          {active ? (descending ? "↓" : "↑") : "↕"}
        </span>
      </button>
    );
  };

  return (
    <div className="page">
      <header className="page__head">
        <p className="page__eyebrow">{t("stats.eyebrow")}</p>
        <h1 className="page__title">{t("stats.title")}</h1>
        <p className="page__lead">{t("stats.lead")}</p>
      </header>

      <div className="page__actions">
        <Seg
          name="range"
          label={t("stats.range")}
          value={range}
          onChange={setRange}
          options={[
            { value: "7", label: t("stats.days", { n: 7 }) },
            { value: "30", label: t("stats.days", { n: 30 }) },
            { value: "84", label: t("stats.weeks", { n: 12 }) },
            { value: "365", label: t("stats.year") },
          ]}
        />
        {summary.daws.length > 1 ? (
          <Seg
            name="daw"
            label={t("stats.filter")}
            value={daw ?? ""}
            onChange={(value) => {
              setDaw(value || null);
              setLimit(PAGE_SIZE);
            }}
            options={[{ value: "", label: t("stats.allDaws") }, ...summary.daws.map((entry) => ({ value: entry.daw, label: entry.daw }))]}
          />
        ) : null}
      </div>

      <div className="page__actions">
        <button type="button" className="btn btn--primary" disabled={!hasTime} onClick={() => setSharing(true)}>
          <Icon name="share" className="icon--button" />
          {t("stats.share")}
        </button>
        <button type="button" className="btn" onClick={() => void exportAs("csv")}>
          <Icon name="download" className="icon--button" />
          {t("stats.exportCsv")}
        </button>
        <button type="button" className="btn" onClick={() => void exportAs("json")}>
          <Icon name="download" className="icon--button" />
          {t("stats.exportJson")}
        </button>
        <button type="button" className="btn" onClick={() => void importBackup()}>
          <Icon name="upload" className="icon--button" />
          {t("stats.import")}
        </button>
        <button type="button" className="btn btn--ghost btn--danger" onClick={() => setConfirming(true)}>
          {t("stats.clear")}
        </button>
      </div>

      <div className="kpis">
        <Kpi label={t("stats.total")} value={duration(summary.totalSeconds, t)} change={compare(summary.totalSeconds, summary.previous?.totalSeconds)} />
        <Kpi label={t("stats.activeTime")} value={duration(summary.activeSeconds, t)} change={compare(summary.activeSeconds, summary.previous?.activeSeconds)} />
        <Kpi label={t("stats.sessions")} value={String(summary.sessionCount)} change={compare(summary.sessionCount, summary.previous?.sessionCount)} />
        <Kpi label={t("stats.projects")} value={String(summary.projects.length)} change={compare(summary.projects.length, summary.previous?.projectCount)} />
      </div>

      <div className="stats-grid">
        <Rack title={t("stats.barsTitle")}>
          <RackBody>
            <div className="bars" role="img" aria-label={t("stats.barsLabel", { n: bars.length, best: duration(longest, t) })}>
              {bars.map((bar, index) => (
                <i
                  key={bar.ts}
                  data-today={index === bars.length - 1 || undefined}
                  style={{ height: Math.max(2, Math.round((bar.seconds / longest) * 118)) }}
                  title={`${dateLabel(bar.ts, language)} · ${duration(bar.seconds, t)}`}
                />
              ))}
            </div>
            <div className="axis">
              <span>{dateLabel(bars[0].ts, language)}</span>
              <span>{t("stats.today")}</span>
            </div>
          </RackBody>
        </Rack>
        <Rack title={t("stats.weeksTitle")}>
          <RackBody>
            <div className="heatmap">
              <div className="heatmap__days" aria-hidden="true">
                {[0, 2, 4].map((row) => (
                  <span key={row} style={{ gridRow: row + 1 }}>
                    {shortName(language, "weekday", weekday(row))}
                  </span>
                ))}
              </div>
              <div className="heat" role="img" aria-label={t("stats.heatLabel")}>
                {cells.map((cell) => (
                  <i
                    key={cell.ts}
                    data-level={level(cell.seconds) || undefined}
                    data-today={dayKey(new Date(cell.ts * 1000)) === todayKey || undefined}
                    title={`${dateLabel(cell.ts, language)} · ${cell.seconds ? duration(cell.seconds, t) : t("stats.none")}`}
                  />
                ))}
              </div>
              <div className="heatmap__months" aria-hidden="true">
                {months.map(({ column, label }) => (
                  <span key={column} style={{ gridColumn: column + 1 }}>
                    {label}
                  </span>
                ))}
              </div>
            </div>
          </RackBody>
        </Rack>
        <Rack title={t("stats.hoursTitle")} wide>
          <RackBody>
            <div className="hours" role="img" aria-label={t("stats.hoursLabel")}>
              <div className="hours__bars">
                {summary.hours.map((seconds, at) => (
                  <i
                    key={at}
                    data-empty={seconds === 0 || undefined}
                    style={{ height: Math.max(2, Math.round((seconds / Math.max(1, summary.hours[busiestHour])) * 80)) }}
                    title={`${hour(at)} · ${seconds ? duration(seconds, t) : t("stats.none")}`}
                  />
                ))}
              </div>
              <div className="hours__axis num" aria-hidden="true">
                {[0, 6, 12, 18, 24].map((at) => (
                  <span key={at}>{hour(at)}</span>
                ))}
              </div>
            </div>
          </RackBody>
        </Rack>
      </div>

      <Rack title={t("stats.recordsTitle")}>
        <RackBody>
          {hasTime ? (
            <div className="records">
              <Record label={t("stats.streak")} value={daysLabel(summary.streak.current, t)} />
              <Record label={t("stats.longestStreak")} value={daysLabel(summary.streak.longest, t)} />
              <Record label={t("stats.longestDay")} value={duration(longestDay.seconds, t)} note={dateLabel(fromDayKey(longestDay.date), language)} />
              <Record label={t("stats.longestSession")} value={duration(summary.longestSession?.seconds ?? 0, t)} note={summary.longestSession?.project} />
              <Record label={t("stats.busiestHour")} value={hour(busiestHour)} note={t("stats.hourSpan", { from: hour(busiestHour), to: hour(busiestHour + 1) })} />
            </div>
          ) : (
            <p className="text-muted">{t("stats.noRecords")}</p>
          )}
        </RackBody>
      </Rack>

      <div className="stats-grid">
        <Rack title={t("stats.projectsTitle")}>
          <RackBody>
            {summary.projects.length ? (
              summary.projects.map((project) => (
                <div className="bar-row" key={`${project.daw}:${project.project}`}>
                  <span className="bar-row__name" title={`${project.project} · ${project.daw}`}>
                    {project.project}
                  </span>
                  <span className="bar-row__track" aria-hidden="true">
                    <i style={{ width: `${Math.round((project.seconds / summary.projects[0].seconds) * 100)}%` }} />
                  </span>
                  <span className="num text-muted">{duration(project.seconds, t)}</span>
                </div>
              ))
            ) : (
              <p className="text-muted">{t("stats.none")}</p>
            )}
          </RackBody>
        </Rack>
        <Rack title={t("stats.dawsTitle")}>
          <RackBody>
            {summary.daws.length ? (
              summary.daws.map((entry) => (
                <div className="bar-row bar-row--icon" key={entry.daw}>
                  <span className="bar-row__name" title={entry.daw}>
                    {artOf(entry.daw) ? <img src={artOf(entry.daw)} alt="" /> : null}
                    <span className="bar-row__text">{entry.daw}</span>
                  </span>
                  <span className="bar-row__track" aria-hidden="true">
                    <i style={{ width: `${Math.round((entry.seconds / summary.daws[0].seconds) * 100)}%` }} />
                  </span>
                  <span className="num text-muted">{duration(entry.seconds, t)}</span>
                </div>
              ))
            ) : (
              <p className="text-muted">{t("stats.none")}</p>
            )}
          </RackBody>
        </Rack>
      </div>

      <Rack title={t("stats.sessionsTitle")} tools={page ? <span className="num text-faint">{t("stats.showing", { shown: page.rows.length, total: page.total })} · {t("stats.allTime")}</span> : null}>
        <RackBody>
          <div className="sessions__bar">
            <Icon name="search" />
            <input
              type="search"
              className="input sessions__search"
              aria-label={t("stats.search")}
              placeholder={t("stats.search")}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setLimit(PAGE_SIZE);
              }}
            />
          </div>
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">{t("stats.sessionsTitle")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("stats.project")}</th>
                  <th scope="col">{t("stats.daw")}</th>
                  <th scope="col" className="num" aria-sort={sortOf("started")}>
                    {sortButton(t("stats.started"), "started")}
                  </th>
                  <th scope="col" className="num" aria-sort={sortOf("duration")}>
                    {sortButton(t("stats.duration"), "duration")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {page?.rows.length ? (
                  page.rows.map((session) => (
                    <tr key={session.id}>
                      <td>{session.project}</td>
                      <td className="text-muted">{session.daw}</td>
                      <td className="num">{dateLabel(session.startedAt, language, true)}</td>
                      <td className="num">{duration(session.seconds, t)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="text-muted">
                      {t("stats.noSessions")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {page && page.rows.length < page.total ? (
            <button type="button" className="btn btn--ghost" onClick={() => setLimit((count) => count + PAGE_SIZE)}>
              {t("stats.showMore")}
            </button>
          ) : null}
        </RackBody>
      </Rack>

      {sharing ? <ShareDialog summary={summary} heat={heat} period={periodLabel(Number(range), t)} onClose={() => setSharing(false)} /> : null}
      {confirming ? (
        <ConfirmDialog
          title={t("stats.clearTitle")}
          confirmLabel={t("stats.clear")}
          onClose={() => setConfirming(false)}
          onConfirm={() => api.clearStats().then(reload).catch((reason) => toast(message(reason), "danger"))}
        >
          <p>{t("stats.clearBody")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

/** A figure with how it changed against the period before. */
function Kpi({ label, value, change }: { label: string; value: string; change: Change }) {
  const t = useT();
  const text =
    change.kind === "percent"
      ? t("stats.change", { change: `${change.value > 0 ? "+" : "−"}${Math.abs(change.value)}%` })
      : change.kind === "new"
        ? t("stats.newInPeriod")
        : change.kind === "same"
          ? t("stats.noChange")
          : null;
  const direction = change.kind === "percent" ? (change.value > 0 ? "up" : "down") : "flat";
  return (
    <div className="kpi">
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      {text ? (
        <span className="kpi__delta" data-direction={direction}>
          {text}
        </span>
      ) : null}
    </div>
  );
}

/** One record: a name, its value, and when or where it happened. */
function Record({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="record">
      <span className="record__label">{label}</span>
      <span className="record__value">{value}</span>
      {note ? (
        <span className="record__note" title={note}>
          {note}
        </span>
      ) : null}
    </div>
  );
}
