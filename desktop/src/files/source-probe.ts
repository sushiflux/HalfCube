// Looks at the file of a linked part: first its size and time, then at most its start.
//
// Every name of the path is looked at by itself (lstat, which does not follow links) before the next one is touched. A link in a folder can lead anywhere, also to a
// server, and it cannot be seen any more at the file behind it.
//
// A drive that does not answer must not take the whole program with it: Node runs every call to the file system on a few shared threads, and a call that hangs keeps
// its thread until the system gives up. So at most two files are looked at at once, a place that did not answer in time is given up, and as long as one call to a
// drive hangs, no second one to that drive is started. Its thread only comes back when the call returns; that counts here, not the time limit.
import { MAX_MANIFEST_BYTES } from "../../../app/src/engine/generated/protocol.ts";
import { errorCode } from "./file-service.ts";
import { pathOf, type Place } from "./source-path.ts";

export interface PathFacts {
  kind: "file" | "folder" | "link" | "other";
  size: number;
  mtimeMs: number;
  /** Bytes the content takes on the drive. Less than the size: some of it is not there. */
  stored: number;
  /** Tells one file from another on the same computer. */
  id: string;
}

export interface OpenSource {
  facts(): Promise<PathFacts>;
  /** At most `length` bytes; fewer only at the end of the file. */
  read(length: number, position: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface ProbeFsPort {
  /** What is at the path itself; a link is not followed. */
  lstat(path: string): Promise<PathFacts>;
  open(path: string): Promise<OpenSource>;
}

export const PROBE_LIMIT_MS = 2000;
export const MAX_PROBES = 2;
/** How long reading a whole file may go without any progress. A cloud service may first fetch all of it. */
export const READ_STALL_MS = 120_000;
/** manifest.json is always the first entry of a project and not compressed: this holds it with the header in front of it. */
export const HEAD_BYTES = MAX_MANIFEST_BYTES + 2048;
const READ_CHUNK_BYTES = 4 * 1024 * 1024;
/** Windows keeps files of a few hundred bytes in its table of files, so they take no space of their own. */
const SMALL_FILE_BYTES = 4096;

export interface PeekOptions {
  /** Go through links of the file system: only for a file the user chose through one. */
  follow: boolean;
  /** The state remembered; when size and time are still those, nothing is read. */
  known: { size: number; mtimeMs: number } | null;
  /** The file lies in the folder of a cloud service. */
  cloud: boolean;
  /** A path of a server or a drive that stands for one: how much of a file is there means nothing. */
  network: boolean;
}

type Stopped = { state: "unreachable" } | { state: "busy" };
type NoFile = { state: "missing" } | { state: "link" } | { state: "notAFile" } | { state: "unreadable"; systemCode: string };
type Observed = { facts: PathFacts; linked: boolean };
export type Peek = Stopped | NoFile | (Observed & { state: "unchanged" }) | (Observed & { state: "onlineOnly" }) | (Observed & { state: "head"; head: Uint8Array });
export type Look = Stopped | NoFile | (Observed & { state: "file" });
export type ReadWhole = Stopped | NoFile | (Observed & { state: "tooLarge" }) | (Observed & { state: "read"; bytes: Uint8Array });

/** The caller has its answer already; what is still running stops at the next step. */
class GivenUp extends Error {}

/** The file was exchanged between looking and opening. */
class Exchanged extends Error {}

/** One look, as long as it runs. */
interface Job {
  /** Runs one call to the file system unless the look was given up. */
  step<T>(call: () => Promise<T>): Promise<T>;
  /** Starts the time limit anew. */
  allow(ms: number): void;
}

interface Waiting {
  volume: string;
  start(): void;
  refuse(answer: Stopped): void;
}

export class SourceProbe {
  private readonly fs: ProbeFsPort;
  /** The looks whose calls have not all returned, those given up among them. */
  private readonly running = new Set<{ volume: string; late: boolean }>();
  private waiting: Waiting[] = [];

  constructor(fs: ProbeFsPort) {
    this.fs = fs;
  }

  /** Only whether the file is there, and its size and time. */
  look(place: Place, follow: boolean): Promise<Look> {
    return this.run<Look>(place, async (job) => {
      const found = await this.walk(job, place, follow);
      return "state" in found ? found : { state: "file", ...found };
    });
  }

  peek(place: Place, options: PeekOptions): Promise<Peek> {
    return this.run<Peek>(place, (job) =>
      twice(async (): Promise<Peek> => {
        const found = await this.walk(job, place, options.follow);
        if ("state" in found) return found;
        const { facts } = found;
        if (options.known !== null && options.known.size === facts.size && options.known.mtimeMs === facts.mtimeMs) return { state: "unchanged", ...found };
        if (onlineOnly(facts, options)) return { state: "onlineOnly", ...found };
        const head = await this.opened(job, place, facts, options.network, (file) => job.step(() => file.read(HEAD_BYTES, 0)));
        return { state: "head", head, ...found };
      }),
    );
  }

  /** The whole file. The time limit is for getting to it; after that it only has to go on. */
  read(place: Place, options: { follow: boolean; network: boolean; maxBytes: number }): Promise<ReadWhole> {
    const { maxBytes } = options;
    return this.run<ReadWhole>(place, (job) =>
      twice(async (): Promise<ReadWhole> => {
        const found = await this.walk(job, place, options.follow);
        if ("state" in found) return found;
        if (found.facts.size > maxBytes) return { state: "tooLarge", ...found };
        const chunks: Uint8Array[] = [];
        let total = 0;
        await this.opened(job, place, found.facts, options.network, async (file) => {
          // One byte more than allowed at most: a file that grew since is refused, not read to its end.
          while (total <= maxBytes) {
            job.allow(READ_STALL_MS);
            const position = total;
            const chunk = await job.step(() => file.read(Math.min(READ_CHUNK_BYTES, maxBytes + 1 - position), position));
            if (chunk.byteLength === 0) break;
            chunks.push(chunk);
            total += chunk.byteLength;
          }
        });
        if (total > maxBytes) return { state: "tooLarge", facts: { ...found.facts, size: total }, linked: found.linked };
        return { state: "read", bytes: new Uint8Array(Buffer.concat(chunks, total)), ...found };
      }),
    );
  }

  // ------------------------------------------------------------------------------------------------ one file

  /** Goes down the path name by name. */
  private async walk(job: Job, place: Place, follow: boolean): Promise<Observed | NoFile | Stopped> {
    // A drive that is not there (unplugged, a network drive without its server) says nothing about the file.
    try {
      await job.step(() => this.fs.lstat(place.root));
    } catch (error) {
      if (error instanceof GivenUp) throw error;
      return { state: "unreachable" };
    }
    let linked = false;
    for (let count = 1; count <= place.names.length; count++) {
      const facts = await job.step(() => this.fs.lstat(pathOf(place, count)));
      const last = count === place.names.length;
      if (facts.kind === "link") {
        if (!follow || last) return { state: "link" };
        linked = true;
      } else if (last) return facts.kind === "file" ? { facts, linked } : { state: "notAFile" };
      else if (facts.kind !== "folder") return { state: "missing" };
    }
    return { state: "notAFile" };
  }

  /** Opens the file that was looked at, and no other one that took its place meanwhile. */
  private async opened<T>(job: Job, place: Place, seen: PathFacts, network: boolean, take: (file: OpenSource) => Promise<T>): Promise<T> {
    const file = await job.step(() => this.fs.open(pathOf(place)));
    try {
      const now = await job.step(() => file.facts());
      // A server may number its files as it likes, so only size and time count there.
      if (now.kind !== "file" || now.size !== seen.size || now.mtimeMs !== seen.mtimeMs || (!network && now.id !== seen.id)) throw new Exchanged();
      return await take(file);
    } finally {
      await file.close().catch(() => undefined);
    }
  }

  // ------------------------------------------------------------------------------------------------ at most two, and none behind one that hangs

  private run<T>(place: Place, work: (job: Job) => Promise<T | NoFile>): Promise<T | NoFile | Stopped> {
    const volume = place.root.toLowerCase();
    return new Promise((resolve, reject) => {
      const start = (): void => {
        const state = { volume, late: false };
        this.running.add(state);
        let timer: NodeJS.Timeout | undefined;
        const allow = (ms: number): void => {
          clearTimeout(timer);
          if (state.late) return;
          timer = setTimeout(() => {
            state.late = true;
            resolve({ state: "unreachable" });
            this.next();
          }, ms);
        };
        const step = async <R>(call: () => Promise<R>): Promise<R> => {
          if (state.late) throw new GivenUp();
          return call();
        };
        allow(PROBE_LIMIT_MS);
        void work({ step, allow })
          .then(resolve, (error: unknown) => {
            if (error instanceof GivenUp) return;
            const code = errorCode(error);
            // An error without a code is a mistake in here, not a state of the file.
            if (code === "") reject(error instanceof Error ? error : new Error(String(error)));
            else resolve(code === "ENOENT" || code === "ENOTDIR" ? { state: "missing" } : { state: "unreadable", systemCode: code });
          })
          .finally(() => {
            clearTimeout(timer);
            this.running.delete(state);
            this.next();
          });
      };
      this.waiting.push({ volume, start, refuse: resolve });
      this.next();
    });
  }

  /** Starts what may start, and answers what would wait for a drive that hangs. */
  private next(): void {
    const hanging = new Set([...this.running].filter((r) => r.late).map((r) => r.volume));
    const jobs = this.waiting;
    this.waiting = [];
    for (const job of jobs) {
      if (hanging.has(job.volume)) job.refuse({ state: "unreachable" });
      else if (this.running.size < MAX_PROBES) job.start();
      else if ([...this.running].every((r) => r.late)) job.refuse({ state: "busy" });
      else this.waiting.push(job);
    }
  }
}

/** Saving puts a new file in the place of the old one, which can happen right between looking and opening: one more try. */
async function twice<T>(attempt: () => Promise<T>): Promise<T | NoFile> {
  for (let left = 1; ; left--) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof Exchanged)) throw error;
      if (left === 0) return { state: "unreadable", systemCode: "EBUSY" };
    }
  }
}

function onlineOnly(facts: PathFacts, { cloud, network }: PeekOptions): boolean {
  if (network || facts.size <= SMALL_FILE_BYTES) return false;
  // Outside the known cloud folders only a file without any content: a compressed drive stores less than the size, too.
  return facts.stored === 0 || (cloud && facts.stored < facts.size);
}
