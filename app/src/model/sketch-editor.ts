// Sketch editor: every change of an open sketch follows "solve first, then commit":
//   1. build the proposed sketch (current sketch plus the change),
//   2. solve it with sketch.solve,
//   3. solved: commit the change together with the solved positions as one undo step (the solved positions are
//      written back, so an under-defined sketch does not jump on the next change and undo restores exactly);
//      not solved (conflicting, redundant, unsolvable): nothing is committed, the outcome names the constraints.
// The document therefore never holds a sketch that was contradictory when it was committed.
//
// What a drawn shape puts into the sketch (its points, curves and constraints) is not decided here: every shape is a module in
// sketch-shapes/ (see sketch-shape.ts) that fills the Draft below; addShape runs it through the steps above. A change of what is there (trim,
// fillet, offset, move ...) is a module in sketch-modify/ (see sketch-modify.ts) that works on the same Draft, which can also replace and remove
// elements and rewrite references; modify runs it through the same steps.
//
// Edits run one after the other. Typing a dimension is a live preview through LatestOnly (latest value wins, stale
// answers are dropped) and never touches the document; Enter commits, Esc restores. The model is not rebuilt while
// the sketch is open (ModelSync.hold); finish() releases it.
//
// Formulas: a dimension value may be a formula ("d0 / 2", "Breite + 5 mm", Quantity.expression). Before a proposed sketch is solved,
// settleExpressions (document/expression-bindings.ts) calculates every formula of the document with the proposed sketch in it, so the
// dimensions of this sketch that follow the changed one are solved together with it and committed in the same undo step (the store
// calculates the other sketches and steps in the same commit). A change that would break a formula, or remove a value that formulas
// use, is refused with the reason in EditOutcome.binding.
//
// Dimension labels: the tools and the view work with absolute points (where the pointer is, where the number is drawn); the
// document keeps each label relative to the geometry it measures (document/dimension-label.ts), so a label follows its
// geometry through every move, drag, solve and typed value. The editor converts when a label is set (addDimension, moveLabel,
// the dimensions a shape adds through the draft) and the view is built with the label points on the solved geometry (sketch-view.ts).
//
// Every solve of the editor also asks for the closed regions (view.profiles, with their "determined" flag and
// outlines): sketch mode highlights the determined ones.
//
// One user action that needs several edits (a rectangle and the dimensions typed with it) runs inside an undo group
// (beginGroup, group): the edits stay separate commits with their own sketch steps, but the store makes them one undo step.
//
// Dragging a point (beginDrag, see drag-session.ts) is a live preview too, through its own LatestOnly lane. The
// document is touched once, by end().
//
// A sketch on a body face is solved with the frame and the projected edges of the face that the model's last rebuild worked out
// (SolvePlane, see sketch-frames.ts); they do not change while the sketch is open (they depend only on the steps before it). The
// projected geometry is fixed: new points are tied to it with ordinary constraints (a point snapped onto a projected corner gets a
// coincident constraint, one on a projected line or circle a pointOnCurve), it is never dragged and never removed.
import { EngineCommandError } from "../engine/errors.ts";
import type { Reply } from "../engine/client.ts";
import type { CurveCuts, CurveOp, CurveOpCuts, CurveOpOffsetApprox, OffsetSpline, ProjectedGeometry, SketchSolveResult, StepStatus } from "../engine/generated/protocol.ts";
import type { WatchdogClock } from "../engine/watchdog.ts";
import type { DocumentStore, UndoGroup } from "../document/store.ts";
import {
  isDimension,
  isPositiveDimension,
  isProjectedId,
  SKETCH_ORIGIN,
  type ConstraintKind,
  type Dimension,
  type DimensionKind,
  type GeometricConstraint,
  type HalfCubeDocument,
  type IdKind,
  type ProjectionSource,
  type Quantity,
  type Scalar,
  type SketchConstraint,
  type SketchData,
  type SketchFeature,
  type SketchPattern,
  type SketchPoint,
  type SketchProjection,
  type SketchSpline,
  type SketchStep,
  type SketchText,
  type Vec2,
} from "../document/types.ts";
import { angleSectorAt } from "../document/angle-sector.ts";
import { dimensionSlotId, refusalMessage, removalRefusal, removedDimensionSlots, settleExpressions, type BindingRefusal } from "../document/expression-bindings.ts";
import { withCarriedRegions } from "../document/region-carry.ts";
import { isShapeStep, nextShapeNumber, numberShapes } from "../document/shape-names.ts";
import { curveElements, OPTIONAL_LISTS } from "../document/sketch-elements.ts";
import { geometryOf, labelPlacement, measuredSegment, type LabelGeometry } from "../document/dimension-label.ts";
import { formulaUses, type FormulaUses } from "./curve-rewrite.ts";
import { MAX_POLYGON_SIDES, MIN_POLYGON_SIDES } from "./arc-math.ts";
import { checkBundleConstraint } from "./constraint-check.ts";
import { sketchFeature, withSketch } from "./doc-edit.ts";
import { DragSession } from "./drag-session.ts";
import type { ConstraintProposal, CurveOpsOutcome, EditOutcome, LineOptions, PointInput, ProposeOutcome, SketchDrag, SketchEditor, SketchView } from "./editors.ts";
import { SKETCH_SOLVE_TIMEOUT_MS, type EngineLink } from "./engine-link.ts";
import { LatestOnly } from "./latest-only.ts";
import { applySolved, sketchViewOf } from "./sketch-view.ts";
import { MAX_MODEL_EXTENT_MM, sketchLimitFindings } from "../document/model-limits.ts";
import { EMPTY_PROJECTED, originSketchFrame, type SolvePlane } from "./sketch-frames.ts";
import { alreadyThere, withForeignCurves, type ForeignSource } from "./sketch-foreign.ts";
import { isProjectedReferenceCurve } from "./projected-references.ts";
import { addSources, constraintsOn, hasGeometryOf, idsOfSource, modeFor, projectionOf, projectionRefusal, isRational, projectionsOf, removeSourceAt, sameProjections, sourceBody, sourceIndex, unlinkSource, withoutProjected, withProjections, type ProjectionTool } from "./sketch-projections.ts";
import { isOriginPlane, planeNeedsFrame } from "../document/sketch-plane.ts";
import { meshBodyIds } from "../document/analysis-resolve.ts";
import { documentRefusal } from "../document/value-refusal.ts";
import { LinkedPartLocked } from "../document/link-lock.ts";
import { withLineType, type LineType } from "./sketch-linetype.ts";
import { normalizeSketch } from "./sketch-normalize.ts";
import { removeElements } from "./sketch-removal.ts";
import {
  elementIdsOf,
  joinStepMembers,
  MalformedInput,
  mergeNotes,
  replaceElement,
  rewriteRefs,
  sameElements,
  type ModifyDraft,
  type ModifyId,
  type ModifyInputs,
  type ModifyModule,
  type ModifyNote,
  type RefMap,
  type Replaceable,
} from "./sketch-modify.ts";
import { modifyModule } from "./sketch-modify-registry.ts";
import "./sketch-count-rebuild.ts";
import { Invalid, invalidParts, type ShapeCurveOptions, type ShapeId, type ShapeInputs, type ShapeModule } from "./sketch-shape.ts";
import { removalHooks, shapeModule, shapeNormalizers } from "./sketch-shape-registry.ts";

export interface SketchEditorDeps {
  link: EngineLink;
  store: DocumentStore;
  clock?: WatchdogClock;
  /** Where addShape finds the module of a shape: the registry of sketch-shapes/ unless a test brings shapes of its own. */
  shapes?: (id: string) => ShapeModule | undefined;
  /** Where modify finds the module of a modification: the registry of sketch-modify/ unless a test brings modules of its own. */
  modifiers?: (id: string) => ModifyModule | undefined;
  /** How the projections of the sketch are worked out (the model asks the engine); absent: the editor cannot change them. */
  projections?: ProjectionHost;
}

/**
 * How the editor learns what the projections of its sketch give: nothing is rebuilt while a sketch is open, so the model asks the engine
 * once for the document as build makes it from the committed one (shown as the model's preview) and gives the sketch's step state.
 */
export interface ProjectionHost {
  /** The step state of the sketch featureId in that rebuild; null when no answer could be had (the document kept changing). Rejects when the engine fails. */
  stepFor(featureId: string, build: (committed: HalfCubeDocument) => HalfCubeDocument): Promise<StepStatus | null>;
}

type Solve = Reply<"sketch.solve">;

/** Result of building a proposed sketch: the new sketch, or why the edit is not possible. */
/**
 * What an edit builds: the proposed sketch (with, for a modification, the check after solving and the notes for the user), or the refusal.
 * verify throws Invalid when the solved sketch is not what was asked for; nothing is committed then. explain: the id of the constraint or dimension the edit
 * adds; when the engine refuses the sketch as redundant or conflicting, it names the other constraints that take part (sketch.solve explain).
 */
