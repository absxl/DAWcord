/* Sharing a period: a card to save or copy, and the same figures as text. Made on this
 * computer, from the figures on screen; nothing is sent anywhere by the app. */

import { useEffect, useRef, useState } from "react";

import { api, message } from "../lib/api";
import { useT } from "../lib/i18n";
import { drawCard, shareText } from "../lib/shareCard";
import { useModel, useToast } from "../lib/store";
import type { DayTotal, PickedImage, StatsSummary } from "../lib/types";
import { BrandMark, Icon } from "../components/Brand";
import { Dialog } from "../components/Dialog";

/** What sits large and faint behind the figures: the colours and artwork of a theme the card
 *  wears, or a picture of the user's own. */
type Background = { kind: "theme"; id: string } | { kind: "custom"; picture: PickedImage };

/** Whether the page can draw a picture, before it is chosen. */
function drawable(source: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = source;
  });
}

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
  // The card wears the DAW in use, until another background is chosen here.
  const [background, setBackground] = useState<Background | null>(null);

  const themeId = background?.kind === "theme" ? background.id : snapshot?.theme.id;
  const theme = boot?.themes.find((entry) => entry.id === themeId);
  // Large in the background: the artwork of the theme the card wears, or the picture chosen.
  // Small, by the project that got the most time: that project's own DAW.
  const art =
    background?.kind === "custom"
      ? background.picture.dataUrl
      : (boot?.daws.find((entry) => entry.theme.id === themeId)?.art ?? null);
  const topDaw = summary.projects[0]?.daw;
  const topArt = topDaw ? (boot?.daws.find((entry) => entry.name === topDaw)?.art ?? null) : null;
  const custom = background?.kind === "custom" ? background.picture : null;
  const selected = background?.kind === "custom" ? "custom" : themeId;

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

  const pick = async () => {
    try {
      const picture = await api.pickImage();
      if (!picture) return;
      if (await drawable(picture.dataUrl)) setBackground({ kind: "custom", picture });
      else toast(t("stats.backgroundUnreadable"), "danger");
    } catch (reason) {
      toast(message(reason), "danger");
    }
  };

  return (
    <Dialog
      title={t("stats.shareTitle")}
      wide
      scroll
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
      <div className="share__background">
        <span className="caps" id="share-background">
          {t("stats.background")}
        </span>
        <div className="theme-choices" role="radiogroup" aria-labelledby="share-background">
          {(boot?.themes ?? []).map((entry) => {
            const picture = boot?.daws.find((daw) => daw.theme.id === entry.id)?.art;
            return (
              <label key={entry.id} className="theme-choice" htmlFor={`share-background-${entry.id}`}>
                <input
                  type="radio"
                  className="visually-hidden"
                  id={`share-background-${entry.id}`}
                  name="share-background"
                  value={entry.id}
                  checked={selected === entry.id}
                  onChange={() => setBackground({ kind: "theme", id: entry.id })}
                />
                {picture ? (
                  <img className="theme-choice__pic" src={picture} alt="" width={22} height={22} />
                ) : (
                  <BrandMark className="theme-choice__mark" style={{ fill: entry.accent }} />
                )}
                {entry.label}
              </label>
            );
          })}
        </div>
        <button
          type="button"
          className="theme-choice"
          aria-pressed={selected === "custom"}
          title={t("stats.backgroundPick")}
          onClick={() => void pick()}
        >
          {custom ? <img className="theme-choice__pic" src={custom.dataUrl} alt="" width={22} height={22} /> : null}
          <Icon name={custom ? "refresh" : "image"} className="icon--button" />
          <span className="share__file">{custom?.name ?? t("stats.backgroundCustom")}</span>
        </button>
      </div>
      <canvas ref={canvas} className="share__card" width={1200} height={630} aria-label={t("stats.shareTitle")} />
      <p className="field__hint">{t("stats.shareHint")}</p>
    </Dialog>
  );
}
