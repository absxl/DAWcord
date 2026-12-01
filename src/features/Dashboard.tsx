/* Dashboard: what Discord shows right now, and the controls that change it. */

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { api } from "../lib/api";
import { MAX_CUSTOM_STATUSES, PRESETS } from "../lib/constants";
import { clock, dateLabel, duration } from "../lib/format";
import { localizedStatus, useT } from "../lib/i18n";
import { useActions, useModel, useToast } from "../lib/store";
import type { StatsSummary, TransportMode } from "../lib/types";
import { BrandMark, Icon, Led } from "../components/Brand";
import { Caps, Meter, Rack, RackBody, Seg } from "../components/Controls";
import { PreviewRack } from "../components/DiscordCard";

type Report = (error: string | null) => void;

/** Totals for the clock strip: today and the last seven days. Refreshed every minute. */
function useWeekTotals(projectKey: string) {
  const [summary, setSummary] = useState<StatsSummary | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.stats(7).then((value) => alive && setSummary(value)).catch(() => undefined);
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [projectKey]);
  return { today: summary?.days.at(-1)?.seconds ?? 0, week: summary?.totalSeconds ?? 0 };
}

// The live session clock, top right of the Dashboard.
function SessionClock({ report }: { report: Report }) {
  const { snapshot, navigate, language } = useModel();
  const actions = useActions();
  const t = useT();
  const totals = useWeekTotals(snapshot?.daw ? `${snapshot.daw.id}:${snapshot.daw.project}` : "none");
  if (!snapshot) return null;
  const { session } = snapshot;
  return (
    <div className="session" role="group" aria-label={t("dash.sessionTitle")}>
      <div className="session__row">
        <p className="session__time num">{clock(session.seconds)}</p>
        <button
          type="button"
          className="btn btn--ghost btn--icon"
          aria-label={t("dash.reset")}
          title={t("dash.reset")}
          disabled={session.startedAt === null}
          onClick={() => void actions.resetTimer().then(report)}
        >
          <Icon name="reset" className="icon--button" />
        </button>
      </div>
      <p className="session__meta">
        <span>{session.startedAt !== null ? t("dash.since", { time: dateLabel(session.startedAt, language, true) }) : t("dash.noSession")}</span>
        <span className="num">
          {t("stats.today")} {duration(totals.today, t)} · {t("stats.thisWeek")} {duration(totals.week, t)}
        </span>
        <button type="button" className="link" onClick={() => navigate("stats")}>
          {t("stats.open")}
          <Icon name="arrow-right" className="icon--button" />
        </button>
      </p>
    </div>
  );
}

function NowRack({ report }: { report: Report }) {
  const { settings, snapshot, level } = useModel();
  const actions = useActions();
  const t = useT();
  if (!settings || !snapshot) return null;
  const daw = snapshot.daw;
  const transport = snapshot.transport;
  const autoUsable = transport.autoAvailable || settings.presence.transport === "auto";

  let identity: ReactNode;
  if (daw) {
    identity = (
      <div className="now">
        <img className="now__art" src={daw.art} alt="" />
        <div>
          <p className="now__name">{daw.fileName ?? daw.project}</p>
          <p className="now__meta">
            <span>{daw.name}</span>
            <span>{daw.vendor}</span>
          </p>
        </div>
      </div>
    );
  } else {
    identity = (
      <div className="now">
        <span className="now__placeholder">
          <BrandMark className="now__mark" />
        </span>
        <div>
          <p className="now__name">{t("dash.waiting")}</p>
          <p className="now__meta">{t("dash.waitingHint")}</p>
        </div>
      </div>
    );
  }

  return (
    <Rack
      title={t("dash.nowTitle")}
      tools={
        daw ? (
          <>
            <Led kind="live" on />
            <span>{t("dash.detected")}</span>
          </>
        ) : undefined
      }
    >
      <RackBody>
        <div className="now-row">
          {identity}
          <div className="now__controls">
            <div className="control control--transport">
              <Caps id="transport-label">{t("dash.transport")}</Caps>
              <Seg
                name="transport"
                label={t("dash.transport")}
                value={settings.presence.transport}
                onChange={(mode) => void actions.setTransport(mode as TransportMode).then(report)}
                options={[
                  { value: "playing", label: t("transport.playing"), icon: "play" },
                  { value: "auto", label: t("transport.auto"), icon: "sparkle", disabled: !autoUsable, describedBy: "auto-help" },
                  { value: "idle", label: t("transport.idle"), icon: "pause" },
                ]}
              />
              <Meter level={level} label={t("dash.meterLabel", { level: Math.round(level * 100) })} />
            </div>
            <div className="control">
              <label className="caps" htmlFor="activity" id="activity-label">
                {t("dash.activity")}
              </label>
              <input
                type="checkbox"
                className="switch"
                id="activity"
                checked={settings.presence.enabled}
                aria-labelledby="activity-label"
                onChange={(event) => void actions.setPresenceEnabled(event.target.checked).then(report)}
              />
            </div>
          </div>
        </div>
        <p className="field__hint" id="auto-help" style={{ marginTop: 12 }}>
          {transport.autoAvailable ? t("transport.autoHint", { minutes: transport.idleMinutes }) : t("transport.autoUnavailable")}
        </p>
      </RackBody>
    </Rack>
  );
}

