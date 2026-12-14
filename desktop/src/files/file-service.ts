// The desktop file service: native open and save dialogs, reading, atomic writing, and the lock file next to a project.
// It moves bytes and never interprets them; the engine packs and unpacks the .hcube container.
//
// Everything that touches the system (file system, dialogs, user name, process list, clock, timers) is injected, so the
// rules below are unit-testable without Electron and without real I/O (node-ports.ts holds the real implementations).
//
// The page never names a path: after a dialog it gets an opaque token, and the token table is kept per web contents, so
// a token from one window means nothing in another.
import { randomBytes } from "node:crypto";
import { basename, dirname, extname, join } from "node:path";
import {
  IMPORT_FILE_EXTENSIONS,
  MESH_FILE_FORMATS,
  PROJECT_FILE_EXTENSION,
  type DialogLabels,
  type FileError,
  type FileErrorCode,
  type FileOpenResult,
  type FileSaveResult,
  type LockHolder,
  type LockState,
  type MeshOpenRequest,
  type MeshOpenResult,
} from "../../../app/src/files/types.ts";
import { isOwnerMark, ownerMark, sameMark } from "./lock-owner.ts";

/** What the service needs to know about a file. `readOnly` is the read-only attribute (no write bit in the mode). */
export interface FileInfo {
  size: number;
  isFile: boolean;
  readOnly: boolean;
}

