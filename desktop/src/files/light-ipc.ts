// IPC of the pictures that give the light of a rendered picture (.hdr, .exr). Like table-ipc.ts: only the main frame of the program's own page may call, its arguments
// are checked here again, it never names a path, and the system's own dialog is the only way to a file. The file is only handed on, nothing of it is read here.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { basename, dirname, extname } from "node:path";
import { IPC_LIGHT_OPEN, LIGHT_FILE_EXTENSIONS, type LightOpenRequest, type LightOpenResult } from "../../../app/src/files/light-file-types.ts";
import type { DialogLabels, FileError, FileErrorCode } from "../../../app/src/files/types.ts";
import { parseLabels } from "./export-ipc.ts";
import { errorCode, errorText, type FsPort } from "./file-service.ts";
import { isPlainObject, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

export function parseLightOpenRequest(raw: unknown): LightOpenRequest {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) throw new TypeError("lightOpen: an object is expected.");
  refuseUnknownKeys("lightOpen", raw, ["labels"]);
  const labels = parseLabels(raw.labels);
  return labels ? { labels } : {};
}

/** The native dialog; null when the user cancels. */
export type LightDialogPort = (ownerId: number, options: { labels?: DialogLabels; defaultDir?: string }) => Promise<string | null>;

export interface LightServiceOptions {
  fs: Pick<FsPort, "stat" | "readFile">;
  dialog: LightDialogPort;
  maxBytes: number;
}

export class LightFileService {
  private readonly options: LightServiceOptions;
  private lastDir: string | undefined;
  /** The windows whose dialog is open: a second request from the same window is refused while it is. */
  private readonly asking = new Set<number>();

  constructor(options: LightServiceOptions) {
    this.options = options;
  }

  async open(ownerId: number, request: LightOpenRequest): Promise<LightOpenResult> {
    if (this.asking.has(ownerId)) throw new Error("A file is already waiting for the user's choice in this window.");
    this.asking.add(ownerId);
    try {
      return await this.read(ownerId, request);
    } finally {
      this.asking.delete(ownerId);
    }
  }

  private async read(ownerId: number, { labels }: LightOpenRequest): Promise<LightOpenResult> {
    const { dialog, fs, maxBytes } = this.options;
    const path = await dialog(ownerId, { ...(labels ? { labels } : {}), ...(this.lastDir === undefined ? {} : { defaultDir: this.lastDir }) });
    if (path === null) return { kind: "cancelled" };
    const name = basename(path);
    const failed = (code: FileErrorCode, systemCode: string, systemText: string, extra: Partial<FileError> = {}): LightOpenResult => ({
      kind: "error",
      error: { code, systemCode, systemText: systemText.replaceAll(path, name), path: name, ...extra },
    });
    // Whatever the dialog let the user type.
    if (!LIGHT_FILE_EXTENSIONS.some((extension) => extension === extname(path).toLowerCase())) return { kind: "other", displayName: name };
    const tooLarge = (size: number): LightOpenResult => failed("HC-FILE-002", "", `The file has ${size} bytes or more; at most ${maxBytes} bytes can be opened.`, { size, maxSize: maxBytes });
    try {
      const info = await fs.stat(path);
      if (!info.isFile) return failed("HC-FILE-001", "EISDIR", "The chosen path is not a file.");
      if (info.size > maxBytes) return tooLarge(info.size);
      // limit + 1 bytes at most: a file that grew since the size check is refused here, not after it filled the memory.
      const bytes = await fs.readFile(path, maxBytes + 1);
      if (bytes.byteLength > maxBytes) return tooLarge(bytes.byteLength);
      this.lastDir = dirname(path);
      return { kind: "opened", displayName: name, bytes };
    } catch (error) {
      return failed("HC-FILE-001", errorCode(error), errorText(error));
    }
  }
}

export interface LightIpcOptions {
  service: LightFileService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}

export function installLightIpc({ service, isTrustedFrame, log }: LightIpcOptions): void {
  ipcMain.handle(IPC_LIGHT_OPEN, async (event: IpcMainInvokeEvent, raw: unknown): Promise<LightOpenResult> => {
    if (!isTrustedFrame(event.senderFrame)) {
      log(`${IPC_LIGHT_OPEN} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
      throw new Error("Only the program's own page may open pictures.");
    }
    let request: LightOpenRequest;
    try {
      request = parseLightOpenRequest(raw);
    } catch (error) {
      log(`${IPC_LIGHT_OPEN} abgelehnt: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
    return service.open(event.sender.id, request);
  });
}
