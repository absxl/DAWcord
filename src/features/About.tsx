/* About: the app, its version and updates, links, detection diagnostics, licences. */

import { useState, type FormEvent } from "react";

import { api, message } from "../lib/api";
import { useT } from "../lib/i18n";
import { useModel, useToast } from "../lib/store";
import type { Diagnostics } from "../lib/types";
import { BrandMark, Icon } from "../components/Brand";
import { Rack } from "../components/Controls";
import { UpdatesPanel } from "./Updates";

const LINKS = [
  ["repo", "external", "about.github"],
  ["discord", "chat", "links.discord"],
  ["donate", "coffee", "links.donate"],
  ["website", "globe", "links.website"],
  ["guide", "image", "about.guide"],
  ["privacy", "shield", "about.privacy"],
  ["terms", "file-text", "about.terms"],
] as const;

export function AboutPage() {
  const { boot, settings } = useModel();
  const toast = useToast();
  const t = useT();
  if (!boot) return null;
  const { links, app } = boot;
  const channel = settings?.updates.channel === "beta" ? t("settings.beta") : t("settings.stable");

  const run = (action: () => Promise<void>) => action().catch((reason) => toast(message(reason), "danger"));

  return (
    <div className="page narrow">
      <header className="page__head">
        <p className="page__eyebrow">{t("about.eyebrow")}</p>
      </header>

      <section className="rack">
        <div className="rack__body hero">
          <BrandMark className="hero__mark" />
          <div>
            <h1 className="hero__word">
              <b>DAW</b>
              <span>cord</span>
            </h1>
            <p className="hero__tagline">{t("about.tagline")}</p>
            <p className="text-faint num">
              {t("about.version", { version: app.version })} · {channel}
              {app.portable ? ` · ${t("about.portable")}` : ""}
            </p>
            <p className="page__lead">{t("about.lead")}</p>
          </div>
        </div>
      </section>

      <Rack title={t("about.updateTitle")}>
        <div className="rack__body">
          <UpdatesPanel />
        </div>
      </Rack>

      <Rack title={t("about.linksTitle")}>
        <div className="rack__body links">
          {LINKS.map(([target, icon, label]) => (
            <button
              key={target}
              type="button"
              className="btn"
              onClick={() =>
                run(async () => {
                  if (target === "repo") await api.openRepo();
                  else if (target === "discord") await api.openLink(links.discord);
                  else if (target === "donate") await api.openLink(links.donate);
                  else if (target === "website") await api.openLink(links.website);
                  else if (target === "guide") await api.openLink(`${links.website}/guide`);
                  else await api.openLink(`${links.repo}/blob/main/docs/${target === "privacy" ? "PRIVACY_POLICY" : "TERMS_OF_SERVICE"}.md`);
                })
              }
            >
              <Icon name={icon} className="icon--button" />
              {t(label)}
            </button>
          ))}
        </div>
      </Rack>

      <Rack title={t("about.licensesTitle")}>
        <div className="rack__body about__licences">
          <p className="text-muted">{t("about.licenseText")}</p>
          <p className="text-faint">{t("about.trademarks")}</p>
        </div>
      </Rack>

      <DiagnosticsRack />
    </div>
  );
}

/** If a DAW is not detected or Auto is unavailable, this says why, in a form that can be pasted into an issue. */
function DiagnosticsRack() {
  const t = useT();
  const toast = useToast();
  const { boot } = useModel();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Diagnostics | null>(null);

  // Only the windows the user asks for are ever listed.
  const search = async (term: string) => {
    try {
      setResult(await api.diagnostics(term.trim() || null));
    } catch (reason) {
      toast(message(reason), "danger");
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void search(query);
  };

  return (
    <Rack title={t("about.diagTitle")} tools={<span className="num">{t("about.version", { version: boot?.app.version ?? "" })}</span>}>
      <div className="rack__body" style={{ display: "grid", gap: 12 }}>
        <p className="text-muted">{t("about.diagLead")}</p>
        <form className="input-row" onSubmit={submit}>
          <input id="diag-query" className="input" aria-label={t("about.diagSearch")} placeholder={t("about.diagPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="submit" className="btn">
            <Icon name="search" className="icon--button" />
            {t("common.search")}
          </button>
        </form>
        {result ? (
          <>
            <p className="field__hint">
              {result.running.length
                ? result.audio.map((check) => t("about.diagMeter", { daw: check.daw, result: check.meterable ? t("about.diagMeterOk") : t("about.diagMeterMissing") })).join(" · ")
                : t("lights.noDaw")}
            </p>
            {result.candidates.length ? (
              <div className="table-wrap">
                <table className="table">
                  <caption className="visually-hidden">{t("about.diagTitle")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("about.colExe")}</th>
                      <th scope="col">{t("about.colClass")}</th>
                      <th scope="col">{t("about.colTitle")}</th>
                      <th scope="col">{t("about.colVisible")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.candidates.map((window, index) => (
                      <tr key={index}>
                        <td>{window.exe}</td>
                        <td className="text-muted">{window.class}</td>
                        <td>{window.title}</td>
                        <td>{window.visible ? t("common.yes") : t("common.no")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div className="input-row">
              <button
                type="button"
                className="btn"
                onClick={() =>
                  navigator.clipboard.writeText(result.report).then(
                    () => toast(t("about.reportCopied")),
                    () => toast(t("about.clipboardFailed"), "danger"),
                  )
                }
              >
                <Icon name="copy" className="icon--button" />
                {t("about.copyReport")}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </Rack>
  );
}
