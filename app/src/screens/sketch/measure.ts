// Reads the shown sketch: where a point is and what a dimension would measure right now. This is only for display (the
// value in the box that opens when a dimension is placed, the ghost label that follows the pointer); the engine measures
// the real value when the dimension is added.
import { angleRays, geometryOf, measuredSegment } from "../../document/dimension-label.ts";
import { SKETCH_ORIGIN, type DimensionKind } from "../../document/types.ts";
import type { SketchView } from "../../model/index.ts";
import { angleBetweenDeg, distance, sub, type P } from "./geometry.ts";

/** Where a point is: an own point, the origin, or a projected point of a sketch on a body face. */
export function pointAt(view: SketchView, id: string): P | null {
  if (id === SKETCH_ORIGIN) return [0, 0];
  const p = view.points.find((q) => q.id === id) ?? view.projected?.points.find((q) => q.id === id);
  return p ? [p.x, p.y] : null;
}

/** A line of the sketch, own or projected, with its two point ids. */
export function lineOf(view: SketchView, id: string): { p1: string; p2: string } | undefined {
  return view.lines.find((q) => q.id === id) ?? view.projected?.lines.find((q) => q.id === id);
}

/** A circle of the sketch, own or projected, with its centre id and radius. */
export function circleOf(view: SketchView, id: string): { center: string; radius: number } | undefined {
  return view.circles.find((q) => q.id === id) ?? view.projected?.circles.find((q) => q.id === id);
}

export function lineEnds(view: SketchView, id: string): [P, P] | null {
  const l = lineOf(view, id);
  if (!l) return null;
  const a = pointAt(view, l.p1);
  const b = pointAt(view, l.p2);
  return a && b ? [a, b] : null;
}

/** What the dimension would measure now (mm or degrees, always positive for lengths), or null when a reference is gone. */
export function measureDimension(view: SketchView, kind: DimensionKind, refs: readonly string[], reverse?: readonly boolean[]): number | null {
  const [r0, r1] = refs;
  if (r0 === undefined) return null;
  switch (kind) {
    case "offset": // measured at the first pair (source, copy)
    case "distance": {
      // One line, or two of point, line and circle: the length of the segment that is measured.
      const segment = measuredSegment(kind === "offset" ? refs.slice(0, 2) : refs, geometryOf(view));
      return segment && !segment.crossing ? distance(segment.a, segment.b) : null;
    }
    case "distanceX":
    case "distanceY": {
      const a = r1 === undefined ? null : pointAt(view, r0);
      const b = r1 === undefined ? null : pointAt(view, r1);
      if (!a || !b) return null;
      return Math.abs(kind === "distanceX" ? b[0] - a[0] : b[1] - a[1]);
    }
    case "diameter":
    case "radius": {
      // A circle, a projected circle, or an arc (the circle it lies on).
      const c = geometryOf(view).circle(r0);
      return c ? (kind === "diameter" ? 2 * c.r : c.r) : null;
    }
    case "arcLength": {
      const arc = geometryOf(view).arc?.(r0);
      return arc ? arc.r * arc.sweep : null;
    }
    case "majorRadius":
    case "minorRadius": {
      const e = geometryOf(view).ellipse?.(r0);
      return e ? (kind === "majorRadius" ? e.a : e.b) : null;
    }
    case "angle": {
      if (r1 === undefined) return null;
      // Between rays (reverse given): 0 to 180 degrees; without it the angle between the line directions, as before.
      if (reverse) {
        const rays = angleRays(refs, reverse, geometryOf(view));
        return rays ? Math.min(rays.sweep, 2 * Math.PI - rays.sweep) * (180 / Math.PI) : null;
      }
      const a = lineEnds(view, r0);
      const b = lineEnds(view, r1);
      return a && b ? angleBetweenDeg(sub(a[1], a[0]), sub(b[1], b[0])) : null;
    }
  }
}

/**
 * Which length a pair of points gets from where the label is held: inside the box of the two points the distance between
 * them, above or below it the horizontal distance, beside it the vertical distance.
 */
export function pointPairKind(a: P, b: P, label: P): "distance" | "distanceX" | "distanceY" {
  const over = (v: number, lo: number, hi: number) => (v > hi ? v - hi : v < lo ? lo - v : 0);
  const overV = over(label[1], Math.min(a[1], b[1]), Math.max(a[1], b[1]));
  const overU = over(label[0], Math.min(a[0], b[0]), Math.max(a[0], b[0]));
  if (overV === 0 && overU === 0) return "distance";
  return overV >= overU ? "distanceX" : "distanceY";
}

/**
 * Which of radius, diameter and arc length a label held at `label` means for an arc, by where it is held (the way a pair of points
 * gets its horizontal, vertical or direct distance): inside the wedge of the arc, from the centre to its rim, the radius; beyond
 * the rim (more than `margin` mm) in that wedge the length of the arc; on the side where the arc is not (outside the wedge) the
 * diameter of the circle it lies on. Held at the rim itself, as right after the click on the arc, it is the radius.
 */
export function arcDimensionKind(arc: { c: P; r: number; start: number; sweep: number }, label: P, margin: number): "radius" | "diameter" | "arcLength" {
  const d = sub(label, arc.c);
  const far = Math.hypot(d[0], d[1]);
  // On the centre there is no direction to tell: the radius.
  if (far < 1e-9) return "radius";
  // The direction of the label against the middle of the arc, in (-pi, pi]: inside the wedge when it is within half the sweep.
  const turn = Math.atan2(d[1], d[0]) - (arc.start + arc.sweep / 2);
  const delta = Math.atan2(Math.sin(turn), Math.cos(turn));
  if (Math.abs(delta) > arc.sweep / 2 + 1e-9) return "diameter";
  return far > arc.r + margin ? "arcLength" : "radius";
}

/**
 * Which semi-axis of an ellipse (or an elliptical arc) a dimension measures: the one whose end lies nearer to the place that was
 * clicked on the curve. Where that does not decide (the click is about as far from the end of the major axis as from that of the
 * minor axis, or there is no click place), the direction the label is held in decides: along the major axis or along the minor one.
 */
export function ellipseAxisKind(e: { c: P; a: number; b: number; angle: number }, clicked: P | undefined, label: P): "majorRadius" | "minorRadius" {
  const major: P = [Math.cos(e.angle), Math.sin(e.angle)];
  const minor: P = [-major[1], major[0]];
  if (clicked) {
    const rel = sub(clicked, e.c);
    const along = rel[0] * major[0] + rel[1] * major[1];
    const across = rel[0] * minor[0] + rel[1] * minor[1];
    // The nearer end of each axis (the curve has both ends of both axes).
    const toMajor = Math.hypot(along - (along < 0 ? -e.a : e.a), across);
    const toMinor = Math.hypot(along, across - (across < 0 ? -e.b : e.b));
    // Clearly nearer: the other end is at least half as far again.
    if (toMajor * 1.5 <= toMinor) return "majorRadius";
    if (toMinor * 1.5 <= toMajor) return "minorRadius";
  }
  const d = sub(label, e.c);
  return Math.abs(d[0] * major[0] + d[1] * major[1]) >= Math.abs(d[0] * minor[0] + d[1] * minor[1]) ? "majorRadius" : "minorRadius";
}
