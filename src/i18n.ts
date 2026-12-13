// Tiny in-app i18n. Covers Mowl's own chrome (toolbar, settings panel, About,
// dialogs, tab bar, find/replace, the block menu, the emoji picker) plus the
// editor placeholder. Milkdown/Crepe's own micro-UI (slash menu, link/table
// tooltips, image upload, LaTeX, code language picker) stays English.
//
// Only English (lang/en.json) is compiled in: it is the fallback and the list of
// keys. Every other language is a file in the `lang` folder next to the exe
// (de.json, es.json, …), read by the backend at startup and handed to
// `setLanguages()`. A `<code>.user.json` next to it overrides single texts of
// that language (or adds a language of one's own) and is never touched by updates.
//
// No app imports — this is a leaf module.

import EN_JSON from "../lang/en.json";

/** "system" (follow the OS) or a language code such as "en", "de", "pt-br". */
export type LangPref = string;
export type Lang = string;

const { _name: EN_NAME, ...EN } = EN_JSON;
export type I18nKey = keyof typeof EN;

/** A language file as the backend delivers it (`lang/<code>[.user].json`). */
export interface LangFile {
  code: string;
  user: boolean;
  strings: Record<string, string>;
}

export interface LangInfo {
  code: string;
  name: string;
}

const DICT = new Map<Lang, Partial<Record<string, string>>>([["en", EN]]);
const NAMES = new Map<Lang, string>([["en", EN_NAME]]);

/** Replace the loaded languages (English stays built in). */
export function setLanguages(files: LangFile[]): void {
  DICT.clear();
  NAMES.clear();
  DICT.set("en", EN);
  NAMES.set("en", EN_NAME);
  // base files first, so a user file always lands on top of its language
  for (const f of [...files].sort((a, b) => Number(a.user) - Number(b.user))) {
    const { _name, ...texts } = f.strings;
    const base = DICT.get(f.code) ?? {};
    DICT.set(f.code, { ...base, ...texts });
    // a user file names a language only if no base file does
    if (_name && (!f.user || !NAMES.has(f.code))) NAMES.set(f.code, _name);
    if (!NAMES.has(f.code)) NAMES.set(f.code, f.code);
  }
}

/** Languages that can be chosen, English first, then by name. */
export function availableLanguages(): LangInfo[] {
  const list = [...NAMES].map(([code, name]) => ({ code, name }));
  list.sort((a, b) =>
    a.code === "en" ? -1 : b.code === "en" ? 1 : a.name.localeCompare(b.name),
  );
  return list;
}

let current: Lang = "en";
const listeners = new Set<() => void>();

/** Language to use for a preference; falls back to English if it is not available. */
export function resolveLang(pref: LangPref): Lang {
  if (pref !== "system") return DICT.has(pref) ? pref : "en";
  for (const raw of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const tag = (raw ?? "").toLowerCase();
    if (DICT.has(tag)) return tag;
    const base = tag.split("-")[0];
    if (DICT.has(base)) return base;
  }
  return "en";
}

export function getLang(): Lang {
  return current;
}

/** Set the active language and notify listeners (no-op if unchanged, unless `force`). */
export function setLang(pref: LangPref, force = false): void {
  const next = resolveLang(pref);
  if (next === current && !force) return;
  current = next;
  document.documentElement.lang = current;
  for (const cb of listeners) cb();
}

export function onLangChange(cb: () => void): void {
  listeners.add(cb);
}

export function t(
  key: I18nKey,
  vars?: Record<string, string | number>,
): string {
  const s = DICT.get(current)?.[key] ?? EN[key] ?? key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (_, k) =>
    k in vars ? String(vars[k]) : `{${k}}`,
  );
}

/** Apply `data-i18n` / `data-i18n-title` / `data-i18n-aria` attributes. */
export function applyStaticI18n(root: ParentNode = document): void {
  document.documentElement.lang = current;
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n as I18nKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle as I18nKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAria as I18nKey));
  });
}
