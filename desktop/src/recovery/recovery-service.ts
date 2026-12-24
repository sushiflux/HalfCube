// Crash recovery in the main process: the autosave entries of the open documents, and the offer of what a crashed
// HalfCube left behind. Like the file service it only moves bytes (the page packs and unpacks through the engine) and
// everything that touches the system is injected, so the rules are unit-testable without Electron.
//
// Layout of the recovery folder (<userData>/recovery):
//   <id>.json                   one entry's record: the commit marker of the entry, written last
//   <id>.<8 hex>.hcube          the packed container the record points to (a new name per write)
//   instances/<instance>.json   one marker per running HalfCube: pid and start time
//
// An entry is two files, and a crash between them must not leave a mismatched pair. So a write puts the container down
// under a new name first, then replaces the record (which names the container) with one atomic rename, and only then
// removes the old container: at any moment the record on disk points to a complete container.
//
// Whose entry is it: `owner` in the record is the instance id. An entry whose owner has no live marker is "left behind"
// and is what the page is offered at start; an entry of a running instance is never offered and never touched.
import { extname, isAbsolute, join } from "node:path";
import { branding } from "../../../app/src/branding.ts";
import { MAX_MANIFEST_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import {
  PROJECT_FILE_EXTENSION,
  type FileError,
  type FileErrorCode,
  type RecoveryDiscardResult,
  type RecoveryEntryInfo,
  type RecoveryListResult,
  type RecoveryOriginal,
  type RecoveryRestoreResult,
  type RecoveryWriteResult,
} from "../../../app/src/files/types.ts";
import { writeFileAtomically, type FileService, type FsPort, type SystemPort } from "../files/file-service.ts";

export interface RecoveryFsPort extends FsPort {
  /** Creates the folder and its parents; a folder that exists is fine. */
  mkdirp(path: string): Promise<void>;
  /** Names (not paths) of everything in a folder; rejects with ENOENT when it does not exist. */
  readdir(path: string): Promise<string[]>;
  /** Modification time in milliseconds since the epoch. */
  mtimeMs(path: string): Promise<number>;
}

export interface RecoveryServiceOptions {
  fs: RecoveryFsPort;
  system: SystemPort;
  /** The file service whose tokens name the original files, and which binds a restored document's file like an open. */
  files: Pick<FileService, "pathOf" | "withinOf" | "glance" | "attach" | "release">;
  /** The recovery folder. */
  folder: string;
  /** Largest autosave container accepted and restored (the protocol's maxProjectFileBytes). */
  maxEntryBytes: number;
  /** When the operating system started, in ms since the epoch: a marker older than this is from before a reboot. */
  bootTimeMs: () => number;
  log: (line: string) => void;
}

/** Most documents one program instance keeps an autosave entry for (a runaway page must not fill the disk). */
export const MAX_RECOVERY_DOCUMENTS = 64;
/** A file in the recovery folder that no entry refers to is removed at start when it is older than this. */
export const STRAY_AGE_MS = 60 * 60 * 1000;
/** A marker whose start time lies this far before the system's start still counts as from this session (clock jitter). */
export const BOOT_TOLERANCE_MS = 60 * 1000;
/** The original file counts as changed after the autosave when it is newer by more than this (file system time resolution). */
const CHANGED_TOLERANCE_MS = 2000;
const INSTANCES_DIR = "instances";
/** Document ids and the names derived from them: letters, digits, "_" and "-", so an id can never name a path. */
export const RECOVERY_ID = /^[A-Za-z0-9_-]{8,64}$/;
const RECORD_NAME = /^([A-Za-z0-9_-]{8,64})\.json$/;
const OWNER = /^[0-9a-f]{32}$/;
const MAX_NAME = 200;
const MAX_PATH = 4096;

/** The record of one entry (<id>.json). */
interface EntryRecord {
  format: 1;
  id: string;
  displayName: string;
  /** The project file the document belongs to; null for a document that was never saved. Never sent to the page. */
  originalPath: string | null;
  /** What the file service said about the project's surroundings (FileService.withinOf); absent for a project the user chose. */
  originalWithin?: string;
  /** ISO time: the original's modification time when the autosave was made. */
  originalMtime: string | null;
  autosavedAt: string;
  /** Instance id of the program that owns the entry. */
  owner: string;
  /** Name of the container file next to the record. */
  file: string;
  size: number;
}

/** The marker of a running instance (instances/<id>.json). */
interface InstanceRecord {
  format: 1;
  id: string;
  pid: number;
  startedAt: string;
}

type ReadEntry = { kind: "ok"; record: EntryRecord } | { kind: "missing" } | { kind: "invalid"; reason: string };

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function isIso(value: unknown): value is string {
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

/** Strict reading of a record: every field has the expected type and shape, and the file name belongs to the id. */
function parseEntryRecord(value: unknown, id: string): EntryRecord | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "the record is not an object";
  const v = value as Record<string, unknown>;
  if (v.format !== 1) return "unknown record format";
  if (v.id !== id) return "the record names another document id";
  if (typeof v.displayName !== "string" || v.displayName.length === 0 || v.displayName.length > MAX_NAME) return "invalid displayName";
  const path = v.originalPath;
  if (path !== null && (typeof path !== "string" || path.length > MAX_PATH || !isAbsolute(path) || extname(path).toLowerCase() !== PROJECT_FILE_EXTENSION)) {
    return "invalid originalPath";
  }
  const within = v.originalWithin;
  if (within !== undefined && (typeof within !== "string" || within.length > MAX_PATH || !isAbsolute(within))) return "invalid originalWithin";
  if (v.originalMtime !== null && !isIso(v.originalMtime)) return "invalid originalMtime";
  if (!isIso(v.autosavedAt)) return "invalid autosavedAt";
  if (typeof v.owner !== "string" || !OWNER.test(v.owner)) return "invalid owner";
  if (typeof v.file !== "string" || !new RegExp(`^${id}\\.[0-9a-f]{8}\\.hcube$`).test(v.file)) return "invalid container file name";
  if (typeof v.size !== "number" || !Number.isInteger(v.size) || v.size < 0) return "invalid size";
  return {
    format: 1,
    id,
    displayName: v.displayName,
    originalPath: path,
    ...(within !== undefined ? { originalWithin: within } : {}),
    originalMtime: v.originalMtime,
    autosavedAt: v.autosavedAt,
    owner: v.owner,
    file: v.file,
    size: v.size,
  };
}

function parseInstanceRecord(value: unknown): InstanceRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.format !== 1 || typeof v.id !== "string" || !OWNER.test(v.id) || typeof v.pid !== "number" || !Number.isInteger(v.pid) || !isIso(v.startedAt)) return null;
  return { format: 1, id: v.id, pid: v.pid, startedAt: v.startedAt };
}

