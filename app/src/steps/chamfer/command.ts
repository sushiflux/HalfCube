// The dialog command of the chamfer step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(edges?)--> dialog (a new step; without edges the first set waits for clicks in the view)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The dialog holds sets; each set has the edges it chamfers, a kind (the same distance on both faces, two distances, a distance and an angle), the
// numbers of its kind and, for the two kinds that have a first face, whether the faces are swapped. The text of every number field lives here
// (form.ts); every change reads the texts again, and when they all read, the numbers go to the editor, which previews them through the engine. While
// the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer busy instead of replacing the preview
// under the open dialog.
//
// The edges are picked against the body as the steps before the chamfer left it (pick-world.ts), not against the body the preview shows: a click
// on an edge or on the chamfer face made from it chooses it or takes it out, with the whole chain of smooth edges the kernel takes along (edge-chain.ts).
// A chain is never in two sets and never named twice.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyEdgeRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { edgeSetClick, removeSet, type ChainBody } from "../common/edge-chain.ts";
import { chainBodiesOf, type ChamferEditor, type InvalidReason } from "./editor.ts";
import { chamferStep, type ChamferSetDraft } from "./feature.ts";
import { defaultSetForm, readSetForm, setFormOf, type FieldError, type FormContext, type SetForm } from "./form.ts";
import { baseEdgeOf, type BaseRefusal, type PickWorld, type ShownBody } from "./pick-world.ts";
import type { ChamferKind } from "./spec.ts";
import { defaultDraft, editChamfer, startChamfer, type ChamferHost } from "./start.ts";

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

/** One set of the dialog. */
export interface SetState {
  /** Names the set in the dialog (test ids, keys); a set taken out never gives its key to another. */
  key: number;
  edges: readonly BodyEdgeRef[];
  kind: ChamferKind;
  flip: boolean;
  form: SetForm;
  /** What each field its kind uses reads to when it does not read (set by the last apply; shown once the user has used the form). */
  errors: Partial<Record<keyof SetForm, FieldError>>;
}

export interface ChamferState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  sets: SetState[];
  /** The set the next click in the view chooses for. */
  active: number;
  /** A number does not read, once the user has typed or tried OK (a field never scolds before it was used). */
  touched: boolean;
  /** The body as the steps before the chamfer left it is known, so edges can be picked (an edit asks the engine for it first). */
  baseReady: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  mode: "create" | "edit";
}

/** What a click on a thing of the view did to the sets: an edge (its chain) chosen, or taken out; or why it did nothing. */
export type EdgePick = "added" | "removed" | BaseRefusal | "otherBody" | "notReady" | "closed";

