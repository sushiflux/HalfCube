// What the UI works with: views to draw and editors to change the document. The UI never talks to the engine
// client directly; Playwright, the manual clips and later the AI call the same functions.
import type { DrawingDefaults } from "./drawing-edit.ts";
import type { ProjectPictures } from "../render/pictures.ts";
import type { FilmStore } from "../film/types.ts";
import type { RenderSession } from "../render/session.ts";
import type { OwnLight } from "../surroundings/own-light.ts";
import type {
  BodyEdge,
  CurveCuts,
  CurveOpCuts,
  CurveOpOffsetApprox,
  OffsetSpline,
  FacePlane,
  FreedomFact,
  LimitDetail,
  BodyFace,
  BodyMass,
  BodyVertex,
  BoundingBox,
  EndedBody,
  ModelTimings,
  PlaneFrame,
  Problem,
  ProjectedGeometry,
  SketchSolveResult,
  StepStatus,
} from "../engine/generated/protocol.ts";
import type { XyzArray } from "../viewport/render-origin.ts";
import type { BindingRefusal } from "../document/expression-bindings.ts";
import type { DocumentStore, UndoGroup } from "../document/store.ts";
import type { Form, Shape } from "../document/shape-names.ts";
import type { BodyFaceRef, GeomRef, ConstraintKind, DimensionKind, OriginPlane, PlaneRef, ProjectionSource, Quantity, SketchArc, SketchConic, SketchEllipse, SketchEllipseArc, SketchFeature, SketchPattern, SketchSpline, SketchText, Vec2 } from "../document/types.ts";
import type { ModelMeshes } from "./meshes.ts";
import type { SurfacePictures } from "../materials/surface-pictures.ts";
import type { ModelSync } from "./model-sync.ts";
import type { ModelEditorHost } from "./preview-host.ts";
import type { AnalysisService } from "./analysis-service.ts";
import type { DrawingService } from "../drawing/service.ts";
import type { MaxValueService } from "./max-value.ts";
import type { OpenSheetSketch, SheetSketchPlace } from "./sheet-sketch.ts";
import type { SketchPlaneState } from "./sketch-frames.ts";
import type { ForeignSource } from "./sketch-foreign.ts";
import type { ProjectionTool } from "./sketch-projections.ts";
import type { LineType } from "./sketch-linetype.ts";
import type { ModifyId, ModifyInputs, ModifyNote } from "./sketch-modify.ts";
import type { InvalidCode, ShapeId, ShapeInputs } from "./sketch-shape.ts";

export type EntityState = SketchSolveResult["entities"][string];
export type ConstraintState = SketchSolveResult["constraints"][string];
export type SolveStatus = SketchSolveResult["status"];

export type PointInput =
  /** A new free point (sketch coordinates, mm). */
  | { x: number; y: number }
  /**
   * An existing point id, or a fixed point of the sketch: "@origin", or a projected point (@vertex:, @center:) of a sketch on a body
   * face. A fixed point gets a new point of the sketch joined to it by a coincident constraint (the sketch's own lines and circles
   * use only its own points).
   */
  | { snap: string }
  /**
   * A new point on an existing curve (pointOnCurve), also a projected curve of a sketch on a body face that the engine takes as a fixed
   * reference (line, circle, arc, ellipse, elliptical arc, spline: model/projected-references.ts). A projected curve the engine keeps out of
   * the solver (a rational spline, ...) is no reference: a point snapped onto it is a free point at that place. With `alsoOnCurve` the point
   * lies on a second curve as well (the imagined sharp corner of a rounded corner: the crossing of the two neighbours); both must be references.
   */
  | { x: number; y: number; onCurve: string; alsoOnCurve?: string };

