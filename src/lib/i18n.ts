/* Translations. The English file defines the keys; the Italian file is checked against it at compile time. */

import { createContext, useContext } from "react";

import en from "../i18n/en.json";
import it from "../i18n/it.json";

export type TKey = keyof typeof en;

const TABLES: Record<"en" | "it", Record<TKey, string>> = { en, it };

export function resolveLanguage(setting: "system" | "en" | "it"): "en" | "it" {
  if (setting === "system") return navigator.language.toLowerCase().startsWith("it") ? "it" : "en";
  return setting;
}

export type Translate = (key: TKey, params?: Record<string, string | number>) => string;

export function translate(language: "en" | "it"): Translate {
  const table = TABLES[language];
  return (key, params) => {
    let text: string = table[key] ?? en[key] ?? key;
    if (params) {
      for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value));
    }
    return text;
  };
}

/** A preset in the UI language; custom statuses are used as typed. */
export function localizedStatus(status: string, t: Translate): string {
  const key = ("status." + status.toLowerCase().replace(/\s+/g, "-")) as TKey;
  const text = t(key);
  return text === key ? status : text;
}

export const I18nContext = createContext<Translate>(translate("en"));

export function useT(): Translate {
  return useContext(I18nContext);
}