export interface ChamferCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a number of a set may use (the document's, this field's own slot as the one being edited). */
  scope?: (featureId: string | null, set: number, field: keyof SetForm) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class ChamferCommand {
  private state: ChamferState;
  private readonly listeners = new Set<() => void>();
  private editor: ChamferEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private base: readonly ChainBody[] = [];
  private nextKey = 1;
  private readonly host: ChamferHost;
  private options: ChamferCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ChamferHost, options: ChamferCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ChamferState {
    return { phase: "idle", mode: "create", featureId: null, name: null, sets: [], active: 0, touched: false, baseReady: false, invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: ChamferCommandOptions): void {
    this.options = options;
  }

  getState = (): ChamferState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  /** What the picks work against while the dialog is open; null before the body as the steps before the chamfer left it is known. */
  pickWorld(): PickWorld | null {
    const id = this.state.featureId;
    return this.state.phase === "dialog" && id !== null && this.state.baseReady ? { featureId: id, base: this.base } : null;
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /**
   * Starts a new step; with edges chosen beforehand (a selection) the preview shows at once, otherwise the first set waits for clicks. `base` is the
   * body as it is now (the model the view shows before the dialog changes it): the edges a click can choose.
   */
  begin(input: { edges?: readonly BodyEdgeRef[]; base?: readonly ChainBody[] } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.base = input.base ?? [];
    const editor = startChamfer(this.host, defaultDraft(input.edges ?? []));
    this.attach(editor, [{ key: this.nextKey++, edges: input.edges ?? [], kind: "equal", flip: false, form: defaultSetForm(this.fmt()), errors: {} }], "create", input.base !== undefined);
  }

  /** Opens an existing step; with `repick` the edges of every set are cleared at once, as "Neu wählen" does (a step whose edges are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = chamferStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no chamfer step "${featureId}".`);
      this.base = [];
      // The preview waits for the body as it was before the step: the shown model is the result of the step, and the edges are picked against that.
      const editor = editChamfer(this.host, featureId, { deferred: true });
      const sets = feature.sets.map<SetState>((s) => ({ key: this.nextKey++, edges: s.edges, kind: s.kind, flip: s.flip === true, form: setFormOf(s, this.fmt()), errors: {} }));
      this.attach(editor, sets, "edit", false);
      void this.askForBase(editor, featureId);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    if (options.repick) this.clearAllEdges();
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
    if (this.state.phase !== "dialog" || this.state.failure?.kind !== "engine") return;
    if (!this.state.baseReady && this.state.mode === "edit" && this.editor && this.state.featureId) void this.askForBase(this.editor, this.state.featureId);
    else this.apply();
  }

  /** The body as the steps before the chamfer left it (what the shown model was before the dialog, or the answer of a rolled-back rebuild). */
  setBase(base: readonly ChainBody[]): void {
    if (this.state.phase !== "dialog") return;
    this.base = base;
    this.set({ baseReady: true });
  }

  // ------------------------------------------------------------------------------------------------ changes

  /** The text of a number field of a set. */
  setText(set: number, field: keyof SetForm, text: string): void {
    if (!this.open() || !this.state.sets[set]) return;
    this.changeSet(set, (s) => ({ ...s, form: { ...s.form, [field]: { ...s.form[field], text } } }));
    this.set({ touched: true });
    this.apply();
  }

  setKind(set: number, kind: ChamferKind): void {
    if (!this.open() || !this.state.sets[set]) return;
    // The faces of a kind that has none cannot be swapped: the switch is off with it (and comes back off).
    this.changeSet(set, (s) => ({ ...s, kind, flip: kind === "equal" ? false : s.flip }));
    this.apply();
  }

  setFlip(set: number, flip: boolean): void {
    // The faces of a kind that has none cannot be swapped.
    const target = this.state.sets[set];
    if (!this.open() || !target || target.kind === "equal") return;
    this.changeSet(set, (s) => ({ ...s, flip }));
    this.apply();
  }

  /** A new set at the end, the one the next click chooses for. */
  addSet(): void {
    if (!this.open()) return;
    const fresh: SetState = { key: this.nextKey++, edges: [], kind: "equal", flip: false, form: defaultSetForm(this.fmt()), errors: {} };
    this.set({ sets: [...this.state.sets, fresh], active: this.state.sets.length, failure: null });
    this.apply();
  }

  /** Takes a set out (the last one stays: a step has at least one). */
  removeSetAt(set: number): void {
    if (!this.open()) return;
    const result = removeSet(this.state.sets, set, this.state.active);
    this.set({ sets: result.sets, active: result.active, failure: null });
    this.apply();
  }

  /** The set the next click in the view chooses for. */
  activate(set: number): void {
    if (!this.open() || set < 0 || set >= this.state.sets.length) return;
    this.set({ active: set });
  }

  /** Empties a set (its "Leeren" button, and "Neu wählen" of a set whose edges are lost). */
  clearEdges(set: number): void {
    if (!this.open() || !this.state.sets[set]) return;
    this.changeSet(set, (s) => ({ ...s, edges: [] }));
    this.set({ active: set, failure: null });
    this.apply();
  }

  /** Empties every set (the menu entry "Neu wählen" of a step whose edges are lost). */
  clearAllEdges(): void {
    if (!this.open()) return;
    this.set({ sets: this.state.sets.map((s) => ({ ...s, edges: [] })), active: 0, failure: null });
    this.apply();
  }

  /**
   * A click on an edge of the view, or on the chamfer face made from one, chooses it for the active set or takes it out of the set that has it, with
   * its whole chain (edge-chain.ts). `shown` is what the view shows now: its edges and faces are translated to the body before the step.
   */
  pickEdge(ref: EntityRef, shown: readonly ShownBody[]): EdgePick {
    if (!this.open()) return "closed";
    const world = this.pickWorld();
    if (!world) return "notReady";
    const found = baseEdgeOf(ref, shown, world);
    if ("refusal" in found) return found.refusal;
    const click = edgeSetClick(this.state.sets, this.state.active, found.ref, world.base);
    if ("refusal" in click) return click.refusal;
    this.set({ sets: click.sets, active: click.set, failure: null });
    this.apply();
    return click.change;
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.hasErrors() || this.state.invalid !== null) return;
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

  /** Some number of some set does not read. */
  hasErrors(): boolean {
    return this.state.sets.some((s) => Object.keys(s.errors).length > 0);
  }

  // ------------------------------------------------------------------------------------------------ internals

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private fmt(): FormContext {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private changeSet(index: number, change: (s: SetState) => SetState): void {
    this.set({ sets: this.state.sets.map((s, i) => (i === index ? change(s) : s)) });
  }

  private attach(editor: ChamferEditor, sets: SetState[], mode: "create" | "edit", baseReady: boolean): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, sets, baseReady };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.base = [];
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** Asks the engine for the body as it was before the step (the rebuild stops before it), then lets the editor preview. */
  private async askForBase(editor: ChamferEditor, featureId: string): Promise<void> {
    const r = await this.host.sync.setPreview({ build: (c) => ({ ...c, rollbackBefore: featureId }), features: [] });
    if (this.editor !== editor) return;
    if (r.kind === "done") {
      this.base = chainBodiesOf(r.value.message.bodies);
      this.set({ baseReady: true });
      editor.resume();
    } else if (r.kind === "failed") {
      this.set({ failure: { kind: "engine", error: r.error } });
    } else {
      // Another preview took the place of this one: the values are previewed anyway; the edges stay unpickable until the engine answers once more.
      editor.resume();
    }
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

  /** Reads the texts again; when every number of every set reads, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const scope = this.options.scope;
    const reads = s.sets.map((set, i) => readSetForm(set.form, set.kind, { ...this.fmt(), ...(scope ? { scope: (field: keyof SetForm) => scope(s.featureId, i, field) } : {}) }));
    this.set({ sets: s.sets.map((set, i) => ({ ...set, errors: reads[i]!.errors })), failure: null });
    if (reads.some((r) => Object.keys(r.errors).length > 0)) {
      this.editor.pause();
      return;
    }
    const sets = s.sets.map<ChamferSetDraft>((set, i) => {
      const read = reads[i]!;
      return {
        edges: set.edges,
        kind: set.kind,
        distance: read.distance!,
        ...(set.kind === "twoDistances" && read.distance2 ? { distance2: read.distance2 } : {}),
        ...(set.kind === "distanceAngle" && read.angle ? { angle: read.angle } : {}),
        flip: set.flip,
      };
    });
    // A deferred editor (an edit that waits for its base) keeps the values and previews when it is resumed.
    this.editor.set({ sets });
  }

  private set(patch: Partial<ChamferState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("chamfer");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
