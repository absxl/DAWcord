/* Shortcuts inside the window. The shortcut that shows the window again is registered with
 * Windows; these work while the window itself has the keyboard. */

import { useEffect } from "react";

import { api } from "../lib/api";
import { useModel, type Page } from "../lib/store";

const ORDER: Page[] = ["dashboard", "presence", "stats", "settings", "about"];

export function useWindowShortcuts() {
  const { navigate } = useModel();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A dialog has its own Escape, and the shortcut capture is listening for keys.
      if (document.querySelector(".overlay, .hotkey-field[aria-pressed='true']")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        api.hide().catch(() => undefined);
        return;
      }
      // Only real text entry counts as typing: a focused radio button or checkbox must not
      // swallow the shortcuts.
      const target = event.target as HTMLElement | null;
      const typing = target?.closest('input:not([type="radio"]):not([type="checkbox"]):not([type="range"]), textarea, select, [contenteditable="true"]');
      if (typing || !event.ctrlKey || event.altKey || event.shiftKey) return;
      const page = /^[1-5]$/.test(event.key)
        ? ORDER[Number(event.key) - 1]
        : event.code === "Comma" || event.key === ","
          ? "settings"
          : null;
      if (!page) return;
      event.preventDefault();
      navigate(page);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}
