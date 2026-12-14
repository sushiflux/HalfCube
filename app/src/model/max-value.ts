// The largest value of a step's number: asks the engine (model.maxValue) how far a fillet radius, a chamfer
// distance, a wall thickness, an angle or an offset can go for what the dialog has chosen, and keeps the answer per choice, so the same edges
// are never searched twice and dragging the value itself asks nothing (the value is not part of the key).
//
// Performance comes first (owner, 2026-11-24): the search must never hold up the preview or the view. Three things see to that:
//   - one search at a time, and only one that somebody watches; a search nobody watches any more is cancelled in the engine at once;
//   - the engine gives way by itself: as soon as a newer command waits (the next preview while the user types or drags), the search stops at
//     the next break point of the kernel and answers "interrupted" with what it knows; it is sent again after a short pause and goes on from
//     there (knownValid, knownInvalid), so the work done is never lost;
//   - a budget of engine time per choice (MAX_TIME_BUDGET_MS over all its pieces): after it the answer is "not determined".
// The engine runs the search below the normal thread priority, and it reads the steps before from its cache only (the document sent is the
// one the shown preview was built for, ModelSync.shownDocument), so nothing else is computed for it.
import type { HalfCubeDocument } from "../document/types.ts";
import type { MaxValueLimit, MaxValueResult } from "../engine/generated/protocol.ts";
import { isCommandError, isUserCancelled } from "../engine/errors.ts";
import { realClock, type WatchdogClock } from "../engine/watchdog.ts";
import { defaultDisplayAccuracy, type DisplayAccuracy } from "./display-accuracy.ts";
import type { EngineLink } from "./engine-link.ts";
import { modelKey } from "./model-sync.ts";

/** Engine time one choice may take over all pieces of its search (the owner's choice: 2 seconds). */
export const MAX_TIME_BUDGET_MS = 2000;
/** The pause before an interrupted search goes on: the preview that interrupted it goes first, a drag does not make it start and stop at every step. */
export const MAX_RESUME_DELAY_MS = 150;
/** Choices whose answer is kept. */
export const MAX_KEPT_ANSWERS = 64;
/** The time limit of one request against a hung engine; the search itself ends long before (its own time limit). */
export const MAX_REQUEST_TIMEOUT_MS = 30_000;
/** What of that time stays free after the search's own time limit, for the engine to stop and its answer to arrive before the request times out. */
export const MAX_REQUEST_RESERVE_MS = 5000;
/** The largest timeLimitMs the protocol takes for model.maxValue (protocol/parts/model/max-value.json). */
export const MAX_TIME_LIMIT_MS = 60_000;

/**
 * The engine time one choice may take over all its pieces: what the request asked for (MaxRequest.budgetMs) or MAX_TIME_BUDGET_MS, but never more
 * than the protocol takes in one command and never so much that a piece could still be searching when its request times out (a timed-out
 * request is a failure, not a time budget used up). A number that is no length of time falls back to the default.
 */
export function searchBudgetMs(requested: number | undefined): number {
  if (requested === undefined || !Number.isFinite(requested)) return MAX_TIME_BUDGET_MS;
  return Math.min(MAX_TIME_LIMIT_MS, MAX_REQUEST_TIMEOUT_MS - MAX_REQUEST_RESERVE_MS, Math.max(1, requested));
}

export interface MaxRequest {
  /** The document the shown preview was built for. */
  document: HalfCubeDocument;
  accuracy: DisplayAccuracy;
  step: string;
  /** Path of the quantity in the step ("sets[0].radius", "thickness"). */
  field: string;
  /** Path of the list of edges or faces whose single entries are tried to find the limiting place ("sets[0].edges", "faces"). */
  isolate?: string;
  direction: "up" | "down";
  /** mm or degrees: how close the search gets (half a step of the last shown digit or finer). */
  tolerance: number;
  /** A magnitude the preview showed building. */
  knownValid?: number;
  /**
   * The engine time (ms) the search may take over all its pieces; absent: MAX_TIME_BUDGET_MS, the 2 seconds of the dialogs, which keep the view
   * smooth. A test of the search itself (not of its speed) on a loaded machine asks for more. Not part of the key of the choice.
   */
  budgetMs?: number;
}

export type MaxResult =
  | { state: "calc" }
  /** valid: the largest magnitude checked to build; invalid: one at most `tolerance` above it that fails. */
  | { state: "found"; valid: number; invalid: number; limit: MaxValueLimit | null }
  /** Nothing below `bound` fails. */
  | { state: "unbounded"; bound: number }
  /** The step fails at every value, also the smallest: another input is wrong. */
  | { state: "none"; limit: MaxValueLimit | null }
  /** Time ran out (time), or the engine could not answer (failed). */
  | { state: "unknown"; reason: "time" | "failed" };

