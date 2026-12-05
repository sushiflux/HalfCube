// Where the curves of the open sketch cut each other, for the tools of trim, extend and break (2t) and the corner tools (2f): the engine's
// answer to sketch.curveOps (op cuts) kept once per sketch state, and the pieces under the pointer worked out from it locally, so moving the
// pointer asks the engine nothing. The cuts come from the same computation the engine cuts the regions with, so a piece found
// here ends where a region ends.
//
// Everything here is lookup and arithmetic; what the pieces do to the sketch is curve-rewrite.ts. The pieces are worked out only for the
// curve the pointer is on and only to show and to hand over on a click: nothing is ever trimmed without that click (patent rule of trim,
// extend and break), and nothing is computed on a server or drawn into an offscreen buffer for picking.
import type { CurveCut, CurveCuts, CurveExtensionHit } from "../engine/generated/protocol.ts";
import { curveGeometry, nearestParameter, parameterRange, wrapParameter, type CurveGeom, type GeometrySource, type Pt } from "./curve-pieces.ts";
import type { CurvePieceSpec, PieceEnd } from "./curve-rewrite.ts";
import type { CurveOpsOutcome } from "./editors.ts";

// ---------------------------------------------------------------------------------------------------------------------
// The answer per sketch state

/**
 * The cuts of one sketch state. The key is the object that stands for the state the engine is asked about: the editor's committed view
 * (SketchEditor.getView() while view.preview is false), which changes exactly when the sketch the editor works from changes (an edit, undo,
 * redo, a formula that moved the sketch). A new key forgets the old answer; asking again for the same key while the first question runs
 * returns the same promise. A failure of the engine is not kept (the next question asks again); a problem of the sketch is kept with its state.
 */
export class CurveCutsCache {
  private key: object | null = null;
  private pending: Promise<CurveOpsOutcome<CurveCuts[]>> | null = null;
  private value: readonly CurveCuts[] | null = null;

  /** The answer for this state: asked once through `ask` (curveOpsThrough(ctx, { op: "cuts" }) in a tool). */
  get(key: object, ask: () => Promise<CurveOpsOutcome<CurveCuts[]>>): Promise<CurveOpsOutcome<CurveCuts[]>> {
    if (this.key === key && this.pending) return this.pending;
    this.key = key;
    this.value = null;
    const asked = ask().then(
      (out) => {
        if (this.key === key) {
          if (out.ok) this.value = out.value;
          else if (out.reason === "engine") this.pending = null;
        }
        return out;
      },
      (e: unknown) => {
        if (this.key === key) this.pending = null;
        return { ok: false, reason: "engine", error: e instanceof Error ? e : new Error(String(e)) } as const;
      },
    );
    this.pending = asked;
    return asked;
  }

  /** The cuts of this state when they have arrived, else null (the pointer then shows no piece yet). */
  current(key: object): readonly CurveCuts[] | null {
    return this.key === key ? this.value : null;
  }

  /** Forgets everything (the tool ends). */
  clear(): void {
    this.key = null;
    this.pending = null;
    this.value = null;
  }
}

