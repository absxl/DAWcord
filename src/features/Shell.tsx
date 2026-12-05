/* The window chrome: the custom title bar and the sidebar. */

import { api } from "../lib/api";
import { useModel, type Page } from "../lib/store";
import { useT } from "../lib/i18n";
import { discordProblem } from "../components/DiscordCard";
import { Icon, type IconName, Led, BrandMark } from "../components/Brand";
import { localizedStatus } from "../lib/i18n";

const NAV: [Page, IconName, "nav.dashboard" | "nav.presence" | "nav.stats" | "nav.settings" | "nav.about"][] = [
  ["dashboard", "home", "nav.dashboard"],
  ["presence", "waveform", "nav.presence"],
  ["stats", "chart", "nav.stats"],
  ["settings", "gear", "nav.settings"],
  ["about", "info", "nav.about"],
];

export function Titlebar() {
  const { settings } = useModel();
  const t = useT();
  const hotkey = settings?.general.hotkey ?? "";
  const keys = hotkey.split("+").filter(Boolean);
  return (
    /* The whole bar drags the window ("deep"); the chip and the window buttons stay clickable,
     * because a clickable element without the attribute blocks the drag. */
    <header className="titlebar" data-tauri-drag-region="deep">
      <div className="brand">
        <BrandMark className="brand__mark" />
        <span className="brand__word">
          <b>DAW</b>
          <span>cord</span>
        </span>
      </div>
      <div className="titlebar__drag" />
      {/* Says what the shortcut does, and does it on click. */}
      <button
        type="button"
        className="hotkey-chip"
        title={t("window.hideHint", { hotkey })}
        aria-label={`${t("window.hide")} (${hotkey})`}
        onClick={() => api.hide().catch(() => undefined)}
      >
        <Icon name="keyboard" />
        <span className="hotkey-chip__label">{t("window.hide")}</span>
        {keys.map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </button>
      <div className="window-buttons">
        <button type="button" className="window-button" aria-label={t("window.minimize")} onClick={() => api.minimize().catch(() => undefined)}>
          <Icon name="minimize" />
        </button>
        <button type="button" className="window-button" aria-label={t("window.maximize")} onClick={() => api.toggleMaximize().catch(() => undefined)}>
          <Icon name="maximize" />
        </button>
        <button type="button" className="window-button window-button--close" aria-label={t("window.close")} onClick={() => api.close().catch(() => undefined)}>
          <Icon name="close" />
        </button>
      </div>
    </header>
  );
}

/** The three lights that answer "is it working?" at a glance. */
function Lights() {
  const { snapshot, settings } = useModel();
  const t = useT();
  if (!snapshot) return null;
  const discord = discordProblem(snapshot, t);
  const active = !!settings?.presence.enabled && !!snapshot.daw;
  const dawLabel = snapshot.daw ? `${snapshot.daw.name} · ${snapshot.daw.fileName ?? snapshot.daw.project}` : t("lights.noDaw");
  return (
    <ul className="lights" aria-label={t("lights.label")}>
      <li>
        <Led kind={discord ? "idle" : "live"} on={!discord} />
        <span title={discord?.detail || undefined}>
          {discord?.label ?? t("lights.discordOn", { user: snapshot.discord.user ?? "" })}
        </span>
      </li>
      <li>
        <Led kind="live" on={!!snapshot.daw} />
        <span title={dawLabel}>{dawLabel}</span>
      </li>
      <li>
        <Led kind="live" on={active} />
        <span>{active ? t("lights.on", { status: localizedStatus(settings?.presence.status ?? "", t) }) : t("lights.off")}</span>
      </li>
    </ul>
  );
}

/** The shortcuts under the status lights: what each one does is written on it. */
const TILES: ["discord" | "updates" | "github" | "website", IconName, "links.discord" | "links.updates" | "links.github" | "links.website", "tile.discord" | "tile.updates" | "tile.github" | "tile.website"][] = [
  ["discord", "chat", "links.discord", "tile.discord"],
  ["updates", "refresh", "links.updates", "tile.updates"],
  ["github", "code", "links.github", "tile.github"],
  ["website", "globe", "links.website", "tile.website"],
];

export function Sidebar() {
  const { page, navigate, boot, update } = useModel();
  const links = boot?.links;
  const t = useT();
  // An amber light on About: a new release is waiting there.
  const waiting = !!update?.available;
  const open = (target: (typeof TILES)[number][0]) => {
    if (target === "updates") navigate("about");
    else if (target === "github") api.openRepo().catch(() => undefined);
    else if (links) api.openLink(target === "discord" ? links.discord : links.website).catch(() => undefined);
  };
  return (
    <nav className="sidebar" aria-label={t("nav.label")}>
      <ul className="nav">
        {NAV.map(([target, icon, label]) => (
          <li key={target}>
            <a
              href={`#${target}`}
              className="nav__link"
              aria-current={page === target ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate(target);
              }}
            >
              <Icon name={icon} />
              <span>
                {t(label)}
                {target === "about" && waiting ? <span className="visually-hidden"> ({t("update.navBadge")})</span> : null}
              </span>
              <Led kind={target === "about" && waiting ? "warn" : "accent"} on={(target === "about" && waiting) || page === target} />
            </a>
          </li>
        ))}
      </ul>
      <div className="sidebar__foot">
        <Lights />
        <div className="sidebar__grid">
          {TILES.map(([target, icon, label, short]) => (
            <button key={target} type="button" className="tile" title={t(label)} onClick={() => open(target)}>
              <Icon name={icon} />
              <span>{t(short)}</span>
              {target === "updates" && waiting ? <Led kind="warn" on /> : null}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--primary sidebar__kofi" onClick={() => links && api.openLink(links.donate).catch(() => undefined)}>
          <Icon name="coffee" className="icon--button" />
          {t("links.donate")}
        </button>
      </div>
    </nav>
  );
}