type Listener = (result: MaxResult) => void;

interface Job {
  key: string;
  request: MaxRequest;
  listeners: Set<Listener>;
  result: MaxResult;
  final: boolean;
  spent: number;
  /** The budget of the first request that asked for the choice (see MaxRequest.budgetMs). */
  budget: number;
  knownValid: number | undefined;
  knownInvalid: number | undefined;
}

const CALC: MaxResult = { state: "calc" };

/** A copy of the step with the value at `path` set to 0 and its formula dropped: the key of a choice does not depend on the value. */
function neutralStep(step: unknown, path: string): unknown {
  const copy = structuredClone(step) as Record<string, unknown>;
  const target = valueAtPath(copy, path);
  if (target && typeof target === "object") {
    const q = target as Record<string, unknown>;
    q["value"] = 0;
    delete q["expression"];
  }
  return copy;
}

/**
 * The value at a path of field names and 0-based indexes ("sets[0].variable.end"), the same paths model.maxValue reads; undefined when the
 * path does not lead anywhere.
 */
export function valueAtPath(root: unknown, path: string): unknown {
  let at: unknown = root;
  for (const part of path.split(".")) {
    const m = /^([^[\]]+)((?:\[\d+\])*)$/.exec(part);
    if (!m || at === null || typeof at !== "object") return undefined;
    at = (at as Record<string, unknown>)[m[1]!];
    for (const index of m[2]!.match(/\d+/g) ?? []) {
      if (!Array.isArray(at)) return undefined;
      at = at[Number(index)];
    }
  }
  return at;
}

/** Where the service reads the state the engine's cache holds: the document of the shown answer and its display accuracy (ModelSync). */
export interface MaxValueShown {
  document: () => HalfCubeDocument | null;
  accuracy: () => DisplayAccuracy;
}

export class MaxValueService {
  /** The document the shown answer was built for and its accuracy: what a search sends, so the steps before come from the cache. */
  readonly shown: MaxValueShown;
  private readonly link: EngineLink;
  private readonly clock: WatchdogClock;
  private readonly jobs = new Map<string, Job>();
  /** Keys of jobs that want the engine, the newest first. */
  private queue: string[] = [];
  /** The request in the engine; `cancelled`: this service cancelled it (nobody watched the search any more), its failure is that cancel and no error. */
  private running: { key: string; id: number; cancelled: boolean } | null = null;
  private disposed = false;
  private timer: unknown = null;
  private readonly offReady: () => void;

  constructor(link: EngineLink, shown: MaxValueShown, clock: WatchdogClock = realClock) {
    this.link = link;
    this.shown = shown;
    this.clock = clock;
    this.offReady = link.onReady(() => this.pump());
  }

  /** The key of a request: what the engine reads of the document with the value itself left out, and the search's own fields. */
  keyOf(request: MaxRequest): string {
    const timeline = request.document.timeline.map((s) => (s.id === request.step ? neutralStep(s, request.field) : s)) as HalfCubeDocument["timeline"];
    const neutral = { ...request.document, timeline };
    return [modelKey(neutral), request.accuracy, request.step, request.field, request.isolate ?? "", request.direction, request.tolerance].join("|");
  }

  /** The answer known for a request without asking for it (null: none yet). */
  known(request: MaxRequest): MaxResult | null {
    const job = this.jobs.get(this.keyOf(request));
    return job?.final ? job.result : null;
  }

  /**
   * Watches the largest value for a request: `listener` gets the answer at once (calc while it is not known) and on every change. The
   * returned function ends the watch; a search nobody watches is cancelled in the engine and goes on from where it was if watched again.
   */
  watch(request: MaxRequest, listener: Listener): () => void {
    const key = this.keyOf(request);
    let job = this.jobs.get(key);
    if (!job) {
      job = { key, request, listeners: new Set(), result: CALC, final: false, spent: 0, budget: searchBudgetMs(request.budgetMs), knownValid: undefined, knownInvalid: undefined };
      this.jobs.set(key, job);
      this.trim();
    } else {
      job.request = request;
      // Kept as the newest: the least recently watched answers are forgotten first.
      this.jobs.delete(key);
      this.jobs.set(key, job);
    }
    if (request.knownValid !== undefined && request.knownValid > 0 && (job.knownInvalid === undefined || request.knownValid < job.knownInvalid))
      job.knownValid = Math.max(job.knownValid ?? 0, request.knownValid);
    job.listeners.add(listener);
    listener(job.result);
    if (!job.final && this.running?.key !== key) {
      this.queue = [key, ...this.queue.filter((k) => k !== key)];
      this.pump();
    }
    const watched = job;
    return () => {
      watched.listeners.delete(listener);
      if (watched.listeners.size > 0) return;
      this.queue = this.queue.filter((k) => k !== watched.key);
      if (this.running?.key === watched.key) this.cancelRunning();
    };
  }

