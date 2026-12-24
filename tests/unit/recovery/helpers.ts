// Fakes for the recovery service's ports: the in-memory file system of the file tests plus folders, listing and modification
// times, and a system that can be told apart from another running instance.
import { basename, dirname, join, relative, resolve } from "node:path";
import { vi } from "vitest";
import { FileService, lockPathFor } from "../../../desktop/src/files/file-service.ts";
import { RecoveryService, type RecoveryFsPort, type RecoveryServiceOptions } from "../../../desktop/src/recovery/recovery-service.ts";
import { FakeDialogs, FakeFs, FakeSystem, projectPath as relativeProjectPath, sysError, TEST_LOCK_KEY } from "../files/helpers.ts";

export const recoveryDir = join("work", "recovery");
/** The project file as the main process knows it: an absolute path (a record with a relative one is refused). */
export const project = resolve(relativeProjectPath);
export const projectLock = lockPathFor(project);
export const otherProject = resolve("work", "other", "x.hcube");

export class FakeRecoveryFs extends FakeFs implements RecoveryFsPort {
  /** Modification times in ms; a file without an entry has `defaultMtime`. */
  readonly mtimes = new Map<string, number>();
  defaultMtime = Date.parse("2026-11-27T10:00:00.000Z");
  /** Folders that exist although no file lies in them. */
  readonly folders = new Set<string>();

  async mkdirp(path: string): Promise<void> {
    this.folders.add(path);
  }

  async readdir(path: string): Promise<string[]> {
    this.ops.push(`readdir ${path}`);
    const names = new Set<string>();
    for (const key of [...this.files.keys(), ...this.folders]) {
      const rel = relative(path, key);
      if (rel === "" || rel.startsWith("..") || rel.includes(":")) continue;
      const first = rel.split(/[\\/]/)[0];
      if (first) names.add(first);
    }
    if (names.size === 0 && !this.folders.has(path)) throw sysError("ENOENT");
    return [...names];
  }

  async mtimeMs(path: string): Promise<number> {
    this.ops.push(`mtimeMs ${path}`);
    if (!this.files.has(path)) throw sysError("ENOENT");
    return this.mtimes.get(path) ?? this.defaultMtime;
  }

  /** Files in a folder (names only), for assertions. */
  names(folder: string): string[] {
    return [...this.files.keys()]
      .filter((p) => dirname(p) === folder)
      .map((p) => basename(p))
      .sort();
  }
}

/** A system with its own random ids (two instances must not draw the same instance id) and a shared process table. */
export class NamedSystem extends FakeSystem {
  private n = 0;
  readonly tag: string;
  constructor(tag: string, pid: number, running: Set<number>) {
    super();
    this.tag = tag;
    this.processId = pid;
    this.running = running;
    running.add(pid);
    this.randomHex = (bytes: number) => {
      this.n += 1;
      return `${tag}${this.n.toString(16)}`.padStart(bytes * 2, "0");
    };
  }
  /** The process ends without a clean shutdown. */
  crash(): void {
    this.running.delete(this.processId);
  }
}

export const MAX_ENTRY = 10_000;

export interface Instance {
  fs: FakeRecoveryFs;
  system: NamedSystem;
  dialogs: FakeDialogs;
  files: FileService;
  recovery: RecoveryService;
  logs: string[];
}

/** One HalfCube instance (file service plus recovery service) on a shared fake disk and process table. */
export function instance(fs: FakeRecoveryFs, running: Set<number>, tag: string, pid: number, overrides: Partial<RecoveryServiceOptions> = {}): Instance {
  const system = new NamedSystem(tag, pid, running);
  const dialogs = new FakeDialogs();
  const logs: string[] = [];
  // One user's instances share the lock key of the user data folder (lock-owner.ts).
  const files = new FileService({
    fs,
    dialogs,
    system,
    appName: "HalfCube",
    lockKey: () => TEST_LOCK_KEY,
    maxFileBytes: MAX_ENTRY,
    maxMeshBytes: MAX_ENTRY,
    log: (line) => logs.push(line),
  });
  // The drives of these tests are the fake disk; which ones the program does not go to by itself, source-click.test.ts tests.
  vi.spyOn(files, "glance").mockImplementation(async (path) => {
    fs.ops.push(`glance ${path}`);
    if (path.startsWith("\\\\")) return { state: "unknown" };
    return fs.files.has(path) ? { state: "there", mtimeMs: fs.mtimes.get(path) ?? fs.defaultMtime } : { state: "gone" };
  });
  const recovery = new RecoveryService({
    fs,
    system,
    files,
    folder: recoveryDir,
    maxEntryBytes: MAX_ENTRY,
    bootTimeMs: () => Date.parse("2026-11-27T06:00:00.000Z"),
    log: (line) => logs.push(line),
    ...overrides,
  });
  return { fs, system, dialogs, files, recovery, logs };
}

export const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);
export const ID1 = "doc-0001-aaaa";
export const ID2 = "doc-0002-bbbb";
