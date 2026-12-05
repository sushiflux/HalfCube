// The dialog command of the fillet step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(edges?)----------> dialog (a new step; without edges the first set waits for clicks in the view)
//   idle --edit(step, set?)-------> dialog (an existing step, optionally with one of its sets chosen)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The dialog holds sets; each set has the edges it rounds, a radius, and how the radius runs along the chain (the same everywhere, a straight change
// from the start of the chain to its end, support points). The text of every number field lives here (form.ts); every change reads the texts again,
// and when they all read, the numbers go to the editor, which previews them through the engine. While the command runs it holds the model preview
// (claimed from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
//
// The edges are picked against the body as the steps before the fillet left it (pick-world.ts), not against the body the preview shows: a click on an
// edge or on the fillet face made from it chooses it or takes it out, with the whole chain of smooth edges the kernel takes along (edge-chain.ts). A
// chain is never in two sets and never named twice.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyEdgeRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { edgeSetClick, removeSet, setOfChain, setsBody, type ChainBody } from "../common/edge-chain.ts";
import { chainBodiesOf, type FilletEditor, type InvalidReason } from "./editor.ts";
import { filletStep, modeOf, type FilletSetDraft } from "./feature.ts";
import {
  defaultSetForm,
  nextPointAt,
  pointForm,
  readAt,
  readSetForm,
  reversedForm,
  setFormOf,
  type FieldError,
  type FieldForm,
  type FieldKey,
  type FormContext,
  type SetForm,
} from "./form.ts";
import { baseEdgeByName, baseEdgeOf, type BaseRefusal, type PickWorld, type ShownBody } from "./pick-world.ts";
import type { RadiusMode } from "./spec.ts";
import { defaultDraft, editFillet, startFillet, type FilletHost } from "./start.ts";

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
  mode: RadiusMode;
  form: SetForm;
  /** What each field its mode uses reads to when it does not read (set by the last apply; shown once the user has used the form). */
  errors: Partial<Record<FieldKey, FieldError>>;
}

export interface FilletState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  sets: SetState[];
  /** The set the next click in the view chooses for. */
  active: number;
  /** A number does not read, once the user has typed or tried OK (a field never scolds before it was used). */
  touched: boolean;
  /** The body as the steps before the fillet left it is known, so edges can be picked (an edit asks the engine for it first). */
  baseReady: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The body the step changed, for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

/** What a click on a thing of the view did to the sets: an edge (its chain) chosen, or taken out; or why it did nothing. */
export type EdgePick = "added" | "removed" | BaseRefusal | "otherBody" | "notReady" | "closed";

/** How an existing step opens: with a set chosen (its index), or with the set that rounds an edge (its name, as a fillet face names it). */
export interface EditOptions {
  set?: number;
  edge?: string;
  /** Every set's edges are cleared at once, as "Neu wählen" does (a step whose edges are lost). */
  repick?: boolean;
}

