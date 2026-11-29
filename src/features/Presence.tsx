/* Presence: what the Discord card says, with the live preview beside it. */

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

import { MAX_BUTTON_LABEL_CHARS, MAX_BUTTONS, MAX_CUSTOM_STATUSES, MAX_TEMPLATE_CHARS } from "../lib/constants";
import { useT } from "../lib/i18n";
import { useModel, useToast } from "../lib/store";
import type { Button, ElapsedMode, Presence as PresenceSettings } from "../lib/types";
import { Icon } from "../components/Brand";
import { Field, FieldGroup, Knob, Rack, Seg, Switch } from "../components/Controls";
import { PreviewRack } from "../components/DiscordCard";

const TOKENS = ["{project}", "{file}", "{status}", "{daw}", "{time}"];

type PresencePatch = Partial<PresenceSettings>;

/** A text field that saves once typing pauses. Returns the engine's error, if any. */
function DebouncedInput({
  value,
  onCommit,
  delay = 300,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: string; onCommit: (value: string) => Promise<string | null>; delay?: number }) {
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // The engine may normalise what was sent; take its value once the user is not typing.
  useEffect(() => {
    if (!typing.current) setDraft(value);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input
      {...props}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        typing.current = true;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(async () => {
          await onCommit(event.target.value);
          typing.current = false;
        }, delay);
      }}
    />
  );
}