  dispose(): void {
    this.disposed = true;
    this.offReady();
    if (this.timer !== null) this.clock.clearTimer(this.timer);
    this.timer = null;
    if (this.running) this.cancelRunning();
    this.queue = [];
    this.jobs.clear();
  }

  private cancelRunning(): void {
    if (!this.running) return;
    this.running.cancelled = true;
    this.link.cancel(this.running.id);
  }

  private trim(): void {
    while (this.jobs.size > MAX_KEPT_ANSWERS) {
      const oldest = [...this.jobs.values()].find((j) => j.listeners.size === 0 && this.running?.key !== j.key);
      if (!oldest) return;
      this.jobs.delete(oldest.key);
    }
  }

  private settle(job: Job, result: MaxResult, final: boolean): void {
    job.result = result;
    job.final = final;
    for (const l of [...job.listeners]) l(result);
  }

  private pump(): void {
    if (this.running || this.timer !== null || !this.link.isReady()) return;
    const key = this.queue.find((k) => (this.jobs.get(k)?.listeners.size ?? 0) > 0);
    this.queue = this.queue.filter((k) => k !== key && (this.jobs.get(k)?.listeners.size ?? 0) > 0);
    if (key === undefined) return;
    const job = this.jobs.get(key)!;
    const r = job.request;
    const left = Math.max(1, Math.round(job.budget - job.spent));
    const { id, reply } = this.link.request(
      {
        type: "model.maxValue",
        document: r.document,
        ...(r.accuracy === defaultDisplayAccuracy ? {} : { displayAccuracy: r.accuracy }),
        step: r.step,
        field: r.field,
        direction: r.direction,
        ...(r.isolate !== undefined ? { isolate: r.isolate } : {}),
        ...(job.knownValid !== undefined ? { knownValid: job.knownValid } : {}),
        ...(job.knownInvalid !== undefined ? { knownInvalid: job.knownInvalid } : {}),
        tolerance: r.tolerance,
        timeLimitMs: left,
      },
      { timeoutMs: MAX_REQUEST_TIMEOUT_MS },
    );
    this.running = { key, id, cancelled: false };
    reply.then(
      ({ message }) => this.answered(job, message),
      (error: unknown) => this.failed(job, error),
    );
  }

  private answered(job: Job, m: MaxValueResult): void {
    this.running = null;
    job.spent += m.timeMs;
    if (m.valid > 0) job.knownValid = m.valid;
    if (m.invalid !== undefined) job.knownInvalid = m.invalid;
    switch (m.state) {
      case "found":
        this.settle(job, { state: "found", valid: m.valid, invalid: m.invalid ?? m.valid, limit: m.limit ?? null }, true);
        break;
      case "unbounded":
        this.settle(job, { state: "unbounded", bound: m.bound }, true);
        break;
      case "none":
        // Nothing tried: the steps before were not in the engine's cache (a newer state replaced them). Not kept as the answer, so the next watch asks again.
        if (m.tries === 0 && m.limit === undefined) this.settle(job, { state: "unknown", reason: "failed" }, false);
        else this.settle(job, { state: "none", limit: m.limit ?? null }, true);
        break;
      case "timeLimit":
        this.settle(job, { state: "unknown", reason: "time" }, true);
        break;
      case "interrupted":
        if (job.spent >= job.budget) this.settle(job, { state: "unknown", reason: "time" }, true);
        else if (job.listeners.size > 0) this.queue = [job.key, ...this.queue.filter((k) => k !== job.key)];
        this.timer = this.clock.setTimer(() => {
          this.timer = null;
          this.pump();
        }, MAX_RESUME_DELAY_MS);
        return;
    }
    this.pump();
  }

  private failed(job: Job, error: unknown): void {
    const cancelled = this.running?.cancelled === true || (isCommandError(error) && error.code === "cancelled") || isUserCancelled(error);
    this.running = null;
    if (this.disposed) return;
    if (cancelled) {
      // A cancel is no answer, like an interruption: not kept. It was asked for because nobody watched the search; when somebody watches it
      // again by now (the dialog closed and opened in the same tick, the choice came back before the cancel took effect), it is asked again and
      // goes on from what it knew. Without a watcher it stays as it is and goes on when watched.
      if (job.listeners.size > 0) this.queue = [job.key, ...this.queue.filter((k) => k !== job.key)];
    } else if (job.listeners.size > 0) {
      // Any other failure (an engine restart, an error) ends it.
      this.settle(job, { state: "unknown", reason: "failed" }, true);
    }
    this.pump();
  }
}