export interface FilletCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a radius of a set may use (the document's, this field's own slot as the one being edited). */
  scope?: (featureId: string | null, set: number, key: FieldKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class FilletCommand {
  private state: FilletState;
  private readonly listeners = new Set<() => void>();
  private editor: FilletEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private base: readonly ChainBody[] = [];
  /** The edge whose set an edit is to choose once the base is known (a fillet face the user pressed, describe.ts). */
  private wantedEdge: string | null = null;
  private nextKey = 1;
  private readonly host: FilletHost;
  private options: FilletCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: FilletHost, options: FilletCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): FilletState {
    return { phase: "idle", mode: "create", featureId: null, name: null, sets: [], active: 0, touched: false, baseReady: false, invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: FilletCommandOptions): void {
    this.options = options;
  }

  getState = (): FilletState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  /** What the picks work against while the dialog is open; null before the body as the steps before the fillet left it is known. */
  pickWorld(): PickWorld | null {
    const id = this.state.featureId;
    return this.state.phase === "dialog" && id !== null && this.state.baseReady ? { featureId: id, base: this.base } : null;
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /**
   * Starts a new step; with edges chosen beforehand (a selection) the preview shows at once, otherwise the first set waits for clicks. `base` is the
   * model as it is now (the bodies the view shows before the dialog changes them): the edges a click can choose.
   */
  begin(input: { edges?: readonly BodyEdgeRef[]; base?: readonly ChainBody[] } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.base = input.base ?? [];
    const editor = startFillet(this.host, defaultDraft(input.edges ?? []));
    const first: SetState = { key: this.nextKey++, edges: input.edges ?? [], mode: "constant", form: defaultSetForm(this.fmt()), errors: {} };
    this.attach(editor, [first], "create", input.base !== undefined, 0);
  }

  /** Opens an existing step, with the set `options.set` chosen, or the set that rounds `options.edge` once the body before the step is known. */
  edit(featureId: string, options: EditOptions = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = filletStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no fillet step "${featureId}".`);
      this.base = [];
      // The preview waits for the body as it was before the step: the shown model is the result of the step, and the edges are picked against that.
      const editor = editFillet(this.host, featureId, { deferred: true });
      const sets = feature.sets.map<SetState>((s) => ({ key: this.nextKey++, edges: s.edges, mode: modeOf(s), form: setFormOf(s, this.fmt()), errors: {} }));
      const chosen = options.set !== undefined && options.set >= 0 && options.set < sets.length ? options.set : 0;
      this.wantedEdge = options.set === undefined && options.edge !== undefined ? options.edge : null;
      this.attach(editor, sets, "edit", false, chosen);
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

  /** The body as the steps before the fillet left it (what the shown model was before the dialog, or the answer of a rolled-back rebuild). */
  setBase(base: readonly ChainBody[]): void {
    if (this.state.phase !== "dialog") return;
    this.base = base;
    this.set({ baseReady: true });
    this.chooseWantedSet();
  }

  // ------------------------------------------------------------------------------------------------ changes

  /** The text of a number field of a set. */
  setText(set: number, key: FieldKey, text: string): void {
    if (!this.open() || !this.state.sets[set]) return;
    this.changeSet(set, (s) => ({ ...s, form: withText(s.form, key, text) }));
    this.set({ touched: true });
    this.apply();
  }

  /**
   * How the radius of a set runs along its chain. The fields the new course brings in that the user has not typed in yet start at the set's radius (a
   * linear course starts flat, the points lie on the radius at the ends), so a switch changes nothing until a value is typed.
   */
  setMode(set: number, mode: RadiusMode): void {
    const s = this.state.sets[set];
    if (!this.open() || !s || s.mode === mode) return;
    this.changeSet(set, (old) => ({ ...old, mode, form: followingRadius(old.form, mode) }));
    this.apply();
  }

  /** How many support points a set has (at least one): new points come at the end, halfway to the end of the chain, with the set's radius. */
  setPointCount(set: number, count: number): void {
    const s = this.state.sets[set];
    if (!this.open() || !s || !Number.isInteger(count) || count < 1 || count === s.form.points.length) return;
    let points = s.form.points.slice(0, count);
    const ctx = this.fmt();
    while (points.length < count) {
      const form: SetForm = { ...s.form, points };
      const at = nextPointAt(form, (f) => {
        const r = readAt(f, ctx);
        return r.ok ? r.value : null;
      });
      points = [...points, pointForm(at, s.form.radius, ctx)];
    }
    this.changeSet(set, (old) => ({ ...old, form: { ...old.form, points } }));
    this.apply();
  }

  /** Swaps the start and the end of a set's radius (linear: the two radii; points: mirrored along the chain). */
  reverse(set: number): void {
    const s = this.state.sets[set];
    if (!this.open() || !s || s.mode === "constant") return;
    this.changeSet(set, (old) => ({ ...old, form: reversedForm(old.form, old.mode, this.fmt()) }));
    this.apply();
  }

  /** A new set at the end, the one the next click chooses for. */
  addSet(): void {
    if (!this.open()) return;
    const fresh: SetState = { key: this.nextKey++, edges: [], mode: "constant", form: defaultSetForm(this.fmt()), errors: {} };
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
   * A click on an edge of the view, or on the fillet face made from one, chooses it for the active set or takes it out of the set that has it, with
   * its whole chain (edge-chain.ts). `shown` is what the view shows now: its edges and faces are translated to the body before the step.
   */
  pickEdge(ref: EntityRef, shown: readonly ShownBody[]): EdgePick {
    if (!this.open()) return "closed";
    const world = this.pickWorld();
    if (!world) return "notReady";
    const found = baseEdgeOf(ref, shown, world);
    if ("refusal" in found) return found.refusal;
    const click = edgeSetClick(this.state.sets, this.state.active, found.ref, world.base);
    if ("refusal" in click) return click.refusal === "otherBody" ? "otherBody" : "notEdge";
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
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: setsBody(this.state.sets), mode: s.mode };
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

  private attach(editor: FilletEditor, sets: SetState[], mode: "create" | "edit", baseReady: boolean, active: number): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, sets, active, baseReady };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.base = [];
    this.wantedEdge = null;
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** The set that rounds the edge an edit was opened for (its own name or the chain it belongs to) becomes the active one. */
  private chooseWantedSet(): void {
    const edge = this.wantedEdge;
    const world = this.pickWorld();
    const sets = this.state.sets;
    // The wish waits for a base that has the body (an answer without it, such as one that was replaced, changes nothing).
    if (edge === null || !world || !world.base.some((b) => b.id === setsBody(sets))) return;
    this.wantedEdge = null;
    // A set that names the edge (or a piece of it) itself; otherwise the set that names another edge of its chain.
    const named = sets.findIndex((s) => s.edges.some((e) => e.edge === edge || edge.startsWith(`${e.edge}#`)));
    if (named >= 0) {
      this.set({ active: named });
      return;
    }
    const body = setsBody(sets);
    const ref = body === null ? null : baseEdgeByName(body, edge, world);
    const holder = ref ? setOfChain(sets, ref, world.base) : -1;
    if (holder >= 0) this.set({ active: holder });
  }

  /** Asks the engine for the body as it was before the step (the rebuild stops before it), then lets the editor preview. */
  private async askForBase(editor: FilletEditor, featureId: string): Promise<void> {
    const r = await this.host.sync.setPreview({ build: (c) => ({ ...c, rollbackBefore: featureId }), features: [] });
    if (this.editor !== editor) return;
    if (r.kind === "done") {
      this.base = chainBodiesOf(r.value.message.bodies);
      this.set({ baseReady: true });
      this.chooseWantedSet();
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
    const reads = s.sets.map((set, i) => readSetForm(set.form, set.mode, { ...this.fmt(), ...(scope ? { scope: (key: FieldKey) => scope(s.featureId, i, key) } : {}) }));
    this.set({ sets: s.sets.map((set, i) => ({ ...set, errors: reads[i]!.errors })), failure: null });
    if (reads.some((r) => Object.keys(r.errors).length > 0)) {
      this.editor.pause();
      return;
    }
    const sets = s.sets.map<FilletSetDraft>((set, i) => {
      const read = reads[i]!;
      return { edges: set.edges, radius: read.radius!, ...(read.variable ? { variable: read.variable } : {}) };
    });
    // A deferred editor (an edit that waits for its base) keeps the values and previews when it is resumed.
    this.editor.set({ sets });
  }

  private set(patch: Partial<FilletState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("fillet");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}

/** A field the user has not typed in (it still shows what the program wrote). */
const untouched = (field: FieldForm): boolean => field.written !== null && field.written.text === field.text;

/** A copy of the radius for a field that follows it: its exact value while the radius shows what the program wrote, else only its text. */
const copyOf = (radius: FieldForm): FieldForm => (untouched(radius) ? radius : { text: radius.text, written: null });

/** The form for a course switched to: the fields of that course the user has not typed in take the set's radius. */
function followingRadius(form: SetForm, mode: RadiusMode): SetForm {
  if (mode === "linear" && untouched(form.end)) return { ...form, end: copyOf(form.radius) };
  if (mode === "points") return { ...form, points: form.points.map((p) => (untouched(p.radius) ? { ...p, radius: copyOf(form.radius) } : p)) };
  return form;
}

/** The form with one field's text changed. */
function withText(form: SetForm, key: FieldKey, text: string): SetForm {
  if (key === "radius" || key === "end") return { ...form, [key]: { ...form[key], text } };
  const m = /^point(\d+)\.(at|radius)$/.exec(key);
  if (!m) return form;
  const k = Number(m[1]);
  const part = m[2] as "at" | "radius";
  return { ...form, points: form.points.map((p, i) => (i === k ? { ...p, [part]: { ...p[part], text } } : p)) };
}