interface OwnEntry {
  /** The window (web contents id) whose document it is; the entry goes when the window does. */
  ownerId: number;
  file: string;
  /**
   * Why the entry must NOT be deleted when the window closes or the program ends:
   *  - "restored": handed to the page by restore(), which has not confirmed yet that it could read it (the first write of
   *    the id, i.e. a page that loaded the document and autosaves it, clears this). A failed unpack leaves the entry intact.
   *  - "abandoned": the window closed without the page's decision about its unsaved work (crash, no answer); the entry is
   *    what the next start offers. Sticky: a write still in flight does not clear it.
   */
  hold?: "restored" | "abandoned";
}

export class RecoveryService {
  private readonly options: RecoveryServiceOptions;
  private readonly instanceId: string;
  private readonly startedAt: Date;
  /** The entries this instance keeps, by document id. */
  private readonly own = new Map<string, OwnEntry>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly reported = new Set<string>();
  private starting: Promise<void> | null = null;
  private markerWritten = false;

  constructor(options: RecoveryServiceOptions) {
    this.options = options;
    this.instanceId = options.system.randomHex(16);
    this.startedAt = options.system.now();
  }

  private get folder(): string {
    return this.options.folder;
  }

  private recordPath(id: string): string {
    return join(this.folder, `${id}.json`);
  }

