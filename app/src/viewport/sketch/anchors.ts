// Where the UI puts its HTML pieces over the sketch: the glyph of each constraint beside the entity it belongs to, and the
// value labels of the dimensions. Constraint glyphs are placed on the screen so that none covers another one, a dimension
// label or (as far as it can be avoided) its own entity. Deterministic: the same sketch and camera give the same places.
// Pure functions, tested in Node.
import type { SketchConstraintView } from "../../model/editors.ts";
import { curveJoint, JoinedPoints, type JointSketch } from "../../model/sketch-joints.ts";
import type { DimensionGraphic } from "./dimensions.ts";
import type { SketchProjector } from "./frame.ts";
import { ellipsePoint, polylineMiddle } from "./curves.ts";
import { LABEL_HALF_HEIGHT_PX, LABEL_HALF_WIDTH_PX } from "./pick.ts";
import { arcSweep, curvePolylines, type SceneCurve, type SketchScene, type UV } from "./scene.ts";
import type { ScreenAnchor } from "./types.ts";

/** Distance of a glyph from its entity, CSS pixels. */
export const GLYPH_OFFSET_PX = 18;
/** Two glyphs closer than this (in both directions) overlap: the size of a symbol's box in the overlay (SketchOverlay, constraint-badge.ts). */
export const GLYPH_SIZE_PX = 24;
/**
 * A glyph hung on a centre (concentric curves, the helper circle of a polygon) stands beside the centre inside the curve only when the smallest ring
 * round it clears the glyph's box completely (the box lies at most this far from the centre); a smaller ring would run through the glyph, so it stands
 * outside the curve instead.
 */
export const CENTRE_CLEARANCE_PX = Math.ceil(Math.hypot(GLYPH_OFFSET_PX * Math.SQRT1_2 + GLYPH_SIZE_PX / 2, GLYPH_OFFSET_PX * Math.SQRT1_2 + GLYPH_SIZE_PX / 2)) + 2;

interface Candidate {
  id: string;
  /** Screen position of the entity part the glyph belongs to. */
  base: { x: number; y: number };
  /** Preferred direction of the offset on the screen (unit vector). */
  dir: { x: number; y: number };
}

const UP_LEFT = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };

function normalise(x: number, y: number, fallback = UP_LEFT): { x: number; y: number } {
  const l = Math.hypot(x, y);
  return l < 1e-9 ? fallback : { x: x / l, y: y / l };
}

/** The screen normal of a line that points up (or left for a vertical one): glyphs sit above their lines. */
function lineSide(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  const n = normalise(-(b.y - a.y), b.x - a.x);
  return n.y < -1e-6 || (Math.abs(n.y) <= 1e-6 && n.x < 0) ? n : { x: -n.x, y: -n.y };
}

/** The middle of a spline or conic by length with the direction of the curve there, made once per curve of a scene. */
const middles = new WeakMap<SceneCurve, { at: UV; tangent: UV } | null>();
function curveMiddle(c: SceneCurve): { at: UV; tangent: UV } | null {
  const known = middles.get(c);
  if (known !== undefined) return known;
  const made = polylineMiddle(curvePolylines(c)[0] ?? []);
  middles.set(c, made);
  return made;
}

/** A glyph beside a point of a round curve: on the curve at the angle t, pushed away from the centre. */
function roundCandidate(id: string, centre: UV, at: UV, proj: SketchProjector): Candidate | null {
  const s = proj.toScreen(at[0], at[1]);
  const m = proj.toScreen(centre[0], centre[1]);
  return s && m ? { id, base: s, dir: normalise(s.x - m.x, s.y - m.y) } : null;
}