export type EditOutcome =
  /**
   * The change was made (one undo step, or none when nothing changed). notes: what a modification wants the user to know (constraints and
   * dimensions its rules took away, an offset contour that is not closed); only present when there is something to say.
   * explained: a constraint or dimension that repeats what the sketch fixes already and is kept because the sketch still solves (a perpendicular next to a
   * horizontal and a vertical on lines drawn a little off): the other constraints and dimensions that already fix it (sketch.solve explain); only present then.
   */
  | { ok: true; notes?: readonly ModifyNote[]; explained?: string[] }
  /**
   * The engine solved the proposed sketch and refused it (conflicting, redundant or not solvable). Nothing was
   * committed. For a contradicting dimension the UI offers "add as reference dimension" (addDimension / setDriving
   * with driving false) or cancel. explained: when the sketch is redundant or conflicting after a constraint or dimension was added, the other constraints
   * and dimensions the engine found that repeat or contradict the new one (sketch.solve explain); absent when the search ran out of time or work or found nothing.
   * It only names what takes part: nothing is proposed to change.
   */
  | { ok: false; reason: "rejected"; problem: Problem; conflicting: string[]; redundant: string[]; explained?: string[] }
  /** The engine could not answer (crash, restart, malformed document). Nothing was committed. */
  | { ok: false; reason: "engine"; error: Error }
  /**
   * The edit itself is not possible (unknown id, wrong kind); a programming error of the caller. binding: set when formulas are the
   * reason (a value that others use is removed, a change would break a formula), so the interface can say it in its own words. code: set for a
   * refusal the interface words in the user's language (model/sketch-shape.ts, InvalidCode); the message stays English. params: the numbers its text carries. ids: the elements it is about (moveBound: what holds the selection), which the interface names like the sketch does.
   * malformed: the input of a modification is malformed (an unknown id, a cut without its parameter), which only a command or a script can send; a
   * command answers it as invalid parameters.
   */
  | { ok: false; reason: "invalid"; message: string; binding?: BindingRefusal; code?: InvalidCode; params?: Readonly<Record<string, string | number>>; ids?: readonly string[]; malformed?: true };

/** A constraint that is only a proposal (SketchEditor.propose): the kind and the references of an ordinary constraint (no dimension, no value). */
export interface ConstraintProposal {
  kind: ConstraintKind;
  refs: string[];
}

/**
 * The answer of SketchEditor.propose. ok: the proposals the engine kept are in the sketch as ONE undo step (none when every one was left out);
 * added: the ids of the constraints made, dropped: the proposals that were left out because they would repeat or contradict what is there, in
 * the order given; proposalsCut: the check ran out of time (2 s) or of its share of the solver work before it had checked them all (the unchecked ones are in dropped).
 * Not ok: the sketch is unchanged, as for every other edit.
 */
export type ProposeOutcome =
  | { ok: true; added: readonly string[]; dropped: readonly ConstraintProposal[]; proposalsCut: boolean }
  | Exclude<EditOutcome, { ok: true }>;

/** The answer of SketchEditor.curveOps: the value of the op, the problem the engine named, the limit it refused at, or the failure of the engine itself (crash, restart, timeout). */
export type CurveOpsOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "problem"; problem: Problem }
  /** The engine refused the question because a limit was passed (the places the cuts would list, a sketch too large); the answer does not change until the sketch does. */
  | { ok: false; reason: "limit"; limit: LimitDetail; error: Error }
  | { ok: false; reason: "engine"; error: Error };

export interface SketchPointView {
  id: string;
  x: number;
  y: number;
  state: EntityState;
}
export interface SketchLineView {
  id: string;
  p1: string;
  p2: string;
  construction: boolean;
  /** A centre line (always a construction line, drawn dash-dot). Absent: an ordinary or construction line. */
  role?: "centerline";
  state: EntityState;
}
export interface SketchCircleView {
  id: string;
  center: string;
  radius: number;
  construction: boolean;
  state: EntityState;
}
/**
 * The curves the editor adds to a sketch besides lines and circles, as the view holds them: the document's element with the solver's
 * state of it (every parameter of a curve counts, hidden ones of the solver included). A pattern has no state of its own.
 */
export type SketchArcView = SketchArc & { state: EntityState };
export type SketchEllipseView = SketchEllipse & { state: EntityState };
export type SketchEllipseArcView = SketchEllipseArc & { state: EntityState };
export type SketchSplineView = SketchSpline & { state: EntityState };
export type SketchConicView = SketchConic & { state: EntityState };
export type SketchTextView = SketchText & { state: EntityState };
export type SketchPatternView = SketchPattern;

export interface SketchConstraintView {
  id: string;
  kind: ConstraintKind;
  refs: string[];
  state: ConstraintState;
}
export interface SketchDimensionView {
  id: string;
  kind: DimensionKind;
  refs: string[];
  /** The number of the automatic name d<number> (Dimension.number); absent only for a dimension not numbered yet. */
  number?: number;
  /** The stored value; for a reference dimension the value it had when it became one. */
  value: Quantity;
  driving: boolean;
  /** Reference dimensions: the value measured from the solved sketch (mm or deg). */
  measured?: number;
  /** Angle between rays: per reference, the ray runs against the direction of its line. Absent: the old reading. */
  reverse?: boolean[];
  /** Where the number sits, absolute sketch coordinates on the geometry of this view (stored relative, see document/dimension-label.ts). */
  label: Vec2;
  state: ConstraintState;
}

