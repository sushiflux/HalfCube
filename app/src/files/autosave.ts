// The autosave scheduler of one document: when to write the recovery entry, and when to delete it again. It is pure: the
// document, the clock, the timers and the actual writing are handed in, so the rules are tested with fake timers.
//
// Rules (E-roadmap 1.1):
// - Only a dirty document is written, never a clean one.
// - After a change the scheduler waits for a quiet moment (quietMs, 3 s), but writes at the latest maxWaitMs (60 s) after
//   the first change that was not written yet, so a user who never pauses is still covered.
// - One write at a time. A change while a write runs does not start another one; when the write ends, the next one is
//   scheduled by the same rules from those changes.
// - A failed write keeps the changes "unwritten" and is retried after retryMs at the earliest, so a full drive is not
//   hammered at every keystroke. The error stays in the state until a write succeeds (or the document is clean).
// - After a large backup (a document with large mesh files) the next one waits longer, in proportion to its size and at most maxWaitMs, so the engine and the
//   drive are not kept busy with copies of the same files while the user works. Only the size counts, never how long the write took: a small document whose
//   write waited for something else is written again as soon as ever.
// - A write that could not be made yet (the engine is being restarted, mesh files are still being fetched) is tried again after quietMs.
// - When the document becomes clean (saved, undone back to the saved state, replaced by load) the entry is deleted,
//   after a running write has finished, so a stale entry is never offered after the file was saved.
import type { FileError } from "./types.ts";

export const AUTOSAVE_QUIET_MS = 3000;
export const AUTOSAVE_MAX_WAIT_MS = 60_000;
export const AUTOSAVE_RETRY_MS = 60_000;
/** The pause after a backup: one second for this many bytes. Packing and writing them takes about a tenth of that. */
export const AUTOSAVE_BYTES_PER_PAUSE_SECOND = 2.4 * 1024 * 1024;

/** What one write ended with: the size of the backup, or the error; `soon`: nothing is wrong, it just was not possible yet. */
export type AutosaveOutcome = { ok: true; bytes?: number } | { ok: false; error: FileError; soon?: boolean };

export interface AutosaveTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AutosaveOptions {
  /** True while the document has unsaved changes (DocumentStore.isDirty). */
  isDirty: () => boolean;
  /**
   * Packs the document and hands the bytes to the main process. It must capture the document synchronously, in the
   * first lines of the call, before its first await: changes made later belong to the next write. Resolves with the
   * outcome; a rejection is turned into an HC-FILE-020 error here.
   */
  write: () => Promise<AutosaveOutcome>;
  /** Deletes the entry of the document (it became clean). Called only after a write succeeded. */
  discard: () => Promise<void>;
  /** Milliseconds since an arbitrary start; default Date.now. */
  now?: () => number;
  timers?: AutosaveTimers;
  quietMs?: number;
  maxWaitMs?: number;
  retryMs?: number;
  /** Operator log lines (a failed discard). */
  log?: (line: string) => void;
  /**
   * True when an entry of this document exists already although this scheduler wrote none: a document restored from a
   * backup, or one that kept its id across a reload of the page. The entry then goes when the document becomes clean.
   */
  entryExists?: boolean;
}

export type AutosaveStatus = "idle" | "waiting" | "writing";

/** What the UI may show; a new object for every change, the same object while nothing changed. */
export interface AutosaveState {
  status: AutosaveStatus;
  /** Time (the scheduler's clock) of the last successful write; null before the first one. */
  lastSuccessAt: number | null;
  /** The error of the last write; null after a success or when the document is clean. */
  lastError: FileError | null;
}

function failureOf(error: unknown): FileError {
  const code = (error as { code?: unknown } | null)?.code;
  return {
    code: "HC-FILE-020",
    systemCode: typeof code === "string" ? code : "",
    systemText: error instanceof Error ? error.message : String(error),
    path: "",
  };
}

export class AutosaveScheduler {
  private readonly options: AutosaveOptions;
  private readonly now: () => number;
  private readonly timers: AutosaveTimers;
  private readonly quietMs: number;
  private readonly maxWaitMs: number;
  private readonly retryMs: number;
  private readonly listeners = new Set<() => void>();
  private state: AutosaveState = { status: "idle", lastSuccessAt: null, lastError: null };

  /** When the first change that no write covers happened; null when there is none. */
  private firstChangeAt: number | null = null;
  private lastChangeAt = 0;
  /** After a failed or a large write: the earliest time of the next one. */
  private notBefore = 0;
  private timer: unknown = null;
  private writing = false;
  /** True while an entry written by this scheduler exists (and must go when the document is clean). */
  private hasEntry = false;
  private discarding: Promise<void> | null = null;
  private disposed = false;

