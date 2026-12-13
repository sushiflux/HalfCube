// Snapping of a dimension that the user drags: the number of a length dimension (and with it its dimension line) rests on the row of a
// parallel neighbour, on an equal spacing between neighbouring rows, and its number lines up with the numbers of the neighbours. This is
// an aid while the pointer drags and the user decides: it changes nothing by itself, holding Ctrl switches it off, and no dimension is ever
// grouped, sorted or placed without the user's hand. The tolerance is a fixed number of screen pixels (never derived from the zoom, like every
// snap of the sketch); the guides it reports are the thin dashed lines that show what the number rests on. Pure functions, tested in Node.
import { measuredSegment, type LabelGeometry } from "../../document/dimension-label.ts";
import type { SketchDimensionView } from "../../model/index.ts";
import { displayedLabel } from "../../viewport/sketch/label-clearance.ts";
import type { P } from "./geometry.ts";

/** How near (screen pixels) the dragged number must come to a row or to the number of a neighbour to rest on it. */
export const DIMENSION_SNAP_PX = 8;
/** How far a guide reaches beyond the numbers it joins, screen pixels. */
export const GUIDE_REACH_PX = 14;
/** Rows closer than this are one row (mm), and two directions whose sine differs by less are parallel. */
const SAME_ROW_MM = 1e-6;
const PARALLEL = 1e-4;
/** A neighbour whose row is nearer than this (screen pixels) to the row the number rests on is in the same row: their numbers are not lined up with each other. */
const SAME_ROW_PX = 2;

/** A length dimension as the snapping sees it: where its number is and the direction its dimension line runs in (either way round). */
export interface LinearDimension {
  id: string;
  label: P;
  direction: P;
}

/** One dashed guide, in sketch coordinates (mm). */
export interface SnapGuide {
  a: P;
  b: P;
}

/**
 * What a number rests on: "row" (the dimension line of a neighbour), "spacing" (equal gaps between three rows: the continuation of two
 * rows or the middle between them), or nothing. `along` is true when the number also lines up with the number of a neighbour in another row.
 */
export interface LabelSnap {
  /** Where the number is put (the pointer's point, moved onto what it rests on). */
  at: P;
  across: "row" | "spacing" | null;
  along: boolean;
  guides: SnapGuide[];
}

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const dot = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1];
const unit = (a: P): P => {
  const l = Math.hypot(a[0], a[1]);
  return l < 1e-12 ? [1, 0] : [a[0] / l, a[1] / l];
};

/**
 * The direction a dimension line runs in, for the dimensions that have one (a length between two things, horizontal, vertical); null for the other
 * kinds (angles, radii, diameters, arc lengths, ellipse radii, offsets), whose numbers do not snap, and for a length that has no direction.
 */
export function directionOf(d: Pick<SketchDimensionView, "kind" | "refs">, g: LabelGeometry): P | null {
  switch (d.kind) {
    case "distanceX":
      return [1, 0];
    case "distanceY":
      return [0, 1];
    case "distance": {
      const s = measuredSegment(d.refs, g);
      if (!s || s.crossing) return null;
      const v = sub(s.b, s.a);
      return Math.hypot(v[0], v[1]) < 1e-9 ? null : unit(v);
    }
    case "angle":
    case "radius":
    case "diameter":
    case "arcLength":
    case "majorRadius":
    case "minorRadius":
    case "offset":
      return null;
  }
}

/**
 * Every length dimension of the sketch with a direction: what the dragged number may snap to (the dragged one is left out by the caller). With
 * `mmPerPx` (the scale of the view) a number is where it is DRAWN (kept clear of its geometry by a pixel minimum, see displayedLabel), so the
 * rows the dragged number rests on are the rows the user sees; without it, where it is stored.
 */
export function linearDimensions(dimensions: readonly SketchDimensionView[], g: LabelGeometry, mmPerPx?: number): LinearDimension[] {
  const out: LinearDimension[] = [];
  for (const d of dimensions) {
    const direction = directionOf(d, g);
    if (direction) out.push({ id: d.id, label: mmPerPx === undefined ? [d.label.x, d.label.y] : displayedLabel(d, g, mmPerPx), direction });
  }
  return out;
}

interface Row {
  /** The coordinate across the dimension lines (along the normal), mm. */
  value: number;
  /** The coordinates along the dimension lines of the numbers in this row. */
  alongs: number[];
}

/** The rows of the parallel neighbours, ordered by their coordinate across: numbers whose rows differ by less than SAME_ROW_MM share one. */
function rowsOf(neighbours: readonly LinearDimension[], t: P, n: P): Row[] {
  const sorted = neighbours.map((d) => ({ across: dot(d.label, n), along: dot(d.label, t) })).sort((a, b) => a.across - b.across);
  const rows: Row[] = [];
  for (const d of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(d.across - last.value) < SAME_ROW_MM) last.alongs.push(d.along);
    else rows.push({ value: d.across, alongs: [d.along] });
  }
  return rows;
}

