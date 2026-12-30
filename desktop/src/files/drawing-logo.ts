// Keeps the own logo of the user in the data folder of the program. Like the other file calls, only the main frame of the program's own page may call, and what
// arrives is checked here again: a PNG or JPEG of at most the size of a logo. The page names no path, so nothing else can be read or written through this.
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { open, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { IPC_LOGO_LOAD, IPC_LOGO_REMOVE, IPC_LOGO_SAVE, type DrawingLogoResult } from "../../../app/src/files/drawing-logo-types.ts";
import { MAX_DRAWING_LOGO_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import type { Frame } from "./files-ipc.ts";

export const LOGO_FILE = "drawing-logo";

export function isLogoFile(bytes: Uint8Array): boolean {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b);
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return bytes.byteLength <= MAX_DRAWING_LOGO_BYTES && (png || jpeg);
}

export class DrawingLogoStore {
  private readonly path: string;

  constructor(dataFolder: string) {
    this.path = join(dataFolder, LOGO_FILE);
  }

  /** Null when there is none, or what lies there is no logo. */
  async load(): Promise<Uint8Array | null> {
    try {
      // The size is asked before anything is read: whatever lies there is not taken into memory when it is too large to be a logo.
      const file = await open(this.path, "r");
      try {
        if ((await file.stat()).size > MAX_DRAWING_LOGO_BYTES) return null;
        const bytes = await file.readFile();
        return isLogoFile(bytes) ? new Uint8Array(bytes) : null;
      } finally {
        await file.close();
      }
    } catch {
      return null;
    }
  }

  /** The old logo stays until the new one is there in full. */
  async save(bytes: unknown): Promise<DrawingLogoResult> {
    if (!(bytes instanceof Uint8Array) || !isLogoFile(bytes)) throw new TypeError("drawingLogo.save: a PNG or JPEG file of at most the size of a logo is expected.");
    const next = `${this.path}.new`;
    try {
      await writeFile(next, bytes);
      await rename(next, this.path);
      return { ok: true };
    } catch (error) {
      await rm(next, { force: true }).catch(() => undefined);
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  async remove(): Promise<DrawingLogoResult> {
    try {
      await rm(this.path, { force: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}

export function installDrawingLogo(opts: { dataFolder: string; isTrustedFrame: (frame: Frame) => boolean; log: (line: string) => void }): void {
  const store = new DrawingLogoStore(opts.dataFolder);
  const handle = (channel: string, run: (raw: unknown) => Promise<unknown>) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, raw: unknown) => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame`);
        throw new Error("Only the program's own page may use the logo.");
      }
      return run(raw);
    });
  handle(IPC_LOGO_LOAD, () => store.load());
  handle(IPC_LOGO_SAVE, (raw) => store.save(raw));
  handle(IPC_LOGO_REMOVE, () => store.remove());
}
