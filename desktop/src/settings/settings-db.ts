// The settings file of the program: one SQLite database in the user's data folder (<userData>\settings.sqlite; in the installed
// program %APPDATA%\HalfCube, which uninstalling leaves alone). It uses Node's built-in node:sqlite of the Electron main process, so
// no native module ships. Plain Node, no Electron: unit-tested with real files.
//
// Schema (user_version 1):
//   settings(key TEXT PRIMARY KEY, value TEXT)   the values, one text per key (the page validates what a text means)
//   meta(key TEXT PRIMARY KEY, value TEXT)       bookkeeping: legacyImported = "1" once the old local storage was taken over
// The settings table is a contract across versions: later versions may add tables, never change this one. A file of a newer version
// (higher user_version) is used as it is and its version is left alone; keys this version does not know stay in the file untouched.
//
// Opening never throws:
// - A file that is damaged or not ours (SQLite says corrupt or "not a database", quick_check fails, another application_id, a settings
//   table of another shape) is renamed to settings.damaged-<time>.sqlite (with its -wal and -shm), a new file is created and the
//   program starts with the defaults: HC-SETTINGS-001.
// - A file that cannot be opened or created at all (no rights, disk full, locked, the rename failed) is left as it is and the program
//   works on an in-memory database with the same schema for this run: HC-SETTINGS-002.
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SettingsProblem, SettingsWriteResult } from "../../../app/src/prefs/settings-bridge.ts";

export const SETTINGS_FILE_NAME = "settings.sqlite";
/** "HCub" as a 32-bit number in PRAGMA application_id, so a foreign SQLite file at this place is recognised. */
export const SETTINGS_APPLICATION_ID = 0x48437562;
export const SETTINGS_SCHEMA_VERSION = 1;

// SQLite primary result codes (https://www.sqlite.org/rescode.html) that mean the file itself is broken.
const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

const LEGACY_IMPORTED = "legacyImported";

/** The file is damaged or not a settings file of ours. */
class DamagedFile extends Error {}

function sqliteCode(error: unknown): number | undefined {
  const code = (error as { errcode?: unknown } | null)?.errcode;
  return typeof code === "number" ? code & 0xff : undefined;
}

