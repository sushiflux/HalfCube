// The settings part of the desktop bridge: the Electron main process owns the settings file (SQLite in the user's data folder,
// desktop/src/settings/), the preload script keeps the values of this page and hands them out synchronously, and writes go back
// to the main process in the background. The page never names a path. Plan: intern/plaene/einstellungen-sqlite.md.
import { branding } from "../branding.ts";

/** Synchronous: the stored values, read once when the page loads, so the first frame already has the user's theme and language. */
export const IPC_SETTINGS_LOAD = `${branding.slug}:settings-load`;
/** Changes of one task of the page, written in one transaction. */
export const IPC_SETTINGS_WRITE = `${branding.slug}:settings-write`;
/** The one-time move of the settings an older version kept in the page's local storage. */
export const IPC_SETTINGS_IMPORT = `${branding.slug}:settings-import`;
/** The page has shown the start problem; the main process stops reporting it. */
export const IPC_SETTINGS_PROBLEM_SEEN = `${branding.slug}:settings-problem-seen`;

/**
 * Why the settings are not what the user set.
 * HC-SETTINGS-001: the settings file could not be read (damaged, or not a settings file); it was put aside as `keptAs` and the
 *   program started with the defaults in a new file.
 * HC-SETTINGS-002: the settings file cannot be opened or written (no rights, disk full, locked); the settings of this run are kept
 *   in memory only and are lost at exit.
 */
export type SettingsProblemCode = "HC-SETTINGS-001" | "HC-SETTINGS-002";

export interface SettingsProblem {
  code: SettingsProblemCode;
  /** The system's or SQLite's own words, for the details of the notice. */
  systemText: string;
  /** HC-SETTINGS-001: the file name the damaged file was renamed to (in the same folder). */
  keptAs?: string;
}

/** The answer of IPC_SETTINGS_LOAD. */
export interface SettingsLoadResult {
  /** Stored values of the allowed keys (setting-keys.ts). */
  values: Record<string, string>;
  /** True once the local storage of an older version was taken over (or there was nothing to take over). */
  legacyImported: boolean;
  /** What went wrong when the program opened the file; null when nothing did. Reported until the page says it showed it. */
  problem: SettingsProblem | null;
}

/** The body of IPC_SETTINGS_WRITE. */
export interface SettingsWriteRequest {
  set: Record<string, string>;
  remove: string[];
}

/** The answer of IPC_SETTINGS_WRITE and IPC_SETTINGS_IMPORT. `persisted` false: kept in memory only (HC-SETTINGS-002 at the start). */
export type SettingsWriteResult = { ok: true; persisted: boolean } | { ok: false; problem: SettingsProblem };

export interface SettingsBridge {
  /** The stored value of a key, or undefined. Synchronous: the preload script holds the values of this page. */
  get(key: string): string | undefined;
  /** Stores a value: the page sees it at once, the file gets it in the background. Throws for a key or value that is not allowed. */
  set(key: string, value: string): void;
  /** Removes a value (back to the default). Throws for a key that is not allowed. */
  remove(key: string): void;
  /** Whether the local storage of an older version was taken over already. */
  readonly legacyImported: boolean;
  /**
   * Takes over values from the local storage of an older version: keys that have a value already keep it. Resolves with the main
   * process's answer; the page clears the local storage only after an answer with `persisted: true`.
   */
  importLegacy(values: Record<string, string>): Promise<SettingsWriteResult>;
  /** The problem of opening the settings file at the start, or null. */
  readonly startupProblem: SettingsProblem | null;
  /** Tells the main process the start problem was shown, so the next page load does not show it again. */
  startupProblemShown(): void;
  /** Called when a background write failed; returns the function that removes the listener. */
  onWriteFailure(listener: (problem: SettingsProblem) => void): () => void;
}
