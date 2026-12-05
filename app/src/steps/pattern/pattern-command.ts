// The dialog command of the pattern step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; objects, directions, axis or path are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the count and distance fields live here (pattern-form.ts); every change reads them again, and when all read, the numbers go to
// the editor, which previews them through the engine. While the command runs it holds the model preview (claimed from the command workspace),
// so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, GeomRef, Quantity } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, PatternDraft, PatternEditor } from "./pattern-editor.ts";
import { patternStep, type PatternDistribution, type PatternLayout, type PatternOrientation, type PatternPlace, type PatternSource } from "./pattern-feature.ts";
import { emptyForm, formOf, putSpacing, readCount, readForm, spacingUnit, typed, type FieldError, type FieldKey, type PatternForm } from "./pattern-form.ts";
import { copiesLeft, isCopyPlace, samePlace, splitPlaces, toggledPlace, type PlaceGrid } from "./pattern-skip.ts";
import { defaultDraft, editPattern, layoutStart, PATTERN_FULL_TURN, startPattern, type PatternHost } from "./pattern-start.ts";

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

export type Operation = "newBody" | "join" | "cut" | "intersect";

export interface PatternState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  source: PatternSource;
  objects: readonly string[];
  layout: PatternLayout;
  direction1: GeomRef | null;
  direction2: GeomRef | null;
  axis: GeomRef | null;
  path: readonly GeomRef[];
  orientation: PatternOrientation;
  distribution: PatternDistribution;
  form: PatternForm;
  skipped: readonly PatternPlace[];
  operation: Operation;
  targets: readonly string[];
  /** The fields that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
  /** The distance in mm of the source from the axis, as the engine measured it in its last answer (circular layout); null while it has not said. */
  sourceRadius: number | null;
  /** The ghost step of the preview and the bodies it makes (the copies left out, drawn as outlines); null and empty while no place is left out. */
  ghostId: string | null;
  ghostBodies: readonly string[];
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The first body the step made (newBody), for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface PatternCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a distance may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: FieldKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

/**
 * What a click on a copy did: the place is left out now, or copied again; "last": the copy is the last one that is not left out (a pattern that
 * copies nothing is no pattern); "refused": the source's own place, a place the layout has not, a form that does not read.
 */
export type SkipOutcome = "skipped" | "copied" | "last" | "refused";

/** What the dialog chooses in the view for the field that takes the next click. */
export type ReferenceSlot = "direction1" | "direction2" | "axis";

const sameRef = (a: GeomRef, b: GeomRef): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameList = (a: readonly PatternPlace[], b: readonly PatternPlace[]): boolean => a.length === b.length && a.every((p, i) => samePlace(p, b[i]!));

export class PatternCommand {
  private state: PatternState;
  private readonly listeners = new Set<() => void>();
  private editor: PatternEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: PatternHost;
  private options: PatternCommandOptions;
  private readonly dialogs: DialogOwner | undefined;
  /** Places left out that the layout has not (any more): kept while the counts are changed, so typing a count digit by digit loses none. */
  private stashed: PatternPlace[] = [];

