/* Typed wrappers over the Tauri IPC commands. Command and argument names are camelCase on the wire. */

import { invoke } from "@tauri-apps/api/core";

import type {
  Bootstrap,
  Diagnostics,
  DawSettings,
  Discord,
  General,
  ImportReport,
  PickedImage,
  Presence,
  Settings,
  Snapshot,
  SessionSort,
  SessionsPage,
  StatsSummary,
  TransportMode,
  Updates,
} from "./types";

/** The error a command returned, as the engine wrote it. */
export function message(error: unknown): string {
  return typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
}

export const api = {
  bootstrap: () => invoke<Bootstrap>("get_bootstrap"),
  state: () => invoke<Snapshot | null>("get_state"),
  hotkeyError: () => invoke<string | null>("get_hotkey_error"),
  uiReady: () => invoke<void>("ui_ready"),

  setTransport: (mode: TransportMode) => invoke<Settings>("set_transport", { mode }),
  setStatus: (status: string) => invoke<Settings>("set_status_text", { status }),
  setPresenceEnabled: (enabled: boolean) => invoke<Settings>("set_presence_enabled", { enabled }),
  addCustomStatus: (name: string) => invoke<Settings>("add_custom_status", { name }),
  removeCustomStatus: (name: string) => invoke<Settings>("remove_custom_status", { name }),
  updatePresence: (value: Presence) => invoke<Settings>("update_presence", { value }),
  updateGeneral: (value: General) => invoke<Settings>("update_general", { value }),
  updateDiscord: (value: Discord) => invoke<Settings>("update_discord", { value }),
  updateDaws: (value: DawSettings) => invoke<Settings>("update_daws", { value }),
  updateUpdates: (value: Updates) => invoke<Settings>("update_updates", { value }),
  resetSettings: () => invoke<Settings>("reset_settings"),
  resetSessionTimer: () => invoke<void>("reset_session_timer"),

  logTail: (lines: number) => invoke<string[]>("get_log_tail", { lines }),
  clearLogs: () => invoke<void>("clear_logs"),
  /** Totals for one DAW, or for all of them. */
  stats: (rangeDays: number, daw?: string | null) => invoke<StatsSummary>("get_stats", { rangeDays, daw: daw ?? null }),
  sessions: (query: { text?: string | null; daw?: string | null; sort: SessionSort; limit: number; offset: number }) => invoke<SessionsPage>("get_sessions", { query }),
  clearStats: () => invoke<void>("clear_stats"),
  exportStats: (format: "csv" | "json", rangeDays: number) => invoke<string | null>("export_stats", { format, rangeDays }),
  /** Asks which statistics backup to read in, then merges its sessions. */
  importStats: () => invoke<ImportReport | null>("import_stats"),
  diagnostics: (query: string | null) => invoke<Diagnostics>("get_diagnostics", { query }),
  /** Asks where to save and writes a PNG given as a data URL. */
  saveImage: (fileName: string, dataUrl: string) => invoke<string | null>("save_image", { fileName, dataUrl }),
  /** Asks for a picture to put behind the figures on the share card. */
  pickImage: () => invoke<PickedImage | null>("pick_image"),

  openLink: (url: string) => invoke<void>("open_link", { url }),
  openRepo: () => invoke<void>("open_repo"),
  openDataFolder: () => invoke<void>("open_data_folder"),
  openLogsFolder: () => invoke<void>("open_logs_folder"),

  minimize: () => invoke<void>("window_minimize"),
  toggleMaximize: () => invoke<void>("window_toggle_maximize"),
  close: () => invoke<void>("window_close"),
  hide: () => invoke<void>("window_hide"),
};

export type Section = "presence" | "general" | "discord" | "daws" | "updates";
