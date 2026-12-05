// What the fillet and chamfer modules (sketch-modify/fillet.ts, chamfer.ts) do alike: find the corner points of two curves, cut both curves at the
// ends the plan gives them (the rules of the rest of the sketch are those of curve-rewrite.ts), and keep the corner point where the corner rule says so.
// Pure functions on the draft of one modification.
import type { ProjectedGeometry, SketchData } from "../document/types.ts";
import { curveGeometry, type CurveGeom, type GeometrySource, type Pt } from "./curve-pieces.ts";
import { cornerPointRule, keepCorner, splitCurve, type CornerRule } from "./curve-rewrite.ts";
import { endIds, sketchScale, type CornerCut } from "./fillet-math.ts";
import type { DroppedItem, ModifyDraft } from "./sketch-modify.ts";
import { markCutEnds } from "./sketch-shapes/spline.ts";
import { Invalid } from "./sketch-shape.ts";

/** The sketch as a source of geometry: its own curves and the fixed ones of a face. */
export function sourceOf(sketch: SketchData, projected: ProjectedGeometry | null | undefined): GeometrySource {
  return { ...sketch, projected: projected ?? null };
}

/** The geometry of a curve of the draft, or an error naming the curve (only a command or a script can name one the sketch does not have). */
export function curveOfDraft(draft: ModifyDraft, projected: ProjectedGeometry | null | undefined, id: string): CurveGeom {
  const g = curveGeometry(sourceOf(draft.sketch, projected), id);
  if (!g) throw new Invalid(`The sketch has no curve "${id}" that can be rounded or chamfered.`);
  return g;
}

const positionOf = (sketch: SketchData, id: string): Pt => {
  const p = sketch.points.find((q) => q.id === id);
  if (!p) throw new Invalid(`The sketch has no point "${id}".`);
  return [p.x, p.y];
};

/**
 * The points at the corner of two curves: the end each of them loses and where those lie at one place (the same point, or two points at one place;
 * within 1e-6 of the size of the sketch). With `at` (the crossing of two lines) only ends at that place count. Empty when the curves do not end at the
 * corner: they leave a gap, and nothing has to stay.
 */
export function cornerEnds(sketch: SketchData, a: { id: string; cut: CornerCut }, b: { id: string; cut: CornerCut }, at?: Pt): string[] {
  const ea = endIds(sketch, a.id)?.[a.cut.goneEnd];
  const eb = endIds(sketch, b.id)?.[b.cut.goneEnd];
  if (ea === undefined || eb === undefined) return [];
  const tol = 1e-6 * sketchScale(sketch);
  const pa = positionOf(sketch, ea);
  const pb = positionOf(sketch, eb);
  if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > tol) return [];
  if (at && Math.hypot(pa[0] - at[0], pa[1] - at[1]) > tol) return [];
  return [...new Set([ea, eb])];
}

export interface Trimmed {
  /** The ids the two curves have after the cut (a line or an arc keeps its id). */
  readonly aKept: string;
  readonly bKept: string;
  /** The points that are the new ends of the two curves. */
  readonly aEnd: string;
  readonly bEnd: string;
  /** The rule for the corner point, made before the cut. */
  readonly rule: CornerRule;
  /** The constraints and dimensions the two cuts took away (SplitResult.dropped of both). */
  readonly dropped: readonly DroppedItem[];
}

/**
 * Cuts both curves of a corner at their new ends. The corner point is kept for the rule's sake (cornerPointRule): at a chamfer always, at
 * a fillet when something besides the two curves holds it (a corner that falls goes with the part of the curves that went). The caller finishes
 * with keepCorner (or keeps a new point it made itself).
 */
export function trimCorner(
  draft: ModifyDraft,
  a: { id: string; cut: CornerCut },
  b: { id: string; cut: CornerCut },
  kind: "fillet" | "chamfer",
  projected: ProjectedGeometry | null | undefined,
  at?: Pt,
): Trimmed {
  const rule = cornerPointRule(draft.sketch, [a.id, b.id], cornerEnds(draft.sketch, a, b, at), kind);
  const dropped: DroppedItem[] = [];
  const cut = (c: { id: string; cut: CornerCut }): { kept: string; end: string } => {
    const done = splitCurve(draft, { curve: c.id, pieces: [c.cut.piece], keepPoints: rule.keep ? rule.points : [], projected: projected ?? null });
    // A fit point spline that is cut keeps its form: the new end gets no natural end condition, whatever holds it tangent.
    markCutEnds(draft, [c.cut.piece], done);
    dropped.push(...done.dropped);
    const ends = done.ends[0]!;
    return { kept: done.kept, end: c.cut.newEnd === "from" ? ends[0] : ends[1] };
  };
  const first = cut(a);
  const second = cut(b);
  return { aKept: first.kept, bKept: second.kept, aEnd: first.end, bEnd: second.end, rule, dropped };
}

/** Keeps the corner point of a trimmed corner (see keepCorner), when the rule says so; returns its id, or null when the corner falls. */
export function finishCorner(draft: ModifyDraft, trimmed: Trimmed, point?: string): string | null {
  const rule = point !== undefined ? { ...trimmed.rule, points: [point], keep: true } : trimmed.rule;
  if (!rule.keep || rule.points.length === 0) return null;
  return keepCorner(draft, rule, [trimmed.aKept, trimmed.bKept]);
}