function curveCandidate(id: string, c: SceneCurve, proj: SketchProjector): Candidate | null {
  switch (c.type) {
    case "line": {
      const a = proj.toScreen(c.a[0], c.a[1]), b = proj.toScreen(c.b[0], c.b[1]);
      if (!a || !b) return null;
      return { id, base: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dir: lineSide(a, b) };
    }
    case "circle": return roundCandidate(id, c.c, [c.c[0] + c.r * Math.SQRT1_2, c.c[1] + c.r * Math.SQRT1_2], proj);
    case "arc": {
      // The middle of the arc, not a fixed angle: the glyph sits on the part of the circle that is there.
      const mid = c.start + arcSweep(c.start, c.end) / 2;
      return roundCandidate(id, c.c, [c.c[0] + c.r * Math.cos(mid), c.c[1] + c.r * Math.sin(mid)], proj);
    }
    case "ellipse": {
      const cos = Math.cos(c.angle), sin = Math.sin(c.angle);
      const x = c.a * Math.SQRT1_2, y = c.b * Math.SQRT1_2;
      return roundCandidate(id, c.c, [c.c[0] + x * cos - y * sin, c.c[1] + x * sin + y * cos], proj);
    }
    case "ellipseArc": {
      // The middle of the arc by parameter: the glyph sits on the part of the ellipse that is there, pushed away from its centre.
      const mid = c.start + arcSweep(c.start, c.end) / 2;
      return roundCandidate(id, c.c, ellipsePoint(c.c, c.a, c.b, c.angle, mid), proj);
    }
    case "spline":
    case "conic": {
      const mid = curveMiddle(c);
      if (!mid) return null;
      const a = proj.toScreen(mid.at[0], mid.at[1]);
      // The side is the screen normal of the curve there, pointing up like the side of a line.
      const ahead = proj.toScreen(mid.at[0] + mid.tangent[0] * 10 * proj.mmPerPx, mid.at[1] + mid.tangent[1] * 10 * proj.mmPerPx);
      return a && ahead ? { id, base: a, dir: lineSide(a, ahead) } : null;
    }
    // A text is no reference of a constraint; its points are.
    case "text": return null;
  }
}

function pointCandidate(id: string, p: UV, proj: SketchProjector): Candidate | null {
  const s = proj.toScreen(p[0], p[1]);
  return s ? { id, base: s, dir: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } } : null;
}

/** How large a round curve is (its radius; an ellipse by its larger one), 0 for every other curve. */
function roundSize(c: SceneCurve): number {
  return c.type === "circle" || c.type === "arc" ? c.r : c.type === "ellipse" || c.type === "ellipseArc" ? Math.max(c.a, c.b) : 0;
}

/**
 * The direction a tangent glyph is pushed from the touch point, on the screen. Line and round curve: away from the round curve's centre
 * (across the line, on the side the circle is not). Two round curves that touch from outside: along the common tangent; from inside: away
 * from both centres. Null when it cannot be told (the glyph keeps its usual direction).
 */
function tangentSide(a: SceneCurve, b: SceneCurve, touch: { x: number; y: number }, proj: SketchProjector): { x: number; y: number } | null {
  const centreOnScreen = (c: SceneCurve) => {
    const m = centreOf(c);
    return m ? proj.toScreen(m[0], m[1]) : null;
  };
  const centres = [a, b].map(centreOnScreen).filter((m): m is { x: number; y: number } => m !== null);
  if (centres.length === 0) return null;
  if (centres.length === 1) return normaliseOrNull(touch.x - centres[0]!.x, touch.y - centres[0]!.y);
  const [m1, m2] = [centres[0]!, centres[1]!];
  const external = (touch.x - m1.x) * (touch.x - m2.x) + (touch.y - m1.y) * (touch.y - m2.y) < 0;
  if (!external) return normaliseOrNull(touch.x - (m1.x + m2.x) / 2, touch.y - (m1.y + m2.y) / 2);
  // From outside: across the line of the centres, on the upper side of the screen.
  const side = normalise(-(m2.y - m1.y), m2.x - m1.x);
  return side.y < -1e-6 || (Math.abs(side.y) <= 1e-6 && side.x < 0) ? side : { x: -side.x, y: -side.y };
}

function normaliseOrNull(x: number, y: number): { x: number; y: number } | null {
  const l = Math.hypot(x, y);
  return l < 1e-9 ? null : { x: x / l, y: y / l };
}

/** The ends of a curve that has them (the points it can touch another curve in). */
function endsOf(c: SceneCurve): UV[] {
  switch (c.type) {
    case "line": return [c.a, c.b];
    case "arc": return [[c.c[0] + c.r * Math.cos(c.start), c.c[1] + c.r * Math.sin(c.start)], [c.c[0] + c.r * Math.cos(c.end), c.c[1] + c.r * Math.sin(c.end)]];
    case "spline": return c.periodic ? [] : [c.poles[0]!, c.poles[c.poles.length - 1]!];
    case "conic": return [c.start, c.end];
    case "ellipseArc": return [ellipsePoint(c.c, c.a, c.b, c.angle, c.start), ellipsePoint(c.c, c.a, c.b, c.angle, c.end)];
    case "circle": case "ellipse": case "text": return [];
  }
}

/** The centre of a circle, arc, ellipse or elliptical arc. */
function centreOf(c: SceneCurve | undefined): UV | null {
  return c && (c.type === "circle" || c.type === "arc" || c.type === "ellipse" || c.type === "ellipseArc") ? c.c : null;
}

