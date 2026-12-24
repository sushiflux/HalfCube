// Fakes for the file service's ports: an in-memory file system with injectable faults, a scripted dialog, and a fixed
// system. Nothing here touches the real disk.
import { join } from "node:path";
import type { DialogPort, FileInfo, FsPort, SystemPort, WritableFile } from "../../../desktop/src/files/file-service.ts";
import { ownerMark } from "../../../desktop/src/files/lock-owner.ts";

export const dir = join("work", "projects");
export const projectPath = join(dir, "part.hcube");
export const lockPath = join(dir, "~$part.hcube.lock");

export function sysError(code: string, message = `${code}: simulated`): Error {
  return Object.assign(new Error(message), { code });
}

interface Fault {
  op: string;
  match: (path: string) => boolean;
  error: Error;
  /** How many times the fault fires; Infinity for always. */
  times: number;
}

export class FakeFs implements FsPort {
  readonly files = new Map<string, { bytes: Uint8Array; readOnly: boolean }>();
  /** Every call as "op path", in order. */
  readonly ops: string[] = [];
  private readonly faults: Fault[] = [];
  private readonly gates: Array<{ op: string; path: string; promise: Promise<void> }> = [];
  /** Calls that reached a gate and wait there, as "op path". */
  readonly waiting: string[] = [];

  /** Makes the next call of `op` on `path` wait (after it was recorded) until the returned function is called. */
  gate(op: string, path: string): () => void {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => (open = resolve));
    this.gates.push({ op, path, promise });
    return open;
  }

  protected async pass(op: string, path: string): Promise<void> {
    const index = this.gates.findIndex((g) => g.op === op && g.path === path);
    if (index < 0) return;
    const [gate] = this.gates.splice(index, 1);
    this.waiting.push(`${op} ${path}`);
    await gate?.promise;
  }

  put(path: string, content: Uint8Array | string, readOnly = false): void {
    this.files.set(path, { bytes: typeof content === "string" ? new TextEncoder().encode(content) : content, readOnly });
  }

  /** Paths at which a link stands. What it leads to is not told: nobody should ask. */
  readonly links = new Set<string>();

  async isLink(path: string): Promise<boolean> {
    return this.isLinkSync(path);
  }

  isLinkSync(path: string): boolean {
    return this.links.has(path);
  }

  text(path: string): string | undefined {
    const file = this.files.get(path);
    return file ? new TextDecoder().decode(file.bytes) : undefined;
  }

  fail(op: string, match: string | ((path: string) => boolean), error: Error, times = Infinity): void {
    this.faults.push({ op, match: typeof match === "string" ? (p) => p === match : match, error, times });
  }

  count(op: string): number {
    return this.ops.filter((o) => o.startsWith(`${op} `)).length;
  }

  protected step(op: string, path: string): void {
    this.ops.push(`${op} ${path}`);
    const fault = this.faults.find((f) => f.op === op && f.times > 0 && f.match(path));
    if (fault) {
      fault.times -= 1;
      throw fault.error;
    }
  }

  async stat(path: string): Promise<FileInfo> {
    this.step("stat", path);
    const file = this.files.get(path);
    if (!file) throw sysError("ENOENT");
    return { size: file.bytes.byteLength, isFile: true, readOnly: file.readOnly };
  }

  async readFile(path: string, maxBytes?: number): Promise<Uint8Array> {
    this.step("readFile", path);
    await this.pass("readFile", path);
    const file = this.files.get(path);
    if (!file) throw sysError("ENOENT");
    return maxBytes === undefined ? file.bytes : file.bytes.subarray(0, maxBytes);
  }

  async createExclusive(path: string): Promise<WritableFile> {
    this.step("create", path);
    if (this.files.has(path)) throw sysError("EEXIST");
    this.files.set(path, { bytes: new Uint8Array(), readOnly: false });
    return {
      writeFile: async (data) => {
        this.step("write", path);
        this.files.set(path, { bytes: data, readOnly: false });
      },
      sync: async () => this.step("sync", path),
      close: async () => this.step("close", path),
    };
  }

  async rename(from: string, to: string): Promise<void> {
    this.step("rename", to);
    const file = this.files.get(from);
    if (!file) throw sysError("ENOENT");
    this.files.delete(from);
    this.files.set(to, file);
  }

  /** The files another program has open: a refused rename over one of them is "in use". */
  readonly held = new Set<string>();

  async heldByOther(path: string): Promise<boolean> {
    return this.held.has(path);
  }

  async unlink(path: string): Promise<void> {
    this.step("unlink", path);
    await this.pass("unlink", path);
    if (!this.files.delete(path)) throw sysError("ENOENT");
  }

  readFileSync(path: string): Uint8Array {
    this.step("readFileSync", path);
    const file = this.files.get(path);
    if (!file) throw sysError("ENOENT");
    return file.bytes;
  }

  unlinkSync(path: string): void {
    this.step("unlinkSync", path);
    if (!this.files.delete(path)) throw sysError("ENOENT");
  }
}

