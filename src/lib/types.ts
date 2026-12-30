/* The contract with the Rust engine. Every shape mirrors a serde struct there, camelCase on the wire. */

import type { UpdateCheck } from "./updater";

export type Language = "system" | "en" | "it";
export type Theme = "dark" | "light" | "system" | "oled";
export type AccentMode = "followDaw" | "fixed";
export type TransportMode = "playing" | "idle" | "auto";
export type ElapsedMode = "session" | "playing" | "off";
export type UpdateChannel = "stable" | "beta";
export type LogLevel = "error" | "warn" | "info" | "debug";

export interface Button {
  label: string;
  url: string;
}

export interface General {
  language: Language;
  theme: Theme;
  accentMode: AccentMode;
  fixedAccent: string;
  preferredDaw: string | null;
  startMinimized: boolean;
  closeToTray: boolean;
  suspendUi: boolean;
  runAtStartup: boolean;
  hotkey: string;
  logLevel: LogLevel;
  checkIn: boolean;
}

export interface Presence {
  enabled: boolean;
  transport: TransportMode;
  status: string;
  customStatuses: string[];
  customProjectName: string;
  customProjectEnabled: boolean;
  showExtension: boolean;
  hideProjectName: boolean;
  detailsTemplate: string;
  stateTemplate: string;
  idleTemplate: string;
  elapsed: ElapsedMode;
  largeImage: string;
  smallImagePlaying: string;
  smallImageIdle: string;
  buttons: Button[];
  autoIdleMinutes: number;
}

export interface Discord {
  clientId: string;
  assets: Record<string, string>;
}

export interface DawSettings {
  disabled: string[];
}

export interface StatsSettings {
  enabled: boolean;
}

export interface Updates {
  autoCheck: boolean;
  autoInstall: boolean;
  channel: UpdateChannel;
}

export interface Settings {
  schemaVersion: number;
  general: General;
  presence: Presence;
  discord: Discord;
  daws: DawSettings;
  stats: StatsSettings;
  updates: Updates;
}

/* ---- Engine snapshot ------------------------------------------------------------------------ */

export type ConnState = "connecting" | "connected" | "disconnected";

export interface ConnView {
  state: ConnState;
  user: string | null;
  error: string | null;
}

/** Colours the UI borrows from a DAW. */
export interface DawTheme {
  id: string;
  label: string;
  accent: string;
  accent2: string;
  led: string;
  chart: string[];
}

export interface DawView {
  id: string;
  name: string;
  vendor: string;
  project: string;
  fileName: string | null;
  exe: string;
  pid: number;
  /** Unix time at which the project was detected. */
  since: number;
  theme: DawTheme;
  /** Discord asset key in use for this DAW. */
  asset: string;
  /** Bundled preview image path. */
  art: string;
}

export interface RunningDaw {
  id: string;
  name: string;
  project: string;
  exe: string;
  pid: number;
}

/** Exactly what was last sent to Discord. */
export interface Activity {
  /** The card's title line; empty when an own application keeps its registered name. */
  name: string;
  details: string;
  state: string;
  start: number | null;
  largeImage: string;
  largeText: string;
  smallImage: string;
  smallText: string;
  buttons: Button[];
}

export interface TransportView {
  mode: TransportMode;
  audible: boolean;
  active: boolean;
  autoAvailable: boolean;
  idleMinutes: number;
}

export interface PresenceView {
  enabled: boolean;
  status: string;
  activity: Activity | null;
  error: string | null;
}

export interface SessionView {
  startedAt: number | null;
  seconds: number;
}

export interface Snapshot {
  discord: ConnView;
  daw: DawView | null;
  running: RunningDaw[];
  transport: TransportView;
  presence: PresenceView;
  session: SessionView;
  /** The theme the UI should use right now. */
  theme: DawTheme;
  uiVisible: boolean;
}

/* ---- Bootstrap ----------------------------------------------------------------------------- */

export interface DawInfo {
  id: string;
  name: string;
  vendor: string;
  theme: DawTheme;
  asset: string;
  art: string;
  extensions: string[];
  titleMarker: string;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  logDir: string;
  portable: boolean;
  hotkeyError: string | null;
}

