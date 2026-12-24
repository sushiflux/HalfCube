// The video file: the page makes a video and hands it over in pieces, the main process writes them. Like export-ipc.ts, only the main frame of the
// program's own page may call, and every argument is validated here again (the preload's coercion is not a boundary). The page never sends and never
// gets a path: the system's save dialog picks the target, the page gets a random id and the file's name.
//
// The pieces go into a part file beside the target (same drive, so the last step is a rename). An existing file stays untouched until the video is
// complete. However a video ends early (failure, abort, a call that breaks the rules, the page reloading or crashing, the window closing, the
// program quitting), its part file is removed before the answer.
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { basename, dirname, join, sep } from "node:path";
import type { DialogLabels, FileErrorCode } from "../../../app/src/files/types.ts";
import {
  IPC_VIDEO_ABORT,
  IPC_VIDEO_BEGIN,
  IPC_VIDEO_FINISH,
  IPC_VIDEO_REVEAL,
  IPC_VIDEO_WRITE,
  MAX_VIDEO_PIECE_BYTES,
  VIDEO_FILE_EXTENSION,
  type VideoBeginRequest,
  type VideoBeginResult,
  type VideoError,
  type VideoErrorCode,
  type VideoFinishRequest,
  type VideoFinishResult,
  type VideoRevealResult,
  type VideoWriteRequest,
  type VideoWriteResult,
} from "../../../app/src/files/video-types.ts";
import { parseLabels, parseSuggestedName, pickSaveTarget } from "./export-ipc.ts";
import { classifyWriteError, errorCode, errorText, RENAME_RETRIES, RENAME_RETRY_DELAY_MS, renameWithRetries, requireReplaceable, type FsPort, type SystemPort } from "./file-service.ts";
import { isPlainObject, parseToken, refuseUnknownKeys, type Frame } from "./files-ipc.ts";

// ---- the arguments --------------------------------------------------------------------------------------------------------------------

export function parseVideoBegin(raw: unknown): VideoBeginRequest {
  if (raw === undefined) return {};
  if (!isPlainObject(raw)) throw new TypeError("video.begin: an object is expected.");
  refuseUnknownKeys("video.begin", raw, ["suggestedName", "labels"]);
  const request: VideoBeginRequest = {};
  if (raw.suggestedName !== undefined) request.suggestedName = parseSuggestedName(raw.suggestedName);
  const labels = parseLabels(raw.labels);
  if (labels) request.labels = labels;
  return request;
}

/** A byte count or position: a whole number that a double holds exactly, so files over 4 GiB work. */
function parseByteNumber(what: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new TypeError(`${what}: a whole number from 0 is expected.`);
  return value;
}

export function parseVideoWrite(raw: unknown): VideoWriteRequest {
  if (!isPlainObject(raw)) throw new TypeError("video.write: an object is expected.");
  refuseUnknownKeys("video.write", raw, ["id", "position", "bytes"]);
  const id = parseToken("video.write.id", raw.id);
  const position = parseByteNumber("video.write.position", raw.position);
  if (!(raw.bytes instanceof Uint8Array)) throw new TypeError("video.write.bytes: a Uint8Array is expected.");
  if (raw.bytes.byteLength === 0) throw new TypeError("video.write.bytes: the piece is empty.");
  if (raw.bytes.byteLength > MAX_VIDEO_PIECE_BYTES) throw new TypeError(`video.write.bytes: more than ${MAX_VIDEO_PIECE_BYTES} bytes.`);
  return { id, position, bytes: raw.bytes };
}

export function parseVideoFinish(raw: unknown): VideoFinishRequest {
  if (!isPlainObject(raw)) throw new TypeError("video.finish: an object is expected.");
  refuseUnknownKeys("video.finish", raw, ["id", "size"]);
  return { id: parseToken("video.finish.id", raw.id), size: parseByteNumber("video.finish.size", raw.size) };
}

// ---- the service ----------------------------------------------------------------------------------------------------------------------

/** The part file while it is written. */
export interface PartFile {
  /** Writes all bytes at the position. */
  write(bytes: Uint8Array, position: number): Promise<void>;
  read(length: number, position: number): Promise<Uint8Array>;
  truncate(size: number): Promise<void>;
  /** Flushes the data to the drive. */
  sync(): Promise<void>;
  /** Waits for a running call, then closes. */
  close(): Promise<void>;
}

