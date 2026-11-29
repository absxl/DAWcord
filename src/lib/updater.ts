/* The updater over IPC: signed releases from GitHub, a Stable and a Beta channel.
 * Implemented by the engine's updater module. */

import { invoke } from "@tauri-apps/api/core";
import { listen, type EventCallback, type UnlistenFn } from "@tauri-apps/api/event";

import { message } from "./api";

export interface UpdateCheck {
  /** A newer version exists on the selected channel. */
  available: boolean;
  version: string | null;
  /** Release notes, as markdown. */
  notes: string | null;
  /** Publication date, `YYYY-MM-DD`. */
  date: string | null;
}

/** An update that was started: from which version, to which, when. */
export interface Pending {
  from: string;
  to: string;
  /** Unix time, in seconds. */
  at: number;
  endpoint: string;
}

export interface UpdateState {
  /** Updates that took effect, oldest first. */
  updates: Pending[];
  /** Earlier versions the user came from, newest first. */
  rollback: string[];
  /** An update that did not take effect, until it is retried or dismissed. */
  failure: Pending | null;
}

/** The release notes of the version that was just installed. */
export interface WhatsNew {
  version: string;
  notes: string;
}

export interface InstallProgress {
  downloaded: number;
  total: number | null;
}

const on = <T,>(name: string, callback: EventCallback<T>): Promise<UnlistenFn> => listen(name, callback);

export const updater = {
  check: () => invoke<UpdateCheck>("check_updates"),
  /** Downloads, verifies the signature and runs the installer, which restarts the app. */
  install: () => invoke<void>("install_update"),
  /** Repeats an update that did not take effect. */
  retry: () => invoke<void>("retry_update"),
  /** Goes back to an earlier version through the same signed path. */
  rollback: (version: string) => invoke<void>("rollback_update", { version }),
  dismissFailure: () => invoke<void>("dismiss_update_failure"),
  state: () => invoke<UpdateState>("get_update_state"),

  /** An automatic check found a release. */
  onAvailable: (callback: EventCallback<UpdateCheck>) => on("update://available", callback),
  onProgress: (callback: EventCallback<InstallProgress>) => on("update://progress", callback),
  /** The download is verified and the installer is starting: the app is about to restart. */
  onInstalling: (callback: EventCallback<unknown>) => on("update://installing", callback),
  error: message,
};