type Build = { sketch: SketchData; verify?: (asked: SketchData, solved: SketchData) => void; notes?: readonly ModifyNote[]; explain?: string } | { invalid: string; binding?: BindingRefusal };

/** The "invalid" outcome of a refusal: its message, its code and numbers, and whether the input itself was malformed (MalformedInput). */
function invalidOutcome(e: Invalid): EditOutcome {
  return { ok: false, reason: "invalid", message: e.message, ...invalidParts(e), ...(e instanceof MalformedInput ? { malformed: true as const } : {}) };
}

function engineError(e: unknown): EditOutcome {
  return { ok: false, reason: "engine", error: e instanceof Error ? e : new Error(String(e)) };
}

function rejected(r: SketchSolveResult): EditOutcome {
  return {
    ok: false,
    reason: "rejected",
    problem: r.problem ?? {
      code: r.status === "redundant" ? "sketch_redundant" : r.status === "conflicting" ? "sketch_conflicting" : "sketch_unsolvable",
      message: `The sketch was not solved (status ${r.status}).`,
    },
    conflicting: r.conflicting,
    redundant: r.redundant,
    ...(r.explained && r.explained.length > 0 ? { explained: r.explained } : {}),
  };
}

export { applySolved, sketchViewOf, removeElements };

export class SketchEditorImpl implements SketchEditor {
  readonly sketchId: string;
  private view: SketchView;
  /** View of the committed sketch, restored by cancelPreview(). */
  private committedView: SketchView;
  /** The sketch of the document that the committed view was made from (to notice undo and redo). */
  private basis: SketchData;
  /**
   * The solved form of the basis, while the document still holds the older points of it: a formula that followed a changed parameter (a
   * dimension, the spacing of a pattern) changes the numbers of a sketch without touching its points, and the view shows what the solver
   * makes of them. Every edit, drag and measurement starts from this sketch, so the geometry they work on is the geometry the user sees;
   * the document keeps its points until an edit commits the solved sketch (opening a sketch alone changes nothing and costs no undo step).
   * Null: the document's sketch is the solved one.
   */
  private shown: SketchData | null = null;
  private readonly listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly preview: LatestOnly<SketchData, Solve>;
  private lastPreview: { id: string; value: Quantity } | null = null;
  private readonly cleanup: (() => void)[] = [];
  private finished = false;
  private readonly deps: SketchEditorDeps;
  private readonly release: () => void;
  /** The drag in progress, if any; other edits answer invalid while it runs. */
  private activeDrag: DragSession | null = null;
  /** The undo group this editor opened and has not closed yet (finish() closes it). */
  private editGroup: UndoGroup | null = null;
  /**
   * What every sketch.solve carries besides the sketch: the frame of a face or construction plane, and the projected geometry (the face's
   * edges and what the projections give); nothing for an origin plane without projections. It changes when the projections do.
   */
  private plane: SolvePlane;
  /** The projections of the sketch the projected geometry of plane belongs to (to notice when undo or redo changes them). */
  private basisProjections: readonly SketchProjection[] | undefined;

  private constructor(deps: SketchEditorDeps, feature: SketchFeature, view: SketchView, release: () => void, plane: SolvePlane) {
    this.deps = deps;
    this.release = release;
    this.plane = plane;
    this.basisProjections = feature.projections;
    this.sketchId = feature.id;
    this.basis = feature.sketch;
    this.view = view;
    this.committedView = view;
    this.preview = new LatestOnly<SketchData, Solve>({
      clock: deps.clock,
      send: (sketch) => this.request(sketch),
      cancel: (id) => deps.link.cancel(id),
    });
    this.cleanup.push(deps.store.subscribe(() => this.onDocumentChange()));
    this.cleanup.push(
      deps.link.onReady(() => {
        // A restarted engine: the open preview is sent again; the committed view needs nothing.
        if (this.lastPreview) this.previewDimension(this.lastPreview.id, this.lastPreview.value);
      }),
    );
  }

  /**
   * Opens the sketch: one solve with diagnosis for the element states. release is called by finish(). plane: the frame and projected
   * geometry of a sketch on a body face (from the model's last rebuild); nothing for an origin plane.
   */
  static async open(deps: SketchEditorDeps, sketchId: string, release: () => void, plane: SolvePlane = {}): Promise<SketchEditorImpl> {
    const feature = sketchFeature(deps.store.getSnapshot(), sketchId);
    if (!feature) {
      release();
      throw new Error(`The document has no sketch "${sketchId}".`);
    }
    let reply: Solve;
    try {
      reply = await deps.link.request(
        { type: "sketch.solve", sketch: feature.sketch, plane: feature.plane, ...plane, diagnose: true, profiles: true },
        { timeoutMs: SKETCH_SOLVE_TIMEOUT_MS },
      ).reply;
    } catch (e) {
      release();
      throw e;
    }
    // The sketch as the solver has it: the points a document keeps are where the last edit left them, and a formula that followed a changed
    // parameter (a dimension, the spacing of a pattern) has moved the numbers since, so what is shown is the solved result.
    const shown = reply.message.status === "solved" ? applySolved(feature.sketch, reply.message) : feature.sketch;
    const view = sketchViewOf(feature, shown, reply.message, false, reply.payload, undefined, plane.projected ?? null);
    const editor = new SketchEditorImpl(deps, feature, view, release, plane);
    editor.shown = shown === feature.sketch ? null : shown;
    return editor;
  }

  getView = (): SketchView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  // ------------------------------------------------------------------------------------------------ edits

  /**
   * Adds one shape through its module (model/sketch-shapes): the module fills a draft, the editor records the step, solves and
   * commits. An id no module registers is answered as an invalid edit.
   */
  addShape<K extends ShapeId>(id: K, input: ShapeInputs[K]): Promise<EditOutcome> {
    return this.edit((s) => {
      const shape = this.deps.shapes ? this.deps.shapes(id) : shapeModule(id);
      if (!shape) throw new Invalid(`The sketch has no shape "${id}".`);
      const draft = new Draft(s, this.deps.store, this.sketchId, this.projected);
      shape.build(draft, input);
      return { sketch: draft.finish(shape.step) };
    });
  }

  /**
   * Changes the sketch through a modification module (model/sketch-modify/): the module works on a draft that may also replace and remove
   * elements and rewrite references; the editor records the module's step (none for a module without one), refuses a result that would take away
   * a value formulas use (the same refusal as remove), solves the result and commits it as one undo step. An id no module registers is answered as
   * an invalid edit; so is a module that refuses (it throws Invalid), and then the sketch stays as it was.
   */
  modify<K extends ModifyId>(id: K, input: ModifyInputs[K]): Promise<EditOutcome> {
    return this.edit((s) => {
      const module = (this.deps.modifiers ? this.deps.modifiers(id) : modifyModule(id)) as ModifyModule<K> | undefined;
      if (!module) throw new Invalid(`The sketch has no modification "${String(id)}".`);
      const draft = new Draft(s, this.deps.store, this.sketchId, this.projected);
      // A module throws Invalid for a refusal and MalformedInput for an input only a command or a script sends (the command answers invalid
      // parameters). A plain Error is a broken invariant of the program: it is not blamed on the input and is answered as the failure it is (serial).
      const result = module.apply(draft, input);
      // Only what the user knew before the change is named (a constraint the modification made itself and took away again is no loss).
      const known = new Set(s.constraints.map((c) => c.id));
      const notes = mergeNotes((result?.notes ?? []).map((n) => (n.kind === "dropped" ? { ...n, items: n.items.filter((i) => known.has(i.id)) } : n)));
      const verify = module.verify ? (asked: SketchData, solved: SketchData) => module.verify!({ before: s, asked, solved }, input) : undefined;
      let next: SketchData;
      if (module.step) {
        next = draft.finish(module.step);
      } else {
        // No step of its own (move, scale): a module that changed nothing leaves the sketch as it is, and no empty list of steps is written.
        next = draft.finishWithoutStep();
        if (sameElements(s, next)) return { sketch: s };
        if (next.steps?.length === 0 && s.steps === undefined) {
          const { steps: _none, ...rest } = next;
          next = rest;
        }
      }
      // A dimension that formulas of other values use stays: those formulas would lose a name (as when it is deleted).
      const gone = removedDimensionSlots(this.sketchId, s.constraints.filter(isDimension), next.constraints);
      const refusal = gone.length > 0 ? removalRefusal(this.deps.store.getSnapshot(), gone) : null;
      return refusal ? { invalid: refusalMessage(refusal), binding: refusal } : { sketch: next, ...(verify ? { verify } : {}), ...(notes.length > 0 ? { notes } : {}) };
    });
  }