export interface VideoFsPort extends Pick<FsPort, "stat" | "rename" | "heldByOther" | "unlink" | "unlinkSync"> {
  /** Creates a new file and fails with EEXIST when it exists already. */
  createPart(path: string): Promise<PartFile>;
}

/** The native save dialog; null when the user cancels. */
export interface VideoDialogPort {
  save(ownerId: number, options: { labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
}

export interface VideoServiceOptions {
  fs: VideoFsPort;
  system: Pick<SystemPort, "randomHex" | "sleep">;
  dialogs: VideoDialogPort;
  /** Shows a file in the system's file manager. */
  showItem: (path: string) => void;
  /** Largest video. */
  maxBytes: number;
  log: (line: string) => void;
}

/** The write failure codes of the file function, as the video names them. */
const WRITE_CODE: Partial<Record<FileErrorCode, VideoErrorCode>> = {
  "HC-FILE-010": "HC-VIDEO-001",
  "HC-FILE-011": "HC-VIDEO-002",
  "HC-FILE-012": "HC-VIDEO-003",
  "HC-FILE-013": "HC-VIDEO-004",
  "HC-FILE-014": "HC-VIDEO-005",
};

/** The one video there can be, from the open dialog until its part file is gone or has become the target. */
interface Video {
  readonly id: string;
  readonly ownerId: number;
  target: string;
  /** "" until the part file is made. */
  part: string;
  file: PartFile | null;
  /** Length of the part file. */
  size: number;
  /** A write or finish is under way. */
  busy: boolean;
  /** No further call is accepted. */
  ended: boolean;
  /** Set once the part file is being removed. */
  removed: Promise<void> | null;
}

/** A call that breaks the rules of the contract: it rejects, and the video ends. */
class RuleError extends TypeError {}

export class VideoFileService {
  private readonly options: VideoServiceOptions;
  private current: Video | null = null;
  /** The video saved last, the only file reveal shows. */
  private saved: { id: string; ownerId: number; path: string } | null = null;
  private lastDir: string | undefined;

  constructor(options: VideoServiceOptions) {
    this.options = options;
  }

  async begin(ownerId: number, request: VideoBeginRequest): Promise<VideoBeginResult> {
    if (this.current) throw new Error("Another video is being written, or its save dialog is open.");
    const { fs, system } = this.options;
    const video: Video = { id: system.randomHex(16), ownerId, target: "", part: "", file: null, size: 0, busy: false, ended: false, removed: null };
    this.current = video;
    try {
      const target = await pickSaveTarget({
        ask: (defaultPath) => this.options.dialogs.save(ownerId, { labels: request.labels, defaultPath }),
        fs,
        extension: VIDEO_FILE_EXTENSION,
        lastDir: this.lastDir,
        suggestedName: request.suggestedName,
        what: "Video",
        log: this.options.log,
      });
      if (target.kind === "cancelled") return target;
      if (target.kind === "refused") return { kind: "error", error: { code: "HC-VIDEO-003", systemCode: "", systemText: target.reason, name: basename(target.path) } };
      video.target = target.path;
      // The page went away while its dialog was open: nobody is left to write.
      if (video.ended) return { kind: "error", error: this.interrupted(video) };
      try {
        // Now, not after minutes of work: a target that can never be replaced.
        await requireReplaceable(fs, video.target);
        const part = join(dirname(video.target), `~${basename(video.target)}.${system.randomHex(4)}.tmp`);
        video.file = await fs.createPart(part);
        video.part = part;
      } catch (error) {
        return { kind: "error", error: this.failure(video, error) };
      }
      if (video.ended) return { kind: "error", error: this.interrupted(video) };
      this.saved = null;
      return { kind: "ready", id: video.id, name: basename(video.target) };
    } finally {
      // Every way out but "ready" leaves nothing behind and frees the place for the next video.
      if (!video.file || video.ended) await this.end(video);
    }
  }

  async write(ownerId: number, { id, position, bytes }: VideoWriteRequest): Promise<VideoWriteResult> {
    const { maxBytes } = this.options;
    const video = this.running(ownerId, id);
    return this.step(video, async (file) => {
      if (position > video.size) throw new RuleError(`video.write.position: ${position} is behind the end of the file (${video.size} bytes).`);
      const end = position + bytes.byteLength;
      if (end > maxBytes) {
        return { kind: "error", error: { code: "HC-VIDEO-006", systemCode: "", systemText: `The video has more than ${maxBytes} bytes.`, name: basename(video.target), maxSize: maxBytes } };
      }
      await file.write(bytes, position);
      video.size = Math.max(video.size, end);
      return { kind: "written" };
    });
  }

  async finish(ownerId: number, { id, size }: VideoFinishRequest): Promise<VideoFinishResult> {
    const { fs, system } = this.options;
    const video = this.running(ownerId, id);
    return this.step(video, async (file) => {
      if (size > video.size) throw new RuleError(`video.finish.size: ${size} is more than was written (${video.size} bytes).`);
      // The frame of the format, as for every export: an MP4 file starts with its "ftyp" box, so nothing else gets behind the extension.
      const head = size < 8 ? new Uint8Array() : await file.read(8, 0);
      if (Buffer.from(head).toString("latin1", 4) !== "ftyp") throw new RuleError("video.finish: the file is no MP4 video.");
      if (size < video.size) await file.truncate(size);
      await file.sync();
      await file.close();
      video.file = null;
      // Again: the target may have changed while the video was made.
      await requireReplaceable(fs, video.target);
      if (video.ended) return { kind: "error", error: this.interrupted(video) };
      await renameWithRetries({ fs, system }, video.part, video.target);
      // From here on the video is saved, whatever else happens.
      video.part = "";
      this.lastDir = dirname(video.target);
      if (!video.ended) this.saved = { id, ownerId, path: video.target };
      if (this.current === video) this.current = null;
      video.ended = true;
      return { kind: "saved", name: basename(video.target) };
    });
  }

  /** Ends the video of this window and removes its part file. Any other id does nothing. */
  async abort(ownerId: number, id: string): Promise<void> {
    if (this.current?.id === id && this.current.ownerId === ownerId) await this.end(this.current);
  }

  async reveal(ownerId: number, id: string): Promise<VideoRevealResult> {
    const saved = this.saved;
    if (saved?.id !== id || saved.ownerId !== ownerId) throw new Error("This is not the video saved last in this window.");
    const isFile = await this.options.fs.stat(saved.path).then(
      (info) => info.isFile,
      () => false,
    );
    if (!isFile) return { ok: false, message: `The file ${basename(saved.path)} is no longer in its folder.` };
    this.options.showItem(saved.path);
    return { ok: true };
  }

  /** The page of this window is gone (reload, crash, window closed). */
  async release(ownerId: number): Promise<void> {
    if (this.saved?.ownerId === ownerId) this.saved = null;
    const video = this.current;
    if (video?.ownerId !== ownerId) return;
    // While the dialog is open there is no file yet; begin sees the mark when the dialog closes, and the place stays taken until then.
    if (video.file || video.part) await this.end(video);
    else video.ended = true;
  }

  /** The program ends: removes the part file synchronously, nothing asynchronous finishes any more. */
  releaseAllSync(): void {
    const video = this.current;
    if (!video) return;
    video.ended = true;
    if (video.part === "") return;
    try {
      this.options.fs.unlinkSync(video.part);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") this.options.log(`Video: Teildatei beim Beenden nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
    }
  }

  private running(ownerId: number, id: string): Video {
    const video = this.current;
    if (video?.id !== id || video.ownerId !== ownerId || video.ended) throw new Error("This video id is unknown in this window.");
    return video;
  }

  /** Runs one write or finish. Whatever goes wrong ends the video, and its part file is gone before the caller hears of it. */
  private async step<T extends { kind: string }>(video: Video, work: (file: PartFile) => Promise<T | { kind: "error"; error: VideoError }>): Promise<T | { kind: "error"; error: VideoError }> {
    const { file } = video;
    if (video.busy || !file) {
      await this.end(video);
      throw new RuleError("video: the call before is not answered yet.");
    }
    video.busy = true;
    try {
      const result = await work(file);
      if (result.kind === "error") await this.end(video);
      else if (video.ended && result.kind !== "saved") {
        await this.end(video);
        return { kind: "error", error: this.interrupted(video) };
      }
      return result;
    } catch (error) {
      const interrupted = video.ended;
      await this.end(video);
      if (error instanceof RuleError) throw error;
      // An abort closes the file under a running write; that is no failure of the drive.
      return { kind: "error", error: interrupted ? this.interrupted(video) : this.failure(video, error) };
    } finally {
      video.busy = false;
    }
  }

  private end(video: Video): Promise<void> {
    video.ended = true;
    video.removed ??= this.removePart(video).finally(() => {
      if (this.current === video) this.current = null;
    });
    return video.removed;
  }

  private async removePart(video: Video): Promise<void> {
    const { fs, system, log } = this.options;
    await video.file?.close().catch((error: unknown) => log(`Video: Teildatei nicht geschlossen (${errorCode(error) || "Fehler"}): ${errorText(error)}`));
    if (video.part === "") return;
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.unlink(video.part);
        return;
      } catch (error) {
        const code = errorCode(error);
        if (code === "ENOENT") return;
        // A virus scanner can hold a file it has just seen, as with the rename.
        if ((code !== "EBUSY" && code !== "EPERM") || attempt >= RENAME_RETRIES) {
          log(`Video: Teildatei nicht entfernt (${code || "Fehler"}): ${errorText(error)}`);
          return;
        }
        await system.sleep(RENAME_RETRY_DELAY_MS);
      }
    }
  }

