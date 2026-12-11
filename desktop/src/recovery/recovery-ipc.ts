// IPC of crash recovery: the page lists, writes, restores and discards autosave entries. Like files-ipc.ts, only the main
// frame of the program's own page may call, and every argument is validated here again (the preload's coercion is not a
// boundary). The page never sends a path: the original file of a document is named by its file token.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  IPC_RECOVERY_DISCARD,
  IPC_RECOVERY_LIST,
  IPC_RECOVERY_RESTORE,
  IPC_RECOVERY_WRITE,
  type RecoveryDiscardResult,
  type RecoveryListResult,
  type RecoveryRestoreRequest,
  type RecoveryRestoreResult,
  type RecoveryWriteRequest,
  type RecoveryWriteResult,
} from "../../../app/src/files/types.ts";
import { isPlainObject, parseFlag, parseText, parseToken, refuseUnknownKeys, type Frame } from "../files/files-ipc.ts";
import { RECOVERY_ID, type RecoveryService } from "./recovery-service.ts";

export interface RecoveryIpcOptions {
  service: RecoveryService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  /** Largest byte count the page may hand over for one autosave. */
  maxEntryBytes: number;
  log: (line: string) => void;
}

const MAX_NAME = 200;

function parseId(what: string, value: unknown): string {
  if (typeof value !== "string" || !RECOVERY_ID.test(value)) throw new TypeError(`${what}: a document id (8 to 64 letters, digits, "_" or "-") is expected.`);
  return value;
}

export function parseRecoveryWrite(raw: unknown, maxEntryBytes: number): RecoveryWriteRequest {
  if (!isPlainObject(raw)) throw new TypeError("recovery.write: an object is expected.");
  refuseUnknownKeys("recovery.write", raw, ["id", "displayName", "token", "bytes"]);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("recovery.write.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength > maxEntryBytes) throw new TypeError(`recovery.write.bytes: more than ${maxEntryBytes} bytes.`);
  return {
    id: parseId("recovery.write.id", raw.id),
    displayName: parseText("recovery.write.displayName", raw.displayName, MAX_NAME),
    token: raw.token === null ? null : parseToken("recovery.write.token", raw.token),
    bytes: raw.bytes,
  };
}

export function parseRecoveryRestore(raw: unknown): RecoveryRestoreRequest {
  if (!isPlainObject(raw)) throw new TypeError("recovery.restore: an object is expected.");
  refuseUnknownKeys("recovery.restore", raw, ["id", "token", "force", "ignoreOriginal", "reread"]);
  const request: RecoveryRestoreRequest = { id: parseId("recovery.restore.id", raw.id) };
  if (raw.token !== undefined) request.token = parseToken("recovery.restore.token", raw.token);
  if (raw.force !== undefined) request.force = parseFlag("recovery.restore.force", raw.force);
  if (raw.ignoreOriginal !== undefined) request.ignoreOriginal = parseFlag("recovery.restore.ignoreOriginal", raw.ignoreOriginal);
  if (raw.reread !== undefined) request.reread = parseFlag("recovery.restore.reread", raw.reread);
  if (request.reread === true && Object.keys(raw).length > 2) throw new TypeError("recovery.restore.reread: cannot be combined with other fields.");
  if (request.force === true && request.token === undefined) throw new TypeError('recovery.restore.force: needs the token of a "locked" answer.');
  if (request.ignoreOriginal === true && (request.token !== undefined || request.force === true)) {
    throw new TypeError("recovery.restore.ignoreOriginal: cannot be combined with a token or force.");
  }
  return request;
}

export function installRecoveryIpc(opts: RecoveryIpcOptions): void {
  const { service } = opts;

  /** Throws for a request from anywhere but our own page; the promise of the caller then rejects. */
  const requireOwnPage = (channel: string, frame: Frame): void => {
    if (opts.isTrustedFrame(frame)) return;
    opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${frame?.url ?? "unbekannt"})`);
    throw new Error("Only the program's own page may use the files.");
  };
  const validated = <T>(channel: string, parse: () => T): T => {
    try {
      return parse();
    } catch (error) {
      opts.log(`${channel} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  };

  ipcMain.handle(IPC_RECOVERY_LIST, async (event: IpcMainInvokeEvent): Promise<RecoveryListResult> => {
    requireOwnPage(IPC_RECOVERY_LIST, event.senderFrame);
    return service.list();
  });
  ipcMain.handle(IPC_RECOVERY_WRITE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<RecoveryWriteResult> => {
    requireOwnPage(IPC_RECOVERY_WRITE, event.senderFrame);
    const request = validated(IPC_RECOVERY_WRITE, () => parseRecoveryWrite(raw, opts.maxEntryBytes));
    return service.write(event.sender.id, request);
  });
  ipcMain.handle(IPC_RECOVERY_RESTORE, async (event: IpcMainInvokeEvent, raw: unknown): Promise<RecoveryRestoreResult> => {
    requireOwnPage(IPC_RECOVERY_RESTORE, event.senderFrame);
    const request = validated(IPC_RECOVERY_RESTORE, () => parseRecoveryRestore(raw));
    return service.restore(event.sender.id, request);
  });
  ipcMain.handle(IPC_RECOVERY_DISCARD, async (event: IpcMainInvokeEvent, raw: unknown): Promise<RecoveryDiscardResult> => {
    requireOwnPage(IPC_RECOVERY_DISCARD, event.senderFrame);
    const id = validated(IPC_RECOVERY_DISCARD, () => parseId("recovery.discard", raw));
    return service.discard(event.sender.id, id);
  });
}
