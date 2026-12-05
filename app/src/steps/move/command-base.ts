// What the dialog commands of the move and the align step have in common, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; the bodies and the geometry are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Every change goes to the editor (steps/move/editor.ts), which previews it through the engine. While the command runs it holds the model preview
// (claimed from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog. What a kind adds (its
// number fields, its references, how its draft is read from them) is the subclass's business.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, MotionDraft, MotionEditor } from "./editor.ts";
import type { MotionStep } from "./feature.ts";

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

/** What the state of both commands holds. */
export interface MotionBaseState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** The bodies that move, in the order of the choice. */
  objects: readonly string[];
  copy: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The first body the step made (a copy), for the selection after OK; null without copy. */
  bodyId: string | null;
  mode: "create" | "edit";
}

export abstract class MotionCommandBase<S extends MotionBaseState, D extends MotionDraft, F extends MotionStep> {
  protected state!: S;
  protected editor: MotionEditor<D, F> | null = null;
  private readonly listeners = new Set<() => void>();
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;

  private readonly dialogs: DialogOwner | undefined;
  private readonly dialogId: string;

  protected constructor(dialogs: DialogOwner | undefined, dialogId: string) {
    this.dialogs = dialogs;
    this.dialogId = dialogId;
  }

  /** The state of a command with no dialog open. */
  protected abstract idle(): S;
  /** Reads what the user typed again; when everything reads, the draft goes to the editor (which previews), otherwise the preview pauses. */
  protected abstract apply(): void;
  /** Whether the dialog may commit now (every field reads, everything is chosen); called after the fields were read once more. */
  protected abstract ready(): boolean;
  /** What a successful OK tells the window. */
  protected abstract committed(step: CommittedStep): void;

  getState = (): S => this.state;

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

  // ------------------------------------------------------------------------------------------------ changes every kind has

  /** A click on a body: it joins the choice, or leaves it when it was chosen. */
  toggleObject(id: string): "added" | "removed" {
    if (!this.open()) return "removed";
    const now = this.state.objects;
    if (now.includes(id)) {
      this.change({ objects: now.filter((o) => o !== id) });
      return "removed";
    }
    this.change({ objects: [...now, id] });
    return "added";
  }

  clearObjects(): void {
    if (!this.open()) return;
    this.change({ objects: [] });
  }

  /** Copies instead of moving the bodies themselves. */
  setCopy(copy: boolean): void {
    if (!this.open() || copy === this.state.copy) return;
    this.change({ copy });
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.onConfirmAttempt();
    this.apply();
    if (!this.ready()) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const bodyId = editor.bodyIds[0] ?? null;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId, mode: s.mode };
      this.detach();
      this.committed(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ for the subclasses

  /** A change the dialog accepts now: no dialog is open, or it is confirming. */
  protected open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  /** The user pressed OK: a field that never scolded before may now (the numbers are marked as used). */
  protected onConfirmAttempt(): void {}

  /** A change of the values: the old failure no longer applies, and the preview follows. */
  protected change(patch: Partial<S> | Partial<MotionBaseState>): void {
    this.set({ ...patch, failure: null });
    this.apply();
  }

  protected attach(editor: MotionEditor<D, F>, state: S): void {
    this.editor = editor;
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = state;
    this.fromEditor();
  }

  protected claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog(this.dialogId);
    return this.releaseDialog !== null;
  }

  protected unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }

  protected set(patch: Partial<S> | Partial<MotionBaseState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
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

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
