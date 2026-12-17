// Constraint tools ("Abhängigkeiten"): the user picks the references one after the other, and when the last one is picked the constraint is
// added. Every tool says in its spec which pick may come next (so the view lights up only what fits and a click on anything else changes nothing),
// what the hint line asks for at each step, and in which order the engine wants the references. The same rules apply when the constraint is
// applied to what is selected already (constraintMadeFromSelection).
//
// Two tools do more than add: "fix" switches (what is held already is released, in one undo step) and "curvature" replaces a tangent on the same
// pair of curves (applyConstraint). Rules about the geometry itself (which curves have ends, which meet) are in constraint-ends.ts.
import { elementKindOfId } from "../../document/element-kind.ts";
import { PROJECTED_EDGE, SKETCH_AXIS_U, SKETCH_AXIS_V, SKETCH_ORIGIN, isProjectedId, isProjectedPointId, type ConstraintKind } from "../../document/types.ts";
import type { EditOutcome, SketchEditor, SketchView } from "../../model/index.ts";
import { projectedReferenceKind, withProjectedEnds } from "../../model/projected-references.ts";
import type { SketchHit } from "../../viewport/sketch/types.ts";
import { centreOf, constraintsOn, endPointsOf, fixesOf, sameSplineShape, shareEndPoint } from "./constraint-ends.ts";
import { BaseTool, type NoticeId, type PromptId, type Pointer, type ToolContext, type ToolId } from "./tool.ts";

declare module "./tool.ts" {
  /** The prompts of the constraint tools at each of their steps (the texts are in i18n/<lang>/sketch/constraints.ts). */
  interface DrawPromptIds {
    coincidentFirst: true;
    coincidentAfterPoint: true;
    coincidentAfterCurve: true;
    pointOnCurveFirst: true;
    pointOnCurveAfterPoint: true;
    pointOnCurveAfterCurve: true;
    parallelSecond: true;
    perpendicularSecond: true;
    equalFirst: true;
    equalSecondLine: true;
    equalSecondRound: true;
    equalSecondEllipse: true;
    fixFirst: true;
    tangentFirst: true;
    tangentSecond: true;
    midpointFirst: true;
    midpointAfterPoint: true;
    midpointAfterCurve: true;
    concentricFirst: true;
    concentricSecond: true;
    collinearFirst: true;
    collinearSecond: true;
    symmetricFirst: true;
    symmetricSecondPoint: true;
    symmetricSecondCurve: true;
    symmetricMirrorPoints: true;
    symmetricMirrorCurves: true;
    curvatureFirst: true;
    curvatureSecond: true;
  }
  /** Why a pick does not fit, and what a tool did besides adding (sketch.notice.*). */
  interface ConstraintNoticeIds {
    fixReleased: true;
    curvatureReplacesTangent: true;
    tangentTwoLines: true;
    tangentNoJoint: true;
    tangentClosedSpline: true;
    tangentEllipse: true;
    curvatureNoJoint: true;
    curvatureNoEnds: true;
    curvatureTwoLines: true;
    curvatureLineCurved: true;
    curvatureSelf: true;
    concentricSameCentre: true;
  }
}

/** What a reference is. */
export type RefKind = "point" | "line" | "circle" | "arc" | "ellipse" | "ellipseArc" | "spline" | "conic" | "axis";
export interface Ref {
  /** Engine reference: "p3", "l4", "c2", "@origin", "@axisU", "@axisV", or projected geometry of a sketch on a body face. */
  id: string;
  kind: RefKind;
}

/**
 * The reference a hit stands for. A projected arc, ellipse, elliptical arc or spline is a reference like one of the sketch (a fixed curve of
 * the solver), unless the engine keeps it out of the solver (model/projected-references.ts); that is read from the view's projected geometry,
 * and without the view only a projected arc counts.
 */
