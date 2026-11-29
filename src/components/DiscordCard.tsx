import { useEffect, useState } from "react";

import type { Snapshot } from "../lib/types";
import { useModel } from "../lib/store";
import { useT } from "../lib/i18n";
import { clock } from "../lib/format";
import { Led } from "./Brand";
import { Icon } from "./Brand";

/** A ticking elapsed time since `start`, updated once a second. */
function useElapsed(start: number | null): number | null {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return start === null ? null : now - start;
}

/** A replica of the Discord Rich Presence block, in Discord's own palette. */
export function DiscordCard({ snapshot }: { snapshot: Snapshot }) {
  const t = useT();
  const daw = snapshot.daw;
  const activity = snapshot.presence.activity;
  const elapsed = useElapsed(activity?.start ?? null);
  const art = daw?.art ?? "";

  let empty: string | null = null;
  if (!daw) empty = t("preview.noDaw");
  else if (!snapshot.presence.enabled) empty = t("preview.off");

  return (
    <div className="dc">
      <div className="dc__section">{t("preview.section")}</div>
      {empty || !daw || !activity ? (
        <div className="dc__empty">{empty ?? t("preview.noDaw")}</div>
      ) : (
        <>
          <div className="dc__card">
            <img className="dc__art" src={art} alt="" />
            <div>
              <div className="dc__details">{activity.details}</div>
              <div className="dc__state">{activity.state}</div>
              {elapsed !== null ? (
                <div className="dc__time">
                  <span className="dc__small">
                    <Icon name={snapshot.transport.active ? "play" : "pause"} />
                  </span>
                  <span>
                    {clock(elapsed)} {t("preview.elapsed")}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
          {activity.buttons.length ? (
            <div className="dc__buttons">
              {activity.buttons.map((button: { label: string }) => (
                <span key={button.label} className="dc__button" title={button.label}>
                  {button.label}
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The preview rack, on the Dashboard and on the Presence screen. */
export function PreviewRack({ showLink }: { showLink?: boolean }) {
  const { snapshot, navigate } = useModel();
  const t = useT();
  if (!snapshot) return null;
  const connected = snapshot.discord.state === "connected";
  return (
    <section className="rack">
      <header className="rack__head">
        <h2 className="rack__title">{t("preview.title")}</h2>
        <div className="rack__tools">
          <Led kind={connected ? "live" : "idle"} on={connected} />
          <span>{connected ? t("preview.connected", { user: snapshot.discord.user ?? "" }) : t("lights.discordOff")}</span>
        </div>
      </header>
      <div className="rack__body">
        <DiscordCard snapshot={snapshot} />
        {showLink ? (
          <div className="preview__foot">
            <button type="button" className="link" onClick={() => navigate("presence")}>
              {t("preview.customize")}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
