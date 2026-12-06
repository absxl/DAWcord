/* Application state: the bootstrap, the live engine snapshot, settings actions and toasts. */

import { listen } from "@tauri-apps/api/event";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api, message } from "./api";
import { resolveLanguage, type Translate, translate } from "./i18n";
import type { Bootstrap, Settings, Snapshot, TransportMode } from "./types";
import { updater, type UpdateCheck, type WhatsNew } from "./updater";

export type Page = "dashboard" | "presence" | "stats" | "settings" | "about";

const PAGES: Page[] = ["dashboard", "presence", "stats", "settings", "about"];

/** An update being installed: the download as it stands, then the installer. */
export interface Installing {
  downloaded: number;
  total: number | null;
  phase: "download" | "install";
}

interface Model {
  /** Null until the engine answered; the shell shows nothing rather than default values. */
  boot: Bootstrap | null;
  settings: Settings | null;
  /** The newest engine snapshot, replaced by every `state` event. */
  snapshot: Snapshot | null;
  /** DAW output level from the `meter` events, 0 to 1. */
  level: number;
  loadError: string | null;
  page: Page;
  language: "en" | "it";
  t: Translate;
  /** The newest result of an update check, automatic or manual. Null until one ran. */
  update: UpdateCheck | null;
  /** The release notes of an available update are on screen. */
  updatePrompt: boolean;
  /** The notes of the version that was just installed, until they are closed. */
  whatsNew: WhatsNew | null;
  hideWhatsNew: () => void;
  installing: Installing | null;
  /** Replaces one settings section and returns the saved settings, or the engine's error. */
  save: (section: SectionName, value: unknown) => Promise<string | null>;
  run: (action: () => Promise<Settings>) => Promise<string | null>;
  navigate: (page: Page) => void;
  checkUpdates: () => Promise<string | null>;
  /** Each downloads, verifies and installs a package, then the app restarts. */
  installUpdate: () => Promise<string | null>;
  retryUpdate: () => Promise<string | null>;
  rollbackUpdate: (version: string) => Promise<string | null>;
  showUpdatePrompt: () => void;
  /** Closes the popup. The same version is not offered again in this session. */
  hideUpdatePrompt: () => void;
}

type SectionName = "presence" | "general" | "discord" | "daws" | "updates";

const ModelContext = createContext<Model | null>(null);

export function useModel(): Model {
  const model = useContext(ModelContext);
  if (!model) throw new Error("useModel outside the app");
  return model;
}

interface Toast {
  id: number;
  text: string;
  kind: "info" | "danger";
}

const ToastContext = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