/** One status pad: a preset, or a custom status that can be removed. */
function StatusPad({ name, removable, selected, choose, remove }: { name: string; removable: boolean; selected: boolean; choose: () => void; remove: () => void }) {
  const t = useT();
  const pad = (
    <label className="pad">
      <input type="radio" className="visually-hidden" name="status" value={name} checked={selected} onChange={choose} />
      <Led on={selected} />
      <span className="pad__label">{localizedStatus(name, t)}</span>
    </label>
  );
  if (!removable) return pad;
  return (
    <div className="pad__item">
      {pad}
      <button type="button" className="pad__remove" aria-label={t("presence.removeStatus", { name })} onClick={remove}>
        <Icon name="close" className="icon--button" />
      </button>
    </div>
  );
}

function StatusRack({ report }: { report: Report }) {
  const { boot, settings } = useModel();
  const actions = useActions();
  const toast = useToast();
  const t = useT();
  const [adding, setAdding] = useState(false);
  if (!boot || !settings) return null;
  const presence = settings.presence;
  const presets = boot.presets.length ? boot.presets : PRESETS;

  // The engine answers with a reason when a custom status cannot be added.
  const add = (error: string | null) => {
    if (!error) setAdding(false);
    else if (error === "full" || error === "duplicate" || error === "empty") toast(t("presence.statusRejected"), "danger");
    else report(error);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("status") as HTMLInputElement;
    void actions.addCustomStatus(input.value).then(add);
  };

  return (
    <Rack title={t("dash.statusTitle")} wide>
      <RackBody>
        <div className="pads" role="radiogroup" aria-label={t("dash.statusTitle")}>
          {presets.map((name) => (
            <StatusPad key={name} name={name} removable={false} selected={name === presence.status} choose={() => void actions.setStatus(name).then(report)} remove={() => undefined} />
          ))}
          {presence.customStatuses.map((name) => (
            <StatusPad key={name} name={name} removable selected={name === presence.status} choose={() => void actions.setStatus(name).then(report)} remove={() => void actions.removeCustomStatus(name).then(report)} />
          ))}
          {adding ? (
            <form className="pad pad--form" onSubmit={submit}>
              <input className="input" name="status" aria-label={t("presence.newStatus")} placeholder={t("presence.newStatus")} maxLength={40} autoComplete="off" autoFocus />
              <button type="submit" className="btn btn--primary">
                {t("common.add")}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setAdding(false)}>
                {t("common.cancel")}
              </button>
            </form>
          ) : presence.customStatuses.length < MAX_CUSTOM_STATUSES ? (
            <button type="button" className="pad pad--add" onClick={() => setAdding(true)}>
              <Icon name="plus" className="icon--button" />
              <span className="pad__label">{t("presence.addStatus")}</span>
            </button>
          ) : (
            <p className="field__hint" style={{ alignSelf: "center" }}>
              {t("presence.customFull")}
            </p>
          )}
        </div>
      </RackBody>
    </Rack>
  );
}

export function Dashboard() {
  const t = useT();
  const toast = useToast();
  const report: Report = (error) => error && toast(error, "danger");
  return (
    <div className="page">
      <header className="page__head page__head--split">
        <div>
          <p className="page__eyebrow">{t("dash.eyebrow")}</p>
          <h1 className="page__title">{t("dash.title")}</h1>
          <p className="page__lead">{t("dash.lead")}</p>
        </div>
        <SessionClock report={report} />
      </header>
      <div className="dash">
        <NowRack report={report} />
        <StatusRack report={report} />
        <aside className="dash__side">
          <PreviewRack showLink />
        </aside>
      </div>
    </div>
  );
}