/** The smallest radius of a round curve in screen pixels (an ellipse by its shorter axis); 0 for every other curve. */
function smallestRadiusPx(c: SceneCurve | undefined, proj: SketchProjector): number {
  if (!c) return 0;
  const mm = c.type === "circle" || c.type === "arc" ? c.r : c.type === "ellipse" || c.type === "ellipseArc" ? Math.min(c.a, c.b) : 0;
  return mm / proj.mmPerPx;
}

/** Two ends closer than this on the screen are one point (only where no joint can be asked for, see touchPoint). */
const TOUCH_PX = 4;

/** Where the engine holds a tangent or curvature constraint of two curves (sketch coordinates), or null when they have no joint (see jointPositions). */
export type JointAt = (a: string, b: string) => UV | null;

/**
 * The places where tangent and curvature constraints are held: for two curves, the joint the engine uses (model/sketch-joints.ts: the same point,
 * else the first direct coincident constraint, else the first end pair a chain of coincident constraints joins), at the position of that end
 * point. Two curves that meet at both ends (a D-shape) are held at one of them, and the symbol stands there.
 */
export function jointPositions(view: JointSketch, scene: SketchScene): JointAt {
  const joined = new JoinedPoints(view);
  return (a, b) => {
    const joint = curveJoint(view, a, b, joined);
    const p = joint ? (scene.pointById.get(joint.first) ?? scene.pointById.get(joint.second)) : undefined;
    return p ? [p.u, p.v] : null;
  };
}

/**
 * Where two curves that are tangent touch. With jointAt (the layer always has it): the joint the engine holds the constraint at; else, for a
 * line and a circle or arc, the foot of the centre on the line (they need no shared end); else null. Without jointAt (a scene built from
 * geometry alone): the two nearest ends within a few pixels of each other.
 */
