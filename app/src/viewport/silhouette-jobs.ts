// The silhouette candidates of the bodies (silhouette.ts) without holding up the window: a large body gets them from a Web Worker
// (silhouette.worker.ts) while it is already drawn without its outline, which follows a few frames later; a small body gets them at once,
// because the round trip would cost more than the search. Every result is kept per mesh (its arrays), so a body that comes again with the
// same mesh (a new colour, a rebuild that kept the mesh) costs nothing. Reason: the search held up the window for 0.65 to 0.7 s per
// hand-over on 500 000 triangles.
//
// Without a worker (Node, a page whose security policy forbids workers, a worker that failed to start) the large bodies are searched on
// the main thread too, one per task, so the window still draws between them.
import { NO_CANDIDATES, silhouetteCandidates, type SilhouetteCandidates } from "./silhouette.ts";
import type { BodyData } from "./types.ts";
import type { XyzArray } from "./render-origin.ts";

/** Bodies with at least this many triangles are searched in the worker; below it the search takes about a millisecond or less. */
export const SILHOUETTE_WORKER_FROM = 5_000;

/** What the search reads of a body. */
export type SilhouetteMesh = Pick<BodyData, "positions" | "indices" | "faceIds" | "edges" | "mesh"> & Partial<Pick<BodyData, "normals">>;

/** A request to the worker and its answer (silhouette.worker.ts). */
export interface SilhouetteRequest {
  id: number;
  mesh: SilhouetteMesh;
}

export type SilhouetteAnswer = { id: number; candidates: SilhouetteCandidates } | { id: number; failed: true };

const isArray = (v: unknown, type: { new (...args: never[]): object }): boolean => v instanceof type;

/** The answer of the worker when it is well formed, otherwise null (unknown or malformed replies are never trusted). */
function readAnswer(data: unknown): { id: number; candidates: SilhouetteCandidates | null } | null {
  if (typeof data !== "object" || data === null) return null;
  const { id, candidates, failed } = data as { id?: unknown; candidates?: unknown; failed?: unknown };
  if (typeof id !== "number") return null;
  if (failed === true) return { id, candidates: null };
  const c = candidates as Partial<Record<keyof SilhouetteCandidates, unknown>> | null | undefined;
  if (
    typeof c !== "object" || c === null || typeof c.count !== "number" || typeof c.vertexCount !== "number" ||
    !(isArray(c.positions, Float32Array) || isArray(c.positions, Float64Array)) || !isArray(c.normalsA, Float32Array) || !isArray(c.normalsB, Float32Array) ||
    !isArray(c.heights, Float32Array) || !isArray(c.radii, Float32Array) || !isArray(c.reaches, Float32Array) || !isArray(c.ends, Uint32Array)
  ) {
    return { id, candidates: null };
  }
  const n = c.count;
  if (!Number.isInteger(n) || n < 0 || (c.positions as XyzArray).length < n * 6 || (c.normalsA as Float32Array).length < n * 3 || (c.normalsB as Float32Array).length < n * 3 || (c.ends as Uint32Array).length < n * 2) {
    return { id, candidates: null };
  }
  return { id, candidates: c as unknown as SilhouetteCandidates };
}

interface Entry {
  mesh: SilhouetteMesh;
  result: SilhouetteCandidates | null;
  /** Who waits for the result (each is told once). */
  waiting: ((candidates: SilhouetteCandidates) => void)[];
}

const sameNumbers = (a: ArrayLike<number> | undefined, b: ArrayLike<number> | undefined): boolean => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** True when a kept entry was made from this mesh: the same arrays (the edge lists by value, they are put together anew per record). */
function sameMesh(a: SilhouetteMesh, b: SilhouetteMesh): boolean {
  if (a.positions !== b.positions || a.indices !== b.indices || a.faceIds !== b.faceIds || a.mesh !== b.mesh) return false;
  if (!a.edges || !b.edges) return a.edges === b.edges;
  return a.edges.positions === b.edges.positions && sameNumbers(a.edges.offsets, b.edges.offsets) && sameNumbers(a.edges.ids, b.edges.ids);
}

/** Starts the worker of the bundle, or null where there is none (Node) or the page may not start one. */
function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(new URL("./silhouette.worker.ts", import.meta.url), { type: "module", name: "silhouettes" });
  } catch {
    return null;
  }
}

export class SilhouetteJobs {
  private readonly kept = new WeakMap<XyzArray, Entry>();
  private worker: Worker | null | undefined = undefined;
  private readonly sent = new Map<number, Entry>();
  private nextId = 1;
  /** Entries searched on the main thread, one per task, when there is no worker. */
  private queue: Entry[] = [];
  private queued = false;
  private readonly start: () => Worker | null;
  private readonly from: number;