export function refOfHit(hit: SketchHit | null, view?: SketchView): Ref | null {
  if (!hit) return null;
  if (hit.kind === "point") return { id: hit.id, kind: "point" };
  if (hit.kind === "origin") return { id: SKETCH_ORIGIN, kind: "point" };
  if (hit.kind === "line") return { id: hit.id, kind: "line" };
  if (hit.kind === "circle") return { id: hit.id, kind: "circle" };
  if (hit.kind === "arc" || hit.kind === "ellipse" || hit.kind === "ellipseArc" || hit.kind === "spline" || hit.kind === "conic") {
    if (!isProjectedId(hit.id)) return { id: hit.id, kind: hit.kind };
    const kind = view ? projectedReferenceKind(view.projected, hit.id) : hit.kind === "arc" ? "arc" : null;
    return kind === hit.kind ? { id: hit.id, kind } : null;
  }
  if (hit.kind === "axis") return { id: hit.axis === "u" ? SKETCH_AXIS_U : SKETCH_AXIS_V, kind: "axis" };
  return null;
}

/**
 * The kind of a sketch element from its id letter (p point, l line, c circle, r arc, e ellipse, u elliptical arc, n spline, o conic; document/element-kind.ts).
 * Projected geometry: a projected point by its id, a projected edge by what the view says it is (a line, circle, arc, ellipse, elliptical arc
 * or spline the engine takes as a reference, model/projected-references.ts; without the view nothing is known).
 */
export function refOfId(id: string, view?: SketchView): Ref | null {
  if (isProjectedPointId(id)) return { id, kind: "point" };
  if (id.startsWith(PROJECTED_EDGE)) {
    const kind = projectedReferenceKind(view?.projected, id);
    return kind !== null && kind !== "point" ? { id, kind } : null;
  }
  if (id === SKETCH_AXIS_U || id === SKETCH_AXIS_V) return { id, kind: "axis" };
  const kind = elementKindOfId(id);
  return kind === "point" || kind === "line" || kind === "circle" || kind === "arc" || kind === "ellipse" || kind === "ellipseArc" || kind === "spline" || kind === "conic" ? { id, kind } : null;
}

export type ConstraintToolId = Extract<ToolId, ConstraintKind>;

/** The answer to "may this reference come next?": yes, no and nothing to say, or no with the notice that says why. */
export type Verdict = true | false | NoticeId;

/** A constraint ready to be added: its kind (not always the tool's own: "coincident" on a point and a curve makes a pointOnCurve) and the references in engine order. */
export interface MadeConstraint {
  kind: ConstraintKind;
  refs: string[];
}

interface Spec {
  /** How many references the constraint takes (the tool makes it with the pick that completes them); "fix" takes any number from a selection. */
  need: number;
  many?: true;
  /** May `ref` be the pick after `picks`? The view is asked for what depends on the sketch (which curves meet at an end point); without it those rules say no. */
  accepts(picks: readonly Ref[], ref: Ref, view?: SketchView): Verdict;
  /** The references of the complete list of picks in the order the engine wants them, or null when they do not make a valid constraint. */
  resolve(refs: readonly Ref[], view?: SketchView): string[] | null;
  /** The kind the picks make; the tool's own kind when absent. */
  kindOf?(refs: readonly Ref[]): ConstraintKind;
  /** What the hint line asks for with these picks made. */
  prompt(picks: readonly Ref[]): PromptId;
}

// ------------------------------------------------------------------------------------------------ what a reference is