function touchPoint(a: SceneCurve, b: SceneCurve, proj: SketchProjector, ids: readonly [string, string], jointAt?: JointAt): UV | null {
  if (jointAt) {
    const joint = jointAt(ids[0], ids[1]);
    if (joint) return joint;
  } else {
    let best: { d: number; at: UV } | null = null;
    for (const p of endsOf(a)) {
      const sp = proj.toScreen(p[0], p[1]);
      for (const q of endsOf(b)) {
        const sq = proj.toScreen(q[0], q[1]);
        if (!sp || !sq) continue;
        const d = Math.hypot(sp.x - sq.x, sp.y - sq.y);
        if (d <= TOUCH_PX && (!best || d < best.d)) best = { d, at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
      }
    }
    if (best) return best.at;
  }
  const line = a.type === "line" ? a : b.type === "line" ? b : null;
  const round = a.type === "circle" || a.type === "arc" ? a : b.type === "circle" || b.type === "arc" ? b : null;
  if (!line || !round) return null;
  const dx = line.b[0] - line.a[0], dy = line.b[1] - line.a[1], l2 = dx * dx + dy * dy;
  if (l2 < 1e-18) return null;
  const s = ((round.c[0] - line.a[0]) * dx + (round.c[1] - line.a[1]) * dy) / l2;
  return [line.a[0] + dx * s, line.a[1] + dy * s];
}

/** The entity parts a constraint hangs its glyphs on: one candidate for most kinds, two for kinds that relate two curves. */
function candidatesOf(c: SketchConstraintView, scene: SketchScene, proj: SketchProjector, jointAt?: JointAt): Candidate[] {
  const out: (Candidate | null)[] = [];
  const point = (ref: string): UV | null => {
    if (ref === "@origin") return [0, 0];
    const p = scene.pointById.get(ref);
    return p ? [p.u, p.v] : null;
  };
  const curve = (ref: string, id: string): Candidate | null => {
    const cu = scene.curveById.get(ref);
    return cu ? curveCandidate(id, cu, proj) : null;
  };
  switch (c.kind) {
    case "coincident": {
      const p = point(c.refs[0] ?? "") ?? point(c.refs[1] ?? "");
      out.push(p ? pointCandidate(c.id, p, proj) : null);
      break;
    }
    case "pointOnCurve": {
      const p = point(c.refs[0] ?? "");
      out.push(p ? pointCandidate(c.id, p, proj) : null);
      break;
    }
    case "horizontal":
    case "vertical":
      out.push(curve(c.refs[0] ?? "", c.id));
      break;
    case "fix": {
      const ref = c.refs[0] ?? "";
      const p = point(ref);
      out.push(p ? pointCandidate(c.id, p, proj) : curve(ref, c.id));
      break;
    }
    case "parallel":
    case "perpendicular":
    case "equal":
      out.push(curve(c.refs[0] ?? "", c.id), curve(c.refs[1] ?? "", `${c.id}#2`));
      break;
    // A tangent glyph sits where the two curves touch, pushed out of the round curves (never inside a circle, where it would hide its
    // fill); curves that do not share an end get it on the first one. Curvature continuity is placed the same way, at the joint.
    case "tangent":
    case "curvature": {
      const a = scene.curveById.get(c.refs[0] ?? ""), b = scene.curveById.get(c.refs[1] ?? "");
      const at = a && b ? touchPoint(a, b, proj, [c.refs[0] ?? "", c.refs[1] ?? ""], jointAt) : null;
      const placed = at ? pointCandidate(c.id, at, proj) : null;
      out.push(placed && a && b ? { ...placed, dir: tangentSide(a, b, placed.base, proj) ?? placed.dir } : placed ?? curve(c.refs[0] ?? "", c.id));
      break;
    }
    // The point is the first reference or the second (the tool takes the two in either order).
    case "midpoint": {
      const p = point(c.refs[0] ?? "") ?? point(c.refs[1] ?? "");
      out.push(p ? pointCandidate(c.id, p, proj) : null);
      break;
    }
    // Concentric curves share their centre: the one glyph stands beside it, inside the rings, when the smaller ring is wide enough to take the glyph
    // (CENTRE_CLEARANCE_PX). Otherwise the rings and the centre's own marks would be covered, and it stands on the larger curve, outside it, like
    // the glyph of any round curve.
    case "concentric": {
      const a = scene.curveById.get(c.refs[0] ?? ""), b = scene.curveById.get(c.refs[1] ?? "");
      const larger = a && b ? (roundSize(b) > roundSize(a) ? b : a) : (a ?? b);
      const m = centreOf(larger);
      const roomy = m !== null && Math.min(...[a, b].filter((x): x is SceneCurve => x !== undefined).map((x) => smallestRadiusPx(x, proj))) >= CENTRE_CLEARANCE_PX;
      out.push(roomy && m ? pointCandidate(c.id, m, proj) : larger && roundSize(larger) > 0 ? curve(larger === a ? (c.refs[0] ?? "") : (c.refs[1] ?? ""), c.id) : m ? pointCandidate(c.id, m, proj) : null);
      break;
    }
    case "collinear":
      out.push(curve(c.refs[0] ?? "", c.id), curve(c.refs[1] ?? "", `${c.id}#2`));
      break;
    // Symmetric elements lie on either side of the axis (or point): one glyph on each of the two mirrored elements (the second anchor is "<id>#2");
    // the third reference, the axis, carries none. A point takes its glyph beside it, a curve like any other constraint of a curve.
    case "symmetric": {
      const element = (ref: string, id: string): Candidate | null => {
        const p = point(ref);
        return p ? pointCandidate(id, p, proj) : curve(ref, id);
      };
      out.push(element(c.refs[0] ?? "", c.id), element(c.refs[1] ?? "", `${c.id}#2`));
      break;
    }
    // A polygon: one glyph at the centre of the circle its corners lie on, inside it when the circle is wide enough to take the glyph, else
    // on the circle outside it (the same rule as the glyph of concentric curves).
    case "polygon": {
      const ring = scene.curveById.get(c.refs[0] ?? "");
      const m = centreOf(ring);
      out.push(m && smallestRadiusPx(ring, proj) >= CENTRE_CLEARANCE_PX ? pointCandidate(c.id, m, proj) : ring && roundSize(ring) > 0 ? curve(c.refs[0] ?? "", c.id) : m ? pointCandidate(c.id, m, proj) : null);
      break;
    }
  }
  return out.filter((x): x is Candidate => x !== null);
}

interface Box {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

const overlaps = (a: Box, b: Box): boolean => Math.abs(a.x - b.x) < a.hw + b.hw && Math.abs(a.y - b.y) < a.hh + b.hh;

/**
 * The anchors of the constraint glyphs. Each glyph starts at its preferred offset from its entity; when that place is taken
 * (by another glyph, a dimension label or the view's edge) it moves round its entity and then further out, until it fits.
 * `bounds` is the size of the view. Constraints that cannot be placed (references gone) are left out. jointAt: where tangent and curvature
 * constraints are held (jointPositions); without it their symbol stands where the nearest ends of the two curves touch.
 */
export function constraintAnchors(
  constraints: readonly SketchConstraintView[],
  scene: SketchScene,
  dimensions: readonly DimensionGraphic[],
  proj: SketchProjector,
  bounds: { width: number; height: number },
  jointAt?: JointAt,
): ScreenAnchor[] {
  const taken: Box[] = [];
  for (const d of dimensions) {
    const s = proj.toScreen(d.label[0], d.label[1]);
    if (s) taken.push({ x: s.x, y: s.y, hw: LABEL_HALF_WIDTH_PX, hh: LABEL_HALF_HEIGHT_PX });
  }
  const half = GLYPH_SIZE_PX / 2;
  // The symbol of an offset dimension stands beside its number: the glyphs of constraints keep clear of it.
  for (const g of offsetGlyphAnchors(dimensions, proj)) taken.push({ x: g.x, y: g.y, hw: half, hh: half });
  const out: ScreenAnchor[] = [];
  for (const c of constraints) {
    for (const cand of candidatesOf(c, scene, proj, jointAt)) {
      let placed: { x: number; y: number } | null = null;
      // Rings of growing radius; on each ring the preferred direction first, then turning by 45 degrees alternately both ways.
      for (let ring = 0; ring < 4 && !placed; ring++) {
        const radius = GLYPH_OFFSET_PX + ring * GLYPH_SIZE_PX;
        for (let k = 0; k < 8 && !placed; k++) {
          const turn = (Math.ceil(k / 2) * (k % 2 === 0 ? 1 : -1) * Math.PI) / 4;
          const cos = Math.cos(turn), sin = Math.sin(turn);
          const dx = cand.dir.x * cos - cand.dir.y * sin, dy = cand.dir.x * sin + cand.dir.y * cos;
          const x = cand.base.x + dx * radius, y = cand.base.y + dy * radius;
          if (x < half || y < half || x > bounds.width - half || y > bounds.height - half) continue;
          const box: Box = { x, y, hw: half, hh: half };
          if (taken.some((t) => overlaps(box, t))) continue;
          placed = { x, y };
        }
      }
      // Nothing free within reach: stay at the preferred place (a glyph on a glyph beats a glyph that is missing).
      const at = placed ?? { x: cand.base.x + cand.dir.x * GLYPH_OFFSET_PX, y: cand.base.y + cand.dir.y * GLYPH_OFFSET_PX };
      taken.push({ x: at.x, y: at.y, hw: half, hh: half });
      out.push({ id: cand.id, x: at.x, y: at.y });
    }
  }
  return out;
}

/** The id of the anchor of the symbol of an offset dimension: the id of the dimension and this suffix. */
export const OFFSET_GLYPH_SUFFIX = "#offset";
/** How far right of the middle of its number the symbol of an offset dimension stands, as far as the layer can tell (the overlay sets it from the real end of the number), CSS pixels. */
export const OFFSET_GLYPH_DX_PX = 28;

/**
 * The anchors of the symbol conOffset, one beside the number of each offset dimension (to its right, on the same line; the text stays
 * horizontal). The overlay draws the symbol at a fixed distance from the end of the number itself; this place keeps the glyphs of
 * constraints clear of it. The symbol tells that the one number holds a whole chain of copies at that distance; the number itself sits at the first pair.
 */
export function offsetGlyphAnchors(dimensions: readonly DimensionGraphic[], proj: SketchProjector): ScreenAnchor[] {
  const out: ScreenAnchor[] = [];
  for (const d of dimensions) {
    if (d.offset !== true) continue;
    const s = proj.toScreen(d.label[0], d.label[1]);
    if (s) out.push({ id: `${d.id}${OFFSET_GLYPH_SUFFIX}`, x: s.x + OFFSET_GLYPH_DX_PX, y: s.y });
  }
  return out;
}

/**
 * The anchors of the dimension labels, with the screen angle of the dimension line (normalised so text never stands on its head), then the
 * anchors of the symbols of the offset dimensions (their ids end in OFFSET_GLYPH_SUFFIX, so a label's anchor is never one of them).
 */
export function dimensionAnchors(dimensions: readonly DimensionGraphic[], proj: SketchProjector): ScreenAnchor[] {
  const out: ScreenAnchor[] = [];
  for (const d of dimensions) {
    const s = proj.toScreen(d.label[0], d.label[1]);
    if (!s) continue;
    const ahead = proj.toScreen(d.label[0] + Math.cos(d.angle), d.label[1] + Math.sin(d.angle));
    let angle = ahead ? Math.atan2(ahead.y - s.y, ahead.x - s.x) : 0;
    if (angle > Math.PI / 2) angle -= Math.PI;
    else if (angle <= -Math.PI / 2) angle += Math.PI;
    out.push({ id: d.id, x: s.x, y: s.y, angle });
  }
  out.push(...offsetGlyphAnchors(dimensions, proj));
  return out;
}
