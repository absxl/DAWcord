/* Sharing a period: a card to save or copy, and the same figures as text. Made on this
 * computer, from the figures on screen; nothing is sent anywhere by the app. */

import { useEffect, useRef, useState } from "react";

import { api } from "../lib/api";
import { useT } from "../lib/i18n";
import { drawCard, shareText } from "../lib/shareCard";
import { useModel, useToast } from "../lib/store";
import type { DayTotal, StatsSummary } from "../lib/types";
import { Icon } from "../components/Brand";
import { Dialog } from "../components/Dialog";

export function ShareDialog({
  summary,
  heat,
  period,
  onClose,
}: {
  summary: StatsSummary;
  /** Eighty-four days, for the small heatmap. */
  heat: DayTotal[];
  /** "last 7 days", in the interface language. */
  period: string;
  onClose: () => void;
}) {
  const { boot, snapshot, language } = useModel();
  const t = useT();
  const toast = useToast();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const theme = boot?.themes.find((entry) => entry.id === snapshot?.theme.id);
  // Large in the background: the DAW whose colours the card wears. Small, by the project
  // that got the most time: that project's own DAW.
  const art = boot?.daws.find((entry) => entry.theme.id === theme?.id)?.art ?? null;
  const topDaw = summary.projects[0]?.daw;
  const topArt = topDaw ? (boot?.daws.find((entry) => entry.name === topDaw)?.art ?? null) : null;

  useEffect(() => {
    if (!theme) return;
    let cancelled = false;
    drawCard(canvas.current!, {
      summary,
      heat,
      period,
      accent: theme.accent,
      accent2: theme.accent2,
      art,
      topArt,
      site: boot?.links.website ?? "",
      t,
      language,
    })
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        if (!cancelled) toast(t("stats.cardFailed"), "danger");
      });
    return () => {
      cancelled = true;
    };
  }, [summary, heat, period, theme, art, topArt, boot?.links.website, t, language]);

  const save = async () => {
    if (!canvas.current) return;
    try {
      const path = await api.saveImage(`${t("stats.cardFileName")}.png`, canvas.current.toDataURL("image/png"));
      if (path) toast(t("stats.imageSaved"));
    } catch (reason) {
      toast(typeof reason === "string" ? reason : String(reason), "danger");
    }
  };

  const copyImage = () =>
    new Promise<void>((resolve, reject) => {
      canvas.current?.toBlob(async (blob) => {
        if (!blob) {
          reject(new Error("no image"));
          return;
        }
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          resolve();
        } catch {
          reject(new Error("clipboard refused"));
        }
      }, "image/png");
    });

  const copyText = async () => {
    await navigator.clipboard.writeText(shareText(summary, period, t));
  };

  const run = (action: () => Promise<void>, done: string, failed: string) =>
    action().then(
      () => toast(done),
      () => toast(failed, "danger"),
    );

  return (
    <Dialog
      title={t("stats.shareTitle")}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            {t("common.close")}
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={() => void run(copyText, t("stats.textCopied"), t("stats.copyFailed"))}>
            <Icon name="copy" className="icon--button" />
            {t("stats.copyText")}
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={() => void run(copyImage, t("stats.imageCopied"), t("stats.imageCopyFailed"))}>
            <Icon name="image" className="icon--button" />
            {t("stats.copyImage")}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!ready}
            onClick={() => void save()}
          >
            <Icon name="download" className="icon--button" />
            {t("stats.saveImage")}
          </button>
        </>
      }
    >
      <canvas ref={canvas} className="share__card" width={1200} height={630} aria-label={t("stats.shareTitle")} />
      <p className="field__hint">{t("stats.shareHint")}</p>
    </Dialog>
  );
}