export function PresencePage() {
  const { settings, save } = useModel();
  const toast = useToast();
  const t = useT();
  const [lastTemplate, setLastTemplate] = useState("tpl-details");

  // Commits read the newest saved settings when they fire, never a stale copy.
  const latest = useRef(settings);
  latest.current = settings;

  const commit = async (patch: PresencePatch): Promise<string | null> => {
    const current = latest.current?.presence;
    if (!current) return "Settings are not loaded yet.";
    return save("presence", { ...current, ...patch });
  };
  const report = (error: string | null) => error && toast(error, "danger");

  if (!settings) return null;
  const presence = settings.presence;

  const templateField = (id: string, key: "detailsTemplate" | "stateTemplate" | "idleTemplate", name: string, hint: string) => {
    const value = presence[key];
    return (
      <Field id={id} name={name} hint={hint}>
        <div className="input-row">
          <DebouncedInput
            id={id}
            className="input input--mono"
            value={value}
            maxLength={160}
            aria-describedby={`${id}-count`}
            onFocus={() => setLastTemplate(id)}
            onCommit={(next) => commit({ [key]: next } as PresencePatch)}
          />
          <span className="input-suffix num" id={`${id}-count`}>
            {Array.from(value).length} / {MAX_TEMPLATE_CHARS}
          </span>
        </div>
        {Array.from(value).length > MAX_TEMPLATE_CHARS ? <span className="field__hint text-warn">{t("presence.tooLong")}</span> : null}
      </Field>
    );
  };

  const insertToken = async (token: string) => {
    const field = document.getElementById(lastTemplate) as HTMLInputElement | null;
    if (!field) return;
    const key = lastTemplate === "tpl-state" ? "stateTemplate" : lastTemplate === "tpl-idle" ? "idleTemplate" : "detailsTemplate";
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? field.value.length;
    report(await commit({ [key]: field.value.slice(0, start) + token + field.value.slice(end) } as PresencePatch));
    field.focus();
    requestAnimationFrame(() => field.setSelectionRange(start + token.length, start + token.length));
  };

  /** Buttons are stored as a fixed list; a change to one slot keeps the others. */
  const withButton = (index: number, patch: Partial<Button>): Button[] =>
    Array.from({ length: MAX_BUTTONS }, (_, slot) => presence.buttons[slot] ?? { label: "", url: "" }).map((button, slot) => (slot === index ? { ...button, ...patch } : button));

  return (
    <div className="page">
      <header className="page__head">
        <p className="page__eyebrow">{t("presence.eyebrow")}</p>
        <h1 className="page__title">{t("presence.title")}</h1>
        <p className="page__lead">{t("presence.lead")}</p>
      </header>
      <div className="with-preview">
        <div className="stack">
          <Rack title={t("presence.messageTitle")}>
            <div className="rack__body" style={{ display: "grid", gap: 8 }}>
              <span className="field__hint">{t("presence.tokensHint")}</span>
              <div className="chips">
                {TOKENS.map((token) => (
                  <button key={token} type="button" className="chip" onClick={() => void insertToken(token)}>
                    {token}
                  </button>
                ))}
              </div>
            </div>
            <div className="fields fields--stacked">
              {templateField("tpl-details", "detailsTemplate", t("presence.details"), t("presence.detailsHint"))}
              {templateField("tpl-state", "stateTemplate", t("presence.state"), t("presence.stateHint"))}
              {templateField("tpl-idle", "idleTemplate", t("presence.idle"), t("presence.idleHint"))}
            </div>
          </Rack>

          <Rack title={t("presence.nameTitle")}>
            <div className="fields fields--stacked">
              <Field id="custom-enabled" name={t("presence.customName")} hint={t("presence.customNameHint")} center>
                <Switch id="custom-enabled" label={t("presence.customName")} checked={presence.customProjectEnabled} onChange={(customProjectEnabled) => void commit({ customProjectEnabled }).then(report)} />
              </Field>
              <Field id="custom-name" name={t("presence.customNameValue")} hint={t("presence.customNameValueHint")}>
                <DebouncedInput
                  id="custom-name"
                  className="input"
                  value={presence.customProjectName}
                  maxLength={80}
                  placeholder={t("presence.customNamePlaceholder")}
                  disabled={!presence.customProjectEnabled}
                  onCommit={(customProjectName) => commit({ customProjectName })}
                />
              </Field>
              <Field id="show-extension" name={t("presence.extension")} hint={t("presence.extensionHint")} center>
                <Switch id="show-extension" label={t("presence.extension")} checked={presence.showExtension} onChange={(showExtension) => void commit({ showExtension }).then(report)} />
              </Field>
            </div>
          </Rack>

          <CustomStatuses />

          <Rack title={t("presence.buttonsTitle")}>
            <div className="fields fields--stacked">
              {Array.from({ length: MAX_BUTTONS }, (_, index) => {
                const button = presence.buttons[index] ?? { label: "", url: "" };
                return (
                  <div key={index}>
                    <Field id={`btn-label-${index}`} name={t("presence.buttonLabel", { number: index + 1 })} hint={t("presence.buttonLabelHint")}>
                      <DebouncedInput
                        id={`btn-label-${index}`}
                        className="input"
                        value={button.label}
                        maxLength={MAX_BUTTON_LABEL_CHARS}
                        placeholder={t("presence.buttonLabelPlaceholder")}
                        onCommit={(label) => commit({ buttons: withButton(index, { label }) })}
                      />
                    </Field>
                    <Field id={`btn-url-${index}`} name={t("presence.buttonUrl", { number: index + 1 })} hint={t("presence.buttonUrlHint")}>
                      <DebouncedInput
                        id={`btn-url-${index}`}
                        className="input input--mono"
                        value={button.url}
                        maxLength={512}
                        placeholder="https://"
                        onCommit={(url) => commit({ buttons: withButton(index, { url }) })}
                      />
                    </Field>
                  </div>
                );
              })}
            </div>
          </Rack>

          <Rack title={t("presence.artTitle")}>
            <div className="fields fields--stacked">
              <Field id="large-image" name={t("presence.largeImage")} hint={t("presence.largeImageHint")}>
                <DebouncedInput id="large-image" className="input input--mono" value={presence.largeImage} maxLength={512} placeholder="fl_logo" onCommit={(largeImage) => commit({ largeImage })} />
              </Field>
              <Field id="small-playing" name={t("presence.smallPlaying")} hint={t("presence.smallImageHint")}>
                <DebouncedInput id="small-playing" className="input input--mono" value={presence.smallImagePlaying} maxLength={64} onCommit={(smallImagePlaying) => commit({ smallImagePlaying })} />
              </Field>
              <Field id="small-idle" name={t("presence.smallIdle")} hint={t("presence.smallImageHint")}>
                <DebouncedInput id="small-idle" className="input input--mono" value={presence.smallImageIdle} maxLength={64} onCommit={(smallImageIdle) => commit({ smallImageIdle })} />
              </Field>
              <FieldGroup labelId="elapsed-label" name={t("presence.elapsed")} hint={t("presence.elapsedHint")}>
                <Seg
                  name="elapsed"
                  label={t("presence.elapsed")}
                  value={presence.elapsed}
                  onChange={(elapsed) => void commit({ elapsed: elapsed as ElapsedMode }).then(report)}
                  options={[
                    { value: "session", label: t("elapsed.session") },
                    { value: "playing", label: t("elapsed.playing") },
                    { value: "off", label: t("elapsed.off") },
                  ]}
                />
              </FieldGroup>
              <Field id="auto-idle" name={t("presence.autoIdle")} hint={t("presence.autoIdleHint")}>
                <div className="input-row">
                  <Knob id="auto-idle" label={t("presence.autoIdle")} value={presence.autoIdleMinutes} min={1} max={30} onChange={(autoIdleMinutes) => void commit({ autoIdleMinutes }).then(report)} />
                  <span className="input-suffix num">{t("units.minutes", { m: presence.autoIdleMinutes })}</span>
                </div>
              </Field>
            </div>
          </Rack>
        </div>
        <aside className="sticky">
          <PreviewRack />
        </aside>
      </div>
    </div>
  );
}