  constructor(options: AutosaveOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? { setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms), clearTimeout: (handle) => globalThis.clearTimeout(handle as number) };
    this.quietMs = options.quietMs ?? AUTOSAVE_QUIET_MS;
    this.maxWaitMs = options.maxWaitMs ?? AUTOSAVE_MAX_WAIT_MS;
    this.retryMs = options.retryMs ?? AUTOSAVE_RETRY_MS;
    this.hasEntry = options.entryExists === true;
  }

  getState = (): AutosaveState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Tell the scheduler the document changed or its dirty state flipped: call it from DocumentStore.subscribe and
   * subscribeDirty. A call with a clean document ends the waiting and deletes the entry.
   */
  notify(): void {
    if (this.disposed) return;
    if (!this.options.isDirty()) {
      this.becameClean();
      return;
    }
    const t = this.now();
    this.firstChangeAt ??= t;
    this.lastChangeAt = t;
    this.arm();
  }

  /** Stops the scheduler (the document is closed). The entry is not touched: the closing decision deletes it. */
  dispose(): void {
    this.disposed = true;
    this.clearTimer();
    this.listeners.clear();
  }

  // ---- internals ----------------------------------------------------------------------------------------------

  private clearTimer(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  /** (Re)sets the one timer to the earlier of "quiet since the last change" and "max wait since the first one". */
  private arm(): void {
    this.clearTimer();
    if (this.writing || this.firstChangeAt === null) {
      this.publish();
      return;
    }
    const due = Math.max(Math.min(this.lastChangeAt + this.quietMs, this.firstChangeAt + this.maxWaitMs), this.notBefore);
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      void this.run();
    }, Math.max(0, due - this.now()));
    this.publish();
  }

  private async run(): Promise<void> {
    if (this.disposed || this.writing) return;
    if (!this.options.isDirty()) {
      this.becameClean();
      return;
    }
    if (this.discarding) await this.discarding; // the entry's deletion and its new write stay in order
    if (this.disposed || this.writing) return;
    if (!this.options.isDirty()) {
      this.becameClean();
      return;
    }
    // Everything changed so far goes into this write; changes from here on count from zero.
    const covered = this.firstChangeAt;
    this.firstChangeAt = null;
    this.writing = true;
    this.publish();
    let outcome: AutosaveOutcome;
    try {
      outcome = await this.options.write();
    } catch (error) {
      outcome = { ok: false, error: failureOf(error) };
    }
    this.writing = false;
    if (this.disposed) return;
    if (outcome.ok) {
      this.hasEntry = true;
      this.notBefore = this.now() + Math.min(this.maxWaitMs, (1000 * (outcome.bytes ?? 0)) / AUTOSAVE_BYTES_PER_PAUSE_SECOND);
      this.held = { lastSuccessAt: this.now(), lastError: null };
    } else {
      // Nothing was saved: the changes the failed write covered are unwritten again, counted from their first one.
      if (covered !== null) this.firstChangeAt = this.firstChangeAt === null ? covered : Math.min(covered, this.firstChangeAt);
      this.notBefore = this.now() + (outcome.soon ? this.quietMs : this.retryMs);
      this.held = { lastError: outcome.error };
    }
    if (!this.options.isDirty()) {
      this.becameClean();
      return;
    }
    this.arm();
  }

  private becameClean(): void {
    this.clearTimer();
    this.firstChangeAt = null;
    this.notBefore = 0;
    this.held = { ...this.held, lastError: null };
    if (this.writing) {
      // run() ends the write, sees the clean document and comes back here, now with an entry to delete.
      this.publish();
      return;
    }
    if (this.hasEntry && !this.discarding) {
      this.hasEntry = false;
      const discarding = this.options.discard().then(
        () => undefined,
        (error: unknown) => this.options.log?.(`Autosave entry not deleted: ${error instanceof Error ? error.message : String(error)}`),
      );
      this.discarding = discarding;
      void discarding.then(() => {
        if (this.discarding === discarding) this.discarding = null;
      });
    }
    this.publish();
  }

  /** Publishes a change of the state; the object stays the same while nothing changed (useSyncExternalStore). */
  private update(patch: Partial<AutosaveState>): void {
    const next = { ...this.state, ...this.held, ...patch };
    this.held = {};
    if (next.status === this.state.status && next.lastSuccessAt === this.state.lastSuccessAt && next.lastError === this.state.lastError) return;
    this.state = next;
    for (const l of [...this.listeners]) l();
  }

  /** Changes of the success time and the error that wait for the next publish, so subscribers see one change, not two. */
  private held: Partial<AutosaveState> = {};

  private publish(): void {
    this.update({ status: this.writing ? "writing" : this.timer !== null ? "waiting" : "idle" });
  }
}