  private markerPath(instanceId: string): string {
    return join(this.folder, INSTANCES_DIR, `${instanceId}.json`);
  }

  // ---- start, marker, sweep -----------------------------------------------------------------------------------

  /** Announces this instance and removes stray files. Never rejects; a failure is logged and the writes report it later. */
  start(): Promise<void> {
    this.starting ??= (async () => {
      try {
        await this.ensureMarker();
      } catch (error) {
        this.options.log(`Wiederherstellung: Instanzmarke nicht geschrieben (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
      }
      try {
        await this.sweep();
      } catch (error) {
        this.options.log(`Wiederherstellung: Aufräumen fehlgeschlagen (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
      }
    })();
    return this.starting;
  }

  /** Without a marker another instance would take our entries for left-over ones, so no entry is written without it. */
  private async ensureMarker(): Promise<void> {
    if (this.markerWritten) return;
    const { fs, system } = this.options;
    await fs.mkdirp(join(this.folder, INSTANCES_DIR));
    const marker: InstanceRecord = { format: 1, id: this.instanceId, pid: system.pid(), startedAt: this.startedAt.toISOString() };
    await writeFileAtomically(this.options, this.markerPath(this.instanceId), encode(marker));
    this.markerWritten = true;
  }

  /** True while the instance that wrote the marker runs: its process exists and was started in this system session. */
  private async ownerAlive(owner: string): Promise<boolean> {
    if (owner === this.instanceId) return true;
    const { fs, system } = this.options;
    let record: InstanceRecord | null;
    try {
      record = parseInstanceRecord(parseJson(await fs.readFile(this.markerPath(owner))));
    } catch {
      return false; // no marker (the instance ended or crashed) or one nobody can read
    }
    if (!record || record.id !== owner) return false;
    if (!system.isProcessRunning(record.pid)) return false;
    // A process id is reused after a reboot: a marker older than the system's start belongs to a dead session.
    return Date.parse(record.startedAt) >= this.options.bootTimeMs() - BOOT_TOLERANCE_MS;
  }

  /** Removes files nothing refers to (interrupted writes, damaged records) once they are old, and markers of dead instances. */
  private async sweep(): Promise<void> {
    const { fs, system, log } = this.options;
    let names: string[];
    try {
      names = await fs.readdir(this.folder);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return;
      throw error;
    }
    const referenced = new Set<string>([INSTANCES_DIR]);
    const owners = new Set<string>();
    for (const name of names) {
      const match = RECORD_NAME.exec(name);
      if (!match) continue;
      const read = await this.readEntry(match[1] ?? "");
      if (read.kind !== "ok") continue;
      referenced.add(name);
      referenced.add(read.record.file);
      owners.add(read.record.owner);
    }
    const now = system.now().getTime();
    for (const name of names) {
      if (referenced.has(name)) continue;
      try {
        const age = now - (await fs.mtimeMs(join(this.folder, name)));
        if (age > STRAY_AGE_MS) await fs.unlink(join(this.folder, name));
      } catch {
        // gone already, or not a file we can remove: the next start tries again
      }
    }
    let markers: string[] = [];
    try {
      markers = await fs.readdir(join(this.folder, INSTANCES_DIR));
    } catch {
      return;
    }
    for (const name of markers) {
      const id = name.endsWith(".json") ? name.slice(0, -5) : "";
      if (!OWNER.test(id) || id === this.instanceId || owners.has(id)) continue;
      if (await this.ownerAlive(id)) continue;
      await fs.unlink(this.markerPath(id)).catch((error: unknown) => log(`Wiederherstellung: alte Instanzmarke nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`));
    }
  }

  // ---- reading entries ----------------------------------------------------------------------------------------

  private async readEntry(id: string): Promise<ReadEntry> {
    const { fs } = this.options;
    const path = this.recordPath(id);
    let bytes: Uint8Array;
    try {
      const info = await fs.stat(path);
      if (!info.isFile) return { kind: "invalid", reason: "the record is not a file" };
      if (info.size > MAX_MANIFEST_BYTES) return { kind: "invalid", reason: `the record has ${info.size} bytes; at most ${MAX_MANIFEST_BYTES} are read` };
      bytes = await fs.readFile(path);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return { kind: "missing" };
      return { kind: "invalid", reason: `the record cannot be read (${errorCode(error) || "error"}): ${errorText(error)}` };
    }
    let value: unknown;
    try {
      value = parseJson(bytes);
    } catch {
      return { kind: "invalid", reason: "the record is not valid JSON" };
    }
    const record = parseEntryRecord(value, id);
    if (typeof record === "string") return { kind: "invalid", reason: record };
    try {
      const info = await fs.stat(join(this.folder, record.file));
      if (!info.isFile || info.size !== record.size) return { kind: "invalid", reason: "the container does not have the recorded size" };
    } catch {
      return { kind: "invalid", reason: "the container file is missing" };
    }
    if (record.size > this.options.maxEntryBytes) return { kind: "invalid", reason: "the container is larger than allowed" };
    return { kind: "ok", record };
  }

  private reportInvalid(id: string, reason: string): void {
    if (this.reported.has(id)) return;
    this.reported.add(id);
    this.options.log(`Wiederherstellung: Eintrag ${id} übersprungen: ${reason}`);
  }

  private failure(code: FileErrorCode, error: unknown, path: string): FileError {
    return { code, systemCode: errorCode(error), systemText: errorText(error), path };
  }

  /** Runs the work of one document id strictly after the earlier work on it (a write, a discard and a restore never overlap). */
  private serialize<T>(id: string, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(id) ?? Promise.resolve();
    const run = previous.then(work);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(id, tail);
    void tail.then(() => {
      if (this.queues.get(id) === tail) this.queues.delete(id);
    });
    return run;
  }

  // ---- list ---------------------------------------------------------------------------------------------------

  /** The entries a crashed instance left behind, newest first. Entries of running instances, and our own, are not listed. */
  async list(): Promise<RecoveryListResult> {
    await this.start();
    const { fs } = this.options;
    let names: string[];
    try {
      names = await fs.readdir(this.folder);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return { kind: "listed", entries: [] };
      this.options.log(`Wiederherstellung: Ordner nicht lesbar (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
      return { kind: "error", error: this.failure("HC-FILE-021", error, this.folder) };
    }
    const entries: RecoveryEntryInfo[] = [];
    for (const name of names) {
      const match = RECORD_NAME.exec(name);
      if (!match) continue;
      const id = match[1] ?? "";
      const read = await this.readEntry(id);
      if (read.kind === "invalid") this.reportInvalid(id, read.reason);
      if (read.kind !== "ok") continue;
      if (await this.ownerAlive(read.record.owner)) continue;
      entries.push(await this.describe(read.record));
    }
    entries.sort((a, b) => Date.parse(b.autosavedAt) - Date.parse(a.autosavedAt));
    return { kind: "listed", entries };
  }

  private async describe(record: EntryRecord): Promise<RecoveryEntryInfo> {
    let original: RecoveryOriginal = "none";
    let savedAt = record.originalMtime;
    let originalChanged = false;
    if (record.originalPath !== null) {
      // The list is made at the start, without a click: the program does not go to a network drive for it. What it does not know, or cannot see for another reason (no
      // permission), counts as there; restoring finds out.
      const look = await this.options.files.glance(record.originalPath);
      original = look.state === "gone" ? "missing" : "present";
      if (look.state === "there") {
        savedAt = new Date(look.mtimeMs).toISOString();
        originalChanged = record.originalMtime !== null && look.mtimeMs - Date.parse(record.originalMtime) > CHANGED_TOLERANCE_MS;
      }
    }
    return {
      id: record.id,
      displayName: record.displayName,
      autosavedAt: record.autosavedAt,
      original,
      savedAt,
      originalChanged,
      size: record.size,
    };
  }

  // ---- write --------------------------------------------------------------------------------------------------

  /** Writes or replaces the entry of one document. The page sends the packed container; the main process never opens it. */
  async write(ownerId: number, request: { id: string; displayName: string; token: string | null; bytes: Uint8Array }): Promise<RecoveryWriteResult> {
    try {
      return await this.serialize(request.id, () => this.writeNow(ownerId, request));
    } catch (error) {
      const failure = this.failure("HC-FILE-020", error, this.recordPath(request.id));
      this.options.log(`Automatisches Sichern fehlgeschlagen (${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      return { kind: "error", error: failure };
    }
  }

  private async writeNow(ownerId: number, request: { id: string; displayName: string; token: string | null; bytes: Uint8Array }): Promise<RecoveryWriteResult> {
    const { fs, system, files, maxEntryBytes } = this.options;
    const { id, bytes } = request;
    if (bytes.byteLength === 0 || bytes.byteLength > maxEntryBytes) {
      throw new Error(`The autosave has ${bytes.byteLength} bytes; between 1 and ${maxEntryBytes} bytes are allowed.`);
    }
    await this.start();
    await this.ensureMarker();

    const known = this.own.get(id);
    if (known) {
      if (known.ownerId !== ownerId) throw new Error("The document id belongs to another window.");
    } else {
      if (this.own.size >= MAX_RECOVERY_DOCUMENTS) throw new Error(`At most ${MAX_RECOVERY_DOCUMENTS} documents can be autosaved at once.`);
      // A record of an earlier instance under this id is not ours to overwrite: it may be what the user wants restored.
      if ((await this.readEntry(id)).kind === "ok") throw new Error(`A recovery entry with this document id exists and belongs to another ${branding.name} instance.`);
    }

    let originalPath: string | null = null;
    let originalMtime: string | null = null;
    if (request.token !== null) {
      originalPath = files.pathOf(ownerId, request.token) ?? null;
      if (originalPath === null) throw new Error("The file token is unknown in this window or does not name a saved file.");
      try {
        originalMtime = new Date(await fs.mtimeMs(originalPath)).toISOString();
      } catch {
        originalMtime = null; // the file is not there (yet): the dialog then just shows no saved time
      }
    }

    const file = `${id}.${system.randomHex(4)}.hcube`;
    const autosavedAt = system.now().toISOString();
    const within = request.token === null ? undefined : files.withinOf(ownerId, request.token);
    const record: EntryRecord = { format: 1, id, displayName: request.displayName, originalPath, ...(within !== undefined ? { originalWithin: within } : {}), originalMtime, autosavedAt, owner: this.instanceId, file, size: bytes.byteLength };
    await writeFileAtomically(this.options, join(this.folder, file), bytes);
    try {
      await writeFileAtomically(this.options, this.recordPath(id), encode(record));
    } catch (error) {
      await fs.unlink(join(this.folder, file)).catch(() => undefined); // the record still points to the old container
      throw error;
    }
    this.own.set(id, { ownerId, file, ...(known?.hold === "abandoned" ? { hold: "abandoned" as const } : {}) });
    if (known && known.file !== file) await fs.unlink(join(this.folder, known.file)).catch(() => undefined);
    return { kind: "written", autosavedAt };
  }

  // ---- restore ------------------------------------------------------------------------------------------------

  /**
   * Hands a left-over entry back. The original file, if there is one, is bound like an open does (lock check included,
   * "locked" asks the page). The entry then becomes ours, so it is not offered again, and it stays until the document is
   * saved or discarded.
   */
  async restore(ownerId: number, request: { id: string; token?: string; force?: boolean; ignoreOriginal?: boolean; reread?: boolean }): Promise<RecoveryRestoreResult> {
    try {
      return await this.serialize(request.id, () => this.restoreNow(ownerId, request));
    } catch (error) {
      const failure = this.failure("HC-FILE-021", error, this.recordPath(request.id));
      this.options.log(`Wiederherstellung fehlgeschlagen (${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      return { kind: "error", error: failure };
    }
  }

  private async restoreNow(ownerId: number, request: { id: string; token?: string; force?: boolean; ignoreOriginal?: boolean; reread?: boolean }): Promise<RecoveryRestoreResult> {
    const { fs, files, maxEntryBytes } = this.options;
    const { id } = request;
    await this.start();
    const read = await this.readEntry(id);
    if (read.kind === "missing") throw new Error("There is no recovery entry with this id (it was restored or discarded already).");
    if (read.kind === "invalid") throw new Error(`The recovery entry is damaged: ${read.reason}.`);
    const record = read.record;
    if (request.reread === true) {
      if (this.own.get(id)?.ownerId !== ownerId) throw new Error("The recovery entry was not written by this window.");
      const bytes = await fs.readFile(join(this.folder, record.file), maxEntryBytes + 1);
      if (bytes.byteLength !== record.size || bytes.byteLength > maxEntryBytes) throw new Error("The container does not have the recorded size.");
      return { kind: "restored", id, displayName: record.displayName, bytes, original: null, originalGone: false };
    }
    if (await this.ownerAlive(record.owner)) throw new Error(`The recovery entry belongs to a ${branding.name} instance that is still running.`);

    let original: { token: string; displayName: string; displayPath: string; lock: "held" | "unavailable" } | null = null;
    let originalGone = false;
    let originalError: FileError | undefined;
    if (record.originalPath !== null && request.ignoreOriginal !== true) {
      if (request.token !== undefined && files.pathOf(ownerId, request.token, true) !== record.originalPath) {
        throw new Error("The file token does not belong to this recovery entry.");
      }
      const target = request.token !== undefined ? { token: request.token } : { path: record.originalPath, ...(record.originalWithin !== undefined ? { within: record.originalWithin } : {}) };
      const outcome = await files.attach(ownerId, target, request.token !== undefined && request.force === true);
      if (outcome.kind === "locked") {
        return { kind: "locked", id, token: outcome.token, displayName: outcome.displayName, displayPath: outcome.displayPath, holder: outcome.holder };
      }
      if (outcome.kind === "opened") {
        original = { token: outcome.token, displayName: outcome.displayName, displayPath: outcome.displayPath, lock: outcome.lock };
      } else if (outcome.kind === "error") {
        if (outcome.error.systemCode === "ENOENT" || outcome.error.systemCode === "ENOTDIR") originalGone = true;
        else originalError = outcome.error;
      }
    }

    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(join(this.folder, record.file), maxEntryBytes + 1);
      if (bytes.byteLength !== record.size || bytes.byteLength > maxEntryBytes) throw new Error("The container does not have the recorded size.");
    } catch (error) {
      if (original) await files.release(ownerId, original.token).catch(() => undefined); // do not keep a lock for a restore that failed
      throw error;
    }

    // The entry becomes ours (so it is not offered again), but is held: until the page confirms with its first write, closing the
    // window or ending the program must not delete it (the page may fail to read the container, e.g. a newer file format).
    // If the record cannot be rewritten the entry is still ours in memory; at worst it is offered once more.
    this.own.set(id, { ownerId, file: record.file, hold: "restored" });
    const adopted: EntryRecord = {
      ...record,
      owner: this.instanceId,
      originalPath: original ? record.originalPath : null,
      originalMtime: original ? record.originalMtime : null,
    };
    try {
      await writeFileAtomically(this.options, this.recordPath(id), encode(adopted));
    } catch (error) {
      this.options.log(`Wiederherstellung: Eintrag ${id} nicht übernommen (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
    }
    return { kind: "restored", id, displayName: record.displayName, bytes, original, originalGone, ...(originalError ? { originalError } : {}) };
  }

  // ---- discard ------------------------------------------------------------------------------------------------

  /** Deletes an entry of ours, or a left-over one. An id without an entry is fine. */
  async discard(ownerId: number, id: string): Promise<RecoveryDiscardResult> {
    const ours = this.own.has(id);
    try {
      await this.serialize(id, () => this.discardNow(ownerId, id));
      return { kind: "discarded" };
    } catch (error) {
      const failure = this.failure(ours ? "HC-FILE-020" : "HC-FILE-021", error, this.recordPath(id));
      this.options.log(`Wiederherstellungseintrag nicht gelöscht (${failure.systemCode || "ohne Systemcode"}): ${failure.systemText}`);
      return { kind: "error", error: failure };
    }
  }

  private async discardNow(ownerId: number, id: string): Promise<void> {
    await this.start();
    const mine = this.own.get(id);
    if (mine) {
      if (mine.ownerId !== ownerId) throw new Error("The recovery entry belongs to another window.");
      await this.removeEntry(id, mine.file);
      this.own.delete(id);
      return;
    }
    const read = await this.readEntry(id);
    if (read.kind === "missing") return;
    if (read.kind === "invalid") {
      await this.options.fs.unlink(this.recordPath(id)).catch((error: unknown) => {
        if (errorCode(error) !== "ENOENT") throw error;
      });
      return;
    }
    if (await this.ownerAlive(read.record.owner)) throw new Error(`The recovery entry belongs to a ${branding.name} instance that is still running.`);
    await this.removeEntry(id, read.record.file);
  }

  /** The record goes first (it is what makes the entry exist); a container that stays behind is swept at the next start. */
  private async removeEntry(id: string, file: string): Promise<void> {
    const { fs, log } = this.options;
    await fs.unlink(this.recordPath(id)).catch((error: unknown) => {
      if (errorCode(error) !== "ENOENT") throw error;
    });
    await fs.unlink(join(this.folder, file)).catch((error: unknown) => {
      if (errorCode(error) !== "ENOENT") log(`Wiederherstellung: Container nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
    });
  }

  // ---- end of a window, end of the program --------------------------------------------------------------------

  /**
   * The window closes without the page's decision about its unsaved work (the page crashed or did not answer): its entries
   * stay on disk, at the window's end and at the program's end, so the next start can offer them.
   */
  keepOwner(ownerId: number): void {
    for (const [id, entry] of this.own) {
      if (entry.ownerId === ownerId) this.own.set(id, { ...entry, hold: "abandoned" });
    }
  }

  /** The window is gone, so its documents are decided (saved, or closed without saving after the user's choice): their entries go. */
  async releaseOwner(ownerId: number): Promise<void> {
    const mine = [...this.own].filter(([, entry]) => entry.ownerId === ownerId && entry.hold === undefined).map(([id]) => id);
    for (const id of mine) {
      await this.discard(ownerId, id);
    }
  }

  /**
   * The program ends cleanly: every entry of ours (except the held ones, see OwnEntry.hold) and our marker go, synchronously
   * (nothing asynchronous finishes any more).
   */
  shutdownSync(): void {
    const { fs, log } = this.options;
    const remove = (path: string): void => {
      try {
        fs.unlinkSync(path);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") log(`Wiederherstellung beim Beenden nicht entfernt (${errorCode(error) || "Fehler"}): ${errorText(error)}`);
      }
    };
    for (const [id, entry] of this.own) {
      if (entry.hold !== undefined) continue; // kept for the next start; the marker below goes, so it is offered there
      remove(this.recordPath(id));
      remove(join(this.folder, entry.file));
    }
    this.own.clear();
    remove(this.markerPath(this.instanceId));
    this.markerWritten = false;
  }

  /** The entries this instance holds (tests and diagnostics). */
  ownIds(): string[] {
    return [...this.own.keys()];
  }
}