  private failure(video: Video, error: unknown): VideoError {
    const { code: fileCode, systemCode, systemText } = classifyWriteError(error);
    const code = WRITE_CODE[fileCode] ?? "HC-VIDEO-005";
    this.options.log(`Video fehlgeschlagen (${code}, ${systemCode || "ohne Systemcode"}): ${systemText}`);
    // The system names the full path in its text; the page gets the name only.
    const folder = dirname(video.target);
    return { code, systemCode, systemText: systemText.replaceAll(folder.endsWith(sep) ? folder : `${folder}${sep}`, ""), name: basename(video.target) };
  }

  private interrupted(video: Video): VideoError {
    return { code: "HC-VIDEO-008", systemCode: "", systemText: "The video ended before it was complete.", name: basename(video.target) };
  }
}

// ---- the channels ---------------------------------------------------------------------------------------------------------------------

export interface VideoIpcOptions {
  service: VideoFileService;
  /** True when the frame that sent a request is the main frame of our own page. Everything else is refused. */
  isTrustedFrame: (frame: Frame) => boolean;
  log: (line: string) => void;
}

export interface VideoIpcHandle {
  /** Ends the video of a window whose page reloads, crashes or closes. */
  attachWindow(win: BrowserWindow): void;
}

export function installVideoIpc(opts: VideoIpcOptions): VideoIpcHandle {
  const { service } = opts;
  const handle = <T>(channel: string, run: (ownerId: number, raw: unknown) => Promise<T>) => {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, raw: unknown): Promise<T> => {
      if (!opts.isTrustedFrame(event.senderFrame)) {
        opts.log(`${channel} abgelehnt: Anfrage aus einem fremden Frame (${event.senderFrame?.url ?? "unbekannt"})`);
        throw new Error("Only the program's own page may write videos.");
      }
      try {
        return await run(event.sender.id, raw);
      } catch (error) {
        opts.log(`${channel} abgelehnt: ${errorText(error)}`);
        throw error;
      }
    });
  };
  /** Validates a call of a running video. One that is malformed ends the video it names, like every other call that breaks the rules. */
  const validated = async <T>(ownerId: number, raw: unknown, parse: (raw: unknown) => T): Promise<T> => {
    try {
      return parse(raw);
    } catch (error) {
      if (isPlainObject(raw) && typeof raw.id === "string") await service.abort(ownerId, raw.id);
      throw error;
    }
  };

  handle(IPC_VIDEO_BEGIN, async (ownerId, raw) => service.begin(ownerId, parseVideoBegin(raw)));
  handle(IPC_VIDEO_WRITE, async (ownerId, raw) => service.write(ownerId, await validated(ownerId, raw, parseVideoWrite)));
  handle(IPC_VIDEO_FINISH, async (ownerId, raw) => service.finish(ownerId, await validated(ownerId, raw, parseVideoFinish)));
  handle(IPC_VIDEO_ABORT, async (ownerId, raw) => service.abort(ownerId, parseToken("video.abort", raw)));
  handle(IPC_VIDEO_REVEAL, async (ownerId, raw) => service.reveal(ownerId, parseToken("video.reveal", raw)));

  return {
    attachWindow(win) {
      // Read once: the web contents are gone when "closed" arrives.
      const contentsId = win.webContents.id;
      const release = () => void service.release(contentsId);
      win.webContents.on("render-process-gone", release);
      // A reload keeps the web contents and its id, but the page that made the video is gone.
      win.webContents.on("did-start-navigation", (details) => {
        if (details.isMainFrame && !details.isSameDocument) release();
      });
      win.on("closed", release);
    },
  };
}
