import { branding } from "../branding.ts";
import { getDesktopBridge } from "../platform.ts";
import type { SettingsBridge, SettingsProblem } from "./settings-bridge.ts";
import { reportSettingsProblem } from "./settings-problems.ts";
import { isSettingKey, isSettingValue } from "./setting-keys.ts";
// The preferences store every setting of the page goes through (theme, language, the settings dialog, welcome screen, update
// bookkeeping). In the desktop program the values live in the settings file of the main process (SQLite in the user's data folder,
// see settings-bridge.ts); without the desktop bridge (the bare dev page in a browser, unit tests) in localStorage as before.
// When a store refuses a write (a key that is not allowed, a full or locked file) the value stays in memory for the running session,
// so a failing store never breaks the app.

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Preferences {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** False once a write had to fall back to memory. */
  readonly persistent: boolean;
}

/** The prefix of the keys in localStorage (the store of older versions and of the bare dev page). */
export const legacyKeyPrefix = `${branding.slug}.`;

/** `getStorage` may throw or return undefined: both mean "no storage". `prefix` goes in front of every key in the storage. */
export function createPreferences(getStorage: () => PreferenceStorage | undefined, prefix: string = legacyKeyPrefix): Preferences {
  const memory = new Map<string, string>();
  let persistent = true;

  const storage = (): PreferenceStorage | undefined => {
    try {
      return getStorage();
    } catch {
      return undefined;
    }
  };

  return {
    get(key) {
      const fromMemory = memory.get(key);
      if (fromMemory !== undefined) return fromMemory;
      try {
        return storage()?.getItem(prefix + key) ?? undefined;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      try {
        const target = storage();
        if (!target) throw new Error("no storage");
        target.setItem(prefix + key, value);
        memory.delete(key);
      } catch {
        persistent = false;
        memory.set(key, value);
      }
    },
    remove(key) {
      memory.delete(key);
      try {
        storage()?.removeItem(prefix + key);
      } catch {
        // Nothing stored that could be removed.
      }
    },
    get persistent() {
      return persistent;
    },
  };
}

/** The settings bridge as a PreferenceStorage (no prefix: the file stores the plain keys of setting-keys.ts). */
export function bridgeStorage(bridge: Pick<SettingsBridge, "get" | "set" | "remove">): PreferenceStorage {
  return {
    getItem: (key) => bridge.get(key) ?? null,
    setItem: (key, value) => bridge.set(key, value),
    removeItem: (key) => bridge.remove(key),
  };
}

/** What migrateLegacyStorage reads: localStorage, or a stand-in in the tests. */
export interface LegacyStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

/**
 * The one-time move of the settings an older version kept in localStorage into the settings file: the allowed keys with a valid value
 * go to the main process (keys the file has already keep their value there). Once the main process answers that it stored them, the
 * moved entries are removed from localStorage, so they can never come back over a later reset or a new file. Runs only while the file
 * says the move has not happened yet. Never throws.
 */
export async function migrateLegacyStorage(bridge: Pick<SettingsBridge, "legacyImported" | "importLegacy">, legacy: LegacyStorage | undefined): Promise<void> {
  if (bridge.legacyImported) return;
  const found: Record<string, string> = {};
  const moved: string[] = [];
  try {
    if (legacy) {
      for (let i = 0; i < legacy.length; i++) {
        const stored = legacy.key(i);
        if (!stored?.startsWith(legacyKeyPrefix)) continue;
        const key = stored.slice(legacyKeyPrefix.length);
        const value = legacy.getItem(stored);
        moved.push(stored);
        if (isSettingKey(key) && isSettingValue(value, key)) found[key] = value;
      }
    }
  } catch {
    // A storage that cannot be read has nothing to move; the file is still marked, so the next start does not try again.
  }
  const result = await bridge.importLegacy(found);
  if (!result.ok || !result.persisted || !legacy) return;
  for (const key of moved) {
    try {
      legacy.removeItem(key);
    } catch {
      // Left behind: harmless, the file says the move is done and nothing reads these entries again.
    }
  }
}

function localStorageOrUndefined(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function createAppPreferences(): Preferences {
  const bridge = getDesktopBridge()?.settings;
  if (!bridge) return createPreferences(localStorageOrUndefined);
  // The move runs before any store reads a value: importLegacy puts the old values into the page's copy at once (synchronously) and
  // tells the main process in the background.
  void migrateLegacyStorage(bridge, localStorageOrUndefined()).catch(() => undefined);
  if (bridge.startupProblem) reportSettingsProblem(bridge.startupProblem, () => bridge.startupProblemShown());
  bridge.onWriteFailure((problem: SettingsProblem) => reportSettingsProblem(problem));
  return createPreferences(() => bridgeStorage(bridge), "");
}

/** The preferences of the running app. */
export const preferences: Preferences = createAppPreferences();
