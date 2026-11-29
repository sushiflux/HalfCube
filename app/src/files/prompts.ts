// The questions the file flow asks the user, one at a time. The flow awaits `ask`; the dialogs component shows the current
// prompt and answers it. Pure (no React), so the flow is tested with a scripted answerer and the dialogs only draw.
import type { LockHolder, RecoveryEntryInfo } from "./types.ts";
import type { FileProblem } from "./problem.ts";

/** What triggered the "save changes?" question; it only changes the last sentence of the dialog. */
export type SaveContext = "close" | "new" | "open" | "restore";
export type SaveChoice = "save" | "discard" | "cancel";

export interface SavePrompt {
  kind: "save";
  /** The name the tab shows ("Halter.hcube" or "Unbenannt"). */
  name: string;
  /** When the document was last saved (or opened), when known. */
  lastSavedAt: Date | null;
  context: SaveContext;
}

export type LockAction = "open" | "save" | "restore";
export type LockChoice = "force" | "cancel";

export interface LockPrompt {
  kind: "lock";
  action: LockAction;
  name: string;
  path: string;
  holder: LockHolder;
}

export interface ProblemPrompt {
  kind: "problem";
  problem: FileProblem;
}

/** The dialog after a crash; it lives as long as its model says (see RecoveryDialogModel). */
export interface RecoveryPrompt {
  kind: "recovery";
  model: RecoveryDialogModelLike;
}

/** What the recovery dialog needs from its model. */
export interface RecoveryDialogModelLike {
  getState: () => RecoveryDialogState;
  subscribe: (listener: () => void) => () => void;
  restore: (id: string) => void;
  discard: (id: string) => void;
  restoreNewest: () => void;
  later: () => void;
}

export interface RecoveryDialogState {
  entries: readonly RecoveryEntryInfo[];
  /** The id being restored or discarded, or null. */
  busy: string | null;
  /** False once the dialog is decided (restored, everything discarded, or "Später entscheiden"). */
  open: boolean;
}

export type Prompt = SavePrompt | LockPrompt | ProblemPrompt | RecoveryPrompt;

export interface AnswerOf {
  save: SaveChoice;
  lock: LockChoice;
  problem: void;
  recovery: void;
}

export type PromptOf<K extends Prompt["kind"]> = Extract<Prompt, { kind: K }>;

export interface PendingPrompt {
  readonly prompt: Prompt;
  /** Gives the answer; the next prompt (if any) becomes current. Answering twice is ignored. */
  answer(value: SaveChoice | LockChoice | void): void;
}

/** The question source of the flow: `ask` resolves when the user has answered. */
export interface Asker {
  ask<K extends Prompt["kind"]>(prompt: PromptOf<K>): Promise<AnswerOf[K]>;
}

export class PromptQueue implements Asker {
  private queue: { prompt: Prompt; resolve: (v: never) => void }[] = [];
  private current: PendingPrompt | null = null;
  /** The recovery dialog stays open while the questions of a restore (save changes? file in use?) are asked on top of it. */
  private background: PendingPrompt | null = null;
  private readonly listeners = new Set<() => void>();

  getCurrent = (): PendingPrompt | null => this.current;

  getBackground = (): PendingPrompt | null => this.background;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  ask<K extends Prompt["kind"]>(prompt: PromptOf<K>): Promise<AnswerOf[K]> {
    return new Promise<AnswerOf[K]>((resolve) => {
      if (prompt.kind === "recovery") {
        let done = false;
        this.background = {
          prompt,
          answer: () => {
            if (done) return;
            done = true;
            this.background = null;
            resolve(undefined as AnswerOf[K]);
            this.emit();
          },
        };
        this.emit();
        return;
      }
      this.queue.push({ prompt, resolve });
      if (this.current === null) this.advance();
    });
  }

  private advance(): void {
    const next = this.queue.shift();
    if (!next) {
      this.current = null;
    } else {
      let done = false;
      this.current = {
        prompt: next.prompt,
        answer: (value) => {
          if (done) return;
          done = true;
          next.resolve(value as never);
          this.advance();
        },
      };
    }
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

/** The one queue of the program; the dialogs component shows it. */
export const filePrompts = new PromptQueue();
