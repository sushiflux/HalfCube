// The preload side of the settings bridge, kept free of Electron so its rules are unit-testable; the preload script wires the ports
// to ipcRenderer.
//
// Rules:
// - The values are read once, synchronously, when the page loads; `get` answers from them, so reading a setting never waits.
// - `set` and `remove` change the values of this page at once and collect the change; all changes of one task go to the main process
//   as one request (one transaction), after the task (a microtask). Several settings changed together (a graphics level) are stored
//   together or not at all.
// - A key or value that is not allowed throws at once and changes nothing; the main process checks everything again.
// - A failed write keeps the value for this page (the user's choice applies until the program ends) and tells the listeners.
import {
  IPC_SETTINGS_IMPORT,
  IPC_SETTINGS_LOAD,
  IPC_SETTINGS_PROBLEM_SEEN,
  IPC_SETTINGS_WRITE,
  type SettingsBridge,
  type SettingsLoadResult,
  type SettingsProblem,
  type SettingsWriteRequest,
  type SettingsWriteResult,
} from "./settings-bridge.ts";
import { isSettingKey, isSettingValue } from "./setting-keys.ts";

export interface SettingsClientPorts {
  sendSync(channel: string): unknown;
  invoke(channel: string, payload: unknown): Promise<unknown>;
  send(channel: string): void;
  /** Runs a function after the current task; queueMicrotask in the preload script. */
  defer(run: () => void): void;
}

function asLoadResult(raw: unknown): SettingsLoadResult {
  const empty: SettingsLoadResult = { values: {}, legacyImported: true, problem: null };
  if (typeof raw !== "object" || raw === null) return empty;
  const r = raw as Partial<SettingsLoadResult>;
  const values: Record<string, string> = {};
  if (typeof r.values === "object" && r.values !== null) {
    for (const [key, value] of Object.entries(r.values)) if (isSettingKey(key) && isSettingValue(value, key)) values[key] = value;
  }
  return { values, legacyImported: r.legacyImported === true, problem: r.problem ?? null };
}

const failureOf = (error: unknown): SettingsProblem => ({ code: "HC-SETTINGS-002", systemText: error instanceof Error ? error.message : String(error) });

export function createSettingsClient(ports: SettingsClientPorts): SettingsBridge {
  // A page the main process does not trust gets null; it then works on empty values that are never stored.
  const loaded = asLoadResult(ports.sendSync(IPC_SETTINGS_LOAD));
  const values = new Map<string, string>(Object.entries(loaded.values));
  const listeners = new Set<(problem: SettingsProblem) => void>();
  let pendingSet = new Map<string, string>();
  let pendingRemove = new Set<string>();
  let scheduled = false;

  const notify = (problem: SettingsProblem) => {
    for (const listener of [...listeners]) listener(problem);
  };

  const flush = () => {
    scheduled = false;
    if (pendingSet.size === 0 && pendingRemove.size === 0) return;
    const request: SettingsWriteRequest = { set: Object.fromEntries(pendingSet), remove: [...pendingRemove] };
    pendingSet = new Map();
    pendingRemove = new Set();
    ports.invoke(IPC_SETTINGS_WRITE, request).then(
      (raw) => {
        const result = raw as SettingsWriteResult;
        if (result?.ok === false) notify(result.problem);
      },
      (error: unknown) => notify(failureOf(error)),
    );
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    ports.defer(flush);
  };

  return {
    get: (key) => values.get(key),
    set(key, value) {
      if (!isSettingKey(key)) throw new TypeError(`Unknown setting "${String(key)}".`);
      if (!isSettingValue(value, key)) throw new TypeError(`Setting "${key}": a short text without control characters is expected.`);
      values.set(key, value);
      pendingRemove.delete(key);
      pendingSet.set(key, value);
      schedule();
    },
    remove(key) {
      if (!isSettingKey(key)) throw new TypeError(`Unknown setting "${String(key)}".`);
      values.delete(key);
      pendingSet.delete(key);
      pendingRemove.add(key);
      schedule();
    },
    legacyImported: loaded.legacyImported,
    async importLegacy(legacy) {
      const accepted: Record<string, string> = {};
      for (const [key, value] of Object.entries(legacy)) {
        if (!isSettingKey(key) || !isSettingValue(value, key)) continue;
        accepted[key] = value;
        // Values the file has already win, like in the main process.
        if (!values.has(key)) values.set(key, value);
      }
      try {
        return (await ports.invoke(IPC_SETTINGS_IMPORT, accepted)) as SettingsWriteResult;
      } catch (error) {
        return { ok: false, problem: failureOf(error) };
      }
    },
    startupProblem: loaded.problem,
    startupProblemShown: () => ports.send(IPC_SETTINGS_PROBLEM_SEEN),
    onWriteFailure(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
