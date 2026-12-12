// The page side of the settings: the preload's client (app/src/prefs/settings-client.ts) answers reads from the values loaded at the start,
// sends the changes of one task as one request, refuses keys and values that are not allowed and reports failed writes; the one-time move
// of the old local storage (migrateLegacyStorage in app/src/prefs/preferences.ts) clears the old entries only after the main process stored
// them; the problems are shown once per code (settings-problems.ts).
import { beforeEach, describe, expect, it } from "vitest";
import { createPreferences, bridgeStorage, migrateLegacyStorage, type LegacyStorage } from "../../../app/src/prefs/preferences.ts";
import { IPC_SETTINGS_IMPORT, IPC_SETTINGS_LOAD, IPC_SETTINGS_PROBLEM_SEEN, IPC_SETTINGS_WRITE, type SettingsWriteResult } from "../../../app/src/prefs/settings-bridge.ts";
import { createSettingsClient } from "../../../app/src/prefs/settings-client.ts";
import { reportSettingsProblem, resetSettingsProblemsForTests, subscribeSettingsProblems, takeSettingsProblems } from "../../../app/src/prefs/settings-problems.ts";
import { createSettingsStore } from "../../../app/src/prefs/settings.ts";

interface Fake {
  loadAnswer: unknown;
  invokes: Array<{ channel: string; payload: unknown }>;
  sends: string[];
  deferred: Array<() => void>;
  answer: (channel: string, payload: unknown) => Promise<unknown>;
}

function fakePorts(loadAnswer: unknown): Fake & Parameters<typeof createSettingsClient>[0] {
  const fake: Fake = {
    loadAnswer,
    invokes: [],
    sends: [],
    deferred: [],
    answer: () => Promise.resolve({ ok: true, persisted: true } satisfies SettingsWriteResult),
  };
  return Object.assign(fake, {
    sendSync: (channel: string) => (channel === IPC_SETTINGS_LOAD ? fake.loadAnswer : undefined),
    invoke: (channel: string, payload: unknown) => {
      fake.invokes.push({ channel, payload });
      return fake.answer(channel, payload);
    },
    send: (channel: string) => fake.sends.push(channel),
    defer: (run: () => void) => fake.deferred.push(run),
  });
}

const runDeferred = (fake: Fake) => {
  for (const run of fake.deferred.splice(0)) run();
};
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => resetSettingsProblemsForTests());

describe("settings client (preload)", () => {
  it("answers reads from the values loaded at the start, and drops what is not allowed", () => {
    const ports = fakePorts({ values: { "theme.mode": "dark", "settings.unknown": "x", language: "a\nb" }, legacyImported: true, problem: null });
    const client = createSettingsClient(ports);
    expect(client.get("theme.mode")).toBe("dark");
    expect(client.get("settings.unknown")).toBeUndefined();
    expect(client.get("language")).toBeUndefined();
    expect(client.legacyImported).toBe(true);
    expect(client.startupProblem).toBeNull();
  });

  it("works on empty values when the main process answered nothing (a frame it does not trust)", () => {
    const client = createSettingsClient(fakePorts(null));
    expect(client.get("theme.mode")).toBeUndefined();
    expect(client.legacyImported).toBe(true);
  });

  it("sends the changes of one task as one request, the last change of a key winning", () => {
    const ports = fakePorts({ values: { "theme.key": "graphit" }, legacyImported: true, problem: null });
    const client = createSettingsClient(ports);
    client.set("theme.mode", "dark");
    client.set("settings.startGrid", "off");
    client.remove("theme.key");
    client.set("theme.mode", "light");
    client.remove("settings.startGrid");
    expect(client.get("theme.mode")).toBe("light");
    expect(client.get("theme.key")).toBeUndefined();
    expect(ports.invokes).toEqual([]);
    expect(ports.deferred.length).toBe(1);
    runDeferred(ports);
    expect(ports.invokes).toEqual([{ channel: IPC_SETTINGS_WRITE, payload: { set: { "theme.mode": "light" }, remove: ["theme.key", "settings.startGrid"] } }]);
  });

  it("refuses keys and values that are not allowed at once, without changing anything", () => {
    const ports = fakePorts({ values: {}, legacyImported: true, problem: null });
    const client = createSettingsClient(ports);
    expect(() => client.set("settings.unknown", "x")).toThrow(TypeError);
    expect(() => client.set("theme.mode", "")).toThrow(TypeError);
    expect(() => client.set("theme.mode", "x\u0000")).toThrow(TypeError);
    expect(() => client.remove("../settings.sqlite")).toThrow(TypeError);
    expect(ports.deferred).toEqual([]);
  });

  it("keeps the value and tells the listeners when a write fails", async () => {
    const ports = fakePorts({ values: {}, legacyImported: true, problem: null });
    ports.answer = () => Promise.resolve({ ok: false, problem: { code: "HC-SETTINGS-002", systemText: "disk I/O error" } });
    const client = createSettingsClient(ports);
    const seen: unknown[] = [];
    const off = client.onWriteFailure((p) => seen.push(p));
    client.set("theme.mode", "dark");
    runDeferred(ports);
    await settle();
    expect(seen).toEqual([{ code: "HC-SETTINGS-002", systemText: "disk I/O error" }]);
    expect(client.get("theme.mode")).toBe("dark");
    // A rejected request (the main process refused it) is a failure as well.
    ports.answer = () => Promise.reject(new Error("refused"));
    client.set("theme.mode", "light");
    runDeferred(ports);
    await settle();
    expect(seen[1]).toEqual({ code: "HC-SETTINGS-002", systemText: "refused" });
    off();
    client.set("theme.mode", "dark");
    runDeferred(ports);
    await settle();
    expect(seen.length).toBe(2);
  });

  it("passes the start problem on and tells the main process when it was shown", () => {
    const problem = { code: "HC-SETTINGS-001", systemText: "file is not a database", keptAs: "settings.damaged-20261211-143005.sqlite" };
    const ports = fakePorts({ values: {}, legacyImported: false, problem });
    const client = createSettingsClient(ports);
    expect(client.startupProblem).toEqual(problem);
    client.startupProblemShown();
    expect(ports.sends).toEqual([IPC_SETTINGS_PROBLEM_SEEN]);
  });

  it("serves the settings store of the page through the preferences (prefix-free keys)", () => {
    const ports = fakePorts({ values: { "settings.wheelZoom": "down-in" }, legacyImported: true, problem: null });
    const client = createSettingsClient(ports);
    const store = createSettingsStore(createPreferences(() => bridgeStorage(client), ""));
    expect(store.getState().wheelZoom).toBe("down-in");
    store.setMany({ graphicsQuality: "custom", startGrid: "off" });
    runDeferred(ports);
    expect(ports.invokes).toEqual([{ channel: IPC_SETTINGS_WRITE, payload: { set: { "settings.graphicsQuality": "custom", "settings.startGrid": "off" }, remove: [] } }]);
  });
});