const isPoint = (r: Ref): boolean => r.kind === "point";
const isLine = (r: Ref): boolean => r.kind === "line";
/** A line, or one of the axes (which stand for lines in some constraints). */
const isLineLike = (r: Ref): boolean => r.kind === "line" || r.kind === "axis";
/** Every kind the engine takes as a curve of a constraint (a text is none, an axis is not one either). */
const isCurve = (r: Ref): boolean => r.kind === "line" || r.kind === "circle" || r.kind === "arc" || r.kind === "ellipse" || r.kind === "ellipseArc" || r.kind === "spline" || r.kind === "conic";
/** Circle and arc share one radius, ellipse and elliptical arc share their radii. */
const isRound = (r: Ref): boolean => r.kind === "circle" || r.kind === "arc";
const isElliptic = (r: Ref): boolean => r.kind === "ellipse" || r.kind === "ellipseArc";
/** What has a centre point a concentric constraint can join. */
const isCentred = (r: Ref): boolean => isRound(r) || isElliptic(r);
/** Where a point can be the middle: of a line, or of the arc. */
const hasMiddle = (r: Ref): boolean => r.kind === "line" || r.kind === "arc";
/** A curve that is bent everywhere: next to a line it can never have the same curvature. */
const isBent = (r: Ref): boolean => r.kind === "arc" || r.kind === "ellipseArc" || r.kind === "conic";

const distinct = (a: Ref, b: Ref): boolean => a.id !== b.id;
/** Geometry the sketch cannot move: the origin, the axes and projected geometry. A constraint needs at least one other reference. */
export const isFixedRef = (r: Ref): boolean => r.kind === "axis" || r.id === SKETCH_ORIGIN || isProjectedId(r.id);

/** An engine reference that names fixed geometry (the origin, an axis, projected geometry of a sketch on a body face). */
export const isFixedId = (id: string): boolean => id === SKETCH_ORIGIN || id === SKETCH_AXIS_U || id === SKETCH_AXIS_V || isProjectedId(id);

/** Whether the curve has ends: a line, an arc, an elliptical arc, a conic or an open spline (a circle, an ellipse and a closed spline have none). */
function hasEnds(r: Ref, view?: SketchView): boolean {
  if (r.kind === "spline") return view ? endPointsOf(withProjectedEnds(view, view.projected), r.id) !== null : true;
  return r.kind === "line" || r.kind === "arc" || r.kind === "ellipseArc" || r.kind === "conic";
}

// ------------------------------------------------------------------------------------------------ the specs

/** The pair rules of two lines or axes: not the same one, not two axes. */
function lineLine(picks: readonly Ref[], ref: Ref): Verdict {
  if (!isLineLike(ref)) return false;
  const a = picks[0];
  if (!a) return true;
  // Two fixed axes would say nothing about the sketch; one of them has to be a line.
  return distinct(a, ref) && !(a.kind === "axis" && ref.kind === "axis");
}

/** What a tangent of these two curves can be, or the notice that says why not: everywhere on a line and a round curve, at an end point shared by two curves with ends. */
function tangentFit(a: Ref, b: Ref, view?: SketchView): Verdict {
  if (a.kind === "line" && b.kind === "line") return "tangentTwoLines";
  const everywhere = (x: Ref, y: Ref): boolean => (x.kind === "line" && (isRound(y) || isElliptic(y))) || (isRound(x) && isRound(y));
  if (everywhere(a, b) || everywhere(b, a)) return true;
  // An ellipse has no ends, so it can only touch a line (the engine does not map it against a circle, an arc or another ellipse).
  if (a.kind === "ellipse" || b.kind === "ellipse") return "tangentEllipse";
  if (view && [a, b].some((r) => r.kind === "spline" && !hasEnds(r, view))) return "tangentClosedSpline";
  // A projected curve with ends meets an own one at a joint like an own curve (the tangent there is the same planegcs equation).
  return view && hasEnds(a, view) && hasEnds(b, view) && shareEndPoint(withProjectedEnds(view, view.projected), a.id, b.id) ? true : "tangentNoJoint";
}