  curveOps(op: CurveOpCuts): Promise<CurveOpsOutcome<CurveCuts[]>>;
  curveOps(op: CurveOpOffsetApprox): Promise<CurveOpsOutcome<OffsetSpline>>;
  async curveOps(op: CurveOp): Promise<CurveOpsOutcome<CurveCuts[] | OffsetSpline>> {
    if (this.finished) return { ok: false, reason: "engine", error: new Error("The sketch editor is finished.") };
    // After the edits that are running: the answer describes the sketch the user sees, which the edits are about to change.
    await this.queue.catch(() => undefined);
    try {
      const reply = await this.deps.link.request(
        { type: "sketch.curveOps", sketch: this.workBasis(), ...(this.projected ? { projected: this.projected } : {}), op },
        { timeoutMs: SKETCH_SOLVE_TIMEOUT_MS },
      ).reply;
      const m = reply.message;
      if (m.problem) return { ok: false, reason: "problem", problem: m.problem };
      const value = op.op === "cuts" ? m.cuts : m.offset;
      if (value === undefined) return { ok: false, reason: "engine", error: new Error(`The engine answered sketch.curveOps (${op.op}) with neither a result nor a problem.`) };
      return { ok: true, value };
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e));
      // A limit the engine refused at is no failure of the engine: it answers the same until the sketch changes, and the tools word it with its numbers.
      if (e instanceof EngineCommandError && e.code === "limit_exceeded" && e.limit) return { ok: false, reason: "limit", limit: e.limit, error };
      return { ok: false, reason: "engine", error };
    }
  }

  addLine(a: PointInput, b: PointInput, opts: LineOptions = {}): Promise<EditOutcome> {
    return this.addShape("line", { a, b, opts });
  }

  addRectangle(corner1: PointInput, corner2: PointInput): Promise<EditOutcome> {
    return this.addShape("rectangle", { corner1, corner2 });
  }

  addCircle(center: PointInput, diameter: Quantity, opts: { construction?: boolean } = {}): Promise<EditOutcome> {
    return this.addShape("circle", { center, diameter, ...(opts.construction !== undefined ? { construction: opts.construction } : {}) });
  }

  addConstraint(kind: ConstraintKind, refs: string[], opts: { explain?: boolean } = {}): Promise<EditOutcome> {
    return this.edit((s) => {
      const draft = new Draft(s, this.deps.store, this.sketchId, this.projected);
      for (const r of refs) draft.requireRef(r);
      const id = draft.constraint(kind, refs);
      return { sketch: draft.finish("constraint"), ...(opts.explain === false ? {} : { explain: id }) };
    });
  }

  changeConstraints(change: { remove: readonly string[]; add: readonly ConstraintProposal[]; explain?: number }): Promise<EditOutcome> {
    // Same shape as propose(): the removals and the additions go into one draft, so the engine judges the sketch as it will be and a refusal
    // leaves the document untouched (a remove followed by an add would commit the removal first).
    return this.edit((s) => {
      const draft = new Draft(s, this.deps.store, this.sketchId, this.projected);
      if (change.remove.length > 0) draft.remove(change.remove);
      const ids: string[] = [];
      for (const p of change.add) {
        for (const r of p.refs) draft.requireRef(r);
        ids.push(draft.constraint(p.kind, p.refs));
      }
      const next = ids.length > 0 ? draft.finish("constraint") : draft.finishWithoutStep();
      // A dimension that formulas use stays (see remove()).
      const gone = removedDimensionSlots(this.sketchId, s.constraints.filter(isDimension), next.constraints);
      const refusal = gone.length > 0 ? removalRefusal(this.deps.store.getSnapshot(), gone) : null;
      if (refusal) return { invalid: refusalMessage(refusal), binding: refusal };
      const explain = change.explain !== undefined ? ids[change.explain] : undefined;
      return { sketch: next, ...(explain !== undefined ? { explain } : {}) };
    });
  }

  async propose(proposals: readonly ConstraintProposal[]): Promise<ProposeOutcome> {
    if (proposals.length === 0) return { ok: true, added: [], dropped: [], proposalsCut: false };
    // What the engine said besides the outcome of the edit (serial hands back only that).
    const report: { ids: string[]; answer: SketchSolveResult | null } = { ids: [], answer: null };
    const done = await this.serial(async () => {
      const feature = this.current();
      const base = this.workBasis();
      const draft = new Draft(base, this.deps.store, this.sketchId, this.projected);
      const ids: string[] = [];
      try {
        for (const p of proposals) {
          for (const r of p.refs) draft.requireRef(r);
          ids.push(draft.constraint(p.kind, p.refs));
        }
      } catch (e) {
        if (e instanceof Invalid) return invalidOutcome(e);
        throw e;
      }
      const { outcome, answer } = await this.solveWith(feature, draft.finish("constraint"), { proposals: ids });
      report.ids = ids;
      report.answer = answer ?? null;
      return outcome;
    });
    if (!done.ok) return done;
    const { ids, answer } = report;
    const dropped = new Set(answer?.dropped ?? []);
    return {
      ok: true,
      added: ids.filter((id) => !dropped.has(id)),
      dropped: proposals.filter((_, i) => dropped.has(ids[i]!)),
      proposalsCut: answer?.proposalsCut === true,
    };
  }

  addDimension(kind: DimensionKind, refs: string[], value: Quantity | null, label: Vec2, opts: { driving?: boolean; explain?: boolean } = {}): Promise<EditOutcome> {
    const driving = opts.driving ?? true;
    return this.serial(async () => {
      const current = this.current();
      const base = this.workBasis();
      const draft = new Draft(base, this.deps.store, this.sketchId, this.projected);
      let ordered = [...refs];
      let q = value;
      let reverse: boolean[] | undefined;
      try {
        refuseReferenceOffset(kind, driving);
        for (const r of ordered) draft.requireRef(r);
        if (kind === "angle" && ordered.length === 2) {
          // Which of the four angles between the two lines: the one in the sector the label lies in.
          const sector = angleSectorAt(ordered, [label.x, label.y], draft.geometry());
          if (!sector) throw new Invalid("The two lines run parallel: they have no angle.", "dimensionParallel");
          ordered = sector.refs;
          reverse = sector.reverse;
        }
        if (kind === "distance" && ordered.length === 2) {
          const segment = measuredSegment(ordered, draft.geometry());
          if (!segment) throw new Invalid("There is nothing to measure between these two: the distance has no direction.", "dimensionNoDirection");
          if (segment.crossing) throw new Invalid("The two circles cross: there is no gap between them to measure.", "circlesCross");
        }
        if (q === null) {
          // Measure first: the same dimension as a reference dimension, which never moves anything.
          const probe = new Draft(base, this.deps.store, this.sketchId, this.projected, false);
          const probeId = "d0";
          probe.sketch.constraints.push({ id: probeId, kind, refs: ordered, value: unitFor(kind, 1), driving: false, label: { x: 0, y: 0 }, ...(reverse ? { reverse } : {}) }); // the engine does not read labels
          const measured = await this.solveRaw(current, probe.sketch, false);
          const m = measured.message.reference[probeId];
          if (measured.message.status !== "solved" || m === undefined) return rejected(measured.message);
          q = unitFor(kind, m);
        }
        // A value that comes from a formula keeps its sign: turning it round would make the value differ from the formula.
        if ((kind === "distanceX" || kind === "distanceY") && q.value < 0 && q.expression === undefined) {
          // The sign carries the direction: keep the typed size positive by naming the points the other way round.
          ordered = [...ordered].reverse();
          q = { ...q, value: -q.value };
        }
        checkValue(kind, q, reverse !== undefined);
      } catch (e) {
        if (e instanceof Invalid) return { ok: false, reason: "invalid", message: e.message, ...invalidParts(e) } as const;
        return engineError(e);
      }
      const id = draft.id("d");
      draft.sketch.constraints.push({
        id, kind, refs: ordered, value: q, driving, number: this.deps.store.newParameterNumber(),
        label: labelPlacement(kind, ordered, label, draft.geometry(), reverse),
        ...(reverse ? { reverse } : {}),
      });
      return this.solveAndCommit(current, draft.finish("dimension"), undefined, opts.explain === false ? undefined : id);
    });
  }

  previewDimension(id: string, value: Quantity): void {
    if (this.finished) return;
    const base = this.workBasis();
    const d = base.constraints.find((c): c is Dimension => c.id === id && isDimension(c));
    if (!d || !d.driving) return;
    try {
      checkValue(d.kind, value, d.reverse !== undefined);
    } catch {
      return; // not a valid intermediate value: the sketch stays where it was
    }
    // The dimensions of this sketch that follow the typed one move with it in the preview.
    const settled = this.settle(withDimensionValue(base, id, value));
    if (!settled.ok) return; // the commit says why
    this.lastPreview = { id, value };
    const sketch = settled.sketch;
    const feature = this.current();
    void this.preview.submit(sketch).then((r) => {
      if (r.kind !== "done" || this.lastPreview === null) return;
      const m = r.value.message;
      if (m.status === "solved") {
        this.setView(sketchViewOf(feature, applySolved(sketch, m), m, true, r.value.payload, undefined, this.projected));
      } else {
        // Keep the last shown geometry; show why this value does not work.
        this.setView({ ...this.view, status: m.status, ...(m.problem ? { problem: m.problem } : {}), preview: true });
      }
    });
  }

  cancelPreview(): void {
    this.lastPreview = null;
    this.preview.reset();
    this.setView(this.committedView);
  }

  setDimension(id: string, value: Quantity): Promise<EditOutcome> {
    return this.edit((s) => {
      const d = s.constraints.find((c): c is Dimension => c.id === id && isDimension(c));
      if (!d) throw new Invalid(`The sketch has no dimension "${id}".`, "noSuchDimension");
      checkValue(d.kind, value, d.reverse !== undefined);
      return { sketch: withDimensionValue(s, id, value) };
    });
  }

  setDriving(id: string, driving: boolean): Promise<EditOutcome> {
    return this.edit((s) => {
      const d = s.constraints.find((c): c is Dimension => c.id === id && isDimension(c));
      if (!d) throw new Invalid(`The sketch has no dimension "${id}".`, "noSuchDimension");
      if (d.driving === driving) return { sketch: s };
      refuseReferenceOffset(d.kind, driving);
      if (!driving) {
        // A dimension that formulas use cannot stop being a driving dimension: its name would go.
        const refusal = removalRefusal(this.deps.store.getSnapshot(), [dimensionSlotId(this.sketchId, id)]);
        if (refusal) return { invalid: refusalMessage(refusal), binding: refusal };
      }
      // A reference dimension that becomes driving takes the measured value, so nothing moves. A reference dimension only measures: it keeps
      // the number it had without the formula.
      const measured = this.committedView.dimensions.find((x) => x.id === id)?.measured;
      const value = driving && measured !== undefined ? unitFor(d.kind, measured) : plainQuantity(d.value);
      return { sketch: replaceConstraint(s, { ...d, driving, value }) };
    });
  }

  previewLabel(id: string, label: Vec2): void {
    if (this.finished || this.activeDrag) return;
    const committed = this.committedView;
    if (!committed.dimensions.some((x) => x.id === id)) return;
    // Display only, like moveLabel: the geometry is the committed one and the engine never reads a label.
    this.setView({ ...committed, dimensions: committed.dimensions.map((x) => (x.id === id ? { ...x, label } : x)) });
  }

  moveLabel(id: string, label: Vec2): Promise<EditOutcome> {
    return this.serial(async () => {
      const base = this.workBasis();
      const d = base.constraints.find((c): c is Dimension => c.id === id && isDimension(c));
      if (!d) return { ok: false, reason: "invalid", message: `The sketch has no dimension "${id}".`, code: "noSuchDimension" } as const;
      // The label is display only; the engine does not read it, so no solve is needed.
      const sketch = replaceConstraint(base, { ...d, label: labelPlacement(d.kind, d.refs, label, geometryOf({ ...base, projected: this.projected }), d.reverse) });
      this.basis = sketch;
      this.shown = null;
      this.deps.store.commit((doc) => withSketch(doc, this.sketchId, sketch));
      const view: SketchView = {
        ...this.committedView,
        dimensions: this.committedView.dimensions.map((x) => (x.id === id ? { ...x, label } : x)),
      };
      this.committedView = view;
      this.setView(view);
      return { ok: true } as const;
    });
  }

  remove(ids: string[]): Promise<EditOutcome> {
    // Projected geometry belongs to the face, not to the sketch: it is never removed (constraints on it are, like any element).
    return this.edit((s) => {
      const next = removeElements(s, new Set(ids.filter((id) => !isProjectedId(id))), removalHooks);
      // A dimension that formulas of other values use (or the removal takes with a line or circle) stays: those formulas would lose a name.
      const gone = removedDimensionSlots(this.sketchId, s.constraints.filter(isDimension), next.constraints);
      const refusal = gone.length > 0 ? removalRefusal(this.deps.store.getSnapshot(), gone) : null;
      return refusal ? { invalid: refusalMessage(refusal), binding: refusal } : { sketch: next };
    });
  }

  setLineType(ids: string[], type: LineType): Promise<EditOutcome> {
    return this.edit((s) => ({ sketch: withLineType(s, ids, type) }));
  }

  beginDrag(pointIds: string[]): SketchDrag {
    const refuse = (message: string, code?: "editorFinished" | "dragRunning" | "dragProjected"): SketchDrag => ({
      moveTo: () => undefined,
      end: () => Promise.resolve({ ok: false, reason: "invalid", message, ...(code ? { code } : {}) }),
      cancel: () => undefined,
    });
    if (this.finished) return refuse("The sketch editor is finished.", "editorFinished");
    if (this.activeDrag) return refuse("Another drag is still in progress.", "dragRunning");
    if (pointIds.length === 0) return refuse("A drag needs at least one point.");
    const known = new Set(this.basis.points.map((p) => p.id));
    for (const id of pointIds) {
      if (isProjectedId(id)) return refuse(`"${id}" is projected geometry (an edge of the face the sketch lies on or what a projection brought in); it is fixed and cannot be dragged.`, "dragProjected");
      if (!known.has(id)) return refuse(`The sketch has no point "${id}".`);
    }
    if (new Set(pointIds).size !== pointIds.length) return refuse("A point can only be dragged once.");
    // A pending dimension preview is dropped: the drag starts from the committed sketch.
    this.lastPreview = null;
    this.preview.reset();
    this.setView(this.committedView);
    const session = new DragSession({
      link: this.deps.link,
      clock: this.deps.clock,
      feature: () => this.current(),
      plane: this.plane,
      basis: this.workBasis(),
      pointIds,
      // The engine leaves the facts of what is still free out of drag steps: the ones of the committed sketch stay while it runs.
      show: (view) => this.setView({ ...view, freedom: this.committedView.freedom }),
      commit: (solved) => this.endDrag(solved),
      restore: () => this.setView(this.committedView),
      done: () => {
        this.activeDrag = null;
      },
    });
    this.activeDrag = session;
    return session;
  }

  /** end() of a drag: one solve with states and regions, then one undo step; nothing when no point moved. */
  private endDrag(sketch: SketchData | null): Promise<EditOutcome> {
    return this.serial(async () => {
      if (sketch === null || sketch === this.workBasis()) {
        this.setView(this.committedView);
        return { ok: true } as const;
      }
      return this.solveAndCommit(this.current(), sketch);
    }, true);
  }

  /**
   * "Projizieren" and "Schnittmenge": brings the sources into the sketch as fixed geometry (model/sketch-projections.ts, addSources), as ONE
   * undo step. The engine works out what they give before anything is committed: a body made at or after the sketch (projectLate), a mesh body (projectMesh), a source
   * that gives nothing new (projectNothing), or a sketch the engine refuses with them (too much projected geometry) changes nothing. A source
   * projected already in the same way is left alone.
   */
  project(tool: ProjectionTool, sources: readonly ProjectionSource[]): Promise<EditOutcome> {
    return this.serial(async () => {
      const host = this.deps.projections;
      if (!host) return engineError(new Error("This sketch editor cannot work out projections (no engine side)."));
      const feature = this.current();
      const doc = this.deps.store.getSnapshot();
      for (const source of sources) {
        const refusal = projectionRefusal(doc, this.sketchId, source);
        if (refusal) throw new Invalid(`The body "${sourceBody(source)}" ${refusal === "projectMesh" ? "is a mesh body without exact edges and faces" : "is not made by a step before the sketch"}.`, refusal);
      }
      const before = projectionsOf(feature);
      const next = addSources(before, tool, sources);
      if (next === before) return { ok: true } as const;
      const step = await host.stepFor(this.sketchId, (committed) => withProjections(committed, this.sketchId, next));
      if (!step) return engineError(new Error("The model kept changing; the projection was not worked out."));
      if (step.state === "error" && step.problem) {
        this.restorePreview();
        return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] } as const;
      }
      const projected = step.projected ?? EMPTY_PROJECTED;
      for (const source of sources) {
        const at = sourceIndex(next, modeFor(tool, source), source);
        if (at && !sourceIndex(before, modeFor(tool, source), source) && !hasGeometryOf(projected, at.projection, at.source)) {
          this.restorePreview();
          throw new Invalid("The projection gives nothing new in the sketch: it does not meet the sketch plane or is in the sketch already.", "projectNothing");
        }
      }
      this.basisProjections = next;
      this.deps.store.commit((d) => withProjections(d, this.sketchId, next));
      this.plane = this.planeWith(feature, projected, next);
      await this.showDocumentSketch(this.current());
      return { ok: true } as const;
    });
  }

  copyForeign(source: ForeignSource): Promise<EditOutcome> {
    return this.serial(async () => {
      const host = this.deps.projections;
      if (!host) return engineError(new Error("This sketch editor cannot work out projections (no engine side)."));
      const feature = this.current();
      if (meshBodyIds(this.deps.store.getSnapshot()).has(source.body)) throw new Invalid(`The body "${source.body}" is a mesh body without exact edges and faces.`, "projectMesh");
      const frame = isOriginPlane(feature.plane) ? originSketchFrame(feature.plane.plane) : this.plane.frame;
      if (!frame) return engineError(new Error("The plane of the sketch is not built in the shown model."));
      const trial = withForeignCurves(this.deps.store.getSnapshot(), source, frame);
      if (!trial) return engineError(new Error(`The document has no body "${source.body}".`));
      const step = await host.stepFor(trial.step, () => trial.doc);
      this.restorePreview();
      if (!step) return engineError(new Error("The model kept changing; nothing was copied."));
      if (step.state === "error" && step.problem) return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] } as const;
      const curves = step.projected ?? EMPTY_PROJECTED;
      const base = this.workBasis();
      if (!hasGeometryOf(curves, 0, 0) || alreadyThere(base, curves)) throw new Invalid("The copy gives nothing new in the sketch.", "projectNothing");
      if (curves.splines?.some(isRational)) throw new Invalid("A rational spline has no exact form as own geometry of the sketch.", "copyRational");
      const draft = new Draft(base, this.deps.store, this.sketchId, this.projected);
      unlinkSource(draft, curves, 0, 0);
      return (await this.solveWith(feature, draft.finish("copy"), {})).outcome;
    });
  }

  /**
   * "Verknüpfung lösen": everything the source of the projected element id brought in becomes own geometry of the sketch, held by fix
   * constraints, and the source leaves the projections; constraints that named it name the copies (model/sketch-projections.ts,
   * unlinkSource). ONE undo step. An edge or corner of the face the sketch lies on is no projection (unlinkNotLinked).
   */
  unlinkProjected(id: string): Promise<EditOutcome> {
    return this.serial(async () => {
      const feature = this.current();
      const projected = this.projected;
      const origin = projectionOf(projected, id);
      if (!projected || !origin) throw new Invalid(`"${id}" came from no projection of the sketch; only what a projection brought in can be unlinked.`, "unlinkNotLinked");
      const draft = new Draft(this.workBasis(), this.deps.store, this.sketchId, projected);
      const unlinked = unlinkSource(draft, projected, origin.projection, origin.source);
      const sketch = draft.finish("copy");
      const projections = removeSourceAt(projectionsOf(feature), origin.projection, origin.source);
      const before = this.plane;
      // Solved with what stays projected; the engine names the rest again (with the new indices) once the change is committed.
      this.plane = this.planeWith(feature, unlinked.projected, projections);
      const out = await this.solveWith(feature, sketch, { projections });
      if (!out.outcome.ok) {
        this.plane = before;
        return out.outcome;
      }
      await this.refreshProjected(this.current());
      await this.showDocumentSketch(this.current());
      return out.outcome;
    });
  }

  /**
   * "Projektion entfernen": the projection source of the projected element id leaves the projections, so nothing it brought in is worked
   * out any more, and the constraints and dimensions that named what goes with it go too, as with a removed curve (model/sketch-projections.ts,
   * idsOfSource). ONE undo step. Refused (nothing changes): an element that came from no projection, an edge or corner of the face the
   * sketch lies on (removeNotProjected), and a dimension among those that formulas use (the binding refusal of remove).
   */
  removeProjected(id: string): Promise<EditOutcome> {
    return this.serial(async () => {
      const feature = this.current();
      const projected = this.projected;
      const origin = projectionOf(projected, id);
      if (!projected || !origin) throw new Invalid(`"${id}" came from no projection of the sketch; only what a projection brought in can be removed.`, "removeNotProjected");
      const leaving = idsOfSource(projected, origin.projection, origin.source);
      const base = this.workBasis();
      const sketch = withoutConstraints(base, constraintsOn(base, leaving));
      const gone = removedDimensionSlots(this.sketchId, base.constraints.filter(isDimension), sketch.constraints);
      const refusal = gone.length > 0 ? removalRefusal(this.deps.store.getSnapshot(), gone) : null;
      if (refusal) return { ok: false, reason: "invalid", message: refusalMessage(refusal), binding: refusal } as const;
      const projections = removeSourceAt(projectionsOf(feature), origin.projection, origin.source);
      const before = this.plane;
      // Solved without what goes; the engine names the rest again (with the new indices) once the change is committed.
      this.plane = this.planeWith(feature, withoutProjected(projected, leaving), projections);
      const out = await this.solveWith(feature, sketch, { projections });
      if (!out.outcome.ok) {
        this.plane = before;
        return out.outcome;
      }
      await this.refreshProjected(this.current());
      await this.showDocumentSketch(this.current());
      return out.outcome;
    });
  }

  get grouping(): boolean {
    return this.deps.store.grouping;
  }

  beginGroup(): UndoGroup {
    if (this.finished) throw new Error("The sketch editor is finished.");
    const group = this.deps.store.beginGroup();
    this.editGroup = group;
    return group;
  }

  async group<T>(action: () => Promise<T>): Promise<T> {
    const group = this.beginGroup();
    try {
      return await action();
    } finally {
      group.close();
    }
  }

  async finish(): Promise<void> {
    if (this.finished) return;
    await this.queue.catch(() => undefined);
    this.finished = true;
    this.editGroup?.close();
    this.editGroup = null;
    this.lastPreview = null;
    this.preview.reset();
    this.activeDrag?.abort();
    for (const c of this.cleanup.splice(0)) c();
    this.release();
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** What sketch.solve carries for the sketch with this projected geometry and these projections. */
  private planeWith(feature: SketchFeature, projected: ProjectedGeometry, projections: readonly SketchProjection[]): SolvePlane {
    if (planeNeedsFrame(feature.plane)) return { ...this.plane, projected };
    return projections.length > 0 ? { projected } : {};
  }

  /** Asks the engine what the projections of the committed sketch give now and solves with that from here on (unchanged when it cannot say). */
  private async refreshProjected(feature: SketchFeature): Promise<void> {
    const host = this.deps.projections;
    if (!host) return;
    let step: StepStatus | null = null;
    try {
      step = await host.stepFor(this.sketchId, (committed) => committed);
    } catch {
      return;
    }
    if (!step) return;
    // A step that failed with its projections has no projected geometry: the sketch is solved without it (its constraints on it are lost).
    const projected = step.frame ? (step.projected ?? EMPTY_PROJECTED) : EMPTY_PROJECTED;
    if (planeNeedsFrame(feature.plane) && !step.frame) return;
    this.plane = this.planeWith(feature, projected, projectionsOf(feature));
  }

  /** After a refused projection the model's preview shows the committed document again. */
  private restorePreview(): void {
    void this.deps.projections?.stepFor(this.sketchId, (committed) => committed).catch(() => undefined);
  }

  /** Solves the document's sketch and shows it (the committed view). */
  private async showDocumentSketch(f: SketchFeature): Promise<void> {
    const sketch = f.sketch;
    const reply = await this.solveRaw(f, sketch, true);
    if (this.basis !== sketch) return;
    const shown = reply.message.status === "solved" ? applySolved(sketch, reply.message) : sketch;
    this.shown = shown === sketch ? null : shown;
    const view = sketchViewOf(f, shown, reply.message, false, reply.payload, undefined, this.projected);
    this.committedView = view;
    this.setView(view);
  }

  /** The projected geometry the sketch is solved with (null on an origin plane). */
  private get projected(): ProjectedGeometry | null {
    return this.plane.projected ?? null;
  }

  /** The sketch edits, drags and measurements start from: the solved sketch the view shows, else the document's. */
  private workBasis(): SketchData {
    return this.shown ?? this.basis;
  }

  private current(): SketchFeature {
    const f = sketchFeature(this.deps.store.getSnapshot(), this.sketchId);
    if (!f) throw new Invalid(`The sketch "${this.sketchId}" is no longer in the document.`, "sketchGone");
    return f;
  }

  private request(sketch: SketchData) {
    const f = this.current();
    return this.deps.link.request(
      { type: "sketch.solve", sketch, plane: f.plane, ...this.plane, diagnose: true, profiles: true },
      { timeoutMs: SKETCH_SOLVE_TIMEOUT_MS },
    );
  }

  /** profiles default to the same as diagnose: the regions are only useful with the element states. */
  private solveRaw(feature: SketchFeature, sketch: SketchData, diagnose: boolean, profiles = diagnose, cancellable = false, ask: { explain?: string; proposals?: string[] } = {}): Promise<Solve> {
    return this.deps.link.request(
      {
        type: "sketch.solve",
        sketch,
        plane: feature.plane,
        ...this.plane,
        diagnose,
        profiles,
        ...(ask.explain !== undefined ? { explain: ask.explain } : {}),
        ...(ask.proposals !== undefined ? { proposals: ask.proposals } : {}),
      },
      // An edit that is solved before it is committed can be cancelled through the notice: the edit is then simply not made.
      { timeoutMs: SKETCH_SOLVE_TIMEOUT_MS, ...(cancellable ? { busy: { kind: "sketch" as const, name: feature.name } } : {}) },
    ).reply;
  }

  /** Runs fn after every earlier edit. */
  private serial(fn: () => Promise<EditOutcome>, duringDrag = false): Promise<EditOutcome> {
    if (this.finished) return Promise.resolve({ ok: false, reason: "invalid", message: "The sketch editor is finished.", code: "editorFinished" });
    if (this.activeDrag && !duringDrag) {
      return Promise.resolve({ ok: false, reason: "invalid", message: "A drag is in progress; end or cancel it first.", code: "dragRunning" });
    }
    const run = this.queue.then(async () => {
      this.lastPreview = null;
      this.preview.reset();
      try {
        return await fn();
      } catch (e) {
        if (e instanceof Invalid) return invalidOutcome(e);
        return engineError(e);
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private edit(build: (s: SketchData) => Build): Promise<EditOutcome> {
    return this.serial(async () => {
      const feature = this.current();
      const base = this.workBasis();
      let b: Build;
      try {
        b = build(base);
      } catch (e) {
        if (e instanceof Invalid) return invalidOutcome(e);
        // The maths of a spline refuses fit points it cannot interpolate (two in one place, too few) with a RangeError.
        if (e instanceof RangeError) return { ok: false, reason: "invalid", message: e.message, code: "splineNoFit" } as const;
        throw e;
      }
      if ("invalid" in b) return { ok: false, reason: "invalid", message: b.invalid, ...(b.binding ? { binding: b.binding } : {}) } as const;
      if (b.sketch === base) return { ok: true } as const;
      const out = await this.solveAndCommit(feature, b.sketch, b.verify, b.explain);
      return out.ok && b.notes ? { ok: true, notes: b.notes } : out;
    });
  }

  /**
   * The proposed sketch with every formula of the document calculated (this sketch's dimensions that follow a changed value take their new
   * values), or the refusal when a formula cannot be calculated or a result is not allowed. The other sketches and steps are calculated by the
   * store in the commit.
   */
  private settle(proposed: SketchData): { ok: true; sketch: SketchData } | { ok: false; refusal: BindingRefusal } {
    const settled = settleExpressions(withSketch(this.deps.store.getSnapshot(), this.sketchId, proposed), (kind) => this.deps.store.newId(kind));
    if (!settled.ok) return { ok: false, refusal: { kind: "invalid", problems: settled.problems } };
    return { ok: true, sketch: sketchFeature(settled.doc, this.sketchId)?.sketch ?? proposed };
  }

  /**
   * Solves the proposed sketch and commits what the solver made of it as one undo step. verify (a modification's check after solving, see
   * ModifyModule.verify) reads the proposed and the solved sketch; when it throws Invalid, nothing is committed and the refusal is the outcome.
   * explain: the id of the constraint or dimension the edit adds (see Build).
   */
  private async solveAndCommit(feature: SketchFeature, asked: SketchData, verify?: (asked: SketchData, solved: SketchData) => void, explain?: string): Promise<EditOutcome> {
    return (await this.solveWith(feature, asked, { ...(verify ? { verify } : {}), ...(explain !== undefined ? { explain } : {}) })).outcome;
  }

  /**
   * solveAndCommit with what the engine answered besides the outcome. proposals: the ids of constraints of the asked sketch that are only
   * proposals; the engine leaves out the ones that would repeat or contradict what is there, they are taken out of the sketch before it is
   * committed (its geometry is that of the sketch without them), and when none is left nothing is committed at all.
   */
  private async solveWith(
    feature: SketchFeature,
    asked: SketchData,
    opts: { verify?: (asked: SketchData, solved: SketchData) => void; explain?: string; proposals?: string[]; projections?: readonly SketchProjection[] },
  ): Promise<{ outcome: EditOutcome; answer?: SketchSolveResult }> {
    const settled = this.settle(asked);
    if (!settled.ok) {
      this.setView(this.committedView);
      return { outcome: { ok: false, reason: "invalid", message: refusalMessage(settled.refusal), binding: settled.refusal } };
    }
    // The sketch in its normal form (no empty lists, forms up to date): the form the document keeps and the engine reads.
    const proposed = normalizeSketch(settled.sketch, shapeNormalizers);
    // A point drawn far out in a zoomed-out view, or a value beyond the model limit: refused here with the same problem the
    // engine reports for geometry beyond the limit, so the user reads one text and the engine never gets the sketch.
    const beyond = sketchLimitFindings(proposed, "sketch").find((f) => f.what === "modelExtent");
    if (beyond) {
      this.setView(this.committedView);
      return {
        outcome: {
          ok: false,
          reason: "rejected",
          problem: {
            code: "extent_exceeded",
            message: `${beyond.path} is ${beyond.actual} mm in absolute value; every length and coordinate may be at most ${MAX_MODEL_EXTENT_MM} mm.`,
            refs: refOf(proposed, beyond.path),
            values: { extent: beyond.actual, allowed: MAX_MODEL_EXTENT_MM },
          },
          conflicting: [],
          redundant: [],
        },
      };
    }
    let reply: Solve;
    try {
      reply = await this.solveRaw(feature, proposed, true, true, true, {
        ...(opts.explain !== undefined ? { explain: opts.explain } : {}),
        ...(opts.proposals ? { proposals: opts.proposals } : {}),
      });
    } catch (e) {
      this.setView(this.committedView);
      return { outcome: engineError(e) };
    }
    const m = reply.message;
    if (m.status !== "solved") {
      this.setView(this.committedView);
      return { outcome: rejected(m), answer: m };
    }
    // The proposals the engine left out are not part of the sketch it solved: they go before the geometry is applied and the sketch is kept.
    const dropped = new Set(opts.proposals ? (m.dropped ?? []) : []);
    if (opts.proposals && opts.proposals.every((id) => dropped.has(id))) {
      this.setView(this.committedView);
      return { outcome: { ok: true }, answer: m };
    }
    const kept = dropped.size > 0 ? withoutConstraints(proposed, dropped) : proposed;
    // The Form numbers follow the sketch: groups of shapes may have merged, split or shrunk with this edit.
    const solved = normalizeSketch(applySolved(kept, m), shapeNormalizers);
    if (opts.verify) {
      try {
        opts.verify(kept, solved);
      } catch (e) {
        if (!(e instanceof Invalid)) throw e;
        this.setView(this.committedView);
        return { outcome: invalidOutcome(e) };
      }
    }
    const view = sketchViewOf(feature, solved, m, false, reply.payload, undefined, this.projected);
    const projections = opts.projections;
    const changed = (doc: HalfCubeDocument): HalfCubeDocument => {
      const before = sketchFeature(doc, this.sketchId)?.sketch;
      const next = before ? withCarriedRegions(withSketch(doc, this.sketchId, solved), this.sketchId, before, solved) : withSketch(doc, this.sketchId, solved);
      return projections ? withProjections(next, this.sketchId, projections) : next;
    };
    const previous = { basis: this.basis, shown: this.shown, view: this.committedView, projections: this.basisProjections, doc: this.deps.store.getSnapshot() };
    this.basis = solved;
    this.shown = null;
    this.committedView = view;
    if (projections) this.basisProjections = projections.length > 0 ? projections : undefined;
    try {
      this.deps.store.commit(changed);
    } catch (e) {
      // A later step needs what the edit takes away (a hole at a point that goes): the same refusal, naming the step, as for a changed parameter.
      // The sketch of a linked part is not opened by the commands; if one is all the same, the store keeps it as it was, and so does the editor.
      const locked = e instanceof LinkedPartLocked;
      const refusal = !locked && this.deps.store.getSnapshot() === previous.doc ? documentRefusal(previous.doc, changed(previous.doc)) : null;
      if (!refusal && !locked) throw e;
      this.basis = previous.basis;
      this.shown = previous.shown;
      this.committedView = previous.view;
      this.basisProjections = previous.projections;
      this.setView(this.committedView);
      if (!refusal) throw e;
      return { outcome: { ok: false, reason: "invalid", message: refusalMessage(refusal), binding: refusal } };
    }
    this.setView(view);
    // A kept constraint that the sketch repeats (solved, but redundant at the solution) comes with the ones that already fix it.
    const explained = opts.explain !== undefined ? (m.explained ?? []) : [];
    return { outcome: { ok: true, ...(explained.length > 0 ? { explained } : {}) }, answer: m };
  }

  /** Undo or redo changed the sketch under the editor: show the document's sketch again. */
  private onDocumentChange(): void {
    if (this.finished) return;
    const f = sketchFeature(this.deps.store.getSnapshot(), this.sketchId);
    if (!f) return;
    // Undo or redo of a projection: what it gives is asked for again before the sketch is solved with it.
    const projections = sameProjections(f.projections, this.basisProjections) ? null : f.projections;
    if (f.sketch === this.basis && projections === null) return;
    if (projections !== null) this.basisProjections = projections;
    const sketch = f.sketch;
    this.basis = sketch;
    this.shown = null;
    // The document changed under a running drag (undo, redo): the drag is void.
    this.activeDrag?.abort();
    void this.serial(async () => {
      if (projections !== null) await this.refreshProjected(f);
      const reply = await this.solveRaw(f, sketch, true);
      if (this.basis !== sketch) return { ok: true } as const;
      // Solved, not as the document keeps it (see open): the numbers of a pattern or a dimension may have changed under the points.
      const shown = reply.message.status === "solved" ? applySolved(sketch, reply.message) : sketch;
      this.shown = shown === sketch ? null : shown;
      const view = sketchViewOf(f, shown, reply.message, false, reply.payload, undefined, this.projected);
      this.committedView = view;
      this.setView(view);
      return { ok: true } as const;
    });
  }

  private setView(view: SketchView): void {
    if (view === this.view) return;
    this.view = view;
    for (const l of [...this.listeners]) l();
  }
}

// ---------------------------------------------------------------------------------------------------- helpers

/** The id of the element a limit finding's path points at ("sketch.points[3].x" gives that point's id), or none. */
function refOf(sketch: SketchData, path: string): string[] {
  const m = /^sketch\.(points|lines|circles|arcs|ellipses|ellipseArcs|splines|conics|texts|constraints)\[(\d+)\]/.exec(path);
  if (!m) return [];
  const item = (sketch[m[1] as "points" | "circles" | "constraints"] as readonly { id: string }[] | undefined)?.[Number(m[2])];
  return item ? [item.id] : [];
}

/** The sketch without the constraints of ids (also out of the steps; a step left without members goes). */
function withoutConstraints(s: SketchData, ids: ReadonlySet<string>): SketchData {
  const steps = s.steps?.map((st) => ({ ...st, members: st.members.filter((m) => !ids.has(m)) })).filter((st) => st.members.length > 0);
  return { ...s, constraints: s.constraints.filter((c) => !ids.has(c.id)), ...(steps ? { steps } : {}) };
}

/** What a draft asks of the document's store: new ids and names, and the committed document its formulas are read from. */
export type DraftSource = Pick<DocumentStore, "newId" | "newParameterNumber" | "getSnapshot">;

/** A draft for a change of a sketch outside an open editor (sketch-count-rebuild.ts); the caller takes the sketch from it, without a new step. */
export const openDraft = (s: SketchData, source: DraftSource, sketchId: string): ModifyDraft => new Draft(s, source, sketchId, null);

/** A mutable copy of a sketch for one edit; ids come from the store's counter (never reused). */
class Draft implements ModifyDraft {
  /** The sketch being built. A removal or a rewriting of references replaces it as a whole, so it is read through `sketch`. */
  private data: SketchData;
  private readonly store: DraftSource;
  private readonly sketchId: string;
  private readonly allocate: boolean;
  private uses: FormulaUses | undefined;
  /** The projected geometry of a sketch on a body face (fixed references), or null (read through ModifyDraft.projected). */
  readonly projected: ProjectedGeometry | null;
  /** Every element id this draft handed out, in creation order: the members of the step finish() records. */
  private readonly created: string[] = [];

  constructor(s: SketchData, store: DraftSource, sketchId: string, projected: ProjectedGeometry | null, allocate = true) {
    // A document written before sketch steps existed has no steps; the first new step starts the list.
    // A sketch from before the shape numbers is numbered first (in creation order), so a new shape never takes a number twice.
    const n = numberShapes(s);
    this.data = {
      points: [...n.points], lines: [...n.lines], circles: [...n.circles], constraints: [...n.constraints], steps: [...(n.steps ?? [])],
      ...(n.shapeCounts ? { shapeCounts: n.shapeCounts } : {}),
      ...(n.forms ? { forms: n.forms } : {}),
    };
    // The optional lists are copied only where the sketch has them: a list is created by the first element put in it, never written empty.
    for (const list of OPTIONAL_LISTS) if (n[list]) (this.data as unknown as Record<string, unknown>)[list] = [...n[list]];
    this.store = store;
    this.sketchId = sketchId;
    this.allocate = allocate;
    this.projected = projected;
  }

  get sketch(): SketchData {
    return this.data;
  }

  /** The uses of this sketch's dimensions by formulas, read from the committed document the first time a rule asks (most modifications never do). */
  get formulaUses(): FormulaUses {
    this.uses ??= formulaUses(this.store.getSnapshot(), this.sketchId);
    return this.uses;
  }

  /** What labels and measured segments are worked out on: the draft's own elements and the fixed references. */
  geometry(): LabelGeometry {
    return geometryOf({ ...this.sketch, projected: this.projected });
  }

  private projectedPoint(id: string): boolean {
    return this.projected?.points.some((p) => p.id === id) ?? false;
  }

  /** Any projected curve, also one no constraint can name. */
  private projectedAny(id: string): boolean {
    const g = this.projected;
    return g !== null && [g.lines, g.circles, g.arcs, g.ellipses ?? [], g.ellipseArcs ?? [], g.splines ?? []].some((list) => list.some((c) => c.id === id));
  }

  /** A projected curve constraints can name: a line, circle, arc, ellipse, elliptical arc or spline the engine takes (model/projected-references.ts). */
  private projectedCurve(id: string): boolean {
    return isProjectedReferenceCurve(this.projected, id);
  }

  id(kind: IdKind): string {
    if (!this.allocate) throw new Error("This draft does not allocate ids.");
    const id = this.store.newId(kind);
    this.created.push(id);
    return id;
  }

  /**
   * Closes the edit: appends exactly one step with every element created since the draft was opened (those a removal took away again are not
   * members).
   */
  finish(kind: SketchStep["kind"]): SketchData {
    // An element that took the place of another in that one's step (the arc a circle became: rewriteRefs) stays in that step: every element
    // belongs to exactly one step, and the new step lists only what is new in it.
    const owned = new Set((this.sketch.steps ?? []).flatMap((st) => st.members));
    const alive = this.removed ? elementIdsOf(this.sketch) : null;
    const members = this.created.filter((id) => !owned.has(id) && (alive === null || alive.has(id)));
    const step: SketchStep = { id: this.store.newId("s"), kind, members };
    if (isShapeStep(step)) {
      // The shape's name for good: the next number of its kind, counted in the sketch so deleting never frees one.
      const next = nextShapeNumber(this.sketch, step.kind);
      step.number = next.number;
      this.sketch.shapeCounts = next.shapeCounts;
    }
    this.sketch.steps = [...(this.sketch.steps ?? []), step];
    return this.sketch;
  }

  newPoint(x: number, y: number): string {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Invalid("A point needs finite coordinates.");
    const id = this.id("p");
    this.sketch.points.push({ id, x, y });
    return id;
  }

  point(input: PointInput): string {
    if ("snap" in input) {
      if (input.snap === SKETCH_ORIGIN) {
        const id = this.newPoint(0, 0);
        this.constraint("coincident", [id, SKETCH_ORIGIN]);
        return id;
      }
      if (isProjectedId(input.snap)) {
        // A corner or centre of the face: a point of the sketch on it, tied to it (the sketch's curves use only its own points).
        const fixed = this.projected?.points.find((p) => p.id === input.snap);
        if (!fixed) throw new Invalid(`The sketch has no projected point "${input.snap}".`);
        const id = this.newPoint(fixed.x, fixed.y);
        this.constraint("coincident", [id, fixed.id]);
        return id;
      }
      if (!this.sketch.points.some((p) => p.id === input.snap)) throw new Invalid(`The sketch has no point "${input.snap}".`);
      return input.snap;
    }
    const id = this.newPoint(input.x, input.y);
    if ("onCurve" in input) {
      // A projected curve the engine keeps out of the solver is drawn and snapped to, but it is no reference: the point stays free where it was put.
      if (isProjectedId(input.onCurve) && !this.projectedCurve(input.onCurve)) return id;
      if (!this.isCurve(input.onCurve)) throw new Invalid(`The sketch has no curve "${input.onCurve}" a point can lie on.`);
      this.constraint("pointOnCurve", [id, input.onCurve]);
      // The second curve of an imagined sharp corner: the same binding, so the solver keeps the point at the crossing of the two (extended) curves.
      if (input.alsoOnCurve !== undefined) {
        if (input.alsoOnCurve === input.onCurve) throw new Invalid("A point on two curves needs two different curves.");
        if ((isProjectedId(input.alsoOnCurve) && !this.projectedCurve(input.alsoOnCurve)) || !this.isCurve(input.alsoOnCurve)) throw new Invalid(`The sketch has no curve "${input.alsoOnCurve}" a point can lie on.`);
        this.constraint("pointOnCurve", [id, input.alsoOnCurve]);
      }
    }
    return id;
  }

  position(id: string): SketchPoint {
    const p = this.sketch.points.find((q) => q.id === id);
    if (!p) throw new Invalid(`The sketch has no point "${id}".`);
    return p;
  }

  /** Appends to an optional list, creating it with this first element (an empty list is never written). */
  private append<L extends (typeof OPTIONAL_LISTS)[number]>(list: L, element: NonNullable<SketchData[L]>[number]): void {
    const target = this.sketch as unknown as Record<string, unknown[]>;
    (target[list] ??= []).push(element);
  }

  line(p1: string, p2: string, opts: ShapeCurveOptions & { role?: "centerline" } = {}): string {
    const id = this.id("l");
    // A centre line is always a construction line.
    this.sketch.lines.push({ id, p1, p2, construction: opts.role === "centerline" ? true : (opts.construction ?? false), ...(opts.role ? { role: opts.role } : {}) });
    return id;
  }

  circle(center: string, radius: number, opts: ShapeCurveOptions = {}): string {
    if (!Number.isFinite(radius) || !(radius > 0)) throw new Invalid("A circle radius must be a positive length in mm.");
    const id = this.id("c");
    this.sketch.circles.push({ id, center, radius, construction: opts.construction ?? false });
    return id;
  }

  arc(center: string, start: string, end: string, opts: ShapeCurveOptions = {}): string {
    if (new Set([center, start, end]).size < 3) throw new Invalid("An arc needs three different points: centre, start and end.", "pointsSame");
    const id = this.id("r");
    this.append("arcs", { id, center, start, end, construction: opts.construction ?? false });
    return id;
  }

  ellipse(center: string, majorEnd: string, minorEnd: string, opts: ShapeCurveOptions = {}): string {
    if (new Set([center, majorEnd, minorEnd]).size < 3) throw new Invalid("An ellipse needs three different points: centre, end of the major axis and end of the minor axis.", "pointsSame");
    const id = this.id("e");
    this.append("ellipses", { id, center, majorEnd, minorEnd, construction: opts.construction ?? false });
    return id;
  }

  ellipseArc(center: string, majorEnd: string, minorEnd: string, start: string, end: string, opts: ShapeCurveOptions = {}): string {
    if (new Set([center, majorEnd, minorEnd, start, end]).size < 5) {
      throw new Invalid("An elliptical arc needs five different points: centre, end of the major axis, end of the minor axis, start and end.", "pointsSame");
    }
    const id = this.id("u");
    this.append("ellipseArcs", { id, center, majorEnd, minorEnd, start, end, construction: opts.construction ?? false });
    return id;
  }

  spline(spec: Omit<SketchSpline, "id" | "construction">, opts: ShapeCurveOptions = {}): string {
    const id = this.id("n");
    // A control point spline has no fit at all; an empty list would make it a fit point spline without fit points.
    const { fit, ...rest } = spec;
    this.append("splines", { id, ...rest, ...(fit && fit.length > 0 ? { fit } : {}), construction: opts.construction ?? false });
    return id;
  }

  conic(start: string, apex: string, end: string, rho: Scalar, opts: ShapeCurveOptions = {}): string {
    if (new Set([start, apex, end]).size < 3) throw new Invalid("A conic needs three different points: start, apex and end.", "pointsSame");
    if (!(rho.value > 0 && rho.value < 1)) throw new Invalid("The fullness of a conic must be greater than 0 and less than 1.", "conicFullness");
    const id = this.id("o");
    this.append("conics", { id, start, apex, end, rho, construction: opts.construction ?? false });
    return id;
  }

  text(spec: Omit<SketchText, "id" | "construction">, opts: ShapeCurveOptions = {}): string {
    if (spec.anchor === spec.direction) throw new Invalid("A text needs two different points for its baseline.", "pointsSame");
    const id = this.id("t");
    this.append("texts", { id, ...spec, construction: opts.construction ?? false });
    return id;
  }

  pattern(spec: Omit<SketchPattern, "id">): string {
    const id = this.id("m");
    this.append("patterns", { id, ...spec });
    return id;
  }

  constraint(kind: ConstraintKind, refs: string[], extra: Pick<GeometricConstraint, "sidesExpression"> = {}): string {
    // A polygon names its circle and every side (its own check of the count is below); the other kinds take one to three references.
    if (kind !== "polygon" && (refs.length < 1 || refs.length > 3)) throw new Invalid(`A ${kind} constraint takes one to three references, got ${refs.length}.`);
    const sides = refs.length - 1;
    if (kind === "polygon" && sides > MAX_POLYGON_SIDES) {
      throw new Invalid(`A polygon has ${MIN_POLYGON_SIDES} to ${MAX_POLYGON_SIDES} sides, got ${sides}.`, "polygonSides", { min: MIN_POLYGON_SIDES, max: MAX_POLYGON_SIDES, got: sides });
    }
    // Curvature and polygon join several elements: what the solver could not make of them is refused here, with a sentence the user can read.
    checkBundleConstraint(this.sketch, kind, refs);
    const id = this.id("k");
    const c: GeometricConstraint = { id, kind, refs, ...extra };
    this.sketch.constraints.push(c);
    return id;
  }

  /** label: the absolute point the number is to sit at on the geometry of this draft; it is stored relative to it. */
  dimension(kind: DimensionKind, refs: string[], value: Quantity, label: Vec2): string {
    const id = this.id("d");
    this.sketch.constraints.push({ id, kind, refs, value, driving: true, number: this.store.newParameterNumber(), label: labelPlacement(kind, refs, label, this.geometry()) });
    return id;
  }

  /**
   * A curve of the sketch (line, circle, arc, ellipse, spline, conic: something a point can lie on and a constraint can name), or a
   * projected line or circle. A text is not a curve in this sense (no constraint refers to it, only to its points).
   */
  isCurve(id: string): boolean {
    return curveElements(this.sketch).some((c) => c.id === id && c.kind !== "text") || this.projectedCurve(id);
  }

  /** Set once a removal ran: the members of the step are then checked against what is left. */
  private removed = false;

  /** The draft without a step (a modification that records none): what finish does, less the step. */
  finishWithoutStep(): SketchData {
    return this.sketch;
  }

  replace(element: Replaceable): void {
    const next = replaceElement(this.sketch, element);
    if (!next) throw new Invalid(`The sketch has no element "${element.id}" to replace.`);
    this.data = next;
  }

  remove(ids: readonly string[]): void {
    this.removed = true;
    this.data = removeElements(this.sketch, new Set(ids.filter((id) => !isProjectedId(id))), removalHooks);
  }

  rewriteRefs(map: RefMap): void {
    this.data = rewriteRefs(this.sketch, map);
  }

  joinStep(stepId: string, members: readonly string[]): void {
    this.data = joinStepMembers(this.sketch, stepId, members);
  }

  requireRef(id: string): void {
    if (isProjectedId(id)) {
      if (this.projectedPoint(id) || this.projectedCurve(id)) return;
      if (this.projectedAny(id)) throw new Invalid(`"${id}" is a projected curve the solver does not take (a rational spline, an ellipse whose radii nearly meet); only its end points and centre can be referred to.`, "projectedArc");
      throw new Invalid(`The sketch has no projected point or curve "${id}".`);
    }
    if (id.startsWith("@")) return;
    const s = this.sketch;
    if (s.points.some((p) => p.id === id) || this.isCurve(id)) return;
    throw new Invalid(`The sketch has no point or curve "${id}".`);
  }
}

/** An offset dimension holds the copy at its distance from the source: it always drives, the engine does not take it as a reference dimension. */
function refuseReferenceOffset(kind: DimensionKind, driving: boolean): void {
  if (kind === "offset" && !driving) throw new Invalid("An offset dimension always drives; it cannot be a reference dimension.");
}

/** The quantity without its formula (a reference dimension only measures). */
function plainQuantity(q: Quantity): Quantity {
  const { expression: _formula, ...plain } = q;
  return plain;
}

function unitFor(kind: DimensionKind, value: number): Quantity {
  return { value, unit: kind === "angle" ? "deg" : "mm" };
}

function checkValue(kind: DimensionKind, q: Quantity, rays = false): void {
  const unit = kind === "angle" ? "deg" : "mm";
  if (q.unit !== unit) throw new Invalid(`A ${kind} dimension needs a value in ${unit}, got ${q.unit}.`);
  if (!Number.isFinite(q.value)) throw new Invalid(`A ${kind} dimension needs a finite value.`);
  if (rays && (q.value < 0 || q.value > 180)) throw new Invalid(`An angle between two lines is from 0 to 180 degrees, got ${q.value}.`, "angleRange");
  if (isPositiveDimension(kind) && !(q.value > 0)) {
    throw new Invalid(`A ${kind} dimension needs a value greater than 0, got ${q.value}.`, "dimensionNotPositive");
  }
}

function replaceConstraint(s: SketchData, c: SketchConstraint): SketchData {
  return { ...s, constraints: s.constraints.map((x) => (x.id === c.id ? c : x)) };
}

function withDimensionValue(s: SketchData, id: string, value: Quantity): SketchData {
  return { ...s, constraints: s.constraints.map((c) => (c.id === id && isDimension(c) ? { ...c, value } : c)) };
}
