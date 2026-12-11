// Web version of theme-pref.ts: the browser's localStorage is synchronous already.
export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'neebo.theme';

export function readThemePref(): ThemePref {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function writeThemePref(pref: ThemePref) {
  globalThis.localStorage?.setItem(KEY, pref);
}

/** On the web the page reloads straight away with the new palette. */
export const themeAppliesOnReload = true;

export function reloadForTheme() {
  globalThis.location?.reload();
}