/**
 * What the viewport draws in sketch mode. profiles are the closed regions of the solved sketch; the UI highlights
 * highlights per loop (an inner band along every determined loop, or the translucent fill of every region whose outer loop
 * is determined; the user chooses in the settings). Open chains and loops with an undetermined curve
 * have no highlight, and one free hole does not take the highlight away from the loops that are determined.
 */
export interface SketchView {
  sketchId: string;
  /** The plane as the document stores it: an origin plane or a body face. */
  plane: PlaneRef;
  frame: PlaneFrame;
  /**
   * A sketch on a body face: the edges of the face as fixed geometry (projected lines, circles, arcs and their points), drawn in
   * the line kind "projected", snapped to and usable as references of constraints and dimensions (points, lines, circles, arcs and the
   * ellipses, elliptical arcs and splines the engine takes), never dragged or deleted. Absent on an origin plane.
   */
  projected?: ProjectedGeometry;
  points: SketchPointView[];
  lines: SketchLineView[];
  circles: SketchCircleView[];
  /** The curves of the sketch besides lines and circles (empty lists for a sketch without them; the document writes no empty list). */
  arcs: SketchArcView[];
  ellipses: SketchEllipseView[];
  /** The elliptical arcs (trimming and breaking an ellipse make them; empty for a sketch without them). */
  ellipseArcs: SketchEllipseArcView[];
  splines: SketchSplineView[];
  conics: SketchConicView[];
  texts: SketchTextView[];
  patterns: SketchPatternView[];
  constraints: SketchConstraintView[];
  dimensions: SketchDimensionView[];
  /** Closed regions of the solved sketch, sorted by key; empty while a drag skips them (drag.profilesSkipped). */
  profiles: ProfileView[];
  dof: number;
  /** The numbered shapes of the sketch (Rectangle 1, Circle 2 ...), in creation order, with the elements each one owns. */
  shapes: Shape[];
  /** The groups of connected shapes with their Form numbers (groups of more than one shape). */
  forms: Form[];
  /** What is still free, per shape, in facts (the palette's "what is still missing"); empty while a drag runs or when nothing is free. */
  freedom: FreedomFact[];
  status: SolveStatus;
  problem?: Problem;
  /** The view shows a live preview (typed dimension value, a drag in progress), not the committed sketch. */
  preview: boolean;
  /** Only while a point is being dragged: what the last shown drag step did. */
  drag?: DragView;
}

/** Outcome of the drag step the view shows. */
export interface DragView {
  /** One entry per dragged point. A fully determined point has moved false and error > 0: it cannot be moved. */
  points: { id: string; /** mm between the point and where the pointer wants it */ error: number; moved: boolean }[];
  /** False when a step found no solution; the view then shows the last good step. */
  complete: boolean;
  /** The regions were left out of the drag steps because they took too long (they come back when the drag ends). */
  profilesSkipped: boolean;
}

export interface LineOptions {
  construction?: boolean;
  /** Adds a driving length dimension. */
  length?: Quantity;
  /** Adds an angle dimension against the sketch's u axis; exactly 0/180 deg become horizontal, 90/270 vertical. */
  angle?: Quantity;
}

