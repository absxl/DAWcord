/* Updates: the release-notes popup, the install progress, and the panel on the About screen. */

import { useEffect, useState, type ReactNode } from "react";

import { api } from "../lib/api";
import { dateLabel } from "../lib/format";
import { useT } from "../lib/i18n";
import { Markdown } from "../lib/markdown";
import { useModel, useToast } from "../lib/store";
import { updater, type UpdateCheck, type UpdateState } from "../lib/updater";
import { Icon, Led } from "../components/Brand";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dialog } from "../components/Dialog";

const releasePage = (repo: string, version: string) => `${repo}/releases/tag/v${version}`;

function releaseDate(day: string, language: "en" | "it"): string {
  const locale = language === "it" ? "it-IT" : "en-GB";
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));
}

function ReleaseNotes({ check, lead }: { check: UpdateCheck; lead?: ReactNode }) {
  const { language } = useModel();
  const t = useT();
  return (
    <>
      {check.date ? <p className="caps">{t("update.released", { date: releaseDate(check.date, language) })}</p> : null}
      {lead}
      {check.notes ? <Markdown source={check.notes} /> : <p className="text-muted">{t("update.noNotes")}</p>}
    </>
  );
}

/** The download as it stands, then the moment the installer starts. */
export function InstallProgress() {
  const { installing } = useModel();
  const t = useT();
  if (!installing) return null;
  const percent = installing.total ? Math.min(100, Math.floor((installing.downloaded / installing.total) * 100)) : null;
  const label =
    installing.phase === "install"
      ? t("update.installing")
      : percent === null
        ? t("update.downloadingUnknown")
        : t("update.downloading", { percent });
  return (
    <div className="installing" role="status">
      <div className="progress" aria-hidden="true">
        <i style={percent === null ? undefined : { width: `${percent}%` }} data-busy={percent === null ? "" : undefined} />
      </div>
      <span className="text-muted">{label}</span>
    </div>
  );
}

/** The release notes of the version that was just installed, shown once after the update. */
export function WhatsNewDialog() {
  const { whatsNew, hideWhatsNew } = useModel();
  const t = useT();
  if (!whatsNew) return null;
  return (
    <Dialog
      title={t("whatsnew.title", { version: whatsNew.version })}
      wide
      scroll
      onClose={hideWhatsNew}
      footer={
        <button type="button" className="btn btn--primary" data-autofocus onClick={hideWhatsNew}>
          {t("common.done")}
        </button>
      }
    >
      <p className="text-muted">{t("whatsnew.intro", { version: whatsNew.version })}</p>
      <Markdown source={whatsNew.notes} />
    </Dialog>
  );
}

/** The release notes of an update, over whichever screen is open. */
export function UpdatePrompt() {
  const { boot, update, updatePrompt, installing, hideUpdatePrompt, installUpdate } = useModel();
  const t = useT();
  const toast = useToast();
  if (!updatePrompt || !update?.available || !update.version || !boot) return null;
  const version = update.version;
  const portable = boot.app.portable;
  const starting = installing?.phase === "install";
  const install = async () => {
    const error = await installUpdate();
    if (error) toast(error, "danger");
  };

  return (
    <Dialog
      title={t("update.availableTitle", { version })}
      wide
      scroll
      onClose={starting ? undefined : hideUpdatePrompt}
      footer={
        <>
          <button type="button" className="btn btn--ghost" data-autofocus onClick={hideUpdatePrompt} disabled={starting}>
            {t("update.later")}
          </button>
          {portable ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => api.openLink(releasePage(boot.links.repo, version)).catch(() => undefined)}
            >
              <Icon name="external" className="icon--button" />
              {t("update.download")}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={!!installing} onClick={() => void install()}>
              <Icon name="download" className="icon--button" />
              {installing ? t("update.installing") : t("update.install", { version })}
            </button>
          )}
        </>
      }
    >
      <ReleaseNotes
        check={update}
        lead={portable ? <p className="text-muted">{t("update.portable")}</p> : null}
      />
      <InstallProgress />
    </Dialog>
  );
}

