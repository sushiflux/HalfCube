// The settings file of a program under test (desktop/src/settings/settings-db.ts), read and written straight from the test process with
// node:sqlite. The program keeps the file open in WAL mode, which lets a second process read and write it. The page reads the file once when
// it loads, so a value written here counts from the next page load on; a value the page writes reaches the file shortly after (in the
// background), so checks of stored values poll.
//
// Every program the suite starts has its own temporary data folder (HALFCUBE_USER_DATA, electron-app.ts): these helpers never touch the
// settings of the installed program or of the dev program.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The settings file of a program started by launchElectron (its `userData` folder). */
export const settingsFileOf = (userData: string): string => join(userData, "data", "settings.sqlite");

function withFile<T>(file: string, run: (db: DatabaseSync) => T): T {
  if (!existsSync(file)) throw new Error(`The settings file ${file} does not exist (the program creates it when it starts).`);
  const db = new DatabaseSync(file, { timeout: 5000 });
  try {
    return run(db);
  } finally {
    db.close();
  }
}

/** The stored text of a key (e.g. "theme.mode", "settings.wheelZoom"), or null. */
export function readSetting(file: string, key: string): string | null {
  return withFile(file, (db) => {
    const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value?: unknown } | undefined;
    return typeof row?.value === "string" ? row.value : null;
  });
}

/** Every stored value. */
export function readSettings(file: string): Record<string, string> {
  return withFile(file, (db) => Object.fromEntries((db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[]).map((r) => [r.key, r.value])));
}

/** Stores values as the settings dialog would (full keys, e.g. "settings.updateCheck"); the next page load reads them. */
export function writeSettings(file: string, values: Record<string, string>): void {
  withFile(file, (db) => {
    const put = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    db.exec("BEGIN IMMEDIATE");
    for (const [key, value] of Object.entries(values)) put.run(key, value);
    db.exec("COMMIT");
  });
}

/** Removes one stored value; the next page load reads the default. */
export function removeSetting(file: string, key: string): void {
  withFile(file, (db) => db.prepare("DELETE FROM settings WHERE key = ?").run(key));
}

/** Removes every stored value (the bookkeeping of the one-time move stays): the next page load starts like a first start. */
export function clearSettings(file: string): void {
  withFile(file, (db) => db.exec("DELETE FROM settings"));
}

/** The dialog settings (keys of app/src/prefs/settings.ts) as full keys of the settings file. */
export const dialogSettings = (values: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(values).map(([k, v]) => [`settings.${k}`, v]));