export interface SketchEditor {
  readonly sketchId: string;
  /** Stable between changes; usable with useSyncExternalStore(editor.subscribe, editor.getView). */
  getView: () => SketchView;
  subscribe: (listener: () => void) => () => void;
  /** Adds one shape through its module in model/sketch-shapes (one step, one undo step); an unknown shape id is an invalid edit. */
  addShape<K extends ShapeId>(id: K, input: ShapeInputs[K]): Promise<EditOutcome>;
  /**
   * Changes the sketch through a modification module of model/sketch-modify/ (trim, extend, fillet, offset, move ...): the module works on a draft
   * (it may replace and remove elements and rewrite references, besides adding), the editor solves the result and commits it as ONE undo step
   * with the module's step (none for a module without one). A refusal of the module (Invalid), a result the solver does not take, or a result
   * that would remove a value formulas use leaves the sketch unchanged. An unknown id is an invalid edit. What the engine has to tell first
   * (cuts, the approximation of an offset) the tool fetches before the click (curveOps) and hands over in the input.
   */
  modify<K extends ModifyId>(id: K, input: ModifyInputs[K]): Promise<EditOutcome>;
  /**
   * Asks the engine for geometry the application cannot work out itself (sketch.curveOps) about the sketch as it is now (after the edits
   * that are running): the cuts of every curve and the hits of line and arc extensions, or the B-spline that approximates an offset. Reads only:
   * nothing is committed, no undo step. What the engine cannot compute (offset_too_large, curve_not_found, kernel_failed) comes back as a
   * problem, not as an error.
   */
  curveOps: {
    (op: CurveOpCuts): Promise<CurveOpsOutcome<CurveCuts[]>>;
    (op: CurveOpOffsetApprox): Promise<CurveOpsOutcome<OffsetSpline>>;
  };
  addLine(a: PointInput, b: PointInput, opts?: LineOptions): Promise<EditOutcome>;
  addRectangle(corner1: PointInput, corner2: PointInput): Promise<EditOutcome>;
  addCircle(center: PointInput, diameter: Quantity, opts?: { construction?: boolean }): Promise<EditOutcome>;
  /**
   * Adds one constraint. When the engine refuses the sketch as redundant or conflicting it also looks for the other constraints that take part
   * and names them in the outcome (explained); that search costs time. opts.explain false leaves it out, for a caller that drops the refusal
   * without showing it (the automatic constraint of a line being drawn).
   */
  addConstraint(kind: ConstraintKind, refs: string[], opts?: { explain?: boolean }): Promise<EditOutcome>;
  /**
   * Takes constraints out and puts others in as ONE edit: one draft, one solver request, one commit, one undo step. When the engine refuses the
   * result nothing is committed (the removed constraints keep their ids and steps, no empty undo step is left). explain: the index in `add` of the
   * constraint the refusal is to be explained for (see addConstraint); absent when no single one is to blame.
   */
  changeConstraints(change: { remove: readonly string[]; add: readonly ConstraintProposal[]; explain?: number }): Promise<EditOutcome>;
  /**
   * Adds constraints that are only proposals (automatic constraints, in the order of priority, the most wanted first) as ONE undo step: the engine
   * keeps each one only when the sketch stays neither redundant nor conflicting nor partly redundant with it, and solves the sketch with the
   * kept ones. A proposal that cannot be made as a constraint (an unknown reference, a kind that refuses these references) is an invalid edit
   * and nothing is added. Optional only because the editor of the test fakes (tests/unit/sketch/fakes.ts) does not have it yet; the editor of
   * the program always does.
   */
  propose?(proposals: readonly ConstraintProposal[]): Promise<ProposeOutcome>;
  /**
   * value null: the current measured value. opts.driving false: a reference dimension. label: the point (sketch
   * coordinates) where the number is to sit now; the document keeps it relative to the measured geometry. opts.explain false: a refusal
   * carries no `explained` list (the caller handles the refusal itself and shows nothing, so the engine's search is skipped).
   */
  addDimension(kind: DimensionKind, refs: string[], value: Quantity | null, label: Vec2, opts?: { driving?: boolean; explain?: boolean }): Promise<EditOutcome>;
  /** Live typing: the view follows every valid value (latest wins); never an undo step. */
  previewDimension(id: string, value: Quantity): void;
  /** Esc while typing: back to the committed sketch. */
  cancelPreview(): void;
  /** Enter: commits the value as one undo step (or refuses it, see EditOutcome). */
  setDimension(id: string, value: Quantity): Promise<EditOutcome>;
  setDriving(id: string, driving: boolean): Promise<EditOutcome>;
  /** Puts the number of a dimension at an absolute point (sketch coordinates); it follows the geometry from there on. */
  moveLabel(id: string, label: Vec2): Promise<EditOutcome>;
  /**
   * While a number is dragged: the view shows the number of the dimension at the absolute point `label`, and nothing else changes (no solve, no
   * document change, no undo step). cancelPreview() shows the committed sketch again; moveLabel commits the place as one undo step.
   */
  previewLabel(id: string, label: Vec2): void;
  remove(ids: string[]): Promise<EditOutcome>;
  /**
   * Sets the line type of existing elements: "normal", "construction" (belongs to no profile) or "centerline" (a line only; a construction
   * line drawn dash-dot). One undo step, no sketch step. An id that has no line type (a point, a constraint, projected geometry) is an
   * invalid edit and nothing changes.
   */
  setLineType(ids: string[], type: LineType): Promise<EditOutcome>;
  /**
   * Drag one or more points (sketch mode, B7). Several points move as a group: the first one goes to the pointer, the
   * others keep their offsets. Nothing touches the document until end(); there is at most one drag at a time and no
   * other edit while it runs (they answer invalid).
   */
  beginDrag(pointIds: string[]): SketchDrag;
  /**
   * Starts an undo group for ONE user action that takes several edits (a rectangle with the two dimensions typed with
   * it, a new dimension and its typed value): everything committed until close() is one undo step, and one undo or
   * redo takes all of it. Each edit still records its own sketch step (sketch.steps); only undo is grouped.
   *
   * An edit that is refused inside the group is not committed and the group keeps what succeeded: the document never
   * holds more or less than the edits that went through. A group without a commit leaves no undo step. Groups do not
   * nest (a second beginGroup throws); undo, redo and finish() end the open group. Everything committed while a group is
   * open joins it, a drag included, so keep the group to one action.
   */
  beginGroup(): UndoGroup;
  /**
   * True while any undo group of the document is open: a gesture's own, or the one a command keeps open while it waits
   * for the engine. A gesture that wants a group of its own checks this first and ignores the input when it is true
   * (beginGroup would throw, and committing into someone else's group would merge two actions into one undo step).
   */
  readonly grouping: boolean;
  /** beginGroup() for a sequence of awaited edits: closes the group when the action settles, also on a throw. */
  group<T>(action: () => Promise<T>): Promise<T>;
  /** Ends sketch mode; the model is rebuilt with the sketch. Not an undo step. Closes an open group. */
  finish(): Promise<void>;
  /**
   * "Projizieren" (tool project) and "Schnittmenge" (tool intersect): body edges, faces or whole bodies made before the sketch become fixed
   * geometry of it, worked out by the engine at every rebuild (SketchFeature.projections), as ONE undo step. Refused (nothing changes): a
   * body made at or after the sketch (projectLate), a mesh body (projectMesh), a source that gives nothing new (projectNothing), a sketch the engine refuses with them.
   * Absent on an editor without an engine side.
   */
  project?(tool: ProjectionTool, sources: readonly ProjectionSource[]): Promise<EditOutcome>;
  /**
   * An edge or the outline of a face of another part, or of this part at another place, as own fixed geometry, where it lies now (ONE undo step). Nothing about the
   * source is stored, so the copy does not follow it (model/sketch-foreign.ts). Refused: a mesh body (projectMesh), a curve without an own form (copyRational),
   * what gives nothing new (projectNothing).
   */
  copyForeign?(source: ForeignSource): Promise<EditOutcome>;
  /**
   * "Verknüpfung lösen": what the projection source of the projected element id brought in becomes own geometry of the sketch, held by fix
   * constraints, and the source leaves the projections (ONE undo step). The face's own edges cannot be unlinked (unlinkNotLinked).
   */
  unlinkProjected?(id: string): Promise<EditOutcome>;
  /**
   * "Projektion entfernen": the projection source of the projected element id leaves the projections; what it brought in is gone at once,
   * with the constraints and dimensions that named it (ONE undo step). The face's own edges cannot be removed (removeNotProjected); a
   * dimension that formulas use refuses it like remove does.
   */
  removeProjected?(id: string): Promise<EditOutcome>;
}

