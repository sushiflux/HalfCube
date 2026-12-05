// The dialog command of the three split steps as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(draft)--> dialog (a new step; what is not chosen yet waits for clicks in the view)
//   idle --edit(step)----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// A split has no number fields: everything is chosen with clicks in the view or with a choice of the dialog, so the command holds the draft itself
// (through its editor) and the kind's window module turns a click into a change of it (split-common/tools.ts, faces.ts). `active` says which row of
// the dialog the next click is for; the rows are buttons that aim it. While the command runs it holds the model preview (claimed from the command
// workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { Feature } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { invalidText, type InvalidReason, type SplitEditor, type SplitType } from "./editor.ts";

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

export interface SplitState<D, A extends string> {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** The dialog's values; null while idle. */
  draft: D | null;
  /** The number of bodies the step makes (split body: the first piece plus one per body record; the other kinds: 1). */
  pieces: number;
  /** The row the next click in the view is for. */
  active: A;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The body the step split or changed, for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

/** What the command needs to know of a kind. */
export interface SplitCommandKind<D, F extends Feature, A extends string> {
  type: SplitType;
  /** The editor of a new step with these values. */
  start(draft: D): SplitEditor<D, F>;
  /** The editor of an existing step; throws for a step the document does not have. */
  edit(featureId: string): SplitEditor<D, F>;
  /** The row a dialog opens with, for its values: the first one that is still empty. */
  firstActive(draft: D): A;
  /** The body the step works on, for the selection after OK. */
  bodyOf(draft: D): string | null;
  /** The values with every chosen reference cleared that a lost reference of an edit's `repick` stands for. */
  cleared?(draft: D): D;
}

export interface SplitCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

export class SplitCommand<D, F extends Feature, A extends string> {
  private state: SplitState<D, A>;
  private readonly listeners = new Set<() => void>();
  private editor: SplitEditor<D, F> | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly kind: SplitCommandKind<D, F, A>;
  private readonly idleActive: A;
  private options: SplitCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(kind: SplitCommandKind<D, F, A>, idleActive: A, options: SplitCommandOptions = {}, dialogs?: DialogOwner) {
    this.kind = kind;
    this.idleActive = idleActive;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): SplitState<D, A> {
    return { phase: "idle", mode: "create", featureId: null, name: null, draft: null, pieces: 1, active: this.idleActive, invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: SplitCommandOptions): void {
    this.options = options;
  }

  getState = (): SplitState<D, A> => this.state;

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

  /** Starts a new step with these values (what is selected in the view at the start, or nothing). */
  begin(draft: D): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(this.kind.start(draft), "create");
  }

  /** Opens an existing step; with `repick` the references a lost one may be are cleared at once (the menu entry of a step whose input is lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      this.attach(this.kind.edit(featureId), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
    const draft = this.state.draft;
    const cleared = options.repick && draft ? this.kind.cleared?.(draft) : undefined;
    if (cleared) this.update(cleared);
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
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.editor?.retry();
  }

  // ------------------------------------------------------------------------------------------------ changes

  /** The row the next click in the view is for. */
  setActive(active: A): void {
    if (!this.open() || active === this.state.active) return;
    this.set({ active });
  }

  /** Changes values (a click in the view, a choice of the dialog); `active` moves the next click to another row at the same time. */
  update(patch: Partial<D>, active?: A): void {
    if (!this.open() || !this.editor) return;
    this.set({ failure: null, ...(active !== undefined ? { active } : {}) });
    this.editor.set(patch);
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor || s.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const draft = this.state.draft;
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: draft ? this.kind.bodyOf(draft) : null, mode: s.mode };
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

  private attach(editor: SplitEditor<D, F>, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, draft: view.draft, active: this.kind.firstActive(view.draft) };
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

  /** What the editor says (its values, the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const kept = this.state.failure && (this.state.failure.kind === "rejected" || this.state.failure.kind === "invalid") ? this.state.failure : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ draft: view.draft, pieces: view.bodies.length + 1, pending: view.pending, invalid: view.invalid, failure });
  }

  private set(patch: Partial<SplitState<D, A>>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog(this.kind.type);
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}

export { invalidText };
