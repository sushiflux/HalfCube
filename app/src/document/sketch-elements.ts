// The curves of a sketch as one list. A sketch keeps its curves in several lists (lines, circles, arcs, ellipses, elliptical arcs, splines, conics,
// texts); code that has to treat "every curve" the same way (groups of connected shapes, removal, counting, the ids a command added)
// reads them through here, so a new kind of curve is added in this table and not in every walker. Pure functions, tested in Node.
import type { ElementKind } from "./element-kind.ts";
import type { SketchArc, SketchCircle, SketchConic, SketchData, SketchEllipse, SketchEllipseArc, SketchLine, SketchPattern, SketchSpline, SketchText } from "./types.ts";

/** The lists of SketchData that hold curves, in the order their elements are visited. */
export const CURVE_LISTS = ["lines", "circles", "arcs", "ellipses", "ellipseArcs", "splines", "conics", "texts"] as const;
export type CurveList = (typeof CURVE_LISTS)[number];

/** The optional lists of SketchData (written only when they hold something, see SketchCurveLists in the protocol). */
export const OPTIONAL_LISTS = ["arcs", "ellipses", "ellipseArcs", "splines", "conics", "texts", "patterns"] as const;
export type OptionalList = (typeof OPTIONAL_LISTS)[number];

/** The element type of each curve list. */
export interface CurveTypes {
  lines: SketchLine;
  circles: SketchCircle;
  arcs: SketchArc;
  ellipses: SketchEllipse;
  ellipseArcs: SketchEllipseArc;
  splines: SketchSpline;
  conics: SketchConic;
  texts: SketchText;
}

/** The kind of element each curve list holds. */
export const KIND_OF_LIST: Readonly<Record<CurveList, ElementKind>> = {
  lines: "line",
  circles: "circle",
  arcs: "arc",
  ellipses: "ellipse",
  ellipseArcs: "ellipseArc",
  splines: "spline",
  conics: "conic",
  texts: "text",
};

/**
 * The points a curve is made of or hangs on (end points, centres, poles, the anchor of a text); a point may be named twice. A fit point
 * spline lists its fit points besides its poles (the first and last of an open one are poles too).
 */
export const curvePoints: { readonly [L in CurveList]: (curve: CurveTypes[L]) => readonly string[] } = {
  lines: (l) => [l.p1, l.p2],
  circles: (c) => [c.center],
  arcs: (a) => [a.center, a.start, a.end],
  ellipses: (e) => [e.center, e.majorEnd, e.minorEnd],
  ellipseArcs: (e) => [e.center, e.majorEnd, e.minorEnd, e.start, e.end],
  splines: (n) => [...n.poles, ...(n.fit ?? []).map((f) => f.point)],
  conics: (o) => [o.start, o.apex, o.end],
  texts: (t) => [t.anchor, t.direction],
};

/** One curve of a sketch: what it is, and the points it is made of or hangs on. */
export interface CurveElement {
  kind: ElementKind;
  list: CurveList;
  id: string;
  points: readonly string[];
  construction: boolean;
}

/** Every curve of the sketch (lines, circles, arcs, ellipses, splines, conics, texts), list by list, each in list order. */
export function curveElements(s: Pick<SketchData, CurveList>): CurveElement[] {
  const out: CurveElement[] = [];
  for (const list of CURVE_LISTS) {
    for (const curve of (s[list] ?? []) as readonly CurveTypes[CurveList][]) {
      out.push({ kind: KIND_OF_LIST[list], list, id: curve.id, points: (curvePoints[list] as (c: CurveTypes[CurveList]) => readonly string[])(curve), construction: curve.construction });
    }
  }
  return out;
}

/** The ids of every element of the sketch: points, curves, patterns, constraints and dimensions. */
export function elementIds(s: SketchData): string[] {
  return [...s.points.map((p) => p.id), ...curveElements(s).map((c) => c.id), ...(s.patterns ?? []).map((p) => p.id), ...s.constraints.map((c) => c.id)];
}

/** Every id a pattern refers to: its sources, its centre and the copies of its instances. */
export function patternRefs(p: SketchPattern): string[] {
  return [...p.sources, ...(p.center !== undefined ? [p.center] : []), ...p.instances.flatMap((i) => i.copies)];
}