/** The handle of a drag in progress (SketchEditor.beginDrag). */
export interface SketchDrag {
  /**
   * The pointer is at (x, y) in sketch coordinates. The view follows (latest wins, stale answers are dropped: at
   * most one drag step is in the engine and one waits). Never an undo step.
   */
  moveTo(x: number, y: number): void;
  /**
   * Lets go: waits for the last step, solves the result once more with the element states and regions, and commits
   * it as exactly one undo step (nothing is committed when no point moved). Resolves with the outcome.
   */
  end(): Promise<EditOutcome>;
  /** Esc: the sketch is as it was before the drag; the document was never touched. */
  cancel(): void;
}

/** A closed region of a sketch, in sketch coordinates. */
export interface ProfileView {
  key: string;
  outer: string[];
  holes: string[][];
  area: number;
  /** Every curve of all its loops is fully determined (the engine's answer; needs the element states, false when they were not asked for). */
  determined: boolean;
  /**
   * Per loop, in the order of `loops` (the outer loop first, then the holes): every curve of that loop is fully determined.
   * Worked out from the element states of the same answer (profileView), so one free circle in a determined rectangle leaves
   * the rectangle's loop determined. What the highlight follows: band = the loops that are true, fill = the regions whose
   * first entry is true (the holes are cut out of the fill either way).
   */
  loopsDetermined: boolean[];
  /** (u, v) pairs and triangle indices, counter-clockwise seen from the normal. */
  fill: { positions: Float32Array; indices: Uint32Array };
  /** One closed outline per loop (u, v pairs, first point not repeated): outer loop counter-clockwise first, then the holes clockwise. */
  loops: Float32Array[];
}