class FakeLocalStorage implements LegacyStorage {
  readonly map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

describe("moving the old local storage", () => {
  const legacyEntries = () => {
    const legacy = new FakeLocalStorage();
    legacy.map.set("halfcube.theme.mode", "dark");
    legacy.map.set("halfcube.settings.startGrid", "off");
    legacy.map.set("halfcube.settings.unknown", "x");
    legacy.map.set("halfcube.language", "de\u0000");
    legacy.map.set("other.app.key", "kept");
    return legacy;
  };

  it("hands the allowed entries over, puts them into the page's values at once and clears them once they are stored", async () => {
    const ports = fakePorts({ values: { "theme.mode": "light" }, legacyImported: false, problem: null });
    const client = createSettingsClient(ports);
    const legacy = legacyEntries();
    const done = migrateLegacyStorage(client, legacy);
    // Synchronously: the stores that read next already see the old values; the file's own values win.
    expect(client.get("settings.startGrid")).toBe("off");
    expect(client.get("theme.mode")).toBe("light");
    await done;
    expect(ports.invokes).toEqual([{ channel: IPC_SETTINGS_IMPORT, payload: { "theme.mode": "dark", "settings.startGrid": "off" } }]);
    expect([...legacy.map.keys()]).toEqual(["other.app.key"]);
  });

  it("keeps the old entries when the main process could not store them", async () => {
    for (const answer of [{ ok: true, persisted: false }, { ok: false, problem: { code: "HC-SETTINGS-002", systemText: "x" } }]) {
      const ports = fakePorts({ values: {}, legacyImported: false, problem: null });
      ports.answer = () => Promise.resolve(answer);
      const legacy = legacyEntries();
      await migrateLegacyStorage(createSettingsClient(ports), legacy);
      expect(legacy.map.size).toBe(5);
    }
  });

  it("does nothing once the file says the move happened", async () => {
    const ports = fakePorts({ values: {}, legacyImported: true, problem: null });
    const legacy = legacyEntries();
    await migrateLegacyStorage(createSettingsClient(ports), legacy);
    expect(ports.invokes).toEqual([]);
    expect(legacy.map.size).toBe(5);
  });

  it("marks the move as done also without a local storage", async () => {
    const ports = fakePorts({ values: {}, legacyImported: false, problem: null });
    await migrateLegacyStorage(createSettingsClient(ports), undefined);
    expect(ports.invokes).toEqual([{ channel: IPC_SETTINGS_IMPORT, payload: {} }]);
  });
});

describe("settings problems", () => {
  it("are queued once per code and tell their listeners", () => {
    let calls = 0;
    const off = subscribeSettingsProblems(() => calls++);
    reportSettingsProblem({ code: "HC-SETTINGS-002", systemText: "a" });
    reportSettingsProblem({ code: "HC-SETTINGS-002", systemText: "b" });
    reportSettingsProblem({ code: "HC-SETTINGS-001", systemText: "c", keptAs: "x.sqlite" });
    off();
    expect(calls).toBe(2);
    expect(takeSettingsProblems().map((p) => p.problem.systemText)).toEqual(["a", "c"]);
    expect(takeSettingsProblems()).toEqual([]);
  });
});