/** What a curvature joint of these two curves can be, or the notice that says why not (the sentences of the codes of model/sketch-shape.ts). */
function curvatureFit(a: Ref, b: Ref, view?: SketchView): Verdict {
  if (a.id === b.id) return "curvatureSelf";
  if (!hasEnds(a, view) || !hasEnds(b, view)) return "curvatureNoEnds";
  if (a.kind === "line" && b.kind === "line") return "curvatureTwoLines";
  if ((a.kind === "line" && isBent(b)) || (b.kind === "line" && isBent(a))) return "curvatureLineCurved";
  return view && shareEndPoint(view, a.id, b.id) ? true : "curvatureNoJoint";
}

/** Makes a spec from its rules: `resolve` is the rules applied pick by pick, then the order of the references. */
function spec(def: {
  need: number;
  many?: true;
  accepts: Spec["accepts"];
  order?: (refs: readonly Ref[]) => Ref[];
  kindOf?: Spec["kindOf"];
  prompt: Spec["prompt"];
}): Spec {
  const resolve: Spec["resolve"] = (refs, view) => {
    if (def.many ? refs.length < def.need : refs.length !== def.need) return null;
    for (let i = 0; i < refs.length; i += 1) if (def.accepts(refs.slice(0, i), refs[i]!, view) !== true) return null;
    return (def.order ? def.order(refs) : [...refs]).map((r) => r.id);
  };
  return { need: def.need, ...(def.many ? { many: def.many } : {}), accepts: def.accepts, resolve, ...(def.kindOf ? { kindOf: def.kindOf } : {}), prompt: def.prompt };
}

/** A point first, then a curve (the order of a point on a curve, a midpoint). */
const pointFirst = (refs: readonly Ref[]): Ref[] => (isPoint(refs[0]!) ? [...refs] : [refs[1]!, refs[0]!]);

/** A point and a curve in either order, or (when `pointsToo`) two points. */
function pointAndCurve(picks: readonly Ref[], ref: Ref, pointsToo: boolean): Verdict {
  const a = picks[0];
  if (!a) return isPoint(ref) || isCurve(ref);
  if (!distinct(a, ref)) return false;
  if (isPoint(a)) return isCurve(ref) || (pointsToo && isPoint(ref));
  return isPoint(ref);
}

/** The family a pair of "equal" has to share: lines, circles and arcs, ellipses and elliptical arcs. */
const equalFamily = (r: Ref): "line" | "round" | "ellipse" | null => (isLine(r) ? "line" : isRound(r) ? "round" : isElliptic(r) ? "ellipse" : null);

