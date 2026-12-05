// The dialog command of a primitive step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(plane?)--> dialog (a new step; without a plane the field waits for a click in the view)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the fields live here (form.ts); every change reads them again, and when all read, the numbers go to the editor, which previews
// them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer
// busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, PlaneRef } from "../../document/types.ts";
import type { InvalidReason, PrimitiveEditor } from "./editor.ts";
import { defaultForm, formOfFeature, readForm, tubeTooWide, type FieldError, type FieldKey, type PrimitiveForm } from "./form.ts";
import { primitiveStep } from "./feature.ts";
import { PRIMITIVES, type PrimitiveType, type SizeField } from "./spec.ts";
import { defaultDraft, editPrimitive, startPrimitive, type PrimitiveHost } from "./start.ts";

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

export interface PrimitiveState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  plane: PlaneRef | null;
  form: PrimitiveForm;
  operation: "newBody" | "join" | "cut" | "intersect";
  targets: readonly string[];
  /** The fields that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  /** A torus tube as wide as its ring (shown once touched). */
  tubeTooWide: boolean;
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface PrimitiveCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a size may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: SizeField) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class PrimitiveCommand {
  private state: PrimitiveState;
  private readonly listeners = new Set<() => void>();
  private editor: PrimitiveEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly spec;
  readonly type: PrimitiveType;
  private readonly host: PrimitiveHost;
  private options: PrimitiveCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(type: PrimitiveType, host: PrimitiveHost, options: PrimitiveCommandOptions, dialogs?: DialogOwner) {
    this.type = type;
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.spec = PRIMITIVES[type];
    this.state = this.idle();
  }

  private idle(): PrimitiveState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      plane: null,
      form: { texts: {}, written: {}, symmetric: false },
      operation: "newBody",
      targets: [],
      errors: [],
      tubeTooWide: false,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: PrimitiveCommandOptions): void {
    this.options = options;
  }

  getState = (): PrimitiveState => this.state;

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

  /** Starts a new step; with a plane chosen beforehand (a selected flat face) the preview shows at once, otherwise the field waits for a click. */
  begin(plane: PlaneRef | null = null): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    const form = defaultForm(this.spec, this.fmt());
    this.attach(startPrimitive(this.host, this.type, defaultDraft(this.type, plane)), form, "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = primitiveStep(this.host.store.getSnapshot(), featureId);
      if (!feature || feature.type !== this.type) throw new Error(`The document has no ${this.type} step "${featureId}".`);
      this.attach(editPrimitive(this.host, featureId), formOfFeature(this.spec, feature, this.fmt()), "edit");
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

  setText(key: FieldKey, text: string): void {
    if (this.state.phase !== "dialog" || this.state.confirming) return;
    this.set({ form: { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } }, touched: true });
    this.apply();
  }

  setSymmetric(symmetric: boolean): void {
    if (this.state.phase !== "dialog" || this.state.confirming || !this.spec.symmetric) return;
    this.set({ form: { ...this.state.form, symmetric } });
    this.apply();
  }

  setPlane(plane: PlaneRef | null): void {
    if (this.state.phase !== "dialog" || this.state.confirming) return;
    this.set({ plane, failure: null });
    this.apply();
  }

  setOperation(operation: PrimitiveState["operation"], offered: readonly string[]): void {
    if (this.state.phase !== "dialog" || this.state.confirming) return;
    // What the choice becomes: newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.set({ operation, targets });
    this.apply();
  }

  setTargets(targets: readonly string[]): void {
    if (this.state.phase !== "dialog" || this.state.confirming) return;
    this.set({ targets });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.errors.length > 0 || this.state.tubeTooWide || !this.state.plane) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: editor.bodyId, mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: PrimitiveEditor, form: PrimitiveForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      plane: view.draft.plane,
      form,
      operation: view.draft.choice.operation,
      targets: view.draft.choice.targets,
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
    const ctx = {
      ...this.fmt(),
      ...(this.options.scope ? { scope: (field: SizeField) => this.options.scope?.(s.featureId, field) } : {}),
    };
    const read = readForm(this.spec, s.form, ctx);
    if (!read.ok) {
      this.set({ errors: read.errors, tubeTooWide: false });
      this.editor.pause();
      return;
    }
    const tube = this.type === "torus" && tubeTooWide(read.sizes);
    this.set({ errors: [], tubeTooWide: tube, failure: null });
    if (tube) {
      this.editor.pause();
      return;
    }
    this.editor.set({
      plane: s.plane,
      centerX: read.centerX,
      centerY: read.centerY,
      sizes: read.sizes,
      symmetric: s.form.symmetric,
      choice: { operation: s.operation, targets: s.targets },
    });
  }

  private set(patch: Partial<PrimitiveState>): void {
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
