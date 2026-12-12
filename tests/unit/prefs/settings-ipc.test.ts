// The settings IPC (desktop/src/settings/settings-ipc.ts): only the main frame of the program's own page may read or write, every request is
// checked again in the main process (known fields, allowed keys, short texts without control characters, bounded size), nothing of a refused
// request is written, and the start problem is reported until the page says it showed it. Electron is replaced by a fake ipcMain; the
// settings file is a real one in a temporary folder.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SettingsDb as SettingsDbType } from "../../../desktop/src/settings/settings-db.ts";

type Frame = { url: string; parent: unknown } | null;
type Event = { senderFrame: Frame; returnValue?: unknown };
type Handler = (event: Event, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const listeners = new Map<string, Handler>();

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    on: (channel: string, handler: Handler) => listeners.set(channel, handler),
  },
}));

const { installSettingsIpc, parseWriteRequest } = await import("../../../desktop/src/settings/settings-ipc.ts");
const { SettingsDb, settingsFileIn } = await import("../../../desktop/src/settings/settings-db.ts");
const bridge = await import("../../../app/src/prefs/settings-bridge.ts");
const { MAX_SETTING_VALUE_LENGTH, SETTING_KEYS } = await import("../../../app/src/prefs/setting-keys.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const iframe: Frame = { url: "app://halfcube/index.html", parent: own };
const foreign: Frame = { url: "https://example.com/", parent: null };
const isTrustedFrame = (frame: Frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/");

let folder: string;
let db: SettingsDbType;
const logs: string[] = [];

function install(problem: Parameters<typeof installSettingsIpc>[0]["problem"] = null) {
  handlers.clear();
  listeners.clear();
  installSettingsIpc({ db, problem, isTrustedFrame, log: (line) => logs.push(line) });
}

function load(frame: Frame = own): unknown {
  const event: Event = { senderFrame: frame };
  listeners.get(bridge.IPC_SETTINGS_LOAD)!(event);
  return event.returnValue;
}

const write = (payload: unknown, frame: Frame = own) => Promise.resolve().then(() => handlers.get(bridge.IPC_SETTINGS_WRITE)!({ senderFrame: frame }, payload));
const importLegacy = (payload: unknown, frame: Frame = own) => Promise.resolve().then(() => handlers.get(bridge.IPC_SETTINGS_IMPORT)!({ senderFrame: frame }, payload));

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "halfcube-settings-ipc-"));
  db = SettingsDb.open({ file: settingsFileIn(folder) }).db;
  logs.length = 0;
  install();
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe("settings IPC", () => {
  it("loads the stored values synchronously for the program's own page", async () => {
    expect(await write({ set: { "theme.mode": "dark", language: "de" }, remove: [] })).toEqual({ ok: true, persisted: true });
    expect(load()).toEqual({ values: { "theme.mode": "dark", language: "de" }, legacyImported: false, problem: null });
  });

  it("hands only the allowed keys to the page; keys of a newer version stay in the file", () => {
    db.write({ "settings.fromALaterVersion": "x", "theme.mode": "dark" }, []);
    expect((load() as { values: unknown }).values).toEqual({ "theme.mode": "dark" });
    expect(db.load().values).toHaveProperty("settings.fromALaterVersion", "x");
  });

  it("answers nothing to a frame that is not the main frame of the program's own page", async () => {
    for (const frame of [iframe, foreign, null]) {
      expect(load(frame)).toBeNull();
      await expect(write({ set: { "theme.mode": "dark" }, remove: [] }, frame)).rejects.toThrow("Only the program's own page");
      await expect(importLegacy({ "theme.mode": "dark" }, frame)).rejects.toThrow("Only the program's own page");
    }
    expect(db.load().values).toEqual({});
  });

  it("refuses requests outside the allowed shape and writes nothing of them", async () => {
    const bad: unknown[] = [
      null,
      "theme.mode=dark",
      [],
      { set: {} },
      { remove: [] },
      { set: {}, remove: [], path: "C:\\Windows\\x.sqlite" },
      { set: { "../../etc": "x" }, remove: [] },
      { set: { "settings.unknown": "x" }, remove: [] },
      { set: { "theme.mode": "dark", file: "x" }, remove: [] },
      { set: { "theme.mode": 1 }, remove: [] },
      { set: { "theme.mode": "" }, remove: [] },
      { set: { "theme.mode": "da\u0000rk" }, remove: [] },
      { set: { "theme.mode": "x".repeat(MAX_SETTING_VALUE_LENGTH + 1) }, remove: [] },
      { set: { "theme.mode": "dark" }, remove: ["theme.mode"] },
      { set: {}, remove: ["settings.unknown"] },
      { set: {}, remove: "theme.mode" },
      { set: {}, remove: Array.from({ length: SETTING_KEYS.length + 1 }, () => "theme.mode") },
      { set: Object.create({ "theme.mode": "dark" }) as object, remove: [] },
    ];
    for (const payload of bad) await expect(write(payload)).rejects.toThrow(TypeError);
    await expect(importLegacy({ "settings.unknown": "x" })).rejects.toThrow(TypeError);
    await expect(importLegacy(["theme.mode", "dark"])).rejects.toThrow(TypeError);
    expect(db.load()).toEqual({ values: {}, legacyImported: false });
    expect(logs.filter((l) => l.includes("abgelehnt")).length).toBe(bad.length + 2);
  });

  it("takes the panel arrangement only as a valid arrangement and refuses anything else under its key", async () => {
    const { defaultPanelLayout, formatPanelLayout } = await import("../../../app/src/screens/main/panels/panel-layout-schema.ts");
    const valid = formatPanelLayout({ ...defaultPanelLayout(), widths: { left: 320, right: null } });
    expect(await write({ set: { "panels.layout": valid }, remove: [] })).toEqual({ ok: true, persisted: true });
    for (const value of ["{}", "left", valid.replace("320", "9999"), valid.replace('"browser"]', '"browser","browser"]'), valid + "x".repeat(5000)]) {
      await expect(write({ set: { "panels.layout": value }, remove: [] })).rejects.toThrow(TypeError);
    }
    expect(db.load().values).toEqual({ "panels.layout": valid });
  });

  it("parses a well-formed request", () => {
    expect(parseWriteRequest({ set: { "settings.startGrid": "off" }, remove: ["theme.key"] })).toEqual({ set: { "settings.startGrid": "off" }, remove: ["theme.key"] });
  });

  it("takes over the old local storage once and says so in the next load", async () => {
    await write({ set: { "theme.mode": "dark" }, remove: [] });
    expect(await importLegacy({ "theme.mode": "light", "welcome.hidden": "1" })).toEqual({ ok: true, persisted: true });
    expect(load()).toEqual({ values: { "theme.mode": "dark", "welcome.hidden": "1" }, legacyImported: true, problem: null });
  });

  it("reports the start problem with every load until the page says it showed it", () => {
    const problem = { code: "HC-SETTINGS-001" as const, systemText: "file is not a database", keptAs: "settings.damaged-20261211-143005.sqlite" };
    install(problem);
    expect((load() as { problem: unknown }).problem).toEqual(problem);
    expect((load() as { problem: unknown }).problem).toEqual(problem);
    // Only the program's own page can clear it.
    listeners.get(bridge.IPC_SETTINGS_PROBLEM_SEEN)!({ senderFrame: foreign });
    expect((load() as { problem: unknown }).problem).toEqual(problem);
    listeners.get(bridge.IPC_SETTINGS_PROBLEM_SEEN)!({ senderFrame: own });
    expect((load() as { problem: unknown }).problem).toBeNull();
  });

  it("answers a failed write with HC-SETTINGS-002 instead of throwing", async () => {
    db.close();
    const result = await write({ set: { "theme.mode": "dark" }, remove: [] });
    expect(result).toMatchObject({ ok: false, problem: { code: "HC-SETTINGS-002" } });
    expect(logs.some((l) => l.includes("HC-SETTINGS-002"))).toBe(true);
  });
});