function CustomStatuses() {
  const { settings, save } = useModel();
  const toast = useToast();
  const t = useT();
  const [name, setName] = useState("");
  if (!settings) return null;
  const presence = settings.presence;
  const customStatuses = presence.customStatuses;
  const full = customStatuses.length >= MAX_CUSTOM_STATUSES;

  const report = (error: string | null) => error && toast(error, "danger");

  const add = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (full || customStatuses.some((status) => status.toLowerCase() === trimmed.toLowerCase())) {
      toast(t("presence.statusRejected"), "danger");
      return;
    }
    const error = await save("presence", { ...presence, customStatuses: [...customStatuses, trimmed], status: trimmed });
    if (!error) setName("");
    report(error);
  };

  return (
    <Rack title={t("presence.customTitle")} tools={`${customStatuses.length} / ${MAX_CUSTOM_STATUSES}`}>
      <div className="rack__body">
        <div className="field__control">
          {customStatuses.length ? (
            <ul className="rows">
              {customStatuses.map((status) => (
                <li key={status}>
                  <span className="rows__main">
                    <span className="rows__title">{status}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn--icon btn--ghost"
                    aria-label={t("presence.removeStatus", { name: status })}
                    onClick={() =>
                      void save("presence", {
                        ...presence,
                        customStatuses: customStatuses.filter((entry) => entry !== status),
                        // A removed status falls back to a preset, by its untranslated name.
                        status: presence.status === status ? "Mixing" : presence.status,
                      }).then(report)
                    }
                  >
                    <Icon name="trash" className="icon--button" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{t("presence.noCustom")}</p>
          )}
          {full ? (
            <p className="text-muted">{t("presence.customFull")}</p>
          ) : (
            <form
              className="input-row"
              onSubmit={(event) => {
                event.preventDefault();
                void add();
              }}
            >
              <input className="input" aria-label={t("presence.newStatus")} placeholder={t("presence.newStatus")} maxLength={40} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
              <button type="submit" className="btn">
                <Icon name="plus" className="icon--button" />
                {t("common.add")}
              </button>
            </form>
          )}
        </div>
      </div>
    </Rack>
  );
}
