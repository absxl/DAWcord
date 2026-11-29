/* The application root: applies the theme and shows the current screen. */

import { useEffect, useState } from "react";

import { I18nContext } from "./lib/i18n";
import { AppProvider, useModel, type Page } from "./lib/store";
import { AboutPage } from "./features/About";
import { Dashboard } from "./features/Dashboard";
import { PresencePage } from "./features/Presence";
import { SettingsPage } from "./features/Settings";
import { Sidebar, Titlebar } from "./features/Shell";
import { useWindowShortcuts } from "./features/Shortcuts";
import { StatsPage } from "./features/Stats";
import { UpdatePrompt, WhatsNewDialog } from "./features/Updates";

const SCREENS: Record<Page, () => React.JSX.Element | null> = {
  dashboard: Dashboard,
  presence: PresencePage,
  stats: StatsPage,
  settings: SettingsPage,
  about: AboutPage,
};

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/** `data-mode` and `data-accent` on the root switch every colour in the stylesheets. */
function useTheme() {
  const { settings, snapshot } = useModel();
  const theme = settings?.general.theme ?? "dark";
  const systemIsDark = useMediaQuery("(prefers-color-scheme: dark)");
  const accent = snapshot?.theme.id ?? "dawcord";

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = theme === "system" ? (systemIsDark ? "dark" : "light") : theme;
    root.dataset.accent = accent;
  }, [theme, systemIsDark, accent]);
}

function Shell() {
  const { page, boot, snapshot, loadError, t, language } = useModel();
  useTheme();
  useWindowShortcuts();

  // The document language follows the interface language, for screen readers.
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  if (loadError) {
    return (
      <main className="main">
        <div className="page narrow">
          <p className="page__lead">{t("startup.failed")}</p>
          <p className="text-danger">{loadError}</p>
        </div>
      </main>
    );
  }
  // Nothing is drawn with default values: the first frame already shows real state.
  if (!boot || !snapshot) {
    return (
      <main className="main" aria-busy="true">
        <p className="page__lead">{t("startup.loading")}</p>
      </main>
    );
  }
  const Screen = SCREENS[page];
  return (
    <>
      <Titlebar />
      <div className="shell">
        <Sidebar />
        {/* Keyed by page so each screen plays its enter transition once. */}
        <main className="main" key={page}>
          <Screen />
        </main>
      </div>
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}

function Root() {
  const { t } = useModel();
  return (
    <I18nContext.Provider value={t}>
      <div className="app">
        <Shell />
        <UpdatePrompt />
        <WhatsNewDialog />
      </div>
    </I18nContext.Provider>
  );
}