export const constraintSpecs: Record<ConstraintToolId, Spec> = {
  coincident: spec({
    need: 2,
    accepts: (picks, ref) => pointAndCurve(picks, ref, true),
    // Two points join; a point and a curve (in either order) is a point on the curve.
    order: pointFirst,
    kindOf: (refs) => (refs.every(isPoint) ? "coincident" : "pointOnCurve"),
    prompt: (picks) => (picks.length === 0 ? "coincidentFirst" : isPoint(picks[0]!) ? "coincidentAfterPoint" : "coincidentAfterCurve"),
  }),
  pointOnCurve: spec({
    need: 2,
    accepts: (picks, ref) => pointAndCurve(picks, ref, false),
    order: pointFirst,
    prompt: (picks) => (picks.length === 0 ? "pointOnCurveFirst" : isPoint(picks[0]!) ? "pointOnCurveAfterPoint" : "pointOnCurveAfterCurve"),
  }),
  horizontal: spec({ need: 1, accepts: (picks, ref) => picks.length === 0 && isLine(ref), prompt: () => "horizontal" }),
  vertical: spec({ need: 1, accepts: (picks, ref) => picks.length === 0 && isLine(ref), prompt: () => "vertical" }),
  fix: spec({ need: 1, many: true, accepts: (picks, ref) => (isPoint(ref) || isCurve(ref)) && !picks.some((p) => p.id === ref.id), prompt: () => "fixFirst" }),
  parallel: spec({ need: 2, accepts: lineLine, prompt: (picks) => (picks.length === 0 ? "parallel" : "parallelSecond") }),
  perpendicular: spec({ need: 2, accepts: lineLine, prompt: (picks) => (picks.length === 0 ? "perpendicular" : "perpendicularSecond") }),
  equal: spec({
    need: 2,
    accepts: (picks, ref) => {
      const family = equalFamily(ref);
      const a = picks[0];
      if (!a) return family !== null;
      return family !== null && family === equalFamily(a) && distinct(a, ref);
    },
    prompt: (picks) => {
      const family = picks[0] ? equalFamily(picks[0]) : null;
      return family === "line" ? "equalSecondLine" : family === "round" ? "equalSecondRound" : family === "ellipse" ? "equalSecondEllipse" : "equalFirst";
    },
  }),
  tangent: spec({
    need: 2,
    accepts: (picks, ref, view) => {
      if (!isCurve(ref)) return false;
      const a = picks[0];
      if (!a) return true;
      return distinct(a, ref) ? tangentFit(a, ref, view) : false;
    },
    prompt: (picks) => (picks.length === 0 ? "tangentFirst" : "tangentSecond"),
  }),
  midpoint: spec({
    need: 2,
    accepts: (picks, ref) => {
      const a = picks[0];
      if (!a) return isPoint(ref) || hasMiddle(ref);
      if (!distinct(a, ref)) return false;
      return isPoint(a) ? hasMiddle(ref) : isPoint(ref);
    },
    order: pointFirst,
    prompt: (picks) => (picks.length === 0 ? "midpointFirst" : isPoint(picks[0]!) ? "midpointAfterPoint" : "midpointAfterCurve"),
  }),
  concentric: spec({
    need: 2,
    accepts: (picks, ref, view) => {
      if (!isCentred(ref)) return false;
      const a = picks[0];
      if (!a) return true;
      if (!distinct(a, ref)) return false;
      // Two curves around one centre point are concentric already (the engine refuses the constraint as meaningless).
      const [ca, cb] = view ? [centreOf(view, a.id), centreOf(view, ref.id)] : [null, null];
      return ca !== null && ca === cb ? "concentricSameCentre" : true;
    },
    prompt: (picks) => (picks.length === 0 ? "concentricFirst" : "concentricSecond"),
  }),
  collinear: spec({
    need: 2,
    // Like parallel and perpendicular: a line or an axis, but not two axes (two fixed axes would say nothing about the sketch).
    accepts: lineLine,
    prompt: (picks) => (picks.length === 0 ? "collinearFirst" : "collinearSecond"),
  }),
  symmetric: spec({
    need: 3,
    accepts: (picks, ref, view) => {
      const [a, b] = picks;
      if (!a) return isPoint(ref) || isCurve(ref);
      if (picks.some((p) => !distinct(p, ref))) return false;
      if (!b) {
        // The two that are mirror images of each other: two points, or two curves of one kind (two splines only with the same number of poles and knots).
        if (isPoint(a)) return isPoint(ref);
        if (!isCurve(ref) || ref.kind !== a.kind) return false;
        return ref.kind !== "spline" || (view !== undefined && sameSplineShape(view, a.id, ref.id));
      }
      // The mirror comes last: a line, a centre line or an axis; for two points a point is a mirror too (a point mirror).
      return isPoint(a) ? isLineLike(ref) || isPoint(ref) : isLineLike(ref);
    },
    prompt: (picks) => (picks.length === 0 ? "symmetricFirst" : picks.length === 1 ? (isPoint(picks[0]!) ? "symmetricSecondPoint" : "symmetricSecondCurve") : isPoint(picks[0]!) ? "symmetricMirrorPoints" : "symmetricMirrorCurves"),
  }),
  curvature: spec({
    need: 2,
    accepts: (picks, ref, view) => {
      if (!isCurve(ref)) return false;
      const a = picks[0];
      if (!a) return hasEnds(ref, view) ? true : "curvatureNoEnds";
      return curvatureFit(a, ref, view);
    },
    prompt: (picks) => (picks.length === 0 ? "curvatureFirst" : "curvatureSecond"),
  }),
};