export interface LegacyImport {
  source: string;
  backup: string | null;
  startupEntryTakenOver: boolean;
}

export interface LoadReport {
  created: boolean;
  corruptFile: string | null;
  legacy: LegacyImport | null;
  migrated: boolean;
  readOnly: boolean;
  /** The file was written by a newer DAWcord: it is read, never written, and nothing can be changed. */
  newerSchema: boolean;
}

export interface Bootstrap {
  settings: Settings;
  /** The Discord application DAWcord ships with, in use while the user's own ID is blank. */
  defaultDiscordClientId: string;
  loadReport: LoadReport;
  daws: DawInfo[];
  themes: DawTheme[];
  presets: string[];
  app: AppInfo;
  /** Outgoing links, so the UI and the tray menu can never disagree. */
  links: { repo: string; discord: string; donate: string; website: string };
  snapshot: Snapshot | null;
  /** The last update check, if one ran before this interface started. */
  update: UpdateCheck | null;
  /** The release notes of that update were already shown. */
  updateAnnounced: boolean;
  /** The notes of a version that has just been installed, the first time the interface starts. */
  whatsNew: { version: string; notes: string } | null;
}

/* ---- Statistics ------------------------------------------------------------------------------ */

export interface SessionRow {
  id: number;
  startedAt: number;
  endedAt: number;
  daw: string;
  project: string;
  seconds: number;
  activeSeconds: number;
}

export interface DayTotal {
  /** Local date, YYYY-MM-DD. */
  date: string;
  seconds: number;
  activeSeconds: number;
}

export interface WeekTotal {
  /** Local date of the Monday that starts the week. */
  weekOf: string;
  seconds: number;
  activeSeconds: number;
}

export interface ProjectTotal {
  daw: string;
  project: string;
  seconds: number;
  activeSeconds: number;
  sessions: number;
}

export interface DawTotal {
  daw: string;
  seconds: number;
  activeSeconds: number;
  sessions: number;
}

/** The period just before the one shown. Null for the longest ranges. */
export interface PreviousPeriod {
  totalSeconds: number;
  activeSeconds: number;
  sessionCount: number;
  projectCount: number;
}

/** Runs of days with time, over all history. */
export interface Streak {
  current: number;
  longest: number;
}

export interface LongestSession {
  project: string;
  daw: string;
  seconds: number;
  startedAt: number;
}

export interface StatsSummary {
  rangeDays: number;
  totalSeconds: number;
  activeSeconds: number;
  sessionCount: number;
  days: DayTotal[];
  weeks: WeekTotal[];
  projects: ProjectTotal[];
  /** The 50 most recent sessions, newest first. */
  recent: SessionRow[];
  previous: PreviousPeriod | null;
  /** Seconds per hour of the local day, 0 to 23. */
  hours: number[];
  streak: Streak;
  longestSession: LongestSession | null;
  /** Time per DAW, every DAW whatever the filter. */
  daws: DawTotal[];
}

export type SessionSort = "newest" | "oldest" | "longest" | "shortest";

export interface SessionsQuery {
  text?: string | null;
  daw?: string | null;
  sort: SessionSort;
  limit: number;
  offset: number;
}

export interface SessionsPage {
  rows: SessionRow[];
  /** How many sessions match, not only the ones on this page. */
  total: number;
}

/** How an import went: what was added, and what was left out. */
export interface ImportReport {
  imported: number;
  skipped: number;
}

/** A picture the user chose for the share card, as a data URL the page can draw. */
export interface PickedImage {
  name: string;
  dataUrl: string;
}

/* ---- Diagnostics ----------------------------------------------------------------------------- */

export interface CandidateWindow {
  exe: string;
  class: string;
  title: string;
  visible: boolean;
}

export interface AudioCheck {
  daw: string;
  pid: number;
  meterable: boolean;
  peak: number;
}

export interface Diagnostics {
  version: string;
  running: RunningDaw[];
  candidates: CandidateWindow[];
  audio: AudioCheck[];
  taskbarLight: boolean;
  report: string;
}