/** The Updates panel of the About screen: status, install, a failed update, and going back. */
export function UpdatesPanel() {
  const { boot, language, update, installing, checkUpdates, installUpdate, retryUpdate, rollbackUpdate, showUpdatePrompt } = useModel();
  const t = useT();
  const toast = useToast();
  const [checking, setChecking] = useState(false);
  const [state, setState] = useState<UpdateState | null>(null);
  const [goBack, setGoBack] = useState<string | null>(null);

  const refresh = () => updater.state().then(setState, () => undefined);
  useEffect(() => {
    void refresh();
  }, []);

  if (!boot) return null;
  const portable = boot.app.portable;
  const available = update?.available && update.version ? update : null;
  const version = available?.version ?? "";

  const report = (error: string | null) => {
    if (error) toast(error, "danger");
  };
  const check = async () => {
    setChecking(true);
    try {
      report(await checkUpdates());
    } finally {
      setChecking(false);
    }
  };
  const install = async () => report(await installUpdate());
  const retry = async () => report(await retryUpdate());
  const dismiss = async () => {
    try {
      await updater.dismissFailure();
    } catch (error) {
      report(updater.error(error));
    }
    void refresh();
  };
  const rollback = async (target: string) => report(await rollbackUpdate(target));

  const status = checking
    ? t("about.checking")
    : available
      ? t("about.updateAvailable", { version })
      : update
        ? t("about.upToDate")
        : t("about.notChecked");

  return (
    <div className="updates">
      <p className="input-row">
        {checking || update ? <Led kind={available ? "warn" : "live"} on /> : null}
        <span>
          {status}
          {available?.date ? (
            <span className="text-faint">
              {" · "}
              {t("update.released", { date: releaseDate(available.date, language) })}
            </span>
          ) : null}
        </span>
      </p>

      {installing ? <InstallProgress /> : null}

      {state?.failure ? (
        <div className="notice" role="alert">
          <p>
            <strong>{t("update.failedTitle", { version: state.failure.to })}</strong>
          </p>
          <p>{t("update.failedBody")}</p>
          <div className="links">
            {!portable ? (
              <button type="button" className="btn" disabled={!!installing} onClick={() => void retry()}>
                <Icon name="refresh" className="icon--button" />
                {t("update.retry")}
              </button>
            ) : null}
            <button
              type="button"
              className="btn"
              onClick={() => api.openLink(releasePage(boot.links.repo, state.failure?.to ?? "")).catch(() => undefined)}
            >
              <Icon name="external" className="icon--button" />
              {t("update.download")}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => void dismiss()}>
              {t("update.dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="links">
        <button
          type="button"
          className={available ? "btn" : "btn btn--primary"}
          disabled={checking || !!installing}
          onClick={() => void check()}
        >
          <Icon name="refresh" className="icon--button" />
          {t("settings.checkNowButton")}
        </button>
        {available ? (
          <button type="button" className="btn" onClick={showUpdatePrompt}>
            {t("about.changelog")}
          </button>
        ) : null}
        {available && portable ? (
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => api.openLink(releasePage(boot.links.repo, version)).catch(() => undefined)}
          >
            <Icon name="external" className="icon--button" />
            {t("update.download")}
          </button>
        ) : null}
        {available && !portable && !state?.failure ? (
          <button type="button" className="btn btn--primary" disabled={!!installing} onClick={() => void install()}>
            <Icon name="download" className="icon--button" />
            {t("about.install", { version })}
          </button>
        ) : null}
      </div>

      {state?.updates.length ? (
        <section className="history" aria-label={t("update.historyTitle")}>
          <h3 className="caps">{t("update.historyTitle")}</h3>
          <ul>
            {[...state.updates].reverse().map((entry) => (
              <li key={`${entry.to}-${entry.at}`}>
                <span className="num">
                  {entry.from} → {entry.to}
                </span>
                <span className="text-faint">{dateLabel(entry.at, language, true)}</span>
              </li>
            ))}
          </ul>
          {!portable && state.rollback.length ? (
            <div className="history__back">
              <p className="field__hint">{t("update.rollbackHint")}</p>
              <div className="links">
                {state.rollback.map((target) => (
                  <button
                    key={target}
                    type="button"
                    className="btn"
                    disabled={!!installing}
                    onClick={() => setGoBack(target)}
                  >
                    {t("update.goBack", { version: target })}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {goBack ? (
        <ConfirmDialog
          title={t("update.goBackTitle", { version: goBack })}
          confirmLabel={t("update.goBack", { version: goBack })}
          onConfirm={() => void rollback(goBack)}
          onClose={() => setGoBack(null)}
        >
          <p>{t("update.goBackBody")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
