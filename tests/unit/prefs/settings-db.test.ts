// The settings file of the main process (desktop/src/settings/settings-db.ts), with real SQLite files in a temporary folder: create, read,
// write in one transaction, the one-time move of the old local storage, a file of a newer version, and what happens to a damaged, foreign
// or unreachable file. Never the user's real data folder.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { damagedName, SETTINGS_APPLICATION_ID, SettingsDb, settingsFileIn } from "../../../desktop/src/settings/settings-db.ts";

let folder: string;
let file: string;
const open: SettingsDb[] = [];
const logs: string[] = [];
const at = new Date(2026, 11, 11, 14, 30, 5);

function openDb(extra: Partial<Parameters<typeof SettingsDb.open>[0]> = {}) {
  const result = SettingsDb.open({ file, now: () => at, log: (line) => logs.push(line), ...extra });
  open.push(result.db);
  return result;
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "halfcube-settings-"));
  file = settingsFileIn(join(folder, "data"));
  logs.length = 0;
});

afterEach(() => {
  for (const db of open.splice(0)) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe("SettingsDb", () => {
  it("creates the folder and a new file of its own on the first start", () => {
    const { db, problem } = openDb();
    expect(problem).toBeNull();
    expect(db.persistent).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(db.load()).toEqual({ values: {}, legacyImported: false });
    db.close();
    const raw = new DatabaseSync(file, { readOnly: true });
    expect(raw.prepare("PRAGMA application_id").get()).toEqual({ application_id: SETTINGS_APPLICATION_ID });
    expect(raw.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    expect(raw.prepare("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    raw.close();
  });

  it("keeps values across opening the file again (a restart of the program)", () => {
    const first = openDb().db;
    expect(first.write({ "theme.mode": "dark", "settings.wheelZoom": "down-in" }, [])).toEqual({ ok: true, persisted: true });
    expect(first.write({ language: "de" }, ["settings.wheelZoom"])).toEqual({ ok: true, persisted: true });
    first.close();
    const second = openDb().db;
    expect(second.load().values).toEqual({ "theme.mode": "dark", language: "de" });
  });

  it("opens a healthy file with a log left by a crash and keeps its changes", () => {
    const crashed = openDb().db;
    crashed.write({ "theme.mode": "dark" }, []);
    // The first connection stays open, like a program that ended without closing: its log holds the change.
    expect(readFileSync(`${file}-wal`).length).toBeGreaterThan(0);
    const { db, problem } = openDb();
    expect(problem).toBeNull();
    expect(db.load().values).toEqual({ "theme.mode": "dark" });
    expect(readdirSync(join(folder, "data")).some((n) => n.endsWith(".before-check"))).toBe(false);
  });

  it("writes a request all or nothing", () => {
    const { db } = openDb();
    db.write({ "theme.mode": "dark" }, []);
    // A value that breaks the table's rule (NOT NULL) fails the whole request; the earlier value stays.
    const result = db.write({ "theme.mode": "light", language: null as unknown as string }, []);
    expect(result).toMatchObject({ ok: false, problem: { code: "HC-SETTINGS-002" } });
    expect(db.load().values).toEqual({ "theme.mode": "dark" });
  });

  it("takes over the old local storage once: values in the file win, the move is marked in the same transaction", () => {
    const { db } = openDb();
    db.write({ "theme.mode": "dark" }, []);
    expect(db.importLegacy({ "theme.mode": "light", language: "en" })).toEqual({ ok: true, persisted: true });
    expect(db.load()).toEqual({ values: { "theme.mode": "dark", language: "en" }, legacyImported: true });
  });

  it("uses a file of a newer version as it is and leaves its version and unknown keys alone", () => {
    openDb().db.close();
    const raw = new DatabaseSync(file);
    raw.exec("PRAGMA user_version = 7; CREATE TABLE later (x TEXT); INSERT INTO settings VALUES ('settings.someLaterKey', 'x'), ('theme.mode', 'dark');");
    raw.close();
    const { db, problem } = openDb();
    expect(problem).toBeNull();
    expect(db.load().values).toEqual({ "settings.someLaterKey": "x", "theme.mode": "dark" });
    db.write({ language: "de" }, []);
    db.close();
    const check = new DatabaseSync(file, { readOnly: true });
    expect(check.prepare("PRAGMA user_version").get()).toEqual({ user_version: 7 });
    check.close();
  });

  it("puts a damaged file aside, starts over with defaults and reports HC-SETTINGS-001", () => {
    openDb().db.close();
    writeFileSync(file, Buffer.alloc(8192, 0x41));
    writeFileSync(`${file}-wal`, "left over");
    const { db, problem } = openDb();
    expect(problem).toEqual({ code: "HC-SETTINGS-001", systemText: "file is not a database", keptAs: damagedName(at) });
    expect(damagedName(at)).toBe("settings.damaged-20261211-143005.sqlite");
    expect(db.persistent).toBe(true);
    expect(db.load()).toEqual({ values: {}, legacyImported: false });
    const names = readdirSync(join(folder, "data"));
    expect(names).toContain("settings.damaged-20261211-143005.sqlite");
    expect(names).toContain("settings.damaged-20261211-143005.sqlite-wal");
    // The log is kept as it was, although SQLite removes a log it cannot use when it closes the damaged file.
    expect(readFileSync(join(folder, "data", "settings.damaged-20261211-143005.sqlite-wal"), "utf8")).toBe("left over");
    expect(names.some((n) => n.endsWith(".before-check"))).toBe(false);
    expect(db.write({ "theme.mode": "dark" }, [])).toEqual({ ok: true, persisted: true });
  });

  it("does not overwrite an earlier damaged copy of the same second", () => {
    openDb().db.close();
    writeFileSync(join(folder, "data", damagedName(at)), "older copy");
    writeFileSync(file, Buffer.alloc(4096, 0x42));
    const { problem } = openDb();
    expect(problem?.keptAs).toBe("settings.damaged-20261211-143005-2.sqlite");
  });

  it("treats a foreign SQLite file at this place as damaged", () => {
    openDb().db.close();
    rmSync(file);
    const raw = new DatabaseSync(file);
    raw.exec("CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('mine');");
    raw.close();
    const { problem } = openDb();
    expect(problem?.code).toBe("HC-SETTINGS-001");
    expect(problem?.systemText).toContain("application_id 0");
    expect(readdirSync(join(folder, "data")).some((n) => n.startsWith("settings.damaged-"))).toBe(true);
  });

  it("treats a settings table of another shape as damaged", () => {
    openDb().db.close();
    const raw = new DatabaseSync(file);
    raw.exec("DROP TABLE settings; CREATE TABLE settings (name TEXT, data BLOB);");
    raw.close();
    expect(openDb().problem?.code).toBe("HC-SETTINGS-001");
  });

  it("works in memory for this run when the folder cannot be used, and leaves everything as it is (HC-SETTINGS-002)", () => {
    // A file where the data folder should be: the folder can be neither created nor used.
    writeFileSync(join(folder, "data"), "a file, not a folder");
    const { db, problem } = openDb();
    expect(problem?.code).toBe("HC-SETTINGS-002");
    expect(db.persistent).toBe(false);
    expect(db.write({ "theme.mode": "dark" }, [])).toEqual({ ok: true, persisted: false });
    expect(db.load().values).toEqual({ "theme.mode": "dark" });
    expect(logs.join("\n")).toContain("nur bis zum Beenden");
  });

  it("works in memory when a damaged file cannot be put aside, and keeps the damaged file", () => {
    openDb().db.close();
    writeFileSync(file, Buffer.alloc(8192, 0x41));
    const { db, problem } = openDb({
      rename: () => {
        throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
      },
    });
    expect(problem?.code).toBe("HC-SETTINGS-002");
    expect(problem?.systemText).toContain("file is not a database");
    expect(db.persistent).toBe(false);
    expect(existsSync(file)).toBe(true);
    expect(readdirSync(join(folder, "data")).some((n) => n.startsWith("settings.damaged-"))).toBe(false);
  });
});
