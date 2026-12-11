// The person's light/dark choice, read synchronously because the colour palette is picked
// once, as the app starts. Native keeps it in a small on-device store.
import Storage from 'expo-sqlite/kv-store';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'neebo.theme';

export function readThemePref(): ThemePref {
  try {
    const v = Storage.getItemSync(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function writeThemePref(pref: ThemePref) {
  Storage.setItemSync(KEY, pref);
}

/** Native apps pick up the new palette the next time they open. */
export const themeAppliesOnReload = false;

export function reloadForTheme() {}
