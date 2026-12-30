// The filled pictures of the drawing: it calculates those that are wanted, one after the other, and keeps them in memory, never in the project file. A picture is
// named by everything it follows from (plan.ts), so one of an older state is never taken for the present one.
import type { AnalysisService } from "../../model/analysis-service.ts";
import { fineMesh, OtherBodyError, type FineMesh } from "../../render/scene.ts";
import type { ShadeAnswer, ShadePicture, ShadeRequest } from "../types.ts";
import { shadeInWorker } from "./job.ts";
import { SHADE_LIMITS } from "./limits.ts";
import { shadeRequest, type ShadePlan, type ShadePlanned } from "./plan.ts";
import { ShadeRefused } from "./raster.ts";

type Reason = Extract<ShadeAnswer, { state: "none" }>["reason"];

export type ShadeOutcome = { readonly state: "ok"; readonly picture: ShadePicture } | { readonly state: "none"; readonly reason: Reason };

export interface ShadeStoreOptions {
  readonly analysis: Pick<AnalysisService, "request">;
  /** A picture is there or has been given up: the sheet is to be drawn again. Never called from inside want() or make(). */
  readonly changed: () => void;
  readonly run?: (request: ShadeRequest, signal: AbortSignal) => Promise<ShadePicture>;
  readonly timeoutMs?: number;
  readonly cacheBytes?: number;
}

interface Waiter {
  readonly plan: ShadePlan;
  readonly done: (outcome: ShadeOutcome) => void;
}

/** Given-up pictures that are remembered, so that they are not tried again and again. */
const REMEMBERED_FAILURES = 100;

/** Like the promise, but it rejects as soon as the signal is aborted, whatever the other side does. */
async function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  let stop: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        stop = () => reject(signal.reason as Error);
        if (signal.aborted) stop();
        else signal.addEventListener("abort", stop, { once: true });
      }),
    ]);
  } finally {
    if (stop) signal.removeEventListener("abort", stop);
  }
}

export class ShadeStore {
  private readonly options: ShadeStoreOptions;
  /** The one used last at the end. */
  private readonly pictures = new Map<string, ShadePicture>();
  private bytes = 0;
  private readonly failures = new Map<string, Reason>();
  /** What the sheet on the screen needs. */
  private wanted = new Map<string, ShadePlan>();
  /** What outputs wait for; they come first. */
  private readonly waiters = new Set<Waiter>();
  private running: { readonly key: string; readonly control: AbortController } | null = null;
  private disposed = false;

  constructor(options: ShadeStoreOptions) {
    this.options = options;
  }

  /** What the shown sheet needs now, replacing what was wanted before: what is missing is calculated, what nobody wants any more is stopped. */
  want(plans: Iterable<ShadePlanned>): void {
    this.wanted = new Map();
    for (const plan of plans) if (!("refused" in plan)) this.wanted.set(plan.key, plan);
    this.stopUnwanted();
    this.next();
  }

  /** What the scene of a sheet is told about a view. */
  answer(plan: ShadePlanned): ShadeAnswer {
    if ("refused" in plan) return { state: "none", reason: plan.refused };
    const picture = this.pictures.get(plan.key);
    if (picture) return { state: "ok", key: plan.key, columns: picture.columns, rows: picture.rows };
    const reason = this.failures.get(plan.key);
    return reason ? { state: "none", reason } : { state: "pending" };
  }

  /** The bytes of a picture by its key, for whoever draws the scene. */
  readonly picture = (key: string): ShadePicture | undefined => {
    const found = this.pictures.get(key);
    if (found) {
      this.pictures.delete(key);
      this.pictures.set(key, found);
    }
    return found;
  };

  /** For an output, which waits: the picture or why there is none. The caller keeps the picture; the store may let go of it. Rejects only when `signal` is aborted. */
  make(plan: ShadePlanned, signal?: AbortSignal): Promise<ShadeOutcome> {
    if (signal?.aborted) return Promise.reject(signal.reason as Error);
    if ("refused" in plan) return Promise.resolve({ state: "none", reason: plan.refused });
    const known = this.outcomeOf(plan.key);
    if (known || this.disposed) return Promise.resolve(known ?? { state: "none", reason: "failed" });
    return new Promise((resolve, reject) => {
      const stop = (): void => {
        this.waiters.delete(waiter);
        this.stopUnwanted();
        this.next();
        reject(signal!.reason as Error);
      };
      const waiter: Waiter = {
        plan,
        done: (outcome) => {
          signal?.removeEventListener("abort", stop);
          resolve(outcome);
        },
      };
      this.waiters.add(waiter);
      signal?.addEventListener("abort", stop, { once: true });
      this.next();
    });
  }

  /** Cancelled by the user: what is not there yet is given up until retry(). */
  cancel(): void {
    const open = [...this.wanted.keys(), ...[...this.waiters].map((w) => w.plan.key)].filter((key) => !this.pictures.has(key));
    this.running?.control.abort();
    this.running = null;
    for (const key of open) this.give(key, "failed");
    if (open.length) this.options.changed();
  }

