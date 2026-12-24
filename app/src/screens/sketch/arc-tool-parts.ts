// What the arc, polygon and slot tools share: typed fields that show only the fields of the current stage, the
// preview items of arcs and polygons, the curve a tangent arc leaves, and a few small checks. The tools themselves are modules in draw/
// (that folder holds only tool modules); everything they have in common lives here.
import { MAX_POLYGON_SIDES, MIN_POLYGON_SIDES, ccwSweep, angleAt, type Pt } from "../../model/arc-math.ts";
import type { SketchView } from "../../model/index.ts";
import type { LiveDimension, SketchPreview } from "../../viewport/sketch/types.ts";
import { distance, type P } from "./geometry.ts";
import type { Anchor } from "./snap.ts";
import { TypedFields, type FieldDef } from "./typed-fields.ts";
import { idNumber } from "../../document/id-number.ts";
import type { CountRule, NameScope } from "../../document/index.ts";
import type { DocumentSettings } from "../../document/types.ts";

export const tup = (p: Pt): [number, number] => [p[0], p[1]];

/** Two anchors are the same place: the same existing point, or less than a micron apart. */
export function sameSpot(a: Anchor, b: Anchor): boolean {
  return (a.ref !== undefined && a.ref === b.ref) || distance(a.at, b.at) < 1e-6;
}

// ------------------------------------------------------------------------------------------------ typed fields

/** The number of sides of a polygon: a whole number from 3 to 100 (the field kind "count" of the polygon tools). */
export const SIDES_RULE: CountRule = { min: MIN_POLYGON_SIDES, max: MAX_POLYGON_SIDES, word: "sides" };

/**
 * Typed fields for the tools with several stages. `stage` is the list of the fields that are shown now: the typed character goes to the first
 * of them, and Tab moves only among them, so a field of a later stage cannot get the keyboard before it is on the screen.
 */
export class ToolFields<Id extends string> extends TypedFields<Id> {
  private shown: readonly Id[];

  constructor(defs: readonly FieldDef<Id>[], settings?: () => Pick<DocumentSettings, "lengthUnit"> | undefined, scope?: () => NameScope | undefined) {
    super(defs, settings, scope);
    this.shown = defs.map((d) => d.id);
  }

  /** The fields shown from now on; the selection moves to the first one when it is not among them. */
  setStage(ids: readonly Id[]): void {
    this.shown = ids;
    const first = ids[0];
    if (first !== undefined && !ids.includes(this.selected)) {
      this.selected = first;
      if (this.active !== null) this.active = first;
    }
  }

  override next(): void {
    const at = this.shown.indexOf(this.active ?? this.selected);
    const id = this.shown[(at + 1) % this.shown.length];
    if (id === undefined) return;
    this.goTo(id);
  }

  override close(): void {
    super.close();
    if (this.shown[0] !== undefined) this.selected = this.shown[0];
  }
}

// ------------------------------------------------------------------------------------------------ preview items

type PreviewArc = NonNullable<SketchPreview["arcs"]>[number];

/** The rubber band of an arc that runs counter-clockwise from `s` to `e` around `c` (it takes the radius from the start). */
export function arcPreview(c: Pt, s: Pt, e: Pt, construction = false): PreviewArc {
  const start = angleAt(c, s);
  return { c: tup(c), r: Math.hypot(s[0] - c[0], s[1] - c[1]), start, end: start + ccwSweep(start, angleAt(c, e)), ...(construction ? { construction } : {}) };
}

/** The sides of a closed polygon as rubber band lines. */
export function outlineLines(vertices: readonly Pt[]): NonNullable<SketchPreview["lines"]> {
  return vertices.map((v, i) => ({ a: tup(v), b: tup(vertices[(i + 1) % vertices.length]!) }));
}

// ------------------------------------------------------------------------------------------------ value fields

/** A field that has no measuring graphic: its dimension is a zero-length one, so the layer only gives it a place (beside `at`, `offsetPx` away). */
export function labelOnly(at: P, n: P = [0, -1], offsetPx = 26): LiveDimension {
  return { shape: "linear", a: tup(at), b: tup(at), n: tup(n), offsetPx };
}

/** A length measured from `a` to `b` along the segment itself (a radius, the width of a slot), the dimension line right on it. */
export function lengthAlong(a: P, b: P): LiveDimension {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  return { shape: "linear", a: tup(a), b: tup(b), n: l > 1e-9 ? [-dy / l, dx / l] : [0, 1], offsetPx: 0 };
}

// ------------------------------------------------------------------------------------------------ tangent arcs

/** The curve a tangent arc leaves: its id, what it is and the direction it runs away from the end point (unit length). */
export interface TangentSource {
  id: string;
  kind: "line" | "arc";
  direction: P;
}

/**
 * The line or arc of the sketch that ends at a point, with the direction it leaves the point in, going on past the end: the curve a tangent arc
 * continues. When several curves end at the point the newest one counts (the highest id number: ids come from one counter). Null when no line
 * or arc ends there (a projected curve of a face is no reference of tangents, so it is not looked at).
 */
export function curveEndingAt(view: SketchView, pointId: string): TangentSource | null {
  const at = (id: string): P | null => {
    const p = view.points.find((q) => q.id === id);
    return p ? [p.x, p.y] : null;
  };
  const unit = (v: P): P | null => {
    const l = Math.hypot(v[0], v[1]);
    return l > 1e-12 ? [v[0] / l, v[1] / l] : null;
  };
  const here = at(pointId);
  if (!here) return null;
  const found: (TangentSource & { number: number })[] = [];
  for (const a of view.arcs) {
    if (a.start !== pointId && a.end !== pointId) continue;
    const c = at(a.center);
    const radial = c ? unit([here[0] - c[0], here[1] - c[1]]) : null;
    if (!radial) continue;
    // The counter-clockwise direction at an arc's end continues past it; at its start the arc is left in the clockwise direction.
    const ccw: P = [-radial[1], radial[0]];
    found.push({ id: a.id, kind: "arc", direction: a.end === pointId ? ccw : [-ccw[0], -ccw[1]], number: idNumber(a.id) ?? -1 });
  }
  for (const l of view.lines) {
    if (l.p1 !== pointId && l.p2 !== pointId) continue;
    const other = at(l.p1 === pointId ? l.p2 : l.p1);
    const d = other ? unit([here[0] - other[0], here[1] - other[1]]) : null;
    if (d) found.push({ id: l.id, kind: "line", direction: d, number: idNumber(l.id) ?? -1 });
  }
  found.sort((x, y) => y.number - x.number);
  const best = found[0];
  return best ? { id: best.id, kind: best.kind, direction: best.direction } : null;
}
