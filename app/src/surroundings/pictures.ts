// The pictures of the user that give the light, from file to pixels. The files lie with the other files of the document (model/meshes.ts); this takes over new ones
// and has them read for the 3D view, a rendered picture and a film. A project has one, so only the pixels of the one used last are kept.
import { surroundingsNameFrom } from "../document/surroundings.ts";
import type { Surroundings } from "../document/types.ts";
import type { ModelMeshes } from "../model/meshes.ts";
import { surroundingsJobs, type SurroundingsJobs } from "./jobs.ts";
import type { SurroundingsPixels } from "./prepare.ts";
import type { LightPictureProblem } from "./problem.ts";
import { sha256Hex } from "../files/plain-pack.ts";

export type LightPictureTaken =
  /** `release`: call it when the document names the picture, or will not: until then the file is kept. */
  { ok: true; picture: Surroundings; release: () => void } | { ok: false; problem: LightPictureProblem };

/** What is known of a picture: its pixels; reading: they come; lost: its file is not there or cannot be read. */
export type LightPictureLook = { readonly state: "ready"; readonly pixels: SurroundingsPixels } | { readonly state: "reading" } | { readonly state: "lost" };

const READING: LightPictureLook = { state: "reading" };
const LOST: LightPictureLook = { state: "lost" };

interface Kept {
  readonly checksum: string;
  readonly look: LightPictureLook;
}

export class SurroundingsPictures {
  private readonly files: Pick<ModelMeshes, "bytesOf" | "add" | "hold" | "onAdded">;
  private readonly jobs: SurroundingsJobs;
  private readonly log: (line: string) => void;
  private last: Kept | null = null;
  /** A picture that was just taken over, until it is released: the document may name it any moment. */
  private taken: Kept | null = null;
  /** The picture the document names, null: none; undefined as long as nobody has said it (use()). */
  private wanted: string | null | undefined = undefined;
  private readonly running = new Map<string, Promise<SurroundingsPixels | null>>();
  /** Files that could not be read: not tried again until the file comes anew. */
  private readonly broken = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;

  constructor(files: Pick<ModelMeshes, "bytesOf" | "add" | "hold" | "onAdded">, { jobs = surroundingsJobs(), log = () => undefined }: { jobs?: SurroundingsJobs; log?: (line: string) => void } = {}) {
    this.files = files;
    this.jobs = jobs;
    this.log = log;
    this.off = files.onAdded((checksum) => {
      this.broken.delete(checksum);
      this.tell();
    });
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
    this.last = null;
    this.taken = null;
  }

  /** Called when what get() says may have changed. */
  onReady(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Takes over a file the user chose. The bytes are given away. `fileName`: the picture is called like it, or `fallback` when nothing is left of that. */
  async take(file: Uint8Array, fileName: string, fallback: string): Promise<LightPictureTaken> {
    const read = await this.jobs.prepare(file);
    if (!read.ok) return read;
    const { width, height, file: stored } = read.picture;
    const checksum = await sha256Hex(stored);
    const letGo = this.files.hold(checksum), taken = (this.taken = keptPicture(checksum, read.picture));
    this.keep(taken);
    this.files.add(checksum, stored);
    const release = (): void => {
      if (this.taken === taken) this.taken = null;
      letGo();
    };
    return { ok: true, picture: { name: surroundingsNameFrom(fileName) || fallback, checksum, width, height, bytes: stored.byteLength }, release };
  }

  /** Keeps the file of a picture until the returned function is called, whether the document names it or not. */
  hold(checksum: string): () => void {
    return this.files.hold(checksum);
  }

  /** What is there now; asks for the pixels when they are not (onReady tells when they are). The same object while nothing changes. */
  get(checksum: string): LightPictureLook {
    if (this.last?.checksum === checksum) return this.last.look;
    if (this.broken.has(checksum) || !this.files.bytesOf(checksum)) return LOST;
    void this.pixels(checksum);
    return READING;
  }

  /** Null: the file is not there or cannot be read. */
  pixels(checksum: string): Promise<SurroundingsPixels | null> {
    if (this.last?.checksum === checksum && this.last.look.state === "ready") return Promise.resolve(this.last.look.pixels);
    const running = this.running.get(checksum);
    if (running) return running;
    const file = this.files.bytesOf(checksum);
    if (!file || this.broken.has(checksum)) return Promise.resolve(null);
    const work = this.jobs.open(file).then(
      (pixels) => {
        this.running.delete(checksum);
        this.keep(keptPicture(checksum, pixels));
        this.tell();
        return pixels;
      },
      (error: unknown) => {
        this.running.delete(checksum);
        this.broken.add(checksum);
        this.log(`Bild ${checksum.slice(0, 8)} der Umgebung nicht lesbar: ${error instanceof Error ? error.message : String(error)}`);
        this.tell();
        return null;
      },
    );
    this.running.set(checksum, work);
    return work;
  }

  /** Says which picture the document names now, null: none. The pixels of any other one are given up, as they take a lot of memory. */
  use(checksum: string | null): void {
    this.wanted = checksum;
    if (this.last?.checksum !== checksum) this.last = this.taken?.checksum === checksum ? this.taken : null;
  }

  /** A picture that took long to read must not push out the one the document has come to name meanwhile. */
  private keep(kept: Kept): void {
    if (this.wanted === undefined || this.wanted === kept.checksum) this.last = kept;
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const keptPicture = (checksum: string, { width, height, rgbe, view, thumbnail }: SurroundingsPixels): Kept => ({ checksum, look: { state: "ready", pixels: { width, height, rgbe, view, thumbnail } } });
