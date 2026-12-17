// IPC of the program settings: the page reads the stored values synchronously when it loads, and writes changes and the one-time move
// of its old local storage. Like files-ipc.ts, only the main frame of the program's own page may call, and every argument is checked here
// again (the preload's checks are not a boundary): only the keys of app/src/prefs/setting-keys.ts, values as short texts without control
// characters, no field beyond the expected ones, at most one entry per key. The page never names a path. Keys with a value of their own form
// are checked against that form here too (isSettingValue): the panel arrangement, the recently used commands and the line styles per theme and
// mode ("lines.<theme>.<mode>", a JSON text of at most MAX_LINE_STYLES_LENGTH characters with only the known line types and fields, see
// app/src/prefs/line-styles-schema.ts), and the key map ("keys.preset", one of the presets; "keys.overrides", a JSON text of at most
// MAX_KEY_OVERRIDES_LENGTH characters with command ids and chords that are no fixed key, see app/src/keys/keymap-schema.ts).
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import {
  IPC_SETTINGS_IMPORT,
  IPC_SETTINGS_LOAD,
  IPC_SETTINGS_PROBLEM_SEEN,
  IPC_SETTINGS_WRITE,
  type SettingsLoadResult,
  type SettingsProblem,
  type SettingsWriteRequest,
  type SettingsWriteResult,
} from "../../../app/src/prefs/settings-bridge.ts";
import { isSettingKey, isSettingValue, MAX_SETTING_ENTRIES } from "../../../app/src/prefs/setting-keys.ts";
import { isPlainObject, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import type { SettingsDb } from "./settings-db.ts";

/** A key-to-text object of allowed keys and values. */
export function parseValues(what: string, raw: unknown): Record<string, string> {
  if (!isPlainObject(raw)) throw new TypeError(`${what}: an object is expected.`);
  const entries = Object.entries(raw);
  if (entries.length > MAX_SETTING_ENTRIES) throw new TypeError(`${what}: more than ${MAX_SETTING_ENTRIES} entries.`);
  const out: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!isSettingKey(key)) throw new TypeError(`${what}: unknown setting "${String(key).slice(0, 80)}".`);
    if (!isSettingValue(value, key)) throw new TypeError(`${what}.${key}: a short text without control characters (or a value of that setting's own form) is expected.`);
    out[key] = value;
  }
  return out;
}

export function parseWriteRequest(raw: unknown): SettingsWriteRequest {
  if (!isPlainObject(raw)) throw new TypeError("settings: an object is expected.");
  refuseUnknownKeys("settings", raw, ["set", "remove"]);
  const set = parseValues("settings.set", raw.set);
  if (!Array.isArray(raw.remove)) throw new TypeError("settings.remove: a list is expected.");
  if (raw.remove.length > MAX_SETTING_ENTRIES) throw new TypeError(`settings.remove: more than ${MAX_SETTING_ENTRIES} entries.`);
  const remove: string[] = [];
  for (const key of raw.remove as unknown[]) {
    if (!isSettingKey(key)) throw new TypeError("settings.remove: unknown setting.");
    if (Object.hasOwn(set, key)) throw new TypeError(`settings: "${key}" is set and removed in one request.`);
    remove.push(key);
  }
  return { set, remove };
}

export interface SettingsIpcOptions {
  db: SettingsDb;
  /** What went wrong when the file was opened; reported with every load until the page says it showed it. */
  problem: SettingsProblem | null;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
  /** The page has loaded the stored values (the program starts or the page is replaced): the main process may apply what it owns (the size of the interface). */
  onLoaded?: (values: Record<string, string>) => void;
  /** The page's change was stored: the values it set and the keys it removed. */
  onWritten?: (request: SettingsWriteRequest) => void;
}

/** The values of the allowed keys only: keys a newer version stored stay in the file but are not handed to this page. */
function allowedOnly(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) if (isSettingKey(key) && isSettingValue(value, key)) out[key] = value;
  return out;
}

export function installSettingsIpc(opts: SettingsIpcOptions): void {
  let problem = opts.problem;

  ipcMain.on(IPC_SETTINGS_LOAD, (event: IpcMainEvent) => {
    if (!opts.isTrustedFrame(event.senderFrame)) {
      opts.log(`${IPC_SETTINGS_LOAD} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
      event.returnValue = null;
      return;
    }
    try {
      const loaded = opts.db.load();
      const result: SettingsLoadResult = { values: allowedOnly(loaded.values), legacyImported: loaded.legacyImported, problem };
      event.returnValue = result;
      opts.onLoaded?.(result.values);
    } catch (error) {
      // Reading a file that opened fine failed (the disk went away): the page starts with the defaults and says so.
      const text = error instanceof Error ? error.message : String(error);
      opts.log(`Einstellungen konnten nicht gelesen werden: ${text}`);
      const result: SettingsLoadResult = { values: {}, legacyImported: true, problem: problem ?? { code: "HC-SETTINGS-002", systemText: text } };
      event.returnValue = result;
    }
  });

  ipcMain.on(IPC_SETTINGS_PROBLEM_SEEN, (event: IpcMainEvent) => {
    if (opts.isTrustedFrame(event.senderFrame)) problem = null;
  });

  const handle = (channel: string, run: (raw: unknown) => SettingsWriteResult) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, raw: unknown): SettingsWriteResult => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
        throw new Error("Only the program's own page may change the settings.");
      }
      let result: SettingsWriteResult;
      try {
        result = run(raw);
      } catch (error) {
        opts.log(`${channel} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      if (!result.ok) opts.log(`Einstellungen konnten nicht gespeichert werden (${result.problem.code}): ${result.problem.systemText}`);
      return result;
    });
  };

  handle(IPC_SETTINGS_WRITE, (raw) => {
    const request = parseWriteRequest(raw);
    const result = opts.db.write(request.set, request.remove);
    if (result.ok) opts.onWritten?.(request);
    return result;
  });
  handle(IPC_SETTINGS_IMPORT, (raw) => opts.db.importLegacy(parseValues("import", raw)));
}