/** The closed regions of a finished sketch in its own plane (what the extrude command offers to pick). */
export interface SketchProfiles {
  frame: PlaneFrame;
  profiles: ProfileView[];
}

export type ExtrudeExtent = "oneSide" | "symmetric" | "twoSides" | "toObject";
export type ExtrudeOperation = "newBody" | "join" | "cut" | "intersect";

export interface ExtrudeParams {
  /** The sketch region (a sketch input); always null for a face input, where set() ignores it. */
  region: string | null;
  extent: ExtrudeExtent;
  /** oneSide: sign = direction along the input's normal (a sketch normal, or a face's outward normal). symmetric: the total thickness. */
  distance: Quantity;
  /**
   * What the step does with its result. Absent in a patch: unchanged. The editor's view always has it; it is optional in the type
   * so that values written before joins existed (newBody) stay valid.
   */
  operation?: ExtrudeOperation;
  /**
   * join: the body the extruded part is fused into, made by an earlier step; null while none is chosen (a sketch input set to
   * join). Setting operation to join without a target takes the face's own body for a face input. Ignored for newBody.
   */
  target?: string | null;
  /** cut and intersect: the bodies besides `target` the step works on, in the order of the choice. Absent or empty: only the target. */
  moreTargets?: readonly string[];
  /**
   * The values of the extended extrusion. Each is absent (or null: cleared) while it is not used. taper, taper2 and startOffset
   * absent mean 0; distance2 and taper2 belong to twoSides, toObject to the extent toObject. The step stores a value only for the extent
   * that has it; the editor keeps the others, so going back to an extent restores them. Sketch input only (a face input has none of them).
   */
  taper?: Quantity | null;
  distance2?: Quantity | null;
  taper2?: Quantity | null;
  startOffset?: Quantity | null;
  toObject?: GeomRef | null;
  /** The keys of further regions of the sketch, extruded together with `region` in one tool body. */
  regions?: readonly string[];
}

/**
 * What ExtrudeEditor.set takes: any of the values above, and for a step that starts from a body face another face to start from. The
 * face is an input, not a value of the step's shape, so it is not part of ExtrudeParams (and the view's params never carry it).
 */
export type ExtrudePatch = Partial<ExtrudeParams> & {
  /**
   * A face input only (ignored for a sketch input, which keeps its sketch): the planar face the step starts from instead. This is how a
   * step whose face was lost to an earlier change (reference_lost) or cut into pieces by one (reference_ambiguous) is repaired. Its body must be made by a step before this one (the
   * view's `invalid` says when it is not). A join into the old face's own body follows to the new face's body, unless the target was
   * chosen separately; the plane of the old face is dropped until the next preview answer names the new one.
   */
  face?: BodyFaceRef;
};

export interface ExtrudeView {
  featureId: string;
  /** The step's name as the timeline shows it ("Extrusion1"). */
  name: string;
  /** The body the step's result goes to: the body it makes (newBody) or the join target; "" while a join has no target. */
  bodyId: string;
  /** The sketch of a sketch input; "" for a face input. */
  sketch: string;
  /** A face input: the body face the step starts from (frame and profiles stay null). Absent for a sketch input. */
  face?: BodyFaceRef;
  /**
   * A face input: the plane of that face as the body is just before this step (a point on the face and its outward normal),
   * where the distance handle sits and which way a positive distance grows. A join usually consumes the face, so it is not
   * looked up on the body as it is now: an edited step takes it from the engine's step state (StepStatus.inputPlane), a new
   * step from the face of the committed body (BodyFace.plane); every preview answer refreshes it. Absent for a sketch input,
   * and while the engine has not named it (the face is not found or not planar, or no answer yet).
   */
  facePlane?: FacePlane;
  frame: PlaneFrame | null;
  params: ExtrudeParams;
  /** Regions of the sketch for hover and selection in this command; null while loading. */
  profiles: ProfileView[] | null;
  /** State of the previewed step (null before the first preview answer). */
  step: StepStatus | null;
  /** A preview is being computed. */
  pending: boolean;
  /** Why the preview failed in the engine (crash, restart). */
  error?: Error;
  /**
   * Why the current values cannot become a step at all, so nothing is previewed and OK refuses: a join without a target, or a
   * change that takes away the body later steps build on (see document/extrude-input.ts, laterUsesOfBody). Absent when they can.
   */
  invalid?: string;
}

