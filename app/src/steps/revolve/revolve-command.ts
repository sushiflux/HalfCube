// The dialog command of the revolve step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; the areas and the axis are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the angle fields live here (revolve-form.ts); every change reads them again, and when all read, the numbers go to the editor,
// which previews them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so
// scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, GeomRef, ProfileRef } from "../../document/types.ts";
import { distinctProfiles } from "../../document/kinds/refs.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, RevolveEditor } from "./revolve-editor.ts";
import { revolveStep, type RevolveExtent } from "./revolve-feature.ts";
import { defaultForm, formOfFeature, readForm, type AngleKey, type FieldError, type RevolveForm } from "./revolve-form.ts";
import { defaultDraft, editRevolve, startRevolve, type RevolveHost } from "./revolve-start.ts";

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

export interface RevolveState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  profiles: readonly ProfileRef[];
  axis: GeomRef | null;
  form: RevolveForm;
  operation: "newBody" | "join" | "cut" | "intersect";
  targets: readonly string[];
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
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface RevolveCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in an angle may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: AngleKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

/** What a click on an area did to the choice. */
export type ToggleResult = "added" | "removed" | "otherSketch";

export class RevolveCommand {
  private state: RevolveState;
  private readonly listeners = new Set<() => void>();
  private editor: RevolveEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: RevolveHost;
  private options: RevolveCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: RevolveHost, options: RevolveCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): RevolveState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      profiles: [],
      axis: null,
      form: { extent: "angle", texts: {}, written: {} },
      operation: "newBody",
      targets: [],
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: RevolveCommandOptions): void {
    this.options = options;
  }

  getState = (): RevolveState => this.state;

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

  /** Starts a new step; with areas or an axis chosen beforehand (a selection) the dialog opens with them chosen. */
  begin(seed: { profiles?: readonly ProfileRef[]; axis?: GeomRef | null } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startRevolve(this.host, defaultDraft(distinctProfiles(seed.profiles ?? []), seed.axis ?? null)), defaultForm(this.fmt()), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = revolveStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no revolve step "${featureId}".`);
      this.attach(editRevolve(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setExtent(extent: RevolveExtent): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, extent } });
    this.apply();
  }

  setText(key: AngleKey, text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } }, touched: true });
    this.apply();
  }

  /**
   * A click on a closed area: it joins the choice, or leaves it when it was chosen. The areas of a revolution are all of one sketch (they lie
   * in one plane, which the axis lies in), so an area of another sketch is not taken.
   */
  toggleProfile(ref: ProfileRef): ToggleResult {
    if (!this.open()) return "otherSketch";
    const now = this.state.profiles;
    const at = now.findIndex((p) => p.sketch === ref.sketch && p.region === ref.region);
    if (at >= 0) {
      this.set({ profiles: now.filter((_, i) => i !== at), failure: null });
      this.apply();
      return "removed";
    }
    if (now.length > 0 && now[0]!.sketch !== ref.sketch) return "otherSketch";
    this.set({ profiles: [...now, ref], failure: null });
    this.apply();
    return "added";
  }

  clearProfiles(): void {
    if (!this.open()) return;
    this.set({ profiles: [], failure: null });
    this.apply();
  }

  setAxis(axis: GeomRef | null): void {
    if (!this.open()) return;
    this.set({ axis, failure: null });
    this.apply();
  }

  setOperation(operation: RevolveState["operation"], offered: readonly string[]): void {
    if (!this.open()) return;
    // What the choice becomes: newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.set({ operation, targets });
    this.apply();
  }

  setTargets(targets: readonly string[]): void {
    if (!this.open()) return;
    this.set({ targets });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.errors.length > 0 || this.state.profiles.length === 0 || !this.state.axis) return;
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

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: RevolveEditor, form: RevolveForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      profiles: view.draft.profiles,
      axis: view.draft.axis,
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
    const read = readForm(s.form, {
      ...this.fmt(),
      ...(this.options.scope ? { scope: (field: AngleKey) => this.options.scope?.(s.featureId, field) } : {}),
    });
    if (!read.ok) {
      this.set({ errors: read.errors });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    this.editor.set({
      profiles: s.profiles,
      axis: s.axis,
      extent: s.form.extent,
      angle: read.angle,
      angle2: read.angle2,
      choice: { operation: s.operation, targets: s.targets },
    });
  }

  private set(patch: Partial<RevolveState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("revolve");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