  constructor(host: PatternHost, options: PatternCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): PatternState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      source: "bodies",
      objects: [],
      layout: "rectangular",
      direction1: null,
      direction2: null,
      axis: null,
      path: [],
      orientation: "identical",
      distribution: "spacing",
      form: emptyForm(),
      skipped: [],
      operation: "newBody",
      targets: [],
      errors: [],
      touched: false,
      sourceRadius: null,
      ghostId: null,
      ghostBodies: [],
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: PatternCommandOptions): void {
    this.options = options;
  }

  getState = (): PatternState => this.state;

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

  /** Starts a new step; with bodies selected beforehand the dialog opens with them chosen. */
  begin(seed: { source?: PatternSource; objects?: readonly string[]; layout?: PatternLayout } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    const draft = defaultDraft(seed);
    this.attach(startPattern(this.host, draft), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = patternStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no pattern step "${featureId}".`);
      this.attach(editPattern(this.host, featureId), "edit");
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

  /** Bodies or steps: the objects chosen so far are of the other kind and are dropped. */
  setSource(source: PatternSource): void {
    if (!this.open() || source === this.state.source) return;
    this.change({ source, objects: [] });
  }

  /** A click on an object: it joins the choice, or leaves it when it was chosen. */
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

  /** Another layout: the distance starts again with that layout's start value (an angle around an axis, a length otherwise). */
  setLayout(layout: PatternLayout): void {
    if (!this.open() || layout === this.state.layout) return;
    const start = layoutStart(layout);
    const form = putSpacing(this.state.form, "spacing1", start.spacing1, this.fmt());
    this.stashed = [];
    this.change({ layout, distribution: start.distribution, form, skipped: [] });
  }

  setReference(slot: ReferenceSlot, ref: GeomRef | null): void {
    if (!this.open()) return;
    // A second direction removed takes the places of its rows out of the left-out ones (patternFeature drops them as well), the parked ones
    // (a count typed smaller) too: choosing a second direction again starts its rows with every place copied.
    if (slot === "direction2" && ref === null) {
      this.stashed = this.stashed.filter((p) => !p.index2);
      this.change({ direction2: null, skipped: this.state.skipped.filter((p) => !p.index2) });
      return;
    }
    this.change({ [slot]: ref });
  }

  /** A click on a curve of the path: it is added at the end of the chain, or leaves it when it was chosen. */
  togglePathCurve(ref: GeomRef): "added" | "removed" {
    if (!this.open()) return "removed";
    const now = this.state.path;
    const at = now.findIndex((r) => sameRef(r, ref));
    if (at >= 0) {
      this.change({ path: now.filter((_, i) => i !== at) });
      return "removed";
    }
    this.change({ path: [...now, ref] });
    return "added";
  }

  clearPath(): void {
    if (!this.open()) return;
    this.change({ path: [] });
  }

  setOrientation(orientation: PatternOrientation): void {
    if (!this.open()) return;
    this.change({ orientation });
  }

  /**
   * Between two places or in total. Around an axis the angle starts again so that the copies stay within a full turn (a total of 360°, or a
   * full turn shared out between the places); a length keeps its text.
   */
  setDistribution(distribution: PatternDistribution): void {
    if (!this.open() || distribution === this.state.distribution) return;
    let form = this.state.form;
    if (this.state.layout === "circular") {
      const count = readCount(form, "count1", this.readCtx());
      const places = count.ok ? count.value.value : 2;
      const deg: Quantity = { value: distribution === "extent" ? PATTERN_FULL_TURN : PATTERN_FULL_TURN / places, unit: "deg" };
      form = putSpacing(form, "spacing1", deg, this.fmt());
    }
    this.change({ distribution, form });
  }

  setText(key: FieldKey, text: string): void {
    if (!this.open()) return;
    this.set({ form: typed(this.state.form, key, text), touched: true });
    this.apply();
  }

  /** Every place is copied again. */
  clearSkipped(): void {
    if (!this.open()) return;
    this.stashed = [];
    this.change({ skipped: [] });
  }

  /**
   * A click on a copy in the view: its place is left out, or copied again when it was left out. Nothing is written to the document before OK (like every
   * other field); the places the layout has not, the source's own place and the last copy are not taken.
   */
  toggleSkipped(at: PatternPlace): SkipOutcome {
    if (!this.open()) return "refused";
    const s = this.state;
    const read = readForm(s.form, s.layout, s.direction2 !== null, s.distribution, { ...this.fmt(), ...this.readCtx() });
    if (!read.ok) return "refused";
    const grid = this.gridOf(s, read.count1.value, read.count2.value);
    if (!isCopyPlace(at, grid)) return "refused";
    const was = s.skipped.some((p) => samePlace(p, at));
    if (!was && copiesLeft(grid, toggledPlace(s.skipped, at), s.objects.length) < 1) return "last";
    this.change({ skipped: toggledPlace(s.skipped, at) });
    return was ? "copied" : "skipped";
  }

  setOperation(operation: Operation, offered: readonly string[]): void {
    if (!this.open()) return;
    // newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.change({ operation, targets });
  }

  setTargets(targets: readonly string[]): void {
    if (!this.open()) return;
    this.change({ targets });
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.errors.length > 0 || this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const bodyId = editor.bodyIds[0] ?? null;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId, mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** The places of the layout for these counts (the second count only counts with a second direction). */
  private gridOf(s: PatternState, count1: number, count2: number): PlaceGrid {
    return { count1, rows: s.layout === "rectangular" && s.direction2 !== null ? count2 : 1 };
  }

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private change(patch: Partial<PatternState>): void {
    this.set({ ...patch, failure: null });
    this.apply();
  }

  /** The names a formula in a field of this step may use. */
  private readCtx(): { decimalComma: boolean; scope?: (field: FieldKey) => NameScope | undefined } {
    const featureId = this.state.featureId;
    const scope = this.options.scope;
    return { decimalComma: this.options.decimalComma, ...(scope ? { scope: (field: FieldKey) => scope(featureId, field) } : {}) };
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: PatternEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    this.stashed = [];
    const view = editor.getView();
    const d = view.draft;
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      source: d.source,
      objects: d.objects,
      layout: d.layout,
      direction1: d.direction1,
      direction2: d.direction2,
      axis: d.axis,
      path: d.path,
      orientation: d.orientation,
      distribution: d.distribution,
      form: formOf(d, this.fmt()),
      skipped: d.skipped,
      operation: d.choice.operation,
      targets: d.choice.targets,
    };
    this.fromEditor();
  }

  private detach(): void {
    this.stashed = [];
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
    this.set({
      pending: view.pending,
      invalid: view.invalid,
      failure,
      sourceRadius: view.step ? (view.step.sourceRadius ?? null) : this.state.sourceRadius,
      ghostId: view.ghostId,
      ghostBodies: view.ghostBodies,
    });
  }

  /** The draft of the current state, when every field reads. */
  private draft(): PatternDraft | FieldError[] {
    const s = this.state;
    const read = readForm(s.form, s.layout, s.direction2 !== null, s.distribution, { ...this.fmt(), ...this.readCtx() });
    if (!read.ok) return read.errors;
    // The places left out that the counts still have; the others wait in the stash until a count has them again.
    const { live, stale } = splitPlaces([...s.skipped, ...this.stashed], this.gridOf(s, read.count1.value, read.count2.value));
    this.stashed = stale;
    return {
      source: s.source,
      objects: s.objects,
      layout: s.layout,
      direction1: s.direction1,
      direction2: s.direction2,
      axis: s.axis,
      path: s.path,
      orientation: s.orientation,
      distribution: s.distribution,
      count1: read.count1,
      count2: read.count2,
      spacing1: { ...read.spacing1, unit: spacingUnit(s.layout, "spacing1") },
      spacing2: read.spacing2,
      sizeStart: read.sizeStart,
      sizeEnd: read.sizeEnd,
      spacingEnd: read.spacingEnd,
      radiusStart: read.radiusStart,
      radiusEnd: read.radiusEnd,
      skipped: live,
      choice: { operation: s.operation, targets: s.targets },
    };
  }

  /** Reads the texts again; when all read, the numbers go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const draft = this.draft();
    if (Array.isArray(draft)) {
      this.set({ errors: draft });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], ...(sameList(draft.skipped, this.state.skipped) ? {} : { skipped: draft.skipped }) });
    this.editor.set(draft);
  }

  private set(patch: Partial<PatternState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("pattern");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
