// Asks the engine for what the entries need and keeps the answers in their store. The one place that decides when a request is sent, whose answer still
// counts and when a running one is stopped; the window only hands it the plan (screens/main/use-analyses.tsx). No React.
//
// A request belongs to its channel and key, never to one entry: entries that need the same thing share it, and it runs as long as one of them needs it. When
// none does any more it is cancelled, and whatever comes back of it is dropped, so going back to the settings before asks again.
import { EngineCommandError, isUserCancelled } from "../engine/errors.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { AnalysisWant, Cached } from "./content.ts";

/** What the engine is asked for, each request once: the two channels with types of their own and every other request (screens/main/analysis-content.ts). */
export interface RequestPlan {
  readonly surfaces: readonly AnalysisWant[];
  readonly combs: readonly AnalysisWant[];
  readonly others: readonly AnalysisWant[];
}

/** The error code of an answer that is missing because the user stopped the request. */
export const STOPPED = "cancelled";

/** What the requests need from the store of the answers. */
export interface RequestStore {
  get(channel: string, key: string): Cached<unknown> | undefined;
  set(channel: string, key: string, value: Cached<unknown>): void;
  delete(channel: string, key: string): void;
  /** Forgets every answer that failed for another reason than a stop by the user. */
  forgetFailures(): void;
  /** Lets go of every answer that is not named. */
  keepOnly(surfaces: ReadonlySet<string>, combs: ReadonlySet<string>, others: readonly AnalysisWant[]): void;
}

/** The engine's error as the window words it. */
function failureOf(error: unknown): { code: string; message: string } {
  if (isUserCancelled(error)) return { code: STOPPED, message: error.message };
  if (error instanceof EngineCommandError) return { code: error.code, message: error.message };
  return { code: "internal", message: error instanceof Error ? error.message : String(error) };
}

const idOf = (want: AnalysisWant): string => `${want.channel} ${want.key}`;

export class AnalysisRequests {
  private readonly service: AnalysisService;
  private readonly store: RequestStore;
  private readonly changed: () => void;
  private readonly running = new Map<string, AbortController>();
  private wanted: readonly AnalysisWant[] = [];
  private revision = -1;

  /** `changed` is called after every answer that was stored and when an answer is asked for once more. */
  constructor(service: AnalysisService, store: RequestStore, changed: () => void) {
    this.service = service;
    this.store = store;
    this.changed = changed;
  }

  /** The requests the entries need now, for this revision of the model: asks for what is missing and stops what is not needed any more. */
  update({ surfaces, combs, others }: RequestPlan, revision: number): void {
    // A new model gives a failed request another chance (an engine that restarted knows its bodies again). What the user stopped stays stopped until he asks
    // for it again or its bodies change: when the stop had to restart the engine, the same long check would otherwise start by itself.
    if (revision !== this.revision) {
      this.revision = revision;
      this.store.forgetFailures();
    }
    this.wanted = [...surfaces, ...combs, ...others];
    const needed = new Set(this.wanted.map(idOf));
    this.store.keepOnly(new Set(surfaces.map((w) => w.key)), new Set(combs.map((w) => w.key)), others);
    for (const [id, request] of [...this.running]) {
      if (needed.has(id)) continue;
      this.running.delete(id);
      request.abort();
    }
    for (const want of this.wanted) void this.ask(want);
  }

  /** Asks once more for everything the user stopped. Entries that share a request share this too. */
  recompute(): void {
    const stopped = this.wanted.filter((want) => {
      const answer = this.store.get(want.channel, want.key);
      return answer?.state === "failed" && answer.code === STOPPED;
    });
    if (stopped.length === 0) return;
    for (const want of stopped) {
      this.store.delete(want.channel, want.key);
      void this.ask(want);
    }
    this.changed();
  }

  private async ask(want: AnalysisWant): Promise<void> {
    if (this.store.get(want.channel, want.key)) return;
    const id = idOf(want);
    const request = new AbortController();
    this.running.set(id, request);
    this.store.set(want.channel, want.key, { state: "loading" });
    let answer: Cached<unknown>;
    try {
      answer = { state: "ready", value: await want.ask(this.service, request.signal) };
    } catch (error) {
      answer = { state: "failed", ...failureOf(error) };
    }
    // Only the request that is still the current one for its key may answer: one that was dropped meanwhile is not needed, or was asked again.
    if (this.running.get(id) !== request) return;
    this.running.delete(id);
    this.store.set(want.channel, want.key, answer);
    this.changed();
  }
}