  /** Tries again what was given up. */
  retry(): void {
    this.failures.clear();
    this.next();
  }

  dispose(): void {
    this.disposed = true;
    this.running?.control.abort();
    this.running = null;
    for (const waiter of this.waiters) waiter.done({ state: "none", reason: "failed" });
    this.waiters.clear();
    this.wanted.clear();
    this.pictures.clear();
    this.bytes = 0;
  }

  private outcomeOf(key: string): ShadeOutcome | undefined {
    const picture = this.picture(key);
    if (picture) return { state: "ok", picture };
    const reason = this.failures.get(key);
    return reason ? { state: "none", reason } : undefined;
  }

  private stopUnwanted(): void {
    const key = this.running?.key;
    if (key === undefined || this.wanted.has(key) || [...this.waiters].some((w) => w.plan.key === key)) return;
    this.running!.control.abort();
    this.running = null;
  }

  private next(): void {
    if (this.disposed || this.running) return;
    const open = (plan: ShadePlan): boolean => !this.pictures.has(plan.key) && !this.failures.has(plan.key);
    const plan = [...this.waiters].map((w) => w.plan).find(open) ?? [...this.wanted.values()].find(open);
    if (!plan) return;
    const control = new AbortController();
    this.running = { key: plan.key, control };
    void this.work(plan, control);
  }

  private async work(plan: ShadePlan, control: AbortController): Promise<void> {
    let late = false, clock: ReturnType<typeof setTimeout> | undefined;
    let picture: ShadePicture | undefined, failure: Reason | undefined, stale = false;
    try {
      const fine = await this.fineMeshes(plan, control.signal);
      // Not counted before: the engine may be busy with the lines of the sheet for longer than that, and it has a limit of its own for one that hangs.
      clock = setTimeout(() => {
        late = true;
        control.abort();
      }, this.options.timeoutMs ?? SHADE_LIMITS.timeMs);
      const run = this.options.run ?? shadeInWorker;
      picture = await abortable(run(shadeRequest(plan, fine), control.signal), control.signal);
    } catch (error) {
      if (late) failure = "tooLong";
      else if (error instanceof OtherBodyError) stale = true;
      else failure = error instanceof ShadeRefused ? error.reason : "failed";
    } finally {
      clearTimeout(clock);
    }
    // Stopped by the store itself: somebody else has taken over.
    if (this.running?.control !== control) return;
    this.running = null;
    if (picture) this.keep(picture);
    else if (stale) {
      // The model has moved on: the new state has another key, and this one is neither kept nor remembered.
      this.wanted.delete(plan.key);
      this.settle(plan.key, { state: "none", reason: "failed" });
    } else this.give(plan.key, failure ?? "failed");
    this.next();
    if (!stale) this.options.changed();
  }

  private async fineMeshes(plan: ShadePlan, signal: AbortSignal): Promise<Map<string, FineMesh>> {
    const out = new Map<string, FineMesh>();
    if (!plan.fine) return out;
    const bodies = new Map(plan.parts.map((p) => [p.body.id, p.body]));
    const times = new Map<string, number>();
    for (const { body } of plan.parts) times.set(body.id, (times.get(body.id) ?? 0) + 1);
    let triangles = 0;
    for (const [id, body] of bodies) {
      const mesh = await abortable(fineMesh(body, this.options.analysis, true, signal), signal);
      if (!mesh) continue;
      triangles += (times.get(id)! * mesh.indices.length) / 3;
      // Looked at body by body, so that the meshes of a far too large view are not all fetched first.
      if (triangles > SHADE_LIMITS.triangles) throw new ShadeRefused("tooMany", "The view has too many triangles.");
      out.set(body.meshKey, mesh);
    }
    return out;
  }

  private keep(picture: ShadePicture): void {
    this.pictures.set(picture.key, picture);
    this.bytes += picture.rgb.byteLength;
    const held = new Set([...this.wanted.keys(), ...[...this.waiters].map((w) => w.plan.key)]);
    this.settle(picture.key, { state: "ok", picture });
    for (const [key, old] of this.pictures) {
      if (this.bytes <= (this.options.cacheBytes ?? SHADE_LIMITS.cacheBytes)) break;
      if (held.has(key)) continue;
      this.pictures.delete(key);
      this.bytes -= old.rgb.byteLength;
    }
  }

  private give(key: string, reason: Reason): void {
    this.failures.delete(key);
    this.failures.set(key, reason);
    if (this.failures.size > REMEMBERED_FAILURES) this.failures.delete(this.failures.keys().next().value!);
    this.settle(key, { state: "none", reason });
  }

  private settle(key: string, outcome: ShadeOutcome): void {
    for (const waiter of this.waiters) {
      if (waiter.plan.key !== key) continue;
      this.waiters.delete(waiter);
      waiter.done(outcome);
    }
  }
}
