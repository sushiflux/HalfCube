// Where the number of a dimension is SHOWN: the stored label point (sketch mm, relative to the geometry, see document/dimension-label.ts) pushed
// away from the geometry it measures until the text box clears it by a distance in SCREEN PIXELS. The stored value stays in model units (zoom
// knows nothing of it), so a label placed 6 mm beside a line sits right where it was put when zoomed in, and is carried out to the pixel minimum
// when zoomed out so that it never lies on its own geometry (and the numbers of neighbouring dimensions do not pile onto it). Zoomed in far
// enough that the stored distance is already larger, nothing changes. The text stays horizontal, so the clearance depends on the screen
// direction the label leaves the geometry in: more room beside a vertical line (the box is wide) than above a horizontal one (it is low).
// Pure functions, tested in Node; the layer builds its graphics from them, and the dragging and snapping of numbers use them too, so that what
// the pointer carries, what snaps and what is drawn are one place.
import { angleRays, measuredSegment, type LabelGeometry } from "../../document/dimension-label.ts";
import type { SketchDimensionView } from "../../model/editors.ts";
import { LABEL_HALF_HEIGHT_PX, LABEL_HALF_WIDTH_PX } from "./pick.ts";

export type UV = readonly [number, number];

/** Free space between the edge of the number's box and the geometry it measures, screen pixels. */
export const LABEL_GAP_PX = 6;
/** The smallest radius of the arc (and so of the number) of an angle dimension, screen pixels. */
export const ANGLE_MIN_RADIUS_PX = 24;

const sub = (a: UV, b: UV): UV => [a[0] - b[0], a[1] - b[1]];
const add = (a: UV, b: UV): UV => [a[0] + b[0], a[1] + b[1]];
const mul = (a: UV, s: number): UV => [a[0] * s, a[1] * s];
const dot = (a: UV, b: UV): number => a[0] * b[0] + a[1] * b[1];
const len = (a: UV): number => Math.hypot(a[0], a[1]);

/**
 * How far the centre of the number must be from the geometry, in screen pixels, when it leaves the geometry along `dir` (a direction in the
 * sketch; the view looks straight onto it with u to the right and v up): the half extent of the horizontal text box along `dir` plus the gap.
 */
export function labelClearancePx(dir: UV): number {
  const l = len(dir);
  if (l < 1e-12) return LABEL_HALF_HEIGHT_PX + LABEL_GAP_PX;
  return (LABEL_HALF_WIDTH_PX * Math.abs(dir[0]) + LABEL_HALF_HEIGHT_PX * Math.abs(dir[1])) / l + LABEL_GAP_PX;
}

/**
 * `value` moved out of the open intervals (anchor - margin, anchor + margin) of the `anchors`, to the nearest place outside them; a value that is
 * outside already is returned as it is. On a tie the greater value wins, so a number exactly on a line goes to its positive side.
 */
export function clearOf(value: number, anchors: readonly number[], margin: number): number {
  if (!(margin > 0)) return value;
  const inside = (x: number): boolean => anchors.some((a) => Math.abs(x - a) < margin - 1e-12);
  if (!inside(value)) return value;
  let best: number | null = null;
  for (const a of anchors) {
    for (const x of [a - margin, a + margin]) {
      if (inside(x)) continue;
      if (best === null || Math.abs(x - value) < Math.abs(best - value) - 1e-12 || (Math.abs(Math.abs(x - value) - Math.abs(best - value)) <= 1e-12 && x > best)) best = x;
    }
  }
  return best ?? value;
}

type Subject = Pick<SketchDimensionView, "kind" | "refs" | "label"> & { reverse?: readonly boolean[] | undefined };

/**
 * The point the number of dimension `d` is drawn at: its stored label (absolute sketch coordinates), kept at least a text box (and a gap) away
 * from the geometry it measures, as seen at the scale `mmPerPx`. The label is returned as stored when nothing is in its way or when the
 * references cannot be resolved.
 */