export interface WritableFile {
  writeFile(data: Uint8Array): Promise<void>;
  /** Flushes the data to the drive (FileHandle.sync). */
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface FsPort {
  /** Rejects with an error that carries `code` (ENOENT, ...) when the file is missing. */
  stat(path: string): Promise<FileInfo>;
  /**
   * Reads the file. With `maxBytes` at most `maxBytes` bytes are read: a file that grew after its size was checked is cut
   * there, so the caller sees more than its limit (it asks for limit + 1) and refuses, without the whole file in memory.
   */
  readFile(path: string, maxBytes?: number): Promise<Uint8Array>;
  /** Creates a new file and fails with EEXIST when it exists already (flag "wx"). */
  createExclusive(path: string): Promise<WritableFile>;
  rename(from: string, to: string): Promise<void>;
  unlink(path: string): Promise<void>;
  // Synchronous variants only for the program's exit, where nothing asynchronous finishes any more.
  readFileSync(path: string): Uint8Array;
  unlinkSync(path: string): void;
}

export interface DialogPort {
  /** Native open dialog filtered to project files and, as a second filter, the files that can be imported (IMPORT_FILE_EXTENSIONS); null when the user cancels. */
  open(ownerId: number, options: { labels?: DialogLabels; defaultDir?: string; importOnly?: boolean }): Promise<string | null>;
  /** Native open dialog filtered to mesh files (MESH_FILE_FORMATS); null when the user cancels. */
  openMesh(ownerId: number, options: { labels?: DialogLabels; defaultDir?: string }): Promise<string | null>;
  /** Native save dialog filtered to project files; null when the user cancels. */
  save(ownerId: number, options: { labels?: DialogLabels; defaultPath?: string }): Promise<string | null>;
}

export interface SystemPort {
  userName(): string;
  hostName(): string;
  pid(): number;
  isProcessRunning(pid: number): boolean;
  now(): Date;
  /** Sets the hidden attribute where the system has one; failing is not an error for the caller. */
  hide(path: string): Promise<void>;
  randomHex(bytes: number): string;
  sleep(ms: number): Promise<void>;
}

export interface FileServiceOptions {
  fs: FsPort;
  dialogs: DialogPort;
  system: SystemPort;
  /** Written into the lock file, e.g. "HalfCube". */
  appName: string;
  /**
   * The secret behind the owner mark of the lock files (lock-owner.ts), read when the first lock is made. The program
   * passes the key of the user data folder (lock-key); without it a key for the lifetime of this service is used.
   */
  lockKey?: () => Uint8Array;
  /** Largest file the engine opens; bigger files are refused before they are read. */
  maxFileBytes: number;
  /** Largest mesh file the engine reads; bigger files are refused before they are read. */
  maxMeshBytes: number;
  /** Largest file to import (STEP, IGES, 3MF) the engine reads; bigger files are refused before they are read. Default: maxMeshBytes. */
  maxImportBytes?: number;
  log: (line: string) => void;
}

/** Retries of the final rename when an antivirus scanner or a preview handler holds the target for a moment. */
export const RENAME_RETRIES = 5;
export const RENAME_RETRY_DELAY_MS = 100;
/** Most tokens one window may hold at once (a runaway page must not grow the table without end). */
export const MAX_TOKENS_PER_WINDOW = 256;
/** A lock file larger than this cannot be ours and is treated as unreadable. */
const MAX_LOCK_BYTES = 4096;
const LOCK_ATTEMPTS = 3;

export interface OpenRequest {
  token?: string;
  force?: boolean;
  labels?: DialogLabels;
  /** Only files to import are offered, and whatever is chosen is read as one (never opened as a project). */
  importOnly?: boolean;
}

export interface SaveRequest {
  token: string | null;
  saveAs: boolean;
  bytes: Uint8Array;
  suggestedName?: string;
  force?: boolean;
  labels?: DialogLabels;
}

/**
 * The content of a lock file. Format 2 (written since 2026-12) names nobody: `owner` is the owner mark (lock-owner.ts).
 * Format 1 (written before) carries the user and computer name in plain text; it is still read, so a lock of an older
 * HalfCube version keeps warning, and still shows the names it carries.
 *
 *   format 2: {"v":2,"app":"HalfCube","pid":4242,"since":"2026-12-12T08:00:00.000Z","owner":"<43 characters>"}
 *   format 1: {"user":"anna","host":"PC-ANNA","pid":4242,"since":"2026-11-26T08:00:00.000Z","app":"HalfCube"}
 */
type LockRecord =
  | { v: 2; app: string; pid: number; since: string; owner: string }
  | { v: 1; app: string; pid: number; since: string; user: string; host: string };

interface Entry {
  path: string;
  /** False until an open or save succeeded; an unbound entry only exists to let the page continue a "locked" answer. */
  bound: boolean;
  /** "held": this entry counts in heldLocks. "unavailable": creating the lock failed. null: not tried yet. */
  lock: LockState | null;
}

interface HeldLock {
  record: LockRecord;
  /** How many entries (tokens) hold it; the file goes when the last one lets go. */
  count: number;
}

type Acquired = { kind: "held" } | { kind: "unavailable" } | { kind: "foreign"; holder: LockHolder };

/** The lock file of a project: hidden, next to it, named like Office's "~$" files. */
export function lockPathFor(projectPath: string): string {
  return join(dirname(projectPath), `~$${basename(projectPath)}.lock`);
}

export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Maps a failed write to the code the user sees; the raw system code and text travel along. */
export function classifyWriteError(error: unknown): { code: FileErrorCode; systemCode: string; systemText: string } {
  const systemCode = errorCode(error);
  const systemText = errorText(error);
  let code: FileErrorCode;
  switch (systemCode) {
    case "ENOSPC":
    case "EDQUOT":
    case "EFBIG":
      code = "HC-FILE-010";
      break;
    case "EACCES":
    case "EPERM":
    case "EROFS":
      code = "HC-FILE-011";
      break;
    case "ENAMETOOLONG":
    case "EINVAL":
    case "ENOENT":
    case "ENOTDIR":
    case "EISDIR":
      code = "HC-FILE-012";
      break;
    case "EBUSY":
      code = "HC-FILE-013";
      break;
    default:
      code = "HC-FILE-014";
  }
  return { code, systemCode, systemText };
}

function systemError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function parseLockRecord(bytes: Uint8Array): LockRecord | null {
  if (bytes.byteLength > MAX_LOCK_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const text = (x: unknown): x is string => typeof x === "string" && x.length <= 256;
  if (!text(v.since) || !text(v.app) || typeof v.pid !== "number" || !Number.isInteger(v.pid)) return null;
  if (v.v === 2) return isOwnerMark(v.owner) ? { v: 2, app: v.app, pid: v.pid, since: v.since, owner: v.owner } : null;
  // A later format this version does not know: a lock all the same, of nobody it can name.
  if (typeof v.v === "number") return null;
  if (!text(v.user) || !text(v.host)) return null;
  return { v: 1, app: v.app, pid: v.pid, since: v.since, user: v.user, host: v.host };
}

function serializeLockRecord(record: LockRecord): string {
  // Fixed key order, so the file reads the same every time (and tests can compare it).
  return record.v === 2
    ? JSON.stringify({ v: 2, app: record.app, pid: record.pid, since: record.since, owner: record.owner })
    : JSON.stringify({ user: record.user, host: record.host, pid: record.pid, since: record.since, app: record.app });
}

function sameRecord(a: LockRecord, b: LockRecord): boolean {
  if (a.pid !== b.pid || a.since !== b.since) return false;
  if (a.v === 2 && b.v === 2) return sameMark(a.owner, b.owner);
  if (a.v === 1 && b.v === 1) return a.host === b.host && a.user === b.user;
  return false;
}

export class FileService {
  private readonly tables = new Map<number, Map<string, Entry>>();
  private readonly heldLocks = new Map<string, HeldLock>();
  private key: Uint8Array | null = null;
  /**
   * Locks whose last hold is gone but whose file is still being removed asynchronously. The program can end in
   * between (closing the last window quits it), so releaseAllSync removes these too.
   */
  private readonly releasingLocks = new Map<string, LockRecord>();
  /** Tail of the lock operations of each lock file; see serializeLock. */
  private readonly lockQueues = new Map<string, Promise<void>>();
  /** The folder of the last file the user opened or saved, as the start folder of the next dialog. */
  private lastDir: string | undefined;
  /** The same for mesh files: they usually lie elsewhere (downloads) than the projects. */
  private lastMeshDir: string | undefined;

  private readonly options: FileServiceOptions;

  constructor(options: FileServiceOptions) {
    this.options = options;
  }

  // ---- tokens -------------------------------------------------------------------------------------------------

  private table(ownerId: number): Map<string, Entry> {
    let table = this.tables.get(ownerId);
    if (!table) {
      table = new Map();
      this.tables.set(ownerId, table);
    }
    return table;
  }

  private entry(ownerId: number, token: string): Entry {
    const entry = this.tables.get(ownerId)?.get(token);
    if (!entry) throw new Error("This file token is unknown in this window.");
    return entry;
  }

  private issue(ownerId: number, path: string): { token: string; entry: Entry } {
    const table = this.table(ownerId);
    if (table.size >= MAX_TOKENS_PER_WINDOW) throw new Error(`A window may hold at most ${MAX_TOKENS_PER_WINDOW} file tokens.`);
    let token = this.options.system.randomHex(16);
    while (table.has(token)) token = this.options.system.randomHex(16);
    const entry: Entry = { path, bound: false, lock: null };
    table.set(token, entry);
    return { token, entry };
  }

  /** Number of tokens a window holds (tests and diagnostics). */
  tokenCount(ownerId: number): number {
    return this.tables.get(ownerId)?.size ?? 0;
  }

  // ---- lock file ----------------------------------------------------------------------------------------------

  private async readLock(lockPath: string): Promise<{ kind: "gone" } | { kind: "unreadable" } | { kind: "ok"; record: LockRecord }> {
    let bytes: Uint8Array;
    try {
      // Bounded: a lock file planted on a shared folder can be of any size; one byte over the limit is enough to refuse it.
      bytes = await this.options.fs.readFile(lockPath, MAX_LOCK_BYTES + 1);
    } catch (error) {
      return errorCode(error) === "ENOENT" ? { kind: "gone" } : { kind: "unreadable" };
    }
    const record = parseLockRecord(bytes);
    return record ? { kind: "ok", record } : { kind: "unreadable" };
  }

  /** The secret of the owner marks, read once (FileServiceOptions.lockKey). */
  private lockKey(): Uint8Array {
    this.key ??= this.options.lockKey?.() ?? new Uint8Array(randomBytes(32));
    return this.key;
  }

  /** Whether a lock was made by this very user on this very computer (any process of it, this one included). */
  private isOwn(record: LockRecord): boolean {
    const { system } = this.options;
    if (record.app !== this.options.appName) return false;
    if (record.v === 1) return record.host.toLowerCase() === system.hostName().toLowerCase() && record.user === system.userName();
    const mine = ownerMark(this.lockKey(), { user: system.userName(), host: system.hostName(), pid: record.pid, since: record.since });
    return sameMark(mine, record.owner);
  }

  /** A lock of this very user on this very computer whose process is gone: left behind by a crash. */
  private isOwnStale(record: LockRecord): boolean {
    const { system } = this.options;
    return this.isOwn(record) && record.pid !== system.pid() && !system.isProcessRunning(record.pid);
  }

  /**
   * What the page may show about the holder of a lock. A format 2 lock names nobody: it is either this user's own (another
   * HalfCube of this user on this computer still has it open) or someone else's (another user, or another computer).
   * A format 1 lock shows the names it carries, as before.
   */
  private holderOf(record: LockRecord | null): LockHolder {
    if (record === null) return { who: "unknown", user: null, host: null, since: null };
    if (record.v === 1) return { who: "named", user: record.user, host: record.host, since: record.since };
    return { who: this.isOwn(record) ? "self" : "other", user: null, host: null, since: record.since };
  }

  /**
   * Creates the lock of a project, or reports whose it is. A lock of someone else (another user or computer, a live
   * process, or one that cannot be read) is only taken over with `force`; our own stale one silently. Failing to create
   * the file at all (read-only share) is "unavailable" and never blocks the caller.
   */
  private acquireLock(projectPath: string, force: boolean): Promise<Acquired> {
    const lockPath = lockPathFor(projectPath);
    return this.serializeLock(lockPath, () => this.acquireLockNow(lockPath, force));
  }

  /**
   * Runs lock operations on one lock file strictly one after the other. Creating, taking over and removing the file all
   * await the file system; without the queue an acquire could find the table entry of a lock that is just being removed,
   * report "held", and then see the file vanish, so the table and the disk would disagree (no lock, but the program
   * believes it holds one). Different lock files do not wait for each other.
   */
  private serializeLock<T>(lockPath: string, work: () => Promise<T>): Promise<T> {
    const previous = this.lockQueues.get(lockPath) ?? Promise.resolve();
    const run = previous.then(work);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.lockQueues.set(lockPath, tail);
    void tail.then(() => {
      if (this.lockQueues.get(lockPath) === tail) this.lockQueues.delete(lockPath);
    });
    return run;
  }

  private async acquireLockNow(lockPath: string, force: boolean): Promise<Acquired> {
    const { fs, system, log } = this.options;
    const already = this.heldLocks.get(lockPath);
    if (already) {
      // Another token of this program holds it already: share it, there is nobody else to warn.
      already.count += 1;
      return { kind: "held" };
    }
    const pid = system.pid();
    const since = system.now().toISOString();
    const owner = ownerMark(this.lockKey(), { user: system.userName(), host: system.hostName(), pid, since });
    const record: LockRecord = { v: 2, app: this.options.appName, pid, since, owner };
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) {
      let file: WritableFile;
      try {
        file = await fs.createExclusive(lockPath);
      } catch (error) {
        if (errorCode(error) !== "EEXIST") {
          log(`Sperrdatei nicht angelegt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
          return { kind: "unavailable" };
        }
        const existing = await this.readLock(lockPath);
        if (existing.kind === "gone") continue; // removed in the meantime: try again
        const stale = existing.kind === "ok" && this.isOwnStale(existing.record);
        if (!stale && !force) return { kind: "foreign", holder: this.holderOf(existing.kind === "ok" ? existing.record : null) };
        log(stale ? "Eigene alte Sperrdatei wird übernommen." : "Fremde Sperrdatei wird auf Wunsch übernommen.");
        // The hidden attribute stops an overwrite on Windows, so the old file goes first.
        try {
          await fs.unlink(lockPath);
        } catch (unlinkError) {
          if (errorCode(unlinkError) !== "ENOENT") {
            log(`Alte Sperrdatei nicht entfernt (${errorCode(unlinkError) || "Fehler"}): ${errorText(unlinkError)}`);
            return { kind: "unavailable" };
          }
        }
        continue;
      }
      try {
        try {
          await file.writeFile(new TextEncoder().encode(serializeLockRecord(record)));
        } finally {
          await file.close();
        }
      } catch (error) {
        log(`Sperrdatei nicht geschrieben (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
        await fs.unlink(lockPath).catch(() => undefined);
        return { kind: "unavailable" };
      }
      await system.hide(lockPath).catch(() => undefined); // a visible lock file is no error
      this.heldLocks.set(lockPath, { record, count: 1 });
      return { kind: "held" };
    }
    return { kind: "unavailable" };
  }

  /** Lets go of one hold on the lock of a project; the file is removed with the last one, and only if it is still ours. */
  private dropLock(projectPath: string): Promise<void> {
    const lockPath = lockPathFor(projectPath);
    return this.serializeLock(lockPath, () => this.dropLockNow(lockPath));
  }

  private async dropLockNow(lockPath: string): Promise<void> {
    const held = this.heldLocks.get(lockPath);
    if (!held) return;
    held.count -= 1;
    if (held.count > 0) return;
    // The last hold is gone: the table entry goes before the first await. Nobody can share this lock any more, and an
    // acquire for the same file is queued behind this removal, so it creates a fresh one instead of joining a dying one.
    this.heldLocks.delete(lockPath);
    this.releasingLocks.set(lockPath, held.record);
    try {
      const current = parseLockRecord(await this.options.fs.readFile(lockPath, MAX_LOCK_BYTES + 1));
      // Someone may have taken the lock over from us ("Trotzdem öffnen"); then the file is not ours to remove.
      if (current && sameRecord(current, held.record)) await this.options.fs.unlink(lockPath);
    } catch (error) {
      if (errorCode(error) !== "ENOENT") this.options.log(`Sperrdatei nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
    } finally {
      if (this.releasingLocks.get(lockPath) === held.record) this.releasingLocks.delete(lockPath);
    }
  }

  // ---- open ---------------------------------------------------------------------------------------------------

  async open(ownerId: number, request: OpenRequest): Promise<FileOpenResult> {
    let token: string;
    let entry: Entry;
    if (request.token !== undefined) {
      token = request.token;
      entry = this.entry(ownerId, token);
    } else {
      const picked = await this.options.dialogs.open(ownerId, { labels: request.labels, defaultDir: this.lastDir, ...(request.importOnly === true ? { importOnly: true } : {}) });
      if (picked === null) return { kind: "cancelled" };
      if (request.importOnly === true || isImportPath(picked)) return this.readImport(picked);
      ({ token, entry } = this.issue(ownerId, picked));
    }
    return this.openEntry(ownerId, token, entry, request.force === true, true);
  }

  /**
   * Crash recovery: binds a project file the main process knows by path (from a recovery entry) to a token the same way an
   * open does (existence check, lock check, "locked" answer), but without reading the file, because the page gets the
   * recovered bytes instead. `target.token` continues a "locked" answer of an earlier attach (with `force`). The path never
   * reaches the page; a missing file answers with HC-FILE-001 and systemCode ENOENT.
   */
  async attach(ownerId: number, target: { path: string } | { token: string }, force: boolean): Promise<FileOpenResult> {
    let token: string;
    let entry: Entry;
    if ("token" in target) {
      token = target.token;
      entry = this.entry(ownerId, token);
    } else {
      ({ token, entry } = this.issue(ownerId, target.path));
    }
    return this.openEntry(ownerId, token, entry, force, false);
  }

  /**
   * The path behind a token that an open or save has bound; undefined for an unknown token, and for one that is not bound
   * yet unless `includeUnbound` (the token of a "locked" answer). Never sent to the page.
   */
  pathOf(ownerId: number, token: string, includeUnbound = false): string | undefined {
    const entry = this.tables.get(ownerId)?.get(token);
    return entry && (entry.bound || includeUnbound) ? entry.path : undefined;
  }

  /** The shared tail of open and attach. `readBytes` false skips reading the file (and its size limit) and returns empty bytes. */
  private async openEntry(ownerId: number, token: string, entry: Entry, force: boolean, readBytes: boolean): Promise<FileOpenResult> {
    const { fs } = this.options;
    const path = entry.path;
    const wasBound = entry.bound;
    const fail = async (error: FileError, lockedNow: boolean): Promise<FileOpenResult> => {
      if (lockedNow) {
        entry.lock = null;
        await this.dropLock(path);
      }
      if (!wasBound) this.tables.get(ownerId)?.delete(token);
      return { kind: "error", error };
    };

    let info: FileInfo;
    try {
      info = await fs.stat(path);
    } catch (error) {
      return fail(readError(error, path), false);
    }
    if (!info.isFile) return fail(readError(systemError("EISDIR", "The chosen path is not a file."), path), false);
    if (readBytes && info.size > this.options.maxFileBytes) return fail(sizeError(info.size, this.options.maxFileBytes, path), false);

    let lockedNow = false;
    if (entry.lock !== "held") {
      const outcome = await this.acquireLock(path, force);
      if (outcome.kind === "foreign") {
        // The entry stays (unbound) so that the page can continue with force or give up with release.
        return { kind: "locked", token, displayName: basename(path), displayPath: path, holder: outcome.holder };
      }
      entry.lock = outcome.kind;
      lockedNow = outcome.kind === "held";
    }

    let bytes: Uint8Array = new Uint8Array();
    if (readBytes) {
      const read = await this.readLimited(path, this.options.maxFileBytes);
      if (!read.ok) return fail(read.error, lockedNow);
      bytes = read.bytes;
      this.lastDir = dirname(path);
    }

    entry.bound = true;
    return { kind: "opened", token, displayName: basename(path), displayPath: path, bytes, lock: entry.lock ?? "unavailable" };
  }

  /** Reads a whole file whose size was checked before; one that grew beyond the limit since then is refused all the same. */
  private async readLimited(path: string, maxBytes: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: FileError }> {
    const { fs } = this.options;
    let bytes: Uint8Array;
    try {
      // limit + 1 bytes at most: a file that grew since the size check is refused here, not after it filled the memory.
      bytes = await fs.readFile(path, maxBytes + 1);
    } catch (error) {
      return { ok: false, error: readError(error, path) };
    }
    if (bytes.byteLength <= maxBytes) return { ok: true, bytes };
    // The read stopped at limit + 1; the message names the size as it is now, if that can be read.
    const now = await fs.stat(path).then((i) => i.size, () => bytes.byteLength);
    return { ok: false, error: sizeError(Math.max(now, bytes.byteLength), maxBytes, path) };
  }

  /**
   * A file to import, chosen in the open dialog: read like a mesh file (a real file, its size before and after reading), no token, no lock, no folder in
   * what the page gets. What the file is, the page finds out from its content.
   */
  private async readImport(path: string): Promise<FileOpenResult> {
    const { fs } = this.options;
    const maxBytes = this.options.maxImportBytes ?? this.options.maxMeshBytes;
    const failed = (error: FileError): FileOpenResult => ({ kind: "error", error: withoutFolder(error, path) });
    let info: FileInfo;
    try {
      info = await fs.stat(path);
    } catch (error) {
      return failed(readError(error, path));
    }
    if (!info.isFile) return failed(readError(systemError("EISDIR", "The chosen path is not a file."), path));
    if (info.size > maxBytes) return failed(sizeError(info.size, maxBytes, path));
    const read = await this.readLimited(path, maxBytes);
    if (!read.ok) return failed(read.error);
    this.lastDir = dirname(path);
    return { kind: "imported", displayName: basename(path), bytes: read.bytes };
  }

  // ---- mesh files ---------------------------------------------------------------------------------------------

  /**
   * Asks for a mesh file and reads it: the same checks as for a project (a real file, its size before and after reading), but no token and no lock, because
   * the program never writes to it and does not come back to it. Only the extensions of mesh files are read, whatever the dialog let the user type: the page
   * cannot get at any other file through this. The page is never told where the file is, not even when it cannot be read: errors carry its name only.
   */
  async openMesh(ownerId: number, request: MeshOpenRequest): Promise<MeshOpenResult> {
    const { fs, dialogs, maxMeshBytes } = this.options;
    const path = await dialogs.openMesh(ownerId, { labels: request.labels, defaultDir: this.lastMeshDir ?? this.lastDir });
    if (path === null) return { kind: "cancelled" };
    const extension = extname(path).slice(1).toLowerCase();
    const format = MESH_FILE_FORMATS.find((f) => f === extension);
    if (!format) return { kind: "error", error: { code: "HC-FILE-008", systemCode: "", systemText: "", path: basename(path) } };
    const failed = (error: FileError): MeshOpenResult => ({ kind: "error", error: withoutFolder(error, path) });
    let info: FileInfo;
    try {
      info = await fs.stat(path);
    } catch (error) {
      return failed(readError(error, path));
    }
    if (!info.isFile) return failed(readError(systemError("EISDIR", "The chosen path is not a file."), path));
    if (info.size > maxMeshBytes) return failed(sizeError(info.size, maxMeshBytes, path));
    const read = await this.readLimited(path, maxMeshBytes);
    if (!read.ok) return failed(read.error);
    this.lastMeshDir = dirname(path);
    return { kind: "opened", displayName: basename(path), format, bytes: read.bytes };
  }

  // ---- save ---------------------------------------------------------------------------------------------------

  async save(ownerId: number, request: SaveRequest): Promise<FileSaveResult> {
    const { dialogs } = this.options;
    let token: string;
    let entry: Entry;
    if (request.token !== null && !request.saveAs) {
      token = request.token;
      entry = this.entry(ownerId, token);
    } else {
      // "Save as" never changes the old token: the result carries a new one, and the page releases the old one.
      // An unknown token is a bug of the page and throws before any dialog opens.
      const known = request.token !== null ? this.entry(ownerId, request.token) : undefined;
      const folder = known ? dirname(known.path) : this.lastDir;
      const name = known ? basename(known.path) : (request.suggestedName ?? "");
      let defaultPath = folder !== undefined ? join(folder, name) : name === "" ? undefined : name;
      let path: string;
      for (;;) {
        const picked = await dialogs.save(ownerId, { labels: request.labels, defaultPath });
        if (picked === null) return { kind: "cancelled" };
        path = withProjectExtension(picked);
        // The dialog's own overwrite question covered the name the user typed. When we append the extension ("part.v2"
        // becomes "part.v2.hcube") the file we would write is another one, and may exist: ask the dialog again with that
        // name, so the system's overwrite question is asked for the real target and nothing is replaced silently.
        if (path === picked || !(await this.exists(path))) break;
        defaultPath = path;
      }
      ({ token, entry } = this.issue(ownerId, path));
    }
    const path = entry.path;
    const wasBound = entry.bound;

    let lockedNow = false;
    if (entry.lock !== "held") {
      const outcome = await this.acquireLock(path, request.force === true);
      if (outcome.kind === "foreign") {
        return { kind: "locked", token, displayName: basename(path), displayPath: path, holder: outcome.holder };
      }
      entry.lock = outcome.kind;
      lockedNow = outcome.kind === "held";
    }

    try {
      await writeFileAtomically(this.options, path, request.bytes);
    } catch (error) {
      if (lockedNow) {
        entry.lock = null;
        await this.dropLock(path);
      }
      if (!wasBound) this.tables.get(ownerId)?.delete(token);
      const failure: FileError = { ...classifyWriteError(error), path };
      this.options.log(`Speichern fehlgeschlagen (${failure.code}, ${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      return { kind: "error", error: failure };
    }
    entry.bound = true;
    this.lastDir = dirname(path);
    return { kind: "saved", token, displayName: basename(path), displayPath: path, lock: entry.lock ?? "unavailable" };
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await this.options.fs.stat(path);
      return true;
    } catch {
      // Not there, or not readable: either way the write that follows reports a real problem with its own code.
      return false;
    }
  }

  // ---- release ------------------------------------------------------------------------------------------------

  /** Lets go of one token. Unknown tokens are ignored (the page may release twice). */
  async release(ownerId: number, token: string): Promise<void> {
    const table = this.tables.get(ownerId);
    const entry = table?.get(token);
    if (!table || !entry) return;
    table.delete(token);
    if (table.size === 0) this.tables.delete(ownerId);
    if (entry.lock === "held") await this.dropLock(entry.path);
  }

  /** The window is gone: every token and lock it held. */
  async releaseOwner(ownerId: number): Promise<void> {
    const table = this.tables.get(ownerId);
    if (!table) return;
    this.tables.delete(ownerId);
    for (const entry of table.values()) if (entry.lock === "held") await this.dropLock(entry.path);
  }

  /** The program ends: removes every lock file that is still ours, synchronously. */
  releaseAllSync(): void {
    const { fs, log } = this.options;
    const ours: Array<[string, LockRecord]> = [...this.releasingLocks, ...[...this.heldLocks].map(([path, held]): [string, LockRecord] => [path, held.record])];
    for (const [lockPath, record] of ours) {
      try {
        const current = parseLockRecord(fs.readFileSync(lockPath));
        if (current && sameRecord(current, record)) fs.unlinkSync(lockPath);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") log(`Sperrdatei beim Beenden nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
      }
    }
    this.heldLocks.clear();
    this.releasingLocks.clear();
    this.tables.clear();
  }
}

/**
 * Writes next to the target and renames over it, so a crash or a full drive never leaves a half written file:
 * the target is either the old file or the complete new one. The temporary file is always removed on failure.
 * Shared by project saves and the autosave of crash recovery.
 */
export async function writeFileAtomically(ports: { fs: FsPort; system: SystemPort }, target: string, bytes: Uint8Array): Promise<void> {
  const { fs, system } = ports;
  let existing: FileInfo | null = null;
  try {
    existing = await fs.stat(target);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  // A rename would replace a read-only file on some systems and fail on others; refuse in a way the user can act on.
  if (existing && !existing.isFile) throw systemError("EISDIR", "The target is a folder, not a file.");
  if (existing?.readOnly) throw systemError("EACCES", "The file has the read-only attribute.");

  const temp = join(dirname(target), `~${basename(target)}.${system.randomHex(4)}.tmp`);
  let created = false;
  try {
    const file = await fs.createExclusive(temp);
    created = true;
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    await renameWithRetries(ports, temp, target);
  } catch (error) {
    // Only a temporary file we created ourselves is removed (an EEXIST would be somebody else's file).
    if (created) await fs.unlink(temp).catch(() => undefined);
    throw error;
  }
}

async function renameWithRetries(ports: { fs: FsPort; system: SystemPort }, from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await ports.fs.rename(from, to);
      return;
    } catch (error) {
      const code = errorCode(error);
      if ((code !== "EBUSY" && code !== "EPERM") || attempt >= RENAME_RETRIES) throw error;
      await ports.system.sleep(RENAME_RETRY_DELAY_MS);
    }
  }
}

function readError(error: unknown, path: string): FileError {
  return { code: "HC-FILE-001", systemCode: errorCode(error), systemText: errorText(error), path };
}

function sizeError(size: number, maxSize: number, path: string): FileError {
  return { code: "HC-FILE-002", systemCode: "", systemText: `The file has ${size} bytes; at most ${maxSize} bytes can be opened.`, path, size, maxSize };
}

/** The error with the name of the file in place of its path, also inside the system's own text ("ENOENT: no such file, open '...'"). */
/** Whether the open dialog's choice is a file to import rather than a project (by its extension: only which way it is read). */
function isImportPath(path: string): boolean {
  const extension = extname(path).slice(1).toLowerCase();
  return IMPORT_FILE_EXTENSIONS.some((e) => e === extension);
}

function withoutFolder(error: FileError, path: string): FileError {
  return { ...error, path: basename(path), systemText: error.systemText.replaceAll(path, basename(path)) };
}

/** The save dialog adds the extension by itself on some systems and not on others; a project always ends in .hcube. */
function withProjectExtension(path: string): string {
  return extname(path).toLowerCase() === PROJECT_FILE_EXTENSION ? path : `${path}${PROJECT_FILE_EXTENSION}`;
}