// ------------------------------------------------------------------------------------------------ making a constraint

/** Whether the picks name nothing the sketch can move: a constraint needs at least one other reference (for "fix" none of them may be fixed geometry). */
function onlyFixed(s: Spec, refs: readonly Ref[]): boolean {
  return s.many ? refs.some(isFixedRef) : refs.length >= s.need && refs.slice(0, s.need).every(isFixedRef);
}

/**
 * May `ref` be the next pick of the tool after `picks`? true, or false (nothing to say), or the notice that says why not. A reference that makes
 * a constraint of fixed geometry only is refused with the notice "fixedConstraint".
 */
export function judgePick(tool: ConstraintToolId, picks: readonly Ref[], ref: Ref, view?: SketchView): Verdict {
  const s = constraintSpecs[tool];
  if (!s.many && picks.length >= s.need) return false;
  const verdict = s.accepts(picks, ref, view);
  if (verdict !== true) return verdict;
  if ((s.many || picks.length + 1 === s.need) && onlyFixed(s, [...picks, ref])) return "fixedConstraint";
  return true;
}

/** The constraint the references make for the tool (kind and references in engine order), or null when they make none (also when every one of them is fixed geometry). */
export function makeConstraint(tool: ConstraintToolId, refs: readonly Ref[], view?: SketchView): MadeConstraint | null {
  const s = constraintSpecs[tool];
  if (onlyFixed(s, refs)) return null;
  const ids = s.resolve(refs, view);
  return ids ? { kind: s.kindOf ? s.kindOf(refs) : tool, refs: ids } : null;
}

/** The references of a constraint in engine order, or null when they make none (also when every one of them is fixed geometry). */
export function resolveConstraint(kind: ConstraintToolId, refs: readonly Ref[], view?: SketchView): string[] | null {
  return makeConstraint(kind, refs, view)?.refs ?? null;
}

/** The constraint of what is selected now, or null when the selection does not fit the tool. Symmetry takes the mirror out of the selection wherever it stands. */
export function constraintMadeFromSelection(tool: ConstraintToolId, selection: readonly string[], view?: SketchView): MadeConstraint | null {
  const refs = selection.map((id) => refOfId(id, view));
  if (refs.some((r) => r === null)) return null;
  const all = refs as Ref[];
  const tries = tool === "symmetric" && all.length === 3 ? [all, [all[0]!, all[2]!, all[1]!], [all[1]!, all[2]!, all[0]!]] : [all];
  for (const list of tries) {
    const made = makeConstraint(tool, list, view);
    if (made) return made;
  }
  return null;
}

/** The references of a constraint made from what is selected now, or null when the selection does not fit the kind. */
export function constraintFromSelection(kind: ConstraintToolId, selection: readonly string[], view?: SketchView): string[] | null {
  return constraintMadeFromSelection(kind, selection, view)?.refs ?? null;
}

// ------------------------------------------------------------------------------------------------ applying it

/**
 * Fixing switches: when every reference is held already, its "fix" constraints are removed (released); otherwise the ones not held are fixed. One
 * undo step. Several fixes are ONE edit (one draft, one request to the engine): when the engine refuses it, nothing is committed.
 */
async function toggleFix(editor: SketchEditor, refs: readonly string[], notify?: (notice: NoticeId) => void): Promise<EditOutcome> {
  const held = refs.map((id) => fixesOf(editor.getView(), id));
  if (held.every((ids) => ids.length > 0)) {
    const released = await editor.remove(held.flat());
    if (released.ok) notify?.("fixReleased");
    return released;
  }
  const todo = refs.filter((_, i) => held[i]!.length === 0);
  if (todo.length === 1) return editor.addConstraint("fix", [todo[0]!]);
  // No single fix is to blame for a refusal, so none is explained.
  return editor.changeConstraints({ remove: [], add: todo.map((id) => ({ kind: "fix" as const, refs: [id] })) });
}