export class FakeDialogs implements DialogPort {
  readonly openPicks: Array<string | null> = [];
  readonly savePicks: Array<string | null> = [];
  readonly openCalls: Array<{ ownerId: number; labels?: unknown; defaultDir?: string }> = [];
  readonly saveCalls: Array<{ ownerId: number; labels?: unknown; defaultPath?: string }> = [];

  async open(ownerId: number, options: { labels?: unknown; defaultDir?: string }): Promise<string | null> {
    this.openCalls.push({ ownerId, ...options });
    if (this.openPicks.length === 0) throw new Error("The test did not script an open dialog answer.");
    return this.openPicks.shift() ?? null;
  }

  readonly meshPicks: Array<string | null> = [];
  readonly meshCalls: Array<{ ownerId: number; labels?: unknown; defaultDir?: string }> = [];

  async openMesh(ownerId: number, options: { labels?: unknown; defaultDir?: string }): Promise<string | null> {
    this.meshCalls.push({ ownerId, ...options });
    if (this.meshPicks.length === 0) throw new Error("The test did not script an answer for the mesh file dialog.");
    return this.meshPicks.shift() ?? null;
  }

  async save(ownerId: number, options: { labels?: unknown; defaultPath?: string }): Promise<string | null> {
    this.saveCalls.push({ ownerId, ...options });
    if (this.savePicks.length === 0) throw new Error("The test did not script a save dialog answer.");
    return this.savePicks.shift() ?? null;
  }
}

export class FakeSystem implements SystemPort {
  user = "anna";
  host = "PC-ANNA";
  processId = 100;
  /** Process ids that count as running. */
  running = new Set<number>([100]);
  clock = new Date("2026-11-27T10:00:00.000Z");
  hidden: string[] = [];
  hideFails = false;
  sleeps: number[] = [];
  private counter = 0;

  userName = () => this.user;
  hostName = () => this.host;
  pid = () => this.processId;
  isProcessRunning = (pid: number) => this.running.has(pid);
  now = () => this.clock;
  async hide(path: string): Promise<void> {
    if (this.hideFails) throw new Error("attrib failed");
    this.hidden.push(path);
  }
  randomHex = (bytes: number) => {
    this.counter += 1;
    return this.counter.toString(16).padStart(bytes * 2, "0");
  };
  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
  }
}

/** The lock key of the user data folder in the tests: every service of one test "user" shares it, as instances of one user do. */
export const TEST_LOCK_KEY = new Uint8Array(32).fill(7);

/** A lock file of format 2 (lock-owner.ts) as the program writes it; the owner mark is computed with `key`. */
export function lockJsonV2(
  fields: Partial<{ user: string; host: string; pid: number; since: string; app: string }> = {},
  key: Uint8Array = TEST_LOCK_KEY,
): string {
  const f = { user: "bernd", host: "PC-BERND", pid: 4242, since: "2026-11-26T08:00:00.000Z", app: "HalfCube", ...fields };
  return JSON.stringify({ v: 2, app: f.app, pid: f.pid, since: f.since, owner: ownerMark(key, f) });
}

/** A lock file of format 1, as HalfCube versions before 2026-12 wrote it (user and computer name in plain text). */
export function lockJson(fields: Partial<{ user: string; host: string; pid: number; since: string; app: string }> = {}): string {
  return JSON.stringify({ user: "bernd", host: "PC-BERND", pid: 4242, since: "2026-11-26T08:00:00.000Z", app: "HalfCube", ...fields });
}

export const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