export interface ExtrudeEditor {
  readonly featureId: string;
  getView: () => ExtrudeView;
  subscribe: (listener: () => void) => () => void;
  /** Changes the dialog values; the body is previewed through the engine. */
  set(patch: ExtrudePatch): void;
  /** OK: commits the extrusion as one undo step after the preview of exactly these values succeeded. */
  commit(): Promise<EditOutcome>;
  /** Cancel: the document stays as it was; the preview body disappears. */
  cancel(): void;
}

export interface BodyMeshView {
  /** Model coordinates (mm): the payload's float32 view near the origin, origin + value in a Float64Array beyond (BodyMesh.origin, viewport/render-origin.ts). */
  positions: XyzArray;
  normals: Float32Array;
  indices: Uint32Array;
  triangleFace: Uint32Array;
  /** Model coordinates like positions, with the same origin. */
  edgePoints: XyzArray;
}

export interface BodyView {
  id: string;
  featureId: string;
  meshKey: string;
  preview: boolean;
  volume: number;
  area: number;
  bbox: BoundingBox;
  faces: BodyFace[];
  edges: BodyEdge[];
  /** The corners of the body with their persistent names (the view's vertex id is the index here); absent for an older engine. */
  vertices?: BodyVertex[];
  /** Present for a body made of the triangles of an inserted mesh file; it has one face, no edges and no corners. Absent: an exact solid. */
  kind?: "mesh";
  /** Centre of mass and moments of inertia at density 1; absent when the engine found none. */
  mass?: BodyMass;
  mesh: BodyMeshView;
}

/** Bodies and timeline states for viewport, browser tree and timeline. */
export interface ModelView {
  /** Revision of the shown result (0 before the first answer). */
  revision: number;
  purpose: "commit" | "preview" | null;
  outcome: "ok" | "warning" | "error" | null;
  steps: StepStatus[];
  bodies: BodyView[];
  /** The bodies a step used up (a combine's tools, a remove's bodies) with that step: not in `bodies`, still known to the document. */
  endedBodies: readonly EndedBody[];
  timings: ModelTimings | null;
  /** A rebuild is being computed. */
  pending: boolean;
  /** The last rebuild did not come back (crash, restart, refused document); it is sent again when the engine is ready. */
  error?: Error;
}

/**
 * The plane a sketch is created on or moved to: an origin plane, a planar face of a body, the plane of a constructionPlane step before the
 * sketch or a plane of a coordinateSystem step before it (the step must have worked in the shown model), or the plane of an existing sketch (the same plane reference, for a body face with the same
 * up direction, so the same sketch coordinates are the same points in space).
 */
export type SketchPlaneChoice =
  | { kind: "originPlane"; plane: OriginPlane }
  | { kind: "bodyFace"; face: BodyFaceRef }
  | { kind: "construction"; step: string }
  | { kind: "coordinateSystem"; step: string; part: OriginPlane }
  | { kind: "sketchPlane"; sketch: string };