function isDamage(error: unknown): boolean {
  if (error instanceof DamagedFile) return true;
  const code = sqliteCode(error);
  return code === SQLITE_CORRUPT || code === SQLITE_NOTADB;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** settings.damaged-20261211-143005.sqlite: local time, so the user finds the file by the day it happened. */
export function damagedName(at: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `settings.damaged-${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}.sqlite`;
}

export interface SettingsDbOptions {
  /** Full path of the settings file. */
  file: string;
  now?: () => Date;
  log?: (line: string) => void;
  /** Renames a file; injected so a test can make the rename fail. */
  rename?: (from: string, to: string) => void;
}

/** One table row as node:sqlite returns it. */
type Row = Record<string, unknown>;

export class SettingsDb {
  /** Opens the settings file; see the top of this file for what happens when that fails. Never throws. */
  static open(options: SettingsDbOptions): { db: SettingsDb; problem: SettingsProblem | null } {
    const log = options.log ?? (() => undefined);
    const now = options.now ?? (() => new Date());
    const rename = options.rename ?? renameSync;
    const file = options.file;
    // SQLite deletes a write-ahead log it cannot use when the connection to a damaged file closes. A log left by a crash may hold the
    // newest changes, so a copy of it is taken before the file is checked, and goes with the damaged file if the check fails.
    const walCopy = `${file}-wal.before-check`;
    let hasWalCopy = false;
    try {
      mkdirSync(dirname(file), { recursive: true });
      if ((statSync(`${file}-wal`, { throwIfNoEntry: false })?.size ?? 0) > 0) {
        copyFileSync(`${file}-wal`, walCopy);
        hasWalCopy = true;
      }
      const db = new SettingsDb(openChecked(file), true);
      if (hasWalCopy) rmSync(walCopy, { force: true });
      return { db, problem: null };
    } catch (error) {
      if (!isDamage(error)) {
        if (hasWalCopy) rmSync(walCopy, { force: true });
        return SettingsDb.inMemory(log, `Einstellungsdatei nicht nutzbar (${file}): ${messageOf(error)}`, messageOf(error));
      }
      // Put the damaged file aside under a new name (nothing is deleted), then start over with a new one.
      const keptAs = uniqueDamagedName(dirname(file), now());
      const aside = (suffix: string) => join(dirname(file), keptAs + suffix);
      try {
        rename(file, aside(""));
        if (hasWalCopy) rename(walCopy, aside("-wal"));
        else if (existsSync(`${file}-wal`)) rename(`${file}-wal`, aside("-wal"));
        // The shared-memory index is rebuilt from the log; a stale one must not stay next to the new file.
        if (existsSync(`${file}-shm`)) rename(`${file}-shm`, aside("-shm"));
        const db = new SettingsDb(openChecked(file), true);
        log(`Einstellungsdatei beschädigt (${messageOf(error)}); beiseitegelegt als ${keptAs}, neue Datei angelegt.`);
        return { db, problem: { code: "HC-SETTINGS-001", systemText: messageOf(error), keptAs } };
      } catch (second) {
        return SettingsDb.inMemory(log, `Beschädigte Einstellungsdatei konnte nicht ersetzt werden (${file}): ${messageOf(second)}`, `${messageOf(error)}; ${messageOf(second)}`);
      }
    }
  }

  private static inMemory(log: (line: string) => void, line: string, systemText: string): { db: SettingsDb; problem: SettingsProblem } {
    log(`${line} Die Einstellungen gelten nur bis zum Beenden.`);
    const memory = new DatabaseSync(":memory:");
    createSchema(memory);
    return { db: new SettingsDb(memory, false), problem: { code: "HC-SETTINGS-002", systemText } };
  }

  private readonly connection: DatabaseSync;
  /** False when the values live in memory only (HC-SETTINGS-002). */
  readonly persistent: boolean;

  private constructor(connection: DatabaseSync, persistent: boolean) {
    this.connection = connection;
    this.persistent = persistent;
  }

  /** All stored values and whether the old local storage was taken over. */
  load(): { values: Record<string, string>; legacyImported: boolean } {
    const values: Record<string, string> = {};
    for (const row of this.connection.prepare("SELECT key, value FROM settings").all() as Row[]) {
      if (typeof row.key === "string" && typeof row.value === "string") values[row.key] = row.value;
    }
    const flag = this.connection.prepare("SELECT value FROM meta WHERE key = ?").get(LEGACY_IMPORTED) as Row | undefined;
    return { values, legacyImported: flag?.value === "1" };
  }

  /** Sets and removes values in one transaction: all or nothing. */
  write(set: Record<string, string>, remove: readonly string[]): SettingsWriteResult {
    return this.transaction(() => {
      const put = this.connection.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      const drop = this.connection.prepare("DELETE FROM settings WHERE key = ?");
      for (const key of remove) drop.run(key);
      for (const [key, value] of Object.entries(set)) put.run(key, value);
    });
  }

  /** Takes over the old local storage: only keys without a value; marks the move as done in the same transaction. */
  importLegacy(values: Record<string, string>): SettingsWriteResult {
    return this.transaction(() => {
      const put = this.connection.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
      for (const [key, value] of Object.entries(values)) put.run(key, value);
      this.connection.prepare("INSERT INTO meta (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run(LEGACY_IMPORTED);
    });
  }

  close(): void {
    try {
      this.connection.close();
    } catch {
      // Already closed.
    }
  }

  private transaction(body: () => void): SettingsWriteResult {
    try {
      this.connection.exec("BEGIN IMMEDIATE");
      try {
        body();
        this.connection.exec("COMMIT");
      } catch (error) {
        if (this.connection.isTransaction) this.connection.exec("ROLLBACK");
        throw error;
      }
      return { ok: true, persisted: this.persistent };
    } catch (error) {
      return { ok: false, problem: { code: "HC-SETTINGS-002", systemText: messageOf(error) } };
    }
  }
}

function createSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT, WITHOUT ROWID;
  `);
}

/** The columns of a table, in order. */
function columns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((row) => String(row.name));
}

/**
 * Opens the file and makes sure it is a usable settings file of ours, creating the schema in a new one. Throws DamagedFile (or SQLite's
 * corrupt / not-a-database error) for a file that is not, any other error for a file that cannot be opened at all.
 */
function openChecked(file: string): DatabaseSync {
  const db = new DatabaseSync(file, { timeout: 2000 });
  try {
    // WAL: a crash in the middle of a write leaves the last committed state; NORMAL syncs at checkpoints only, so a power cut may lose
    // the newest change but never damages the file (https://www.sqlite.org/pragma.html#pragma_synchronous).
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
    const check = db.prepare("PRAGMA quick_check").all() as Row[];
    if (check.length !== 1 || check[0]?.quick_check !== "ok") throw new DamagedFile(`quick_check: ${check.map((r) => String(r.quick_check)).join("; ")}`);
    const appId = Number((db.prepare("PRAGMA application_id").get() as Row | undefined)?.application_id ?? 0);
    const version = Number((db.prepare("PRAGMA user_version").get() as Row | undefined)?.user_version ?? 0);
    const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as Row[]).map((r) => String(r.name));
    if (appId === 0 && version === 0 && tables.length === 0) {
      // A new, empty file: make it ours.
      db.exec(`PRAGMA application_id = ${SETTINGS_APPLICATION_ID}; PRAGMA user_version = ${SETTINGS_SCHEMA_VERSION};`);
      createSchema(db);
      return db;
    }
    if (appId !== SETTINGS_APPLICATION_ID) throw new DamagedFile(`Not a settings file of this program (application_id ${appId}).`);
    const shape = columns(db, "settings").join(",");
    if (shape !== "key,value") throw new DamagedFile(`The settings table has the columns "${shape}".`);
    // The meta table came with version 1; a file of a later version has it as well. Create it when missing rather than refuse the file.
    createSchema(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** A name for the damaged file that no file in the folder has yet (two damaged starts in the same second). */
function uniqueDamagedName(folder: string, at: Date): string {
  const base = damagedName(at);
  if (!existsSync(join(folder, base))) return base;
  for (let i = 2; ; i++) {
    const name = base.replace(/\.sqlite$/, `-${i}.sqlite`);
    if (!existsSync(join(folder, name))) return name;
  }
}

/** The settings file in a data folder. */
export const settingsFileIn = (dataFolder: string): string => join(dataFolder, SETTINGS_FILE_NAME);
