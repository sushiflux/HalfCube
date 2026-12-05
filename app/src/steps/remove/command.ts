// The dialog command of the remove step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(bodies?)--> dialog (a new step; without bodies the field waits for clicks in the view)
//   idle --edit(step)------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Every change of the choice goes to the editor, which previews it through the engine. While the command runs it holds the model preview (claimed
// from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, RemoveEditor } from "./editor.ts";
import { removeStep } from "./feature.ts";
import { defaultDraft, editRemove, startRemove, type RemoveHost } from "./start.ts";

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed. */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer. The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The values cannot become a step (the document check says why). */
  | { kind: "invalid"; message: string };

export interface RemoveState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  bodies: readonly string[];
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  mode: "create" | "edit";
}

/** What a click on a body of the view did to the choice. */
export type BodyToggle = "added" | "removed";

export interface RemoveCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

export class RemoveCommand {
  private state: RemoveState;
  private readonly listeners = new Set<() => void>();
  private editor: RemoveEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: RemoveHost;
  private options: RemoveCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: RemoveHost, options: RemoveCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): RemoveState {
    return { phase: "idle", mode: "create", featureId: null, name: null, bodies: [], invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: RemoveCommandOptions): void {
    this.options = options;
  }

  getState = (): RemoveState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /** Starts a new step; with bodies chosen beforehand (a selection) the preview shows at once, otherwise the field waits for clicks. */
  begin(bodies: readonly string[] = []): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startRemove(this.host, defaultDraft(bodies)), "create");
  }

  /** Opens an existing step. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!removeStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no remove step "${featureId}".`);
      this.attach(editRemove(this.host, featureId), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
  }

  cancel(): void {
    if (this.state.phase === "idle") return;
    this.editor?.cancel();
    this.detach();
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.apply();
  }

  // ------------------------------------------------------------------------------------------------ changes

  /** A body of the view was clicked or ticked: a chosen one leaves the choice, another joins it (in the order of the choice). */
  toggleBody(body: string): BodyToggle | null {
    if (!this.open()) return null;
    const chosen = this.state.bodies;
    if (chosen.includes(body)) {
      this.setBodies(chosen.filter((b) => b !== body));
      return "removed";
    }
    this.setBodies([...chosen, body]);
    return "added";
  }

  setBodies(bodies: readonly string[]): void {
    if (!this.open()) return;
    this.set({ bodies, failure: null });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    if (this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private attach(editor: RemoveEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, bodies: view.draft.bodies };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** What the editor says (the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const kept = this.state.failure && (this.state.failure.kind === "rejected" || this.state.failure.kind === "invalid") ? this.state.failure : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ pending: view.pending, invalid: view.invalid, failure });
  }

  /** The values go to the editor, which previews them. */
  private apply(): void {
    if (!this.editor || this.state.phase === "idle") return;
    this.editor.set({ bodies: this.state.bodies });
  }

  private set(patch: Partial<RemoveState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("remove");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