export function displayedLabel(d: Subject, g: LabelGeometry, mmPerPx: number): UV {
  const raw: UV = [d.label.x, d.label.y];
  if (!(mmPerPx > 0) || !Number.isFinite(mmPerPx)) return raw;
  const px = (dir: UV): number => labelClearancePx(dir) * mmPerPx;
  switch (d.kind) {
    case "offset":
    case "distance": {
      if (d.kind === "offset" && g.circle(d.refs[0] ?? "") && g.circle(d.refs[1] ?? "")) return raw; // rings: the number stands on the ring it measures
      const refs = d.kind === "offset" ? d.refs.slice(0, 2) : d.refs;
      const s = measuredSegment(refs, g);
      if (!s) return raw;
      const v = sub(s.b, s.a), length = len(v);
      if (length < 1e-12) return raw;
      const t: UV = [v[0] / length, v[1] / length], n: UV = [-t[1], t[0]];
      // An end of the segment that is a referenced point is just a point; any other end lies on a line or a circle that reaches across the segment.
      const points = refs.map((ref) => g.point(ref)).filter((q): q is UV => q !== null);
      const reaching = refs.length === 1 ? [] : [s.a, s.b].filter((e) => !points.some((q) => len(sub(q, e)) < 1e-9));
      if (reaching.length === 0) {
        // A line (its own length) or two points: the dimension line runs beside the segment, clear of it on the side the number was put.
        const off = dot(sub(raw, s.a), n);
        return add(raw, mul(n, clearOf(off, [0], px(n)) - off));
      }
      // Between lines or circles: along the segment, away from the line or the circle at its end (the number may sit in the gap when the gap is wide enough).
      const along = dot(sub(raw, s.a), t);
      return add(raw, mul(t, clearOf(along, reaching.map((e) => dot(sub(e, s.a), t)), px(t)) - along));
    }
    case "distanceX": {
      const a = g.point(d.refs[0] ?? ""), b = g.point(d.refs[1] ?? "");
      if (!a || !b) return raw;
      return [raw[0], clearOf(raw[1], [a[1], b[1]], px([0, 1]))];
    }
    case "distanceY": {
      const a = g.point(d.refs[0] ?? ""), b = g.point(d.refs[1] ?? "");
      if (!a || !b) return raw;
      return [clearOf(raw[0], [a[0], b[0]], px([1, 0])), raw[1]];
    }
    case "angle": {
      const rays = angleRays(d.refs, d.reverse, g);
      if (!rays) return raw;
      const toLabel = sub(raw, rays.vertex), r = len(toLabel);
      // A number on the vertex itself goes out along the bisector of the angle.
      const bisector = rays.start + rays.sweep / 2;
      const dir: UV = r < 1e-9 ? [Math.cos(bisector), Math.sin(bisector)] : [toLabel[0] / r, toLabel[1] / r];
      const least = Math.max(ANGLE_MIN_RADIUS_PX, labelClearancePx(dir)) * mmPerPx;
      return r >= least ? raw : add(rays.vertex, mul(dir, least));
    }
    case "diameter":
    case "radius": {
      // Inside the rim the number is where the circle leaves room for it; outside, it stands off the rim by the clearance.
      const c = g.circle(d.refs[0] ?? "");
      if (!c) return raw;
      const toLabel = sub(raw, c.c), r = len(toLabel);
      if (r < 1e-9 || r < c.r) return raw;
      const dir: UV = [toLabel[0] / r, toLabel[1] / r];
      const least = c.r + px(dir);
      return r >= least ? raw : add(c.c, mul(dir, least));
    }
    case "arcLength": {
      const arc = g.arc?.(d.refs[0] ?? "");
      if (!arc) return raw;
      const toLabel = sub(raw, arc.c), r = len(toLabel);
      if (r < 1e-9) return raw;
      const dir: UV = [toLabel[0] / r, toLabel[1] / r];
      const margin = px(dir), off = r - arc.r;
      // Inside the arc only when the arc is big enough for the number to fit there with room on both sides.
      const side = off < 0 && arc.r >= 2 * margin ? -1 : 1;
      const cleared = side * Math.max(Math.abs(off), margin);
      return Math.abs(cleared - off) < 1e-12 ? raw : add(arc.c, mul(dir, arc.r + cleared));
    }
    case "majorRadius":
    case "minorRadius": {
      const e = g.ellipse?.(d.refs[0] ?? "");
      if (!e) return raw;
      const axis: UV = d.kind === "majorRadius" ? [Math.cos(e.angle), Math.sin(e.angle)] : [-Math.sin(e.angle), Math.cos(e.angle)];
      const radius = d.kind === "majorRadius" ? e.a : e.b;
      const toLabel = sub(raw, e.c);
      const dir = mul(axis, dot(toLabel, axis) < 0 ? -1 : 1);
      const along = dot(toLabel, dir);
      // Beyond the end of the semi-axis the number stands off the arrowhead; between the centre and the end it is left where it is.
      if (along < radius) return raw;
      const least = radius + px(dir);
      return along >= least ? raw : add(raw, mul(dir, least - along));
    }
  }
}