interface Candidate {
  value: number;
  kind: "row" | "spacing";
  /** The rows the guides draw: the row itself, or the two rows whose gap the number repeats. */
  rows: Row[];
}

/** The places across the dimension lines the number may rest on: every row, and (with two or more rows) the continuations of the gap and the middle of each gap. */
function candidatesOf(rows: readonly Row[]): Candidate[] {
  const out: Candidate[] = rows.map((r) => ({ value: r.value, kind: "row", rows: [r] }));
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i]!, b = rows[i + 1]!;
    out.push({ value: (a.value + b.value) / 2, kind: "spacing", rows: [a, b] });
  }
  if (rows.length >= 2) {
    const a = rows[0]!, b = rows[1]!, y = rows[rows.length - 2]!, z = rows[rows.length - 1]!;
    out.push({ value: a.value - (b.value - a.value), kind: "spacing", rows: [a, b] });
    out.push({ value: z.value + (z.value - y.value), kind: "spacing", rows: [y, z] });
  }
  return out;
}

/**
 * The number of the dragged dimension, pulled to `point` (sketch mm), and what it rests on. `direction` is the direction its dimension line runs
 * in, `neighbours` the other length dimensions of the sketch. Only neighbours that run parallel count. `tolerancePx` is the fixed pixel reach.
 * With nothing in reach the point comes back as it is and there are no guides.
 */
export function snapLabel(direction: P, neighbours: readonly LinearDimension[], point: P, pxPerMm: number, tolerancePx = DIMENSION_SNAP_PX): LabelSnap {
  const t = unit(direction);
  const n: P = [-t[1], t[0]];
  const parallel = neighbours.filter((d) => Math.abs(t[0] * unit(d.direction)[1] - t[1] * unit(d.direction)[0]) <= PARALLEL);
  const none: LabelSnap = { at: point, across: null, along: false, guides: [] };
  if (parallel.length === 0 || !(pxPerMm > 0)) return none;
  const reach = tolerancePx / pxPerMm;
  const pad = GUIDE_REACH_PX / pxPerMm;
  const rows = rowsOf(parallel, t, n);
  const acrossNow = dot(point, n);
  const alongNow = dot(point, t);

  // Across the dimension lines: the nearest place; a row beats an equal spacing that is exactly as near.
  let best: Candidate | null = null;
  for (const c of candidatesOf(rows)) {
    const gap = Math.abs(c.value - acrossNow);
    if (gap > reach) continue;
    if (!best || gap < Math.abs(best.value - acrossNow) - 1e-12 || (Math.abs(gap - Math.abs(best.value - acrossNow)) <= 1e-12 && c.kind === "row" && best.kind !== "row")) best = c;
  }
  const across = best ? best.value : acrossNow;

  // Along the dimension lines: the number of a neighbour in another row (one in the row the number rests on would be covered by it).
  let alignTo: { along: number; across: number } | null = null;
  for (const d of parallel) {
    const dAcross = dot(d.label, n), dAlong = dot(d.label, t);
    if (Math.abs(dAcross - across) * pxPerMm < SAME_ROW_PX) continue;
    const gap = Math.abs(dAlong - alongNow);
    if (gap > reach) continue;
    if (!alignTo || gap < Math.abs(alignTo.along - alongNow)) alignTo = { along: dAlong, across: dAcross };
  }
  const along = alignTo ? alignTo.along : alongNow;

  if (!best && !alignTo) return none;
  const at: P = [along * t[0] + across * n[0], along * t[1] + across * n[1]];
  const place = (a: number, c: number): P => [a * t[0] + c * n[0], a * t[1] + c * n[1]];
  const guides: SnapGuide[] = [];
  if (best) {
    // A dashed line along each row that took part, all of the same reach: the row the number rests on (through its neighbours and the number)
    // and, for an equal spacing, the two rows whose gap it repeats.
    const alongs = best.rows.flatMap((r) => r.alongs);
    const from = Math.min(along, ...alongs) - pad, to = Math.max(along, ...alongs) + pad;
    const values = best.kind === "row" ? best.rows.map((r) => r.value) : [...best.rows.map((r) => r.value), best.value];
    for (const value of values) guides.push({ a: place(from, value), b: place(to, value) });
  }
  if (alignTo) {
    const from = Math.min(across, alignTo.across) - pad, to = Math.max(across, alignTo.across) + pad;
    guides.push({ a: place(alignTo.along, from), b: place(alignTo.along, to) });
  }
  return { at, across: best ? best.kind : null, along: alignTo !== null, guides };
}