/** The entry of one curve in the answer, or null when the engine did not list it (no curve). */
export function cutsOf(all: readonly CurveCuts[], curve: string): CurveCuts | null {
  return all.find((c) => c.curve === curve) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The curve under the pointer

export interface CurveHit {
  curve: string;
  /** The parameter of the nearest point (as CurveCut.t). */
  t: number;
  point: Pt;
  /** mm from the pointer. */
  distance: number;
}

/** The ids of the curves a cut tool can work on: own lines, circles, arcs, ellipses, ellipse arcs, splines and conics (no text), then projected ones. */
function curveIds(s: GeometrySource, projected: boolean): string[] {
  const own = [s.lines, s.circles, s.arcs, s.ellipses, s.ellipseArcs, s.splines, s.conics].flatMap((list) => (list ?? []).map((c) => c.id));
  if (!projected || !s.projected) return own;
  return [...own, ...s.projected.lines.map((l) => l.id), ...s.projected.circles.map((c) => c.id), ...s.projected.arcs.map((a) => a.id)];
}

/**
 * The curve nearest to the pointer within `toleranceMm` (the pick distance in pixels over the view's scale, fixed in pixels like every pick), or
 * null. `projected`: also the projected curves of the face (they bound pieces but are never cut themselves).
 */
export function curveUnderPointer(s: GeometrySource, at: Pt, toleranceMm: number, opts: { projected?: boolean; only?: (id: string) => boolean } = {}): CurveHit | null {
  let best: CurveHit | null = null;
  for (const id of curveIds(s, opts.projected ?? false)) {
    if (opts.only && !opts.only(id)) continue;
    const g = curveGeometry(s, id);
    if (!g) continue;
    const n = nearestParameter(g, at);
    if (n.distance <= toleranceMm && (!best || n.distance < best.distance)) best = { curve: id, t: n.t, point: n.point, distance: n.distance };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pieces between cuts

/** The ids of the points a curve ends at or turns about (where an existing point can stand for a cut). */
function placesOf(s: GeometrySource, id: string): string[] {
  const line = s.lines?.find((l) => l.id === id);
  if (line) return [line.p1, line.p2];
  const arc = s.arcs?.find((a) => a.id === id);
  if (arc) return [arc.start, arc.end];
  const ea = s.ellipseArcs?.find((e) => e.id === id);
  if (ea) return [ea.start, ea.end];
  const spline = s.splines?.find((n) => n.id === id);
  if (spline) return spline.periodic ? [] : [spline.poles[0]!, spline.poles[spline.poles.length - 1]!];
  const conic = s.conics?.find((o) => o.id === id);
  if (conic) return [conic.start, conic.end];
  return [];
}

/** Two places are one point when they are closer than this, mm. */
const SAME_POINT_MM = 1e-6;

/**
 * The existing point a cut ends on: an end point of the other curve that lies at the cut (a T-junction at its end), or undefined (a new point is
 * made there). The tools and the command sketch.curveCuts name it the same way, so a script cuts exactly as the tool does.
 */
export function cutPoint(s: GeometrySource, curve: string, cut: Pick<CurveCut, "x" | "y" | "with">): string | undefined {
  const other = cut.with;
  if (other === curve) return undefined;
  return placesOf(s, other).find((id) => {
    const p = s.points.find((q) => q.id === id);
    return p !== undefined && Math.hypot(p.x - cut.x, p.y - cut.y) <= SAME_POINT_MM;
  });
}

/**
 * The end a cut makes: at the parameter, held to the other curve (not to itself, and not to a projected arc, which no constraint names), on the
 * existing end point of the other curve when one lies there (an end on the curve, kind "end").
 */
function cutEnd(s: GeometrySource, curve: string, cut: Pick<CurveCut, "t" | "x" | "y" | "with">): PieceEnd {
  const other = cut.with;
  const projectedArc = s.projected?.arcs.some((a) => a.id === other) ?? false;
  const point = cutPoint(s, curve, cut);
  return { at: "cut", t: cut.t, ...(point !== undefined ? { point } : {}), ...(other !== curve && !projectedArc ? { boundary: other } : {}) };
}

/**
 * The cuts that divide the curve: sorted, one per place (a spline that crosses itself lists the place twice; two curves through one point
 * give one cut), without those at the ends of an open curve. For a closed curve the parameters are wrapped into one period.
 */
export function dividingCuts(g: CurveGeom, entry: CurveCuts): CurveCut[] {
  const cuts = entry.cuts;
  const range = parameterRange(g);
  const eps = 1e-9 * Math.max(1, range.hi - range.lo);
  const inside = cuts
    .map((c) => ({ ...c, t: range.closed ? wrapParameter(g, c.t) : c.t }))
    .filter((c) => range.closed || (c.t > range.lo + eps && c.t < range.hi - eps))
    .sort((a, b) => a.t - b.t);
  const out: CurveCut[] = [];
  for (const c of inside) {
    const last = out[out.length - 1];
    // The same place twice: keep the cut that names another curve (it holds the end), not the curve itself.
    if (last && c.t - last.t <= eps) {
      if (last.with === entry.curve && c.with !== entry.curve) out[out.length - 1] = c;
      continue;
    }
    out.push(c);
  }
  if (range.closed && out.length > 1 && out[0]!.t + (range.hi - range.lo) - out[out.length - 1]!.t <= eps) out.pop();
  return out;
}

export interface PieceAround {
  /** The cut before the parameter (or the curve's start), and the one after it (or the end). */
  from: PieceEnd;
  to: PieceEnd;
  /** The index of the piece among the pieces between the dividing cuts, from the start (from the first cut on a closed curve). */
  index: number;
  /** The cuts that divide the curve, in order. */
  cuts: readonly CurveCut[];
}

/** The piece of the curve between the cuts around t (what the pointer is over), or null when nothing cuts the curve there. */
export function pieceAround(s: GeometrySource, entry: CurveCuts, t: number): PieceAround | null {
  const g = curveGeometry(s, entry.curve);
  if (!g) return null;
  const cuts = dividingCuts(g, entry);
  const range = parameterRange(g);
  const end = (c: CurveCut): PieceEnd => cutEnd(s, entry.curve, c);
  if (range.closed) {
    if (cuts.length === 0) return null;
    const u = wrapParameter(g, t);
    let k = cuts.findIndex((c) => c.t > u);
    if (k < 0) k = 0;
    const before = cuts[(k - 1 + cuts.length) % cuts.length]!;
    // One cut only: the piece runs all round from it back to it.
    return { from: end(before), to: end(cuts[k]!), index: (k - 1 + cuts.length) % cuts.length, cuts };
  }
  if (cuts.length === 0) return null;
  const k = cuts.findIndex((c) => c.t > t);
  const next = k < 0 ? null : cuts[k]!;
  const prev = k < 0 ? cuts[cuts.length - 1]! : k === 0 ? null : cuts[k - 1]!;
  return { from: prev ? end(prev) : { at: "start" }, to: next ? end(next) : { at: "end" }, index: k < 0 ? cuts.length : k, cuts };
}

/**
 * Trim: the pieces that stay when the piece around t goes. Null when no other curve cuts this one (nothing to trim, refuse with trimNoCut), and
 * for a closed curve cut at one place only (nothing would be left).
 */
export function trimPieces(s: GeometrySource, entry: CurveCuts, t: number): CurvePieceSpec[] | null {
  const around = pieceAround(s, entry, t);
  if (!around) return null;
  const g = curveGeometry(s, entry.curve)!;
  if (parameterRange(g).closed) return around.cuts.length < 2 ? null : [{ from: around.to, to: around.from }];
  const out: CurvePieceSpec[] = [];
  if (around.from.at === "cut") out.push({ from: { at: "start" }, to: around.from });
  if (around.to.at === "cut") out.push({ from: around.to, to: { at: "end" } });
  return out;
}

/**
 * Break: the curve divided at the cuts around t, so the piece the pointer is over becomes a curve of its own. Null when nothing cuts it (or a
 * closed curve at one place only). keep: the piece that keeps the curve's id (the clicked one on a closed curve, else the one with the start).
 */
export function breakPieces(s: GeometrySource, entry: CurveCuts, t: number): { pieces: CurvePieceSpec[]; keep: number } | null {
  const around = pieceAround(s, entry, t);
  if (!around) return null;
  const g = curveGeometry(s, entry.curve)!;
  if (parameterRange(g).closed) return around.cuts.length < 2 ? null : { pieces: [{ from: around.from, to: around.to }, { from: around.to, to: around.from }], keep: 0 };
  const pieces: CurvePieceSpec[] = [];
  if (around.from.at === "cut") pieces.push({ from: { at: "start" }, to: around.from });
  pieces.push({ from: around.from, to: around.to });
  if (around.to.at === "cut") pieces.push({ from: around.to, to: { at: "end" } });
  return { pieces, keep: 0 };
}

/** Which end of an open curve is nearer to the point (the end extend works on). Null for a closed curve. */
export function nearerEnd(g: CurveGeom, at: Pt): "start" | "end" | null {
  const range = parameterRange(g);
  if (range.closed) return null;
  const t = nearestParameter(g, at).t;
  return t - range.lo <= range.hi - t ? "start" : "end";
}

/** The nearest hit of the extension of the curve beyond `end` (the engine lists them nearest first), or null. */
export function extensionHit(entry: CurveCuts, end: "start" | "end"): CurveExtensionHit | null {
  return entry.extensions?.find((e) => e.end === end) ?? null;
}

/**
 * Extend: the curve (a line, an arc or an ellipse arc) up to the nearest curve its extension beyond `end` meets: one piece from the other end
 * to the hit. Null when the extension meets nothing (refuse with extendNoHit) or the curve has no extension.
 */
export function extendPieces(s: GeometrySource, entry: CurveCuts, end: "start" | "end"): CurvePieceSpec[] | null {
  const hit = extensionHit(entry, end);
  if (!hit) return null;
  const at = cutEnd(s, entry.curve, hit);
  return end === "end" ? [{ from: { at: "start" }, to: at }] : [{ from: at, to: { at: "end" } }];
}