export interface HalfCubeModel {
  readonly document: DocumentStore;
  /**
   * The store and the preview of the engine side, for the editors of the step kinds (model/preview-host.ts has the helpers a kind calls). Absent
   * on a model without an engine side (a stand-in); the model of the window always has it.
   */
  editorHost?(): ModelEditorHost;
  /** The mesh files of the document (model/meshes.ts). Absent on a model without an engine side. */
  readonly meshes?: ModelMeshes;
  /** What the settings of the user give a new drawing (model/drawing-edit.ts). Absent: a new drawing's title block is filled by the sheet alone. */
  readonly drawingDefaults?: (() => Promise<DrawingDefaults>) | undefined;
  /** The pictures on the surfaces of the document. Absent on a model without an engine side. */
  readonly surfacePictures?: SurfacePictures;
  /** The picture of the user that gives the light of a rendered picture. Absent on a model without an engine side. */
  readonly ownLight?: OwnLight;
  /** What a whole planned document is built and shown with before it counts (a file that comes in, a newer state of one). Absent on a model without an engine side. */
  readonly sync?: Pick<ModelSync, "setPreview" | "clearPreview" | "refresh" | "getView" | "shownDocument" | "refusalFor">;
  /** The engine's read-only questions about the last model.sync (the measure tool, the analysis displays). Absent on a model without an engine side. */
  readonly analysis?: AnalysisService;
  /** The largest value of a step's number while its dialog is open (model.maxValue). Absent on a model without an engine side. */
  readonly maxValues?: MaxValueService;
  /** The rendered pictures of the project. Absent on a model without an engine side. */
  readonly pictures?: ProjectPictures;
  /** Makes rendered pictures. Absent on a model without an engine side. */
  readonly render?: RenderSession;
  /** Makes films out of rendered pictures, and has those that are on the PC. Absent on a model without an engine side. */
  readonly films?: FilmStore;
  /** Opens a sketch on a sheet of a drawing, or a new one (model/sheet-sketch.ts). Absent on a model without an engine side. */
  openSheetSketch?(at: SheetSketchPlace): Promise<OpenSheetSketch | null>;
  /** The open technical drawing: what the engine is asked for it and the sheet built from it. Absent on a model without an engine side. */
  readonly drawings?: DrawingService;
  getModelView: () => ModelView;
  subscribeModel: (listener: () => void) => () => void;
  /**
   * Creates a sketch (one undo step) and opens it. An origin plane ("xy", or { kind: "originPlane", plane }) or a planar face of a
   * body ({ kind: "bodyFace", face }): the face must be planar in the shown model (otherwise a SketchPlaneError with face_not_planar
   * or face_not_found, and nothing is created); the sketch stores the up direction of the rule (document/sketch-plane.ts) and gets
   * the edges of the face as projected geometry.
   */
  startSketch(plane: OriginPlane | SketchPlaneChoice): Promise<SketchEditor>;
  /** Opens a sketch. A sketch on a body face whose face is lost rejects with a SketchPlaneError (choose its plane again first). */
  editSketch(featureId: string): Promise<SketchEditor>;
  /**
   * "Skizzenebene neu wählen": the sketch lies on another origin plane or body face from now on, as one undo step. Its own geometry
   * stays where it is in sketch coordinates; constraints that name projected geometry the new face does not have are left out by the
   * engine (projected_lost). Answers invalid (nothing changes) while the sketch is open and for an unknown sketch. A face that cannot
   * carry the sketch throws a SketchPlaneError, as with startSketch, and nothing changes: face_not_found or face_not_planar (the shown
   * model has no such planar face) in its problem, or no problem when its body or face is made at or after the sketch step. The model
   * is rebuilt with it like with any change.
   */
  setSketchPlane(featureId: string, plane: OriginPlane | SketchPlaneChoice): EditOutcome;
  /** Where the sketch lies in the shown model (see model/sketch-frames.ts). */
  sketchPlane(featureId: string): SketchPlaneState | null;
  /**
   * A new extrusion of a sketch region. Without operation it takes the default of document/extrude-input.ts (a region of a sketch on a
   * body face is joined to that body; otherwise a new body); join needs a target unless the sketch lies on a body face.
   */
  startExtrude(init: { sketch: string; region?: string; extent?: ExtrudeExtent; distance?: Quantity; operation?: ExtrudeOperation; target?: string }): ExtrudeEditor;
  /**
   * A new extrusion of a planar body face. Without operation it takes the default of document/extrude-input.ts
   * (defaultExtrudeOperation: joined to the face's own body); newBody makes a new body, join with a target fuses into that body.
   */
  startFaceExtrude(init: { face: BodyFaceRef; operation?: ExtrudeOperation; target?: string; extent?: ExtrudeExtent; distance?: Quantity }): ExtrudeEditor;
  /**
   * Opens an existing extrusion (sketch or face input). Distance, extent, operation and join target can be changed, and the face of a
   * face input can be replaced by another (set ignores region for it).
   */
  editExtrude(featureId: string): ExtrudeEditor;
  /**
   * The closed regions of a finished sketch, asked from the engine for exactly this sketch data (the answer is for the data
   * given, whatever the document holds by the time it arrives). Rejects when the engine cannot answer (crash, not ready).
   */
  sketchProfiles(sketch: SketchFeature): Promise<SketchProfiles>;
  /** Undo and redo of the document; the model follows. */
  undo(): boolean;
  redo(): boolean;
  dispose(): void;
}