/**
 * Curvature on two curves that are tangent already replaces the tangent (curvature contains it, so both together would only repeat each other):
 * the tangent goes and the curvature comes in ONE edit (one draft, one request to the engine, one undo step). When the engine refuses the
 * curvature (a dimension that does not fit, a solver that cannot map it) nothing is committed: the tangent keeps its id and its step, no undo
 * step is made, and the refusal (explained for the curvature) is the outcome.
 */
async function replaceTangent(editor: SketchEditor, made: MadeConstraint, tangents: readonly string[], notify?: (notice: NoticeId) => void): Promise<EditOutcome> {
  const outcome = await editor.changeConstraints({ remove: tangents, add: [{ kind: "curvature", refs: made.refs }], explain: 0 });
  if (outcome.ok) notify?.("curvatureReplacesTangent");
  return outcome;
}

/**
 * Adds the constraint to the sketch through the editor: one undo step. Most kinds are one call; "fix" switches (toggleFix) and "curvature"
 * replaces a tangent on the same two curves (replaceTangent). `notify` is told what the tool did besides adding (a notice of the hint bar).
 */
export async function applyConstraint(editor: SketchEditor, made: MadeConstraint, notify?: (notice: NoticeId) => void): Promise<EditOutcome> {
  if (made.kind === "fix") return toggleFix(editor, made.refs, notify);
  if (made.kind === "curvature") {
    const tangents = constraintsOn(editor.getView(), "tangent", made.refs[0]!, made.refs[1]!);
    if (tangents.length > 0) return replaceTangent(editor, made, tangents, notify);
  }
  return editor.addConstraint(made.kind, made.refs);
}

// ------------------------------------------------------------------------------------------------ the tool

export class ConstraintTool extends BaseTool {
  private picks: Ref[] = [];
  private working = false;

  readonly id: ConstraintToolId;

  constructor(ctx: ToolContext, id: ConstraintToolId) {
    super(ctx);
    this.id = id;
  }

  inProgress(): boolean {
    return this.picks.length > 0;
  }

  reset(): void {
    this.picks = [];
  }

  /** Esc and the right mouse button take back the last pick; the tool stays and the other picks stay. */
  cancelStep(): void {
    this.picks = this.picks.slice(0, -1);
  }

  prompt(): PromptId {
    return constraintSpecs[this.id].prompt(this.picks);
  }

  override highlight(): string[] {
    return this.picks.filter((p) => p.kind !== "axis" && p.id !== SKETCH_ORIGIN).map((p) => p.id);
  }

  canTake(hit: SketchHit): boolean {
    const view = this.ctx.view();
    const ref = refOfHit(hit, view);
    return ref !== null && judgePick(this.id, this.picks, ref, view) === true;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    const view = this.ctx.view();
    const ref = refOfHit(pointer.hit, view);
    if (!ref) return;
    const verdict = judgePick(this.id, this.picks, ref, view);
    if (verdict !== true) {
      // A pick that does not fit changes nothing; the notice says why where that is not obvious from the hint.
      if (verdict) this.ctx.notify(verdict);
      return;
    }
    this.picks = [...this.picks, ref];
    if (this.picks.length < constraintSpecs[this.id].need) return;
    const made = makeConstraint(this.id, this.picks, view);
    this.picks = [];
    if (!made) return;
    this.working = true;
    try {
      const said: { notice?: NoticeId } = {};
      const outcome = await this.ctx.run({ kind: "constraint", constraint: made }, () => applyConstraint(this.ctx.editor, made, (n) => (said.notice = n)));
      // After the run: a message of the tool says what it did (released a fix, replaced a tangent).
      if (outcome.ok && said.notice) this.ctx.notify(said.notice);
    } finally {
      this.working = false;
    }
  }
}