const SECTION_COMMANDS: Record<SectionName, (value: never) => Promise<Settings>> = {
  presence: api.updatePresence as never,
  general: api.updateGeneral as never,
  discord: api.updateDiscord as never,
  daws: api.updateDaws as never,
  updates: api.updateUpdates as never,
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [level, setLevel] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState<Page>("dashboard");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [updatePrompt, setUpdatePrompt] = useState(false);
  const [whatsNew, setWhatsNew] = useState<WhatsNew | null>(null);
  const [installing, setInstalling] = useState<Installing | null>(null);
  // Read by the update listener, which outlives a render: the notes of a fresh update are
  // open, and an available release waits for them to close.
  const notesOpen = useRef(false);
  const deferredPrompt = useRef(false);
  const language = resolveLanguage(settings?.general.language ?? "en");
  // Versions whose popup was closed are not offered again in this session.
  const dismissed = useRef(new Set<string>());
  // Read by listeners that outlive a render.
  const visible = useRef(true);
  const words = useRef(translate(language));
  // Also read by the update listener: whether "install automatically" is on (and this is an
  // installed copy, which is the only kind that can), and whether an install is under way.
  const autoInstall = useRef(false);
  const installingNow = useRef(false);
  useEffect(() => {
    visible.current = snapshot?.uiVisible ?? true;
    words.current = translate(language);
    autoInstall.current = !!settings?.updates.autoInstall && !!boot && !boot.app.portable;
    installingNow.current = !!installing;
  }, [snapshot, language, settings, boot, installing]);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = ++toastId.current;
    setToasts((current) => [...current, { id, text, kind }]);
    setTimeout(() => setToasts((current) => current.filter((entry) => entry.id !== id)), 3600);
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisten: (() => void)[] = [];
    (async () => {
      try {
        // Subscribe before the first snapshot so nothing is missed in between.
        unlisten.push(await listen<Snapshot>("state", (event) => setSnapshot(event.payload)));
        // A change made from the tray, so that a page which later saves its own section does not
        // put the value from before that change back.
        unlisten.push(await listen<Settings>("settings", (event) => setSettings(event.payload)));
        unlisten.push(await listen<{ level: number }>("meter", (event) => setLevel(event.payload.level)));
        unlisten.push(await listen<string>("navigate", (event) => setPage(isPage(event.payload) ? event.payload : "about")));
        unlisten.push(
          await updater.onAvailable(({ payload }) => {
            setUpdate(payload);
            if (!payload.available || !payload.version || dismissed.current.has(payload.version)) return;
            // With "install automatically", a release found in front of the user installs
            // itself at once; one found over the tray, or while a field is being typed in,
            // waits for the next start. The interface owns the trigger, so the automatic
            // check and a manual one can never both start an install.
            if (autoInstall.current && !installingNow.current) {
              const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]");
              if (visible.current && !typing && !notesOpen.current) {
                toast(words.current("update.autoToast", { version: payload.version }));
                installingNow.current = true;
                setInstalling({ downloaded: 0, total: null, phase: "download" });
                void updater.install().catch((error) => {
                  installingNow.current = false;
                  setInstalling(null);
                  toast(message(error), "danger");
                });
                return;
              }
              toast(words.current("update.autoDeferred", { version: payload.version }));
              return;
            }
            // The popup only appears in front of someone: never over a field being typed in,
            // never while the window is hidden in the tray.
            const typing = document.activeElement?.matches("input, textarea, select, [contenteditable]");
            if (visible.current && !typing && !notesOpen.current) setUpdatePrompt(true);
            else toast(words.current("update.toast", { version: payload.version }));
          }),
        );
        unlisten.push(
          await updater.onProgress(({ payload }) => {
            setInstalling((current) => (current ? { ...current, ...payload } : current));
          }),
        );
        unlisten.push(
          await updater.onInstalling(() => {
            setInstalling((current) => (current ? { ...current, phase: "install" } : current));
          }),
        );
        const loaded = await api.bootstrap();
        if (disposed) return;
        setBoot(loaded);
        setSettings(loaded.settings);
        setSnapshot(loaded.snapshot);
        // A check that ran before this interface started, such as the automatic one at launch
        // while the app sat in the tray. Its release notes open unless they were shown already.
        setUpdate(loaded.update);
        setWhatsNew(loaded.whatsNew);
        notesOpen.current = !!loaded.whatsNew;
        // Two popups at once is one too many: the release that is waiting gets its turn after.
        // With "install automatically" there is no popup at all: the check that runs shortly
        // after this start finds the release again and installs it.
        const auto = loaded.settings.updates.autoInstall && !loaded.app.portable;
        if (loaded.update?.available && !loaded.updateAnnounced && !auto) {
          if (loaded.whatsNew) deferredPrompt.current = true;
          else setUpdatePrompt(true);
        }
        // An update that did not finish is reported once, when it is found at launch.
        updater.state().then(
          (state) => {
            if (state.failure) toast(words.current("update.failedToast", { version: state.failure.to }), "danger");
          },
          () => undefined,
        );
        // The first frame is painted now: the window can appear without a flash.
        await api.uiReady();
      } catch (error) {
        if (!disposed) setLoadError(message(error));
      }
    })();
    return () => {
      disposed = true;
      for (const stop of unlisten) stop();
    };
  }, [toast]);

  const run = useCallback(async (action: () => Promise<Settings>) => {
    try {
      setSettings(await action());
      return null;
    } catch (error) {
      return message(error);
    }
  }, []);

  const save = useCallback(
    (section: SectionName, value: unknown) => run(() => SECTION_COMMANDS[section](value as never)),
    [run],
  );

  const navigate = useCallback((next: Page) => {
    setPage(next);
    document.querySelector(".main")?.scrollTo({ top: 0 });
  }, []);

  const checkUpdates = useCallback(async () => {
    try {
      setUpdate(await updater.check());
      return null;
    } catch (error) {
      return message(error);
    }
  }, []);

  const installPackage = useCallback(async (action: () => Promise<void>) => {
    setInstalling({ downloaded: 0, total: null, phase: "download" });
    try {
      // The installer restarts the app, so a success never comes back.
      await action();
      return null;
    } catch (error) {
      setInstalling(null);
      return message(error);
    }
  }, []);
  const installUpdate = useCallback(() => installPackage(() => updater.install()), [installPackage]);
  const retryUpdate = useCallback(() => installPackage(() => updater.retry()), [installPackage]);
  const rollbackUpdate = useCallback(
    (version: string) => installPackage(() => updater.rollback(version)),
    [installPackage],
  );

  const showUpdatePrompt = useCallback(() => setUpdatePrompt(true), []);
  const hideWhatsNew = useCallback(() => {
    setWhatsNew(null);
    notesOpen.current = false;
    if (deferredPrompt.current) {
      deferredPrompt.current = false;
      setUpdatePrompt(true);
    }
  }, []);
  const hideUpdatePrompt = useCallback(() => {
    setUpdatePrompt(false);
    if (update?.version) dismissed.current.add(update.version);
  }, [update]);

  const model = useMemo<Model>(
    () => ({
      boot, settings, snapshot, level, loadError, page, language, t: translate(language), save, run, navigate,
      update, updatePrompt, whatsNew, hideWhatsNew, installing, checkUpdates, installUpdate, retryUpdate, rollbackUpdate,
      showUpdatePrompt, hideUpdatePrompt,
    }),
    [
      boot, settings, snapshot, level, loadError, page, language, save, run, navigate,
      update, updatePrompt, whatsNew, hideWhatsNew, installing, checkUpdates, installUpdate, retryUpdate, rollbackUpdate,
      showUpdatePrompt, hideUpdatePrompt,
    ],
  );

  return (
    <ModelContext.Provider value={model}>
      <ToastContext.Provider value={toast}>{children}</ToastContext.Provider>
      <div className="toasts" aria-live="polite">
        {toasts.map((entry) => (
          <div key={entry.id} className={`toast${entry.kind === "danger" ? " toast--danger" : ""}`} role="status">
            {entry.text}
          </div>
        ))}
      </div>
    </ModelContext.Provider>
  );
}

function isPage(value: string): value is Page {
  return (PAGES as string[]).includes(value);
}

/** The actions the screens call. Each returns the engine's error text when it fails. */
export function useActions() {
  const { run, snapshot } = useModel();
  return useMemo(
    () => ({
      setTransport: (mode: TransportMode) => run(() => api.setTransport(mode)),
      setStatus: (status: string) => run(() => api.setStatus(status)),
      setPresenceEnabled: (enabled: boolean) => run(() => api.setPresenceEnabled(enabled)),
      addCustomStatus: (name: string) => run(() => api.addCustomStatus(name)),
      removeCustomStatus: (name: string) => run(() => api.removeCustomStatus(name)),
      resetSettings: () => run(() => api.resetSettings()),
      resetTimer: () => api.resetSessionTimer().then(
        () => null,
        (error) => message(error),
      ),
    }),
    [run, snapshot],
  );
}
