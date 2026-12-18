// The IPC of the bug report. Only the main frame of the program's own page may call, and every argument is validated here again. The page cannot name an address or
// a path: a report goes to the address of the build, a file goes where the user points in the system's own dialog.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { basename, dirname, isAbsolute, sep } from "node:path";
import type { DialogLabels } from "../../../app/src/files/types.ts";
import {
  IPC_REPORT_INFO,
  IPC_REPORT_REDACT,
  IPC_REPORT_SAVE,
  IPC_REPORT_SEND,
  MAX_REDACT_LENGTH,
  MAX_SAVE_LENGTH,
  type ReportInfo,
  type ReportRedactRequest,
  type ReportSaveRequest,
  type ReportSaveResult,
  type ReportSendResult,
  type ReportSystem,
} from "../../../app/src/report/report-types.ts";
import { replaceNames } from "../../../app/src/report/scrub.ts";
import { cleanText, parsePayload, type ReportPayload } from "../../../app/src/report/wire.ts";
import { isUnsafeTarget, parseLabels, parseSuggestedName, withExportExtension } from "../files/export-ipc.ts";
import { classifyWriteError, writeFileAtomically, type FsPort, type SystemPort } from "../files/file-service.ts";
import { isPlainObject, parseText, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import type { RelayClient } from "./relay-client.ts";

const EXTENSION = ".txt";

export function parseReportPayload(raw: unknown): ReportPayload {
  const payload = parsePayload(raw);
  if (payload === undefined) throw new TypeError("reportSend: not a report.");
  return payload;
}

export function parseRedactRequest(raw: unknown): ReportRedactRequest {
  if (!isPlainObject(raw)) throw new TypeError("reportRedact: an object is expected.");
  refuseUnknownKeys("reportRedact", raw, ["text", "by"]);
  if (typeof raw.text !== "string" || raw.text.length > MAX_REDACT_LENGTH) throw new TypeError(`reportRedact.text: a text of at most ${MAX_REDACT_LENGTH} characters is expected.`);
  return { text: raw.text, by: parseText("reportRedact.by", raw.by, 40) };
}

export function parseReportSave(raw: unknown): ReportSaveRequest {
  if (!isPlainObject(raw)) throw new TypeError("reportSave: an object is expected.");
  refuseUnknownKeys("reportSave", raw, ["text", "suggestedName", "labels"]);
  if (typeof raw.text !== "string" || raw.text.trim() === "" || raw.text.length > MAX_SAVE_LENGTH || raw.text !== cleanText(raw.text)) {
    throw new TypeError("reportSave.text: the text of a report is expected.");
  }
  const labels = parseLabels(raw.labels);
  return { text: raw.text, suggestedName: parseSuggestedName(raw.suggestedName), ...(labels ? { labels } : {}) };
}

export interface ReportServiceOptions {
  relay: RelayClient;
  system: () => Promise<ReportSystem>;
  /** The names of the user's account and of the computer. */
  ownNames: () => readonly string[];
  /** The native dialog; null when the user cancels. */
  pickTarget: (ownerId: number, options: { labels?: DialogLabels; defaultPath: string }) => Promise<string | null>;
  fs: FsPort;
  files: SystemPort;
  log: (line: string) => void;
}

export class ReportService {
  private readonly options: ReportServiceOptions;
  private readonly asking = new Set<number>();

  constructor(options: ReportServiceOptions) {
    this.options = options;
  }

  async info(): Promise<ReportInfo> {
    return { canSend: this.options.relay.canSend, system: await this.options.system() };
  }

  redact(request: ReportRedactRequest): string {
    return replaceNames(request.text, this.options.ownNames(), request.by);
  }

  send(payload: ReportPayload): Promise<ReportSendResult> {
    return this.options.relay.send(payload);
  }

  async save(ownerId: number, request: ReportSaveRequest): Promise<ReportSaveResult> {
    if (this.asking.has(ownerId)) throw new Error("A report is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await this.write(ownerId, request);
    } finally {
      this.asking.delete(ownerId);
    }
  }

  private async write(ownerId: number, request: ReportSaveRequest): Promise<ReportSaveResult> {
    const { fs, files, log, pickTarget } = this.options;
    const failed = (systemText: string): ReportSaveResult => {
      log(`bug report not saved: ${systemText}`);
      return { kind: "error", error: { code: "HC-REPORT-007", systemText } };
    };
    let defaultPath = withExportExtension(request.suggestedName, EXTENSION);
    let path: string;
    for (;;) {
      const picked = await pickTarget(ownerId, { ...(request.labels ? { labels: request.labels } : {}), defaultPath });
      if (picked === null) return { kind: "cancelled" };
      if (!isAbsolute(picked)) return failed("The chosen target is not a full path.");
      path = withExportExtension(picked, EXTENSION);
      if (isUnsafeTarget(path)) return failed("The chosen name is a device name or a stream name.");
      // The dialog asked about overwriting the name the user typed; with the extension appended it can be another file that exists.
      if (path === picked || !(await this.exists(path))) break;
      defaultPath = path;
    }
    try {
      await writeFileAtomically({ fs, system: files }, path, new TextEncoder().encode(`${request.text}\n`));
    } catch (error) {
      return failed(classifyWriteError(error).systemText.replaceAll(`${dirname(path)}${sep}`, ""));
    }
    return { kind: "saved", displayName: basename(path) };
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await this.options.fs.stat(path);
      return true;
    } catch {
      return false;
    }
  }
}

export function installReportIpc(opts: { service: ReportService; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  const { service } = opts;
  const handle = <T>(channel: string, work: (raw: unknown, ownerId: number) => T | Promise<T>): void => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} refused: request from an untrusted frame (${event.senderFrame?.url ?? "unknown"})`);
        throw new Error("Only the program's own page may report bugs.");
      }
      try {
        return await work(raw, event.sender.id);
      } catch (error) {
        opts.log(`${channel} refused: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
    });
  };
  handle(IPC_REPORT_INFO, () => service.info());
  handle(IPC_REPORT_REDACT, (raw) => service.redact(parseRedactRequest(raw)));
  handle(IPC_REPORT_SEND, (raw) => service.send(parseReportPayload(raw)));
  handle(IPC_REPORT_SAVE, (raw, ownerId) => service.save(ownerId, parseReportSave(raw)));
}
