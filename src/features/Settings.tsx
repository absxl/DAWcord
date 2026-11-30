/* Settings: appearance, window, shortcut, DAWs, updates, data and logs. */

import { useEffect, useState } from "react";

import { api, message } from "../lib/api";
import { useT } from "../lib/i18n";
import { useActions, useModel, useToast } from "../lib/store";
import type { DawTheme, General, LogLevel, Theme, UpdateChannel, Updates } from "../lib/types";
import { Icon } from "../components/Brand";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Field, FieldGroup, Rack, Seg, Switch } from "../components/Controls";

type Report = (error: string | null) => void;

export function SettingsPage() {
  const { boot, settings, save, navigate } = useModel();
  const actions = useActions();
  const t = useT();
  const toast = useToast();
  const [confirming, setConfirming] = useState<"reset" | "clear-log" | null>(null);
  const [logReload, setLogReload] = useState(0);
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);

  const report: Report = (error) => error && toast(error, "danger");

  // Each control saves its whole section.
  const general = async (patch: Partial<General>) => {
    if (!settings) return null;
    return save("general", { ...settings.general, ...patch });
  };
  const updates = async (patch: Partial<Updates>) => {
    if (!settings) return null;
    return save("updates", { ...settings.updates, ...patch });
  };

  // The hotkey can be refused by the system; ask the engine what it recorded.
  useEffect(() => {
    api
      .hotkeyError()
      .then(setHotkeyError)
      .catch(() => undefined);
  }, [settings?.general.hotkey]);

  if (!boot || !settings) return null;
  const g = settings.general;
  const accentChoice = g.accentMode === "fixed" ? g.fixedAccent : "auto";

  return (
    <div className="page narrow">
      <header className="page__head">
        <p className="page__eyebrow">{t("settings.eyebrow")}</p>
        <h1 className="page__title">{t("settings.title")}</h1>
        <p className="page__lead">{t("settings.lead")}</p>
      </header>

      <Rack title={t("settings.appearance")}>
        <div className="fields">
          <FieldGroup labelId="mode-label" name={t("settings.mode")} hint={t("settings.modeHint")}>
            <Seg
              name="mode"
              label={t("settings.mode")}
              value={g.theme}
              onChange={(theme) => void general({ theme: theme as Theme }).then(report)}
              options={[
                { value: "dark", label: t("settings.dark"), icon: "moon" },
                { value: "oled", label: t("settings.oled"), icon: "oled" },
                { value: "light", label: t("settings.light"), icon: "sun" },
                { value: "system", label: t("settings.system"), icon: "monitor" },
              ]}
            />
          </FieldGroup>
          <FieldGroup labelId="accent-label" name={t("settings.accent")} hint={t("settings.accentHint")}>
            <div className="theme-choices" role="radiogroup" aria-labelledby="accent-label">
              <label className="theme-choice" htmlFor="accent-auto">
                <input
                  type="radio"
                  className="visually-hidden"
                  id="accent-auto"
                  name="accent"
                  value="auto"
                  checked={accentChoice === "auto"}
                  onChange={() => void general({ accentMode: "followDaw", fixedAccent: "" }).then(report)}
                />
                {t("settings.followDaw")}
              </label>
              {boot.themes.map((theme: DawTheme) => (
                <label key={theme.id} className="theme-choice" htmlFor={`accent-${theme.id}`}>
                  <input
                    type="radio"
                    className="visually-hidden"
                    id={`accent-${theme.id}`}
                    name="accent"
                    value={theme.id}
                    checked={accentChoice === theme.id}
                    onChange={() => void general({ accentMode: "fixed", fixedAccent: theme.id }).then(report)}
                  />
                  <span className="swatch" style={{ background: theme.accent }} aria-hidden="true" />
                  {theme.label}
                </label>
              ))}
            </div>
          </FieldGroup>
          <Field id="language" name={t("settings.language")} hint={t("settings.languageHint")}>
            <select id="language" className="input" value={g.language} onChange={(event) => void general({ language: event.target.value as General["language"] }).then(report)}>
              <option value="system">{t("settings.system")}</option>
              <option value="en">English</option>
              <option value="it">Italiano</option>
            </select>
          </Field>
        </div>
      </Rack>

      <Rack title={t("settings.windowTitle")}>
        <div className="fields">
          <ToggleRow id="start-minimized" label={t("settings.startMinimized")} hint={t("settings.startMinimizedHint")} checked={g.startMinimized} onSave={(startMinimized) => general({ startMinimized })} />
          <ToggleRow id="close-to-tray" label={t("settings.closeToTray")} hint={t("settings.closeToTrayHint")} checked={g.closeToTray} onSave={(closeToTray) => general({ closeToTray })} />
          <ToggleRow id="suspend-ui" label={t("settings.suspendUi")} hint={t("settings.suspendUiHint")} checked={g.suspendUi} onSave={(suspendUi) => general({ suspendUi })} />
          <ToggleRow id="run-at-startup" label={t("settings.runAtStartup")} hint={t("settings.runAtStartupHint")} checked={g.runAtStartup} onSave={(runAtStartup) => general({ runAtStartup })} />
        </div>
      </Rack>

      <Rack title={t("settings.shortcutTitle")}>
        <div className="fields">
          <FieldGroup labelId="hotkey-label" name={t("settings.hotkey")} hint={t("settings.hotkeyHint")}>
            <div className="input-row" style={{ flexWrap: "wrap" }}>
              <HotkeyField value={g.hotkey} onSave={(hotkey) => general({ hotkey })} />
              <button type="button" className="btn btn--ghost" onClick={() => void general({ hotkey: "Ctrl+Shift+F" }).then(report)}>
                {t("settings.resetHotkey")}
              </button>
            </div>
            {hotkeyError ? <span className="field__hint text-danger">{hotkeyError}</span> : null}
            <span className="field__hint">{t("settings.hotkeyNote")}</span>
            <span className="field__hint">{t("settings.windowShortcuts")}</span>
          </FieldGroup>
        </div>
      </Rack>

      <Rack title={t("settings.dawsTitle")}>
        <div className="rack__body">
          <ul className="daw-list">
            {boot.daws.map((daw) => {
              const on = !settings.daws.disabled.includes(daw.id);
              return (
                <li key={daw.id}>
                  <img src={daw.art} alt="" />
                  <span className="rows__main">
                    <span className="rows__title">{daw.name}</span>
                    <span className="rows__meta">{t("settings.dawMeta", { vendor: daw.vendor, key: daw.asset })}</span>
                  </span>
                  <Switch
                    id={`daw-${daw.id}`}
                    label={daw.name}
                    checked={on}
                    onChange={(enabled) => {
                      const disabled = enabled ? settings.daws.disabled.filter((id) => id !== daw.id) : [...settings.daws.disabled, daw.id];
                      void save("daws", { disabled }).then(report);
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <p className="field__hint" style={{ marginTop: 8 }}>
            {t("settings.dawsHint")}
          </p>
        </div>
      </Rack>

      <Rack title={t("settings.updatesTitle")}>
        <div className="fields">
          <FieldGroup labelId="channel-label" name={t("settings.channel")} hint={t("settings.channelHint")}>
            <Seg
              name="channel"
              label={t("settings.channel")}
              value={settings.updates.channel}
              onChange={(channel) => void updates({ channel: channel as UpdateChannel }).then(report)}
              options={[
                { value: "stable", label: t("settings.stable") },
                { value: "beta", label: t("settings.beta") },
              ]}
            />
          </FieldGroup>
          <ToggleRow id="auto-check" label={t("settings.autoCheck")} hint={t("settings.autoCheckHint")} checked={settings.updates.autoCheck} onSave={(autoCheck) => updates({ autoCheck })} />
          <ToggleRow id="auto-install" label={t("settings.autoInstall")} hint={t("settings.autoInstallHint")} checked={settings.updates.autoInstall} onSave={(autoInstall) => updates({ autoInstall })} />
          <Field id="check-now" name={t("settings.checkNow")} hint={t("settings.checkNowHint")}>
            <button type="button" className="btn" onClick={() => navigate("about")}>
              <Icon name="refresh" className="icon--button" />
              {t("settings.checkNowButton")}
            </button>
          </Field>
        </div>
      </Rack>

      <DataRack logLevel={g.logLevel} onLogLevel={(logLevel) => void general({ logLevel }).then(report)} onClearLog={() => setConfirming("clear-log")} reloadKey={logReload} />

      <div className="page__actions" style={{ justifyContent: "space-between" }}>
        <span className="text-muted">{t("settings.resetHint")}</span>
        <button type="button" className="btn btn--ghost btn--danger" onClick={() => setConfirming("reset")}>
          <Icon name="reset" className="icon--button" />
          {t("settings.reset")}
        </button>
      </div>

      {confirming ? (
        <ConfirmDialog
          title={confirming === "reset" ? t("settings.resetTitle") : t("settings.clearLogTitle")}
          confirmLabel={confirming === "reset" ? t("settings.reset") : t("settings.clearLog")}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            if (confirming === "reset") void actions.resetSettings().then(report);
            // The viewer keeps its own copy of the log: tell it to read the empty file.
            else
              api
                .clearLogs()
                .then(() => setLogReload((count) => count + 1))
                .catch((reason) => report(message(reason)));
          }}
        >
          <p>{confirming === "reset" ? t("settings.resetBody") : t("settings.clearLogBody")}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}

function ToggleRow({ id, label, hint, checked, onSave }: { id: string; label: string; hint: string; checked: boolean; onSave: (checked: boolean) => Promise<string | null> }) {
  return (
    <Field id={id} name={label} hint={hint} center>
      <Switch id={id} label={label} checked={checked} onChange={(next) => void onSave(next)} />
    </Field>
  );
}

/** Keys that are held while the main key is pressed. Alone they are not a shortcut. */
const MODIFIER_CODES = new Set(["ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight", "AltLeft", "AltRight", "AltGraph", "MetaLeft", "MetaRight", "OSLeft", "OSRight"]);

/** What the engine calls the keys that are not letters, digits or function keys. */
const NAMED_KEYS: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
  Backspace: "Backspace",
  CapsLock: "CapsLock",
  Enter: "Enter",
  Space: "Space",
  Tab: "Tab",
  Delete: "Delete",
  End: "End",
  Home: "Home",
  Insert: "Insert",
  PageDown: "PageDown",
  PageUp: "PageUp",
  Pause: "Pause",
  PrintScreen: "PrintScreen",
  ScrollLock: "ScrollLock",
  NumLock: "NumLock",
  Numpad0: "Num0",
  Numpad1: "Num1",
  Numpad2: "Num2",
  Numpad3: "Num3",
  Numpad4: "Num4",
  Numpad5: "Num5",
  Numpad6: "Num6",
  Numpad7: "Num7",
  Numpad8: "Num8",
  Numpad9: "Num9",
  NumpadAdd: "NumAdd",
  NumpadDecimal: "NumDecimal",
  NumpadDivide: "NumDivide",
  NumpadEnter: "NumEnter",
  NumpadEqual: "NumEqual",
  NumpadMultiply: "NumMultiply",
  NumpadSubtract: "NumSubtract",
};

/** What the engine calls a key, from the physical key that was pressed. Null when the engine
 *  cannot register it. The physical key is used so that Shift+2 is the key next to 1, not "!". */
function keyName(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return NAMED_KEYS[code] ?? null;
}

/** Captures a key combination: click, then press the keys. Escape cancels. */
export function HotkeyField({ value, onSave }: { value: string; onSave: (hotkey: string) => Promise<string | null> }) {
  const t = useT();
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      if (event.key === "Escape") {
        setListening(false);
        return;
      }
      // A modifier on its own is held while the main key is pressed: wait for it.
      if (MODIFIER_CODES.has(event.code)) return;
      const modifiers = [event.ctrlKey && "Ctrl", event.shiftKey && "Shift", event.altKey && "Alt"].filter(Boolean);
      const key = keyName(event.code);
      if (!key || modifiers.length === 0) return;
      setListening(false);
      void onSave([...modifiers, key].join("+"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listening, onSave]);

  const keys = value.split("+").filter(Boolean);
  return (
    <button type="button" className="hotkey-field" aria-pressed={listening} onClick={() => setListening(true)}>
      {listening ? <span>{t("settings.listening")}</span> : keys.map((key) => <kbd key={key}>{key}</kbd>)}
    </button>
  );
}

/** The data folder, the logs and their level. */
function DataRack({
  logLevel,
  onLogLevel,
  onClearLog,
  reloadKey,
}: {
  logLevel: LogLevel;
  onLogLevel: (level: LogLevel) => void;
  onClearLog: () => void;
  /** Changes whenever the log was emptied elsewhere, so the viewer reads it again. */
  reloadKey: number;
}) {
  const t = useT();
  const toast = useToast();
  const [lines, setLines] = useState<string[] | null>(null);

  useEffect(() => {
    api
      .logTail(300)
      .then(setLines)
      .catch(() => setLines([]));
  }, [reloadKey]);

  const levels: LogLevel[] = ["error", "warn", "info", "debug"];
  const open = (action: () => Promise<void>) => action().catch((reason) => toast(message(reason), "danger"));

  return (
    <Rack title={t("settings.dataTitle")} tools={lines?.length ? <span className="num">{t("settings.lineCount", { n: lines.length })}</span> : undefined}>
      <div className="fields">
        <Field id="open-data" name={t("settings.dataFolder")} hint={t("settings.dataFolderHint")}>
          <button type="button" className="btn" onClick={() => void open(api.openDataFolder)}>
            <Icon name="folder" className="icon--button" />
            {t("settings.openFolder")}
          </button>
        </Field>
        <Field id="open-logs" name={t("settings.logFolder")} hint={t("settings.logFolderHint")}>
          <button type="button" className="btn" onClick={() => void open(api.openLogsFolder)}>
            <Icon name="folder" className="icon--button" />
            {t("settings.openFolder")}
          </button>
        </Field>
        <Field id="log-level" name={t("settings.logLevel")} hint={t("settings.logLevelHint")}>
          <select id="log-level" className="input" value={logLevel} onChange={(event) => onLogLevel(event.target.value as LogLevel)}>
            {levels.map((level) => (
              <option key={level} value={level}>
                {t(`settings.level.${level}`)}
              </option>
            ))}
          </select>
        </Field>
        <div className="field">
          <div className="field__label">
            <label className="field__name" htmlFor="log">
              {t("settings.logViewer")}
            </label>
            <span className="field__hint">{t("settings.logViewerHint")}</span>
          </div>
          <div className="field__control">
            <div className="input-row">
              <button
                type="button"
                className="btn"
                onClick={() =>
                  api
                    .logTail(300)
                    .then(setLines)
                    .catch((reason) => toast(message(reason), "danger"))
                }
              >
                <Icon name="refresh" className="icon--button" />
                {t("settings.refreshLog")}
              </button>
              <button type="button" className="btn btn--ghost btn--danger" onClick={onClearLog}>
                {t("settings.clearLog")}
              </button>
            </div>
            {lines?.length ? <pre className="log" id="log">{lines.join("\n")}</pre> : <div className="log log--empty">{t("settings.logEmpty")}</div>}
          </div>
        </div>
      </div>
    </Rack>
  );
}