  constructor(options: { start?: () => Worker | null; from?: number } = {}) {
    this.start = options.start ?? startWorker;
    this.from = options.from ?? SILHOUETTE_WORKER_FROM;
  }

  /**
   * The candidates of the mesh: at once when they are kept or the mesh is small, otherwise null, and `ready` is called with them once
   * they are found (asynchronously, never inside this call).
   */
  get(mesh: SilhouetteMesh, ready: (candidates: SilhouetteCandidates) => void): SilhouetteCandidates | null {
    const known = this.kept.get(mesh.positions);
    if (known && sameMesh(known.mesh, mesh)) {
      if (known.result) return known.result;
      known.waiting.push(ready);
      return null;
    }
    if (mesh.indices.length / 3 < this.from) {
      const result = this.search(mesh);
      this.kept.set(mesh.positions, { mesh, result, waiting: [] });
      return result;
    }
    const entry: Entry = { mesh, result: null, waiting: [ready] };
    this.kept.set(mesh.positions, entry);
    this.send(entry);
    return null;
  }

  /** How many searches are still running (tests). */
  get pending(): number {
    return this.sent.size + this.queue.length;
  }

  private send(entry: Entry): void {
    if (this.worker === undefined) this.worker = this.connect();
    if (!this.worker) {
      this.searchLater(entry);
      return;
    }
    const id = this.nextId++;
    this.sent.set(id, entry);
    // The arrays are copied into the worker (the view keeps drawing with its own).
    const { positions, normals, indices, faceIds, edges, mesh } = entry.mesh;
    const request: SilhouetteRequest = { id, mesh: { positions, indices, faceIds, ...(normals ? { normals } : {}), ...(edges ? { edges } : {}), ...(mesh ? { mesh } : {}) } };
    try {
      this.worker.postMessage(request);
    } catch {
      // The request could not be handed over (a detached buffer, a dead worker): this body is searched here.
      this.sent.delete(id);
      this.searchLater(entry);
    }
  }

  /** The search on this thread; a mesh it cannot handle gives no outline (the body is still drawn with its edges), logged once. */
  private search(mesh: SilhouetteMesh): SilhouetteCandidates {
    try {
      return silhouetteCandidates(mesh);
    } catch (error) {
      this.fail(mesh, error);
      return NO_CANDIDATES;
    }
  }

  private readonly failed = new WeakSet<XyzArray>();

  private fail(mesh: SilhouetteMesh, error: unknown): void {
    if (this.failed.has(mesh.positions)) return;
    this.failed.add(mesh.positions);
    console.warn("The outline of a body could not be found; it is drawn without it.", error);
  }

  private connect(): Worker | null {
    const worker = this.start();
    if (!worker) return null;
    worker.addEventListener("message", (event: MessageEvent<unknown>) => {
      const answer = readAnswer(event.data);
      if (!answer) return;
      const entry = this.sent.get(answer.id);
      if (!entry) return;
      this.sent.delete(answer.id);
      if (answer.candidates) this.finish(entry, answer.candidates);
      else {
        this.fail(entry.mesh, "the worker found no valid answer");
        this.finish(entry, NO_CANDIDATES);
      }
    });
    // A worker that cannot run (blocked by the security policy, failed to load, crashed, sent what cannot be read): what it had is searched
    // here, and from now on everything.
    const broken = (event: Event): void => {
      event.preventDefault();
      console.warn("The silhouette worker failed; the outlines are found on the main thread.", (event as ErrorEvent).message);
      worker.terminate();
      if (this.worker === worker) this.worker = null;
      const left = [...this.sent.values()];
      this.sent.clear();
      for (const entry of left) this.searchLater(entry);
    };
    worker.addEventListener("error", broken);
    worker.addEventListener("messageerror", broken);
    return worker;
  }

  private searchLater(entry: Entry): void {
    this.queue.push(entry);
    if (this.queued) return;
    this.queued = true;
    const step = () => {
      try {
        const next = this.queue.shift();
        if (next) this.finish(next, this.search(next.mesh));
      } finally {
        // Whatever happened, the queue goes on; it never stays marked as running without a task behind it.
        if (this.queue.length > 0) setTimeout(step, 0);
        else this.queued = false;
      }
    };
    setTimeout(step, 0);
  }

  private finish(entry: Entry, candidates: SilhouetteCandidates): void {
    entry.result = candidates;
    const waiting = entry.waiting.splice(0);
    for (const ready of waiting) {
      try {
        ready(candidates);
      } catch (error) {
        console.warn("A silhouette listener failed.", error);
      }
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.sent.clear();
    this.queue = [];
    this.queued = false;
  }
}

/** The searches of this window, shared by all its views. */
export const silhouetteJobs = new SilhouetteJobs();
