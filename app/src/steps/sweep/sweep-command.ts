// The dialog command of the sweep step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; the areas and the path are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the twist and scale fields live here (sweep-form.ts); every change reads them again, and when all read, the numbers go to the
// editor, which previews them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so
// scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, ProfileRef } from "../../document/types.ts";
import { distinctProfiles } from "../../document/kinds/refs.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainClick, chainMove, chainOf, chainRemoveAt, type ChainRef, type ChainRefusal, type ChainWorld } from "../common/chain-pick.ts";
import type { InvalidReason, SweepEditor } from "./sweep-editor.ts";
import { sweepStep, type SweepOrientation } from "./sweep-feature.ts";
import { defaultForm, formOfFeature, readForm, type FieldError, type SweepFieldKey, type SweepForm } from "./sweep-form.ts";
import { defaultDraft, editSweep, startSweep, type SweepHost } from "./sweep-start.ts";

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

export interface SweepState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  profiles: readonly ProfileRef[];
  /** The path chain in order; curves of sketches and edges of bodies. */
  path: readonly ChainRef[];
  orientation: SweepOrientation;
  form: SweepForm;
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

export interface SweepCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: SweepFieldKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

/** What a click on an area did to the choice. */
export type ToggleResult = "added" | "removed" | "otherSketch";

/** What a click on a curve or an edge did to the path: it joined, left, or was refused for this reason. */
export type PathResult = "added" | "removed" | ChainRefusal;

export class SweepCommand {
  private state: SweepState;
  private readonly listeners = new Set<() => void>();
  private editor: SweepEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: SweepHost;
  private options: SweepCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: SweepHost, options: SweepCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): SweepState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      profiles: [],
      path: [],
      orientation: "frenet",
      form: { texts: { twist: "", scale: "" }, written: {} },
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

  configure(options: SweepCommandOptions): void {
    this.options = options;
  }

  getState = (): SweepState => this.state;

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

  /** Starts a new step; with areas or a path chosen beforehand (a selection) the dialog opens with them chosen. */
  begin(seed: { profiles?: readonly ProfileRef[]; path?: readonly ChainRef[] } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startSweep(this.host, defaultDraft(distinctProfiles(seed.profiles ?? []), seed.path ?? [])), defaultForm(this.fmt()), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = sweepStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no sweep step "${featureId}".`);
      this.attach(editSweep(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setOrientation(orientation: SweepOrientation): void {
    if (!this.open()) return;
    this.set({ orientation, failure: null });
    this.apply();
  }

  setText(key: SweepFieldKey, text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } }, touched: true });
    this.apply();
  }

  /**
   * A click on a closed area: it joins the choice, or leaves it when it was chosen. The areas of a sweep are all of one sketch (they lie in one
   * plane, the one the path starts from), so an area of another sketch is not taken.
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

  /** A click on a curve of a sketch or an edge of a body: it joins the end of the path, or leaves it when it is part of it (chain-pick.ts). */
  clickPath(ref: EntityRef, world: ChainWorld): PathResult {
    if (!this.open()) return "notUsable";
    const click = chainClick(ref, world, this.state.path);
    if ("refusal" in click) return click.refusal;
    this.set({ path: click.chain, failure: null });
    this.apply();
    return click.change;
  }

  setPath(path: readonly ChainRef[]): void {
    if (!this.open()) return;
    this.set({ path: [...path], failure: null });
    this.apply();
  }

  removePathAt(index: number): void {
    this.setPath(chainRemoveAt(this.state.path, index));
  }

  movePath(from: number, to: number): void {
    this.setPath(chainMove(this.state.path, from, to));
  }

  clearPath(): void {
    this.setPath([]);
  }

  setOperation(operation: SweepState["operation"], offered: readonly string[]): void {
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
    if (this.state.errors.length > 0 || this.state.profiles.length === 0 || this.state.path.length === 0) return;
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

  private attach(editor: SweepEditor, form: SweepForm, mode: "create" | "edit"): void {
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
      path: chainOf(view.draft.path),
      orientation: view.draft.orientation,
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
    // A profile that keeps its direction cannot turn about the path: its twist field is not read (and not shown).
    const read = readForm(
      s.form,
      { ...this.fmt(), ...(this.options.scope ? { scope: (field: SweepFieldKey) => this.options.scope?.(s.featureId, field) } : {}) },
      s.orientation === "frenet",
    );
    if (!read.ok) {
      this.set({ errors: read.errors });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    this.editor.set({
      profiles: s.profiles,
      path: s.path,
      orientation: s.orientation,
      twist: read.twist,
      scale: read.scale,
      choice: { operation: s.operation, targets: s.targets },
    });
  }

  private set(patch: Partial<SweepState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("sweep");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
