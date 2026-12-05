// The dialog command of a wall step (rib or web) as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(curves?, body?)--> dialog (a new step; what is not chosen yet waits for a click in the view)
//   idle --edit(step)-------------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the number fields live here (form.ts); every change reads them again, and when all read, the numbers go to the editor, which previews
// them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer busy
// instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { sameCurve } from "./curves.ts";
import type { InvalidReason, WallDraft, WallEditor } from "./editor.ts";
import { wallStep } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type FieldError, type WallField, type WallForm } from "./form.ts";
import type { WallDirection, WallSide, WallType } from "./spec.ts";
import { defaultDraft, editWall, startWall, type WallHost } from "./start.ts";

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

export interface WallState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  curves: readonly GeomRef[];
  body: string | null;
  side: WallSide;
  direction: WallDirection;
  form: WallForm;
  /** The fields that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  mode: "create" | "edit";
}

export interface WallCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a field may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: WallField) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class WallCommand {
  private state: WallState;
  private readonly listeners = new Set<() => void>();
  private editor: WallEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  readonly type: WallType;
  private readonly host: WallHost;
  private options: WallCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(type: WallType, host: WallHost, options: WallCommandOptions, dialogs?: DialogOwner) {
    this.type = type;
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): WallState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      curves: [],
      body: null,
      side: "symmetric",
      direction: "inPlane",
      form: { texts: { thickness: "", depth: "" }, written: {}, depthOn: false },
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: WallCommandOptions): void {
    this.options = options;
  }

  getState = (): WallState => this.state;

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

  /** Starts a new step; with curves and a body chosen beforehand (a selection) the preview shows at once, otherwise the fields wait for a click. */
  begin(curves: readonly GeomRef[] = [], body: string | null = null): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startWall(this.host, this.type, defaultDraft(curves, body)), defaultForm(this.fmt()), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = wallStep(this.host.store.getSnapshot(), featureId);
      if (!feature || feature.type !== this.type) throw new Error(`The document has no ${this.type} step "${featureId}".`);
      this.attach(editWall(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setText(key: WallField, text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } }, touched: true });
    this.apply();
  }

  setDepthOn(depthOn: boolean): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, depthOn } });
    this.apply();
  }

  setSide(side: WallSide): void {
    if (!this.open()) return;
    this.set({ side });
    this.apply();
  }

  setDirection(direction: WallDirection): void {
    if (!this.open()) return;
    this.set({ direction });
    this.apply();
  }

  setBody(body: string | null): void {
    if (!this.open()) return;
    this.set({ body, failure: null });
    this.apply();
  }

  /** A curve of the view was clicked: a chosen one leaves the choice, another joins it. */
  toggleCurve(curve: GeomRef): void {
    if (!this.open()) return;
    const has = this.state.curves.some((c) => sameCurve(c, curve));
    this.setCurves(has ? this.state.curves.filter((c) => !sameCurve(c, curve)) : [...this.state.curves, curve]);
  }

  setCurves(curves: readonly GeomRef[]): void {
    if (!this.open()) return;
    this.set({ curves, failure: null });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.errors.length > 0 || this.state.invalid !== null) return;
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

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: WallEditor, form: WallForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      curves: view.draft.curves,
      body: view.draft.body,
      side: view.draft.side,
      direction: view.draft.direction,
      form,
    };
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

  /** Reads the texts again; when all read, the numbers go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const ctx = { ...this.fmt(), ...(this.options.scope ? { scope: (field: WallField) => this.options.scope?.(s.featureId, field) } : {}) };
    const read = readForm(s.form, ctx);
    if (!read.ok) {
      this.set({ errors: read.errors });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    const draft: WallDraft = { curves: s.curves, body: s.body, thickness: read.thickness, side: s.side, direction: s.direction, ...(read.depth ? { depth: read.depth } : {}) };
    this.editor.set(draft);
  }

  private set(patch: Partial<WallState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog(this.type);
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
