// The state behind the recovery dialog: the entries a crashed HalfCube left behind and what the user decides for each.
// HalfCube has one document per window, so a restore puts one entry into this window; the other entries stay and are offered
// again at the next start (the dialog says so when there are several).
import type { FileOutcome } from "./flow.ts";
import type { RecoveryDialogModelLike, RecoveryDialogState } from "./prompts.ts";
import type { RecoveryEntryInfo } from "./types.ts";

export interface RecoveryActions {
  restore(id: string): Promise<FileOutcome>;
  discard(id: string): Promise<FileOutcome>;
}

/** Newest autosave first: that is the document the user was working on last. */
export function newestFirst(entries: readonly RecoveryEntryInfo[]): RecoveryEntryInfo[] {
  return [...entries].sort((a, b) => (a.autosavedAt < b.autosavedAt ? 1 : a.autosavedAt > b.autosavedAt ? -1 : 0));
}

export class RecoveryDialogModel implements RecoveryDialogModelLike {
  private state: RecoveryDialogState;
  private readonly actions: RecoveryActions;
  private readonly listeners = new Set<() => void>();

  constructor(entries: readonly RecoveryEntryInfo[], actions: RecoveryActions) {
    this.state = { entries: newestFirst(entries), busy: null, open: true };
    this.actions = actions;
  }

  getState = (): RecoveryDialogState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Restores one entry into this window; the dialog closes when it worked, the others stay for the next start. */
  restore(id: string): void {
    void this.work(id, async () => {
      if ((await this.actions.restore(id)) === "done") this.set({ open: false });
    });
  }

  /** Deletes one entry for good; the dialog closes with the last one. */
  discard(id: string): void {
    void this.work(id, async () => {
      if ((await this.actions.discard(id)) !== "done") return;
      const entries = this.state.entries.filter((e) => e.id !== id);
      this.set({ entries, ...(entries.length === 0 ? { open: false } : {}) });
    });
  }

  /** The newest entry comes into this window (one document per window); the rest stay for the next start. */
  restoreNewest(): void {
    const first = this.state.entries[0];
    if (first) this.restore(first.id);
  }

  later(): void {
    if (this.state.busy === null) this.set({ open: false });
  }

  private async work(id: string, job: () => Promise<void>): Promise<void> {
    if (this.state.busy !== null || !this.state.open) return;
    this.set({ busy: id });
    try {
      await job();
    } finally {
      this.set({ busy: null });
    }
  }

  private set(patch: Partial<RecoveryDialogState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
}
