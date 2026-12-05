// The dialog command of the scale step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(bodies?)--> dialog (a new step; without bodies the field waits for clicks in the view)
//   idle --edit(step)------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the factor fields live here (form.ts); every change reads them again, and when they read, the numbers go to the editor, which
// previews them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands
// answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, ScaleEditor } from "./editor.ts";
import { scaleStep } from "./feature.ts";
import { defaultForm, formForAxes, formOfFeature, modeOfFeature, readForm, type FieldError, type FieldKey, type ScaleForm } from "./form.ts";
import type { ScaleMode } from "./spec.ts";
import { defaultDraft, editScale, ORIGIN_POINT, startScale, type ScaleHost } from "./start.ts";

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

export interface ScaleState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  bodies: readonly string[];
  point: GeomRef;
  /** One factor for all axes, or one per axis. */
  scaleMode: ScaleMode;
  form: ScaleForm;
  /** The fields of the mode in use that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The first body the step scaled, for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface ScaleCommandOptions {
  decimalComma: boolean;
  /** The names a formula in a factor field may use (the document's, this step's own slot of the field as the one being edited). */
  scope?: (featureId: string | null, key: FieldKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class ScaleCommand {
  private state: ScaleState;
  private readonly listeners = new Set<() => void>();
  private editor: ScaleEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: ScaleHost;
  private options: ScaleCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ScaleHost, options: ScaleCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ScaleState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      bodies: [],
      point: ORIGIN_POINT,
      scaleMode: "uniform",
      form: { texts: { factor: "", x: "", y: "", z: "" }, written: {} },
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: ScaleCommandOptions): void {
    this.options = options;
  }

  getState = (): ScaleState => this.state;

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
    this.attach(startScale(this.host, defaultDraft(bodies)), defaultForm(this.fmt()), "uniform", "create");
  }

  /** Opens an existing step; with `repick` its bodies are cleared at once (the menu entry of a step whose bodies are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = scaleStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no scale step "${featureId}".`);
      this.attach(editScale(this.host, featureId), formOfFeature(feature, this.fmt()), modeOfFeature(feature), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
    if (options.repick) this.setBodies([]);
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
    if (!this.open()) return;
    const form: ScaleForm = { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } };
    this.set({ form, touched: true });
    this.apply();
  }

  /** One factor for all axes, or one per axis; the per-axis fields that were not touched start at the uniform factor. */
  setScaleMode(scaleMode: ScaleMode): void {
    if (!this.open() || scaleMode === this.state.scaleMode) return;
    this.set({ scaleMode, form: scaleMode === "axes" ? formForAxes(this.state.form) : this.state.form });
    this.apply();
  }

  /** A click on a body: it joins the choice, or leaves it when it was chosen. */
  toggleBody(id: string): "added" | "removed" {
    if (!this.open()) return "removed";
    const now = this.state.bodies;
    if (now.includes(id)) {
      this.setBodies(now.filter((b) => b !== id));
      return "removed";
    }
    this.setBodies([...now, id]);
    return "added";
  }

  setBodies(bodies: readonly string[]): void {
    if (!this.open()) return;
    this.set({ bodies, failure: null });
    this.apply();
  }

  /** The reference point; null puts it back to the origin. */
  setPoint(point: GeomRef | null): void {
    if (!this.open()) return;
    this.set({ point: point ?? ORIGIN_POINT, failure: null });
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
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: this.state.bodies[0] ?? null, mode: s.mode };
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
    return { decimalComma: this.options.decimalComma };
  }

  private attach(editor: ScaleEditor, form: ScaleForm, scaleMode: ScaleMode, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      bodies: view.draft.bodies,
      point: view.draft.point,
      scaleMode,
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

  /** Reads the texts again; when they read, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const scope = this.options.scope;
    const read = readForm(s.form, s.scaleMode, { ...this.fmt(), ...(scope ? { scope: (key: FieldKey) => scope(s.featureId, key) } : {}) });
    if (!read.ok) {
      this.set({ errors: read.errors });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    this.editor.set({ bodies: s.bodies, point: s.point, factors: read.factors });
  }

  private set(patch: Partial<ScaleState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("scale");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
