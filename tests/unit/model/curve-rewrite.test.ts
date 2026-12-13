// The rules of model/curve-rewrite.ts, table by table: what each curve kind becomes when it is cut, what happens to
// each kind of constraint and dimension on it, mirror images and pattern copies that change with it, the refusals (projected, text, pattern copy,
// a conic whose rho is a formula, a pattern without room, a dimension that formulas use), the corner point, and one undo step through
// SketchEditor.modify. The draft is a local stand-in built from the same pure helpers the editor's draft uses (no tests/unit/sketch/fakes.ts);
// the editor test uses the solve stand-in (solve-link.ts), no engine.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { MAX_PATTERN_COPIED_VALUES, MAX_PATTERN_INSTANCES, type ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import type {
  ConstraintKind,
  DimensionKind,
  IdKind,
  Quantity,
  Scalar,
  SketchConstraint,
  SketchData,
  SketchPattern,
  SketchPoint,
  SketchSpline,
  SketchText,
  Vec2,
} from "../../../app/src/document/types.ts";
import { curveGeometry, curvePiece, pointAt, type Pt, type SplineGeom } from "../../../app/src/model/curve-pieces.ts";
import { cornerPointRule, formulaUses, keepCorner, modifyRefusal, splitCurve, type CurvePieceSpec, type FormulaUses, type SplitInput } from "../../../app/src/model/curve-rewrite.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { PointInput } from "../../../app/src/model/editors.ts";
import { copiedValues, copiedValuesPerPlace } from "../../../app/src/model/pattern-values.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { joinStepMembers, replaceElement, rewriteRefs, type ModifyDraft, type ModifyModule, type RefMap, type Replaceable } from "../../../app/src/model/sketch-modify.ts";
import { removeElements } from "../../../app/src/model/sketch-removal.ts";
import { Invalid, type ShapeCurveOptions } from "../../../app/src/model/sketch-shape.ts";
import { removalHooks } from "../../../app/src/model/sketch-shape-registry.ts";
import { chordKnots, fitMults, interpolateNatural } from "../../../app/src/model/spline-math.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

// ---------------------------------------------------------------------------------------------------------------------
// A stand-in draft: the editor's draft without the store (ids counted here), on the same pure helpers.

class TestDraft implements ModifyDraft {
  private data: SketchData;
  private n = 0;
  readonly created: string[] = [];
  constructor(s: SketchData) {
    this.data = structuredClone(s);
  }
  get sketch(): SketchData {
    return this.data;
  }
  id(kind: IdKind): string {
    const id = `${kind}${900 + ++this.n}`;
    this.created.push(id);
    return id;
  }
  newPoint(x: number, y: number): string {
    const id = this.id("p");
    this.data.points.push({ id, x, y });
    return id;
  }
  point(input: PointInput): string {
    if ("snap" in input) return input.snap;
    return this.newPoint(input.x, input.y);
  }
  position(id: string): SketchPoint {
    const p = this.data.points.find((q) => q.id === id);
    if (!p) throw new Invalid(`The sketch has no point "${id}".`, "pointsSame");
    return p;
  }
  private append(list: "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics" | "texts" | "patterns", element: unknown): void {
    ((this.data as unknown as Record<string, unknown[]>)[list] ??= []).push(element);
  }
  line(p1: string, p2: string, opts: ShapeCurveOptions & { role?: "centerline" } = {}): string {
    const id = this.id("l");
    this.data.lines.push({ id, p1, p2, construction: opts.construction ?? false, ...(opts.role ? { role: opts.role } : {}) });
    return id;
  }
  circle(center: string, radius: number, opts: ShapeCurveOptions = {}): string {
    const id = this.id("c");
    this.data.circles.push({ id, center, radius, construction: opts.construction ?? false });
    return id;
  }
  arc(center: string, start: string, end: string, opts: ShapeCurveOptions = {}): string {
    const id = this.id("r");
    this.append("arcs", { id, center, start, end, construction: opts.construction ?? false });
    return id;
  }
  ellipse(center: string, majorEnd: string, minorEnd: string, opts: ShapeCurveOptions = {}): string {
    const id = this.id("e");
    this.append("ellipses", { id, center, majorEnd, minorEnd, construction: opts.construction ?? false });
    return id;
  }
  ellipseArc(center: string, majorEnd: string, minorEnd: string, start: string, end: string, opts: ShapeCurveOptions = {}): string {
    if (new Set([center, majorEnd, minorEnd, start, end]).size !== 5) throw new Error("An ellipse arc needs five different points.");
    const id = this.id("u");
    this.append("ellipseArcs", { id, center, majorEnd, minorEnd, start, end, construction: opts.construction ?? false });
    return id;
  }
  spline(spec: Omit<SketchSpline, "id" | "construction">, opts: ShapeCurveOptions = {}): string {
    const id = this.id("n");
    this.append("splines", { id, ...spec, construction: opts.construction ?? false });
    return id;
  }
  conic(start: string, apex: string, end: string, rho: Scalar, opts: ShapeCurveOptions = {}): string {
    const id = this.id("o");
    this.append("conics", { id, start, apex, end, rho, construction: opts.construction ?? false });
    return id;
  }
  text(spec: Omit<SketchText, "id" | "construction">, opts: ShapeCurveOptions = {}): string {
    const id = this.id("t");
    this.append("texts", { id, ...spec, construction: opts.construction ?? false });
    return id;
  }
  pattern(spec: Omit<SketchPattern, "id">): string {
    const id = this.id("m");
    this.append("patterns", { id, ...spec });
    return id;
  }
  constraint(kind: ConstraintKind, refs: string[]): string {
    if (refs.length < 1 || refs.length > 3) throw new Error(`A constraint takes one to three references, got ${refs.length}.`);
    const id = this.id("k");
    this.data.constraints.push({ id, kind, refs });
    return id;
  }
  dimension(kind: DimensionKind, refs: string[], value: Quantity, label: Vec2): string {
    const id = this.id("d");
    this.data.constraints.push({ id, kind, refs, value, driving: true, label });
    return id;
  }
  replace(element: Replaceable): void {
    const next = replaceElement(this.data, element);
    if (!next) throw new Error(`no element ${element.id}`);
    this.data = next;
  }
  remove(ids: readonly string[]): void {
    this.data = removeElements(this.data, new Set(ids), removalHooks);
  }
  rewriteRefs(map: RefMap): void {
    this.data = rewriteRefs(this.data, map);
  }
  joinStep(stepId: string, members: readonly string[]): void {
    this.data = joinStepMembers(this.data, stepId, members);
  }
  projected: ProjectedGeometry | null = null;
  formulaUses: FormulaUses = new Map();
}

const mm = (value: number, expression?: string): Quantity => ({ value, unit: "mm", ...(expression !== undefined ? { expression } : {}) });
const dim = (id: string, kind: DimensionKind, refs: string[], value = 10, number = 0): SketchConstraint => ({ id, kind, refs, value: mm(value), driving: true, number, label: { x: 0, y: 0 } });
const con = (id: string, kind: ConstraintKind, refs: string[]): SketchConstraint => ({ id, kind, refs });

function split(s: SketchData, input: SplitInput): { d: TestDraft; out: ReturnType<typeof splitCurve> } {
  const d = new TestDraft(s);
  const out = splitCurve(d, input);
  return { d, out };
}

const at = (s: SketchData, id: string): Pt => {
  const p = s.points.find((q) => q.id === id)!;
  return [p.x, p.y];
};
const near = (a: Pt, b: Pt, tol = 1e-9): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
const kinds = (s: SketchData): string[] => s.constraints.map((c) => `${c.kind}:${c.refs.join(",")}`);
const refused = (f: () => unknown): string | undefined => {
  try {
    f();
  } catch (e) {
    if (e instanceof Invalid) return e.code;
    throw e;
  }
  return "nothing";
};
const cut = (t: number, boundary?: string, point?: string): CurvePieceSpec["from"] => ({ at: "cut", t, ...(boundary ? { boundary } : {}), ...(point ? { point } : {}) });

// ---------------------------------------------------------------------------------------------------------------------
// Sketches

/** l1 from (0,0) to (20,0), crossed by l2 (x = 5) and l3 (x = 15). */
function crossing(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 5, y: -5 },
      { id: "p4", x: 5, y: 5 },
      { id: "p5", x: 15, y: -5 },
      { id: "p6", x: 15, y: 5 },
      { id: "p7", x: 8, y: 3 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
      { id: "l3", p1: "p5", p2: "p6", construction: false },
    ],
    circles: [],
    constraints: [],
    steps: [{ id: "s1", kind: "line", members: ["l1", "p1", "p2"], number: 1 }],
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Kinds (first table)

describe("kinds: what a cut curve becomes", () => {
  it("line, end piece trimmed: the end moves to a new point on the boundary, the old end goes", () => {
    const { d, out } = split(crossing(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }] });
    const s = d.sketch;
    expect(out.kept).toBe("l1");
    const l1 = s.lines.find((l) => l.id === "l1")!;
    expect(l1.p1).toBe("p1");
    expect(at(s, l1.p2)).toEqual([15, 0]);
    expect(s.points.some((p) => p.id === "p2")).toBe(false);
    expect(kinds(s)).toEqual([`pointOnCurve:${l1.p2},l3`]);
    // The line's step lost its old end point.
    expect(s.steps![0]!.members).toEqual(["l1", "p1"]);
  });

  it("line, middle piece trimmed: two lines, the new one collinear, each new end on its boundary", () => {
    const { d, out } = split(crossing(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.25, "l2") }, { from: cut(0.75, "l3"), to: { at: "end" } }] });
    const s = d.sketch;
    expect(out.pieces).toEqual(["l1", expect.stringMatching(/^l9/)]);
    const fresh = s.lines.find((l) => l.id === out.pieces[1])!;
    expect(fresh.p2).toBe("p2");
    expect(at(s, fresh.p1)).toEqual([15, 0]);
    expect(kinds(s)).toEqual(expect.arrayContaining([`collinear:l1,${fresh.id}`, `pointOnCurve:${fresh.p1},l3`, `pointOnCurve:${out.ends[0]![1]},l2`]));
    expect(s.constraints).toHaveLength(3);
  });

  it("line, broken: two lines that share the cut point, collinear, the point once on the boundary", () => {
    const { d, out } = split(crossing(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.25, "l2") }, { from: cut(0.25, "l2"), to: { at: "end" } }] });
    const s = d.sketch;
    expect(out.ends[0]![1]).toBe(out.ends[1]![0]);
    expect(kinds(s).sort()).toEqual([`collinear:l1,${out.pieces[1]}`, `pointOnCurve:${out.ends[0]![1]},l2`].sort());
  });

  it("line extended: the end goes beyond the old end onto the curve it meets", () => {
    const { d } = split(crossing(), { curve: "l2", pieces: [{ from: { at: "start" }, to: cut(1.5) }] });
    expect(at(d.sketch, d.sketch.lines.find((l) => l.id === "l2")!.p2)).toEqual([5, 10]);
  });

  /** Circle c1 (r 10 about the origin) with a radius dimension, a point on it, a line tangent to it, equal to c2; l1 through its centre. */
  function circleSketch(): SketchData {
    return {
      points: [
        { id: "p1", x: -20, y: 0 },
        { id: "p2", x: 20, y: 0 },
        { id: "c", x: 0, y: 0 },
        { id: "q", x: 0, y: 10 },
        { id: "t1", x: -20, y: -10 },
        { id: "t2", x: 20, y: -10 },
        { id: "c2", x: 40, y: 0 },
      ],
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "t1", p2: "t2", construction: false },
      ],
      circles: [
        { id: "c1", center: "c", radius: 10, construction: false },
        { id: "c9", center: "c2", radius: 10, construction: false },
      ],
      constraints: [dim("d1", "radius", ["c1"]), con("k1", "pointOnCurve", ["q", "c1"]), con("k2", "tangent", ["c1", "l2"]), con("k3", "equal", ["c1", "c9"]), dim("d2", "diameter", ["c1"], 20, 1)],
      steps: [{ id: "s1", kind: "circle", members: ["c1", "c"], number: 1 }],
    };
  }

  it("circle trimmed: an arc with a new id that keeps every reference (pointOnCurve, tangent, radius, diameter, equal), centre shared", () => {
    // Keep the lower half: counter-clockwise from the cut at pi to the cut at 0.
    const { d, out } = split(circleSketch(), { curve: "c1", pieces: [{ from: cut(Math.PI, "l1"), to: cut(0, "l1") }] });
    const s = d.sketch;
    expect(out.kept).toMatch(/^r9/);
    expect(s.circles.map((c) => c.id)).toEqual(["c9"]);
    const arc = s.arcs!.find((a) => a.id === out.kept)!;
    expect(arc.center).toBe("c");
    expect(near(at(s, arc.start), [-10, 0])).toBe(true);
    expect(near(at(s, arc.end), [10, 0])).toBe(true);
    expect(kinds(s)).toEqual(
      expect.arrayContaining([`radius:${arc.id}`, `pointOnCurve:q,${arc.id}`, `tangent:${arc.id},l2`, `equal:${arc.id},c9`, `diameter:${arc.id}`, `pointOnCurve:${arc.start},l1`, `pointOnCurve:${arc.end},l1`]),
    );
    expect(s.constraints).toHaveLength(7);
    // The arc counts on the circle's step (references follow the kept piece) and on the trim's.
    expect(s.steps![0]!.members).toContain(arc.id);
  });

  it("circle broken at two cuts: two arcs sharing centre and both points, no equal (it would be redundant)", () => {
    const { d, out } = split(circleSketch(), { curve: "c1", pieces: [{ from: cut(0, "l1"), to: cut(Math.PI, "l1") }, { from: cut(Math.PI, "l1"), to: cut(0, "l1") }], keep: 0 });
    const s = d.sketch;
    const [a, b] = out.pieces.map((id) => s.arcs!.find((x) => x.id === id)!);
    expect([a!.start, a!.end]).toEqual([b!.end, b!.start]);
    expect(a!.center).toBe(b!.center);
    expect(kinds(s).filter((k) => k.startsWith("equal:") && !k.includes("c9"))).toEqual([]);
  });

  /** Arc r1 about the origin, radius 10, from 0 to 180 degrees, with an arc length dimension; l1 crosses it at x = +-5 * sqrt(3)/... */
  function arcSketch(): SketchData {
    return {
      points: [
        { id: "c", x: 0, y: 0 },
        { id: "a", x: 10, y: 0 },
        { id: "b", x: -10, y: 0 },
      ],
      lines: [],
      circles: [],
      arcs: [{ id: "r1", center: "c", start: "a", end: "b", construction: true }],
      constraints: [dim("d1", "arcLength", ["r1"]), dim("d2", "radius", ["r1"], 10, 1), con("k1", "fix", ["c"])],
    };
  }

  it("arc, middle trimmed: two arcs with one centre, the new one equal; arc length falls, radius stays, construction kept", () => {
    const { d, out } = split(arcSketch(), { curve: "r1", pieces: [{ from: { at: "start" }, to: cut(1) }, { from: cut(2), to: { at: "end" } }] });
    const s = d.sketch;
    const fresh = s.arcs!.find((a) => a.id === out.pieces[1])!;
    expect(fresh).toMatchObject({ center: "c", end: "b", construction: true });
    expect(near(at(s, fresh.start), [10 * Math.cos(2), 10 * Math.sin(2)])).toBe(true);
    expect(kinds(s).sort()).toEqual([`equal:r1,${fresh.id}`, "fix:c", "radius:r1"].sort());
  });

  /** Ellipse e1 (a 20, b 10) about the origin with a major radius dimension and a point on it. */
  function ellipseSketch(): SketchData {
    return {
      points: [
        { id: "c", x: 0, y: 0 },
        { id: "m", x: 20, y: 0 },
        { id: "n", x: 0, y: 10 },
        { id: "q", x: 0, y: -10 },
      ],
      lines: [],
      circles: [],
      ellipses: [{ id: "e1", center: "c", majorEnd: "m", minorEnd: "n", construction: false }],
      constraints: [dim("d1", "majorRadius", ["e1"], 20), con("k1", "pointOnCurve", ["q", "e1"])],
    };
  }

  it("ellipse trimmed: an ellipse arc (new id u) on the ellipse's centre and axis points, references rewritten", () => {
    const { d, out } = split(ellipseSketch(), { curve: "e1", pieces: [{ from: cut(0.5), to: cut(2.5) }] });
    const s = d.sketch;
    expect(s.ellipses).toBeUndefined();
    const u = s.ellipseArcs!.find((x) => x.id === out.kept)!;
    expect(u).toMatchObject({ center: "c", majorEnd: "m", minorEnd: "n" });
    expect(near(at(s, u.start), [20 * Math.cos(0.5), 10 * Math.sin(0.5)])).toBe(true);
    expect(kinds(s)).toEqual([`majorRadius:${u.id}`, `pointOnCurve:q,${u.id}`]);
  });

  it("ellipse arc broken: two ellipse arcs that share centre and axis points, nothing else needed", () => {
    const first = split(ellipseSketch(), { curve: "e1", pieces: [{ from: cut(0.5), to: cut(2.5) }] });
    const u = first.out.kept;
    // The same draft: its id counter goes on.
    const d = first.d;
    const out = splitCurve(d, { curve: u, pieces: [{ from: { at: "start" }, to: cut(1.5) }, { from: cut(1.5), to: { at: "end" } }] });
    const [a, b] = out.pieces.map((id) => d.sketch.ellipseArcs!.find((x) => x.id === id)!);
    expect([b!.center, b!.majorEnd, b!.minorEnd]).toEqual([a!.center, a!.majorEnd, a!.minorEnd]);
    expect(a!.end).toBe(b!.start);
    expect(d.sketch.constraints.filter((c) => c.refs.includes(b!.id))).toEqual([]);
  });

  /** A fit point spline n1 through six points (the reference curve), the fit points f0..f5, inner poles i1..i6. */
  function fitSketch(extra: SketchConstraint[] = []): { s: SketchData; knots: number[] } {
    const fit = [
      { x: 0, y: 0 },
      { x: 10, y: 6 },
      { x: 20, y: 0 },
      { x: 30, y: 6 },
      { x: 40, y: 0 },
      { x: 50, y: 6 },
    ];
    const knots = chordKnots(fit);
    const poles = interpolateNatural(fit, knots);
    const fitIds = fit.map((_, i) => `f${i}`);
    const poleIds = poles.map((_, i) => (i === 0 ? "f0" : i === poles.length - 1 ? "f5" : `i${i}`));
    return {
      knots,
      s: {
        points: [...fit.map((p, i) => ({ id: fitIds[i]!, x: p.x, y: p.y })), ...poles.flatMap((p, i) => (i === 0 || i === poles.length - 1 ? [] : [{ id: `i${i}`, x: p.x, y: p.y }]))],
        lines: [],
        circles: [],
        splines: [{ id: "n1", degree: 3, poles: poleIds, knots, mults: fitMults(6), fit: fitIds.map((point, knot) => ({ point, knot })), construction: false }],
        constraints: extra,
      },
    };
  }

  it("fit point spline trimmed: still one (poles = knots + 2), the kept fit points reused, the cut end free, exact to 1e-12 mm", () => {
    const { s: s0, knots } = fitSketch();
    const a = (knots[1]! + knots[2]!) / 2;
    const { d, out } = split(s0, { curve: "n1", pieces: [{ from: cut(a), to: { at: "end" } }] });
    const s = d.sketch;
    const n = s.splines!.find((x) => x.id === out.kept)!;
    expect(n.id).toBe("n1");
    expect(n.poles.length).toBe(n.knots.length + 2);
    expect(n.mults).toEqual([4, 1, 1, 1, 4]);
    expect(n.fit!.map((f) => f.point)).toEqual([n.poles[0], "f2", "f3", "f4", "f5"]);
    expect(n.startTangent).toBe("free");
    expect(n.endTangent).toBeUndefined();
    // The poles lie where the exact piece has them.
    const exact = curvePiece(curveGeometry(s0, "n1")!, a, knots[5]!) as SplineGeom;
    n.poles.forEach((id, i) => expect(near(at(s, id), exact.poles[i]!, 1e-12)).toBe(true));
    // The points of the part that went are gone (fit points f0, f1 and the old inner poles).
    for (const id of ["f0", "f1", "i1", "i2", "i3", "i4", "i5", "i6"]) expect(s.points.some((p) => p.id === id)).toBe(false);
  });

  it("spline broken: two splines, tangent where they meet (the curve was smooth there)", () => {
    const { s: s0, knots } = fitSketch();
    const a = (knots[2]! + knots[3]!) / 2;
    const { d, out } = split(s0, { curve: "n1", pieces: [{ from: { at: "start" }, to: cut(a) }, { from: cut(a), to: { at: "end" } }] });
    expect(kinds(d.sketch)).toEqual([`tangent:n1,${out.pieces[1]}`]);
    const fresh = d.sketch.splines!.find((x) => x.id === out.pieces[1])!;
    expect(fresh.startTangent).toBe("free");
    expect(fresh.poles.length).toBe(fresh.knots.length + 2);
  });

  it("control point spline trimmed: every inner pole new, the kept end pole stays", () => {
    const s0: SketchData = {
      points: [0, 1, 2, 3, 4].map((i) => ({ id: `q${i}`, x: i * 10, y: i % 2 === 0 ? 0 : 10 })),
      lines: [],
      circles: [],
      splines: [{ id: "n1", degree: 3, poles: ["q0", "q1", "q2", "q3", "q4"], knots: [0, 1, 2], mults: [4, 1, 4], construction: false }],
      constraints: [],
    };
    const { d } = split(s0, { curve: "n1", pieces: [{ from: { at: "start" }, to: cut(1.5) }] });
    const n = d.sketch.splines![0]!;
    expect(n.poles[0]).toBe("q0");
    expect(n.poles.slice(1).every((id) => /^p9/.test(id))).toBe(true);
    expect(n.fit).toBeUndefined();
  });

  it("closed spline cut: becomes open (same id), clamped", () => {
    const s0: SketchData = {
      points: Array.from({ length: 6 }, (_, i) => ({ id: `q${i}`, x: 10 * Math.cos((i * Math.PI) / 3), y: 6 * Math.sin((i * Math.PI) / 3) })),
      lines: [],
      circles: [],
      splines: [{ id: "n1", degree: 3, poles: ["q0", "q1", "q2", "q3", "q4", "q5"], knots: [0, 10, 20, 30, 40, 50, 60], mults: [1, 1, 1, 1, 1, 1, 1], periodic: true, construction: false }],
      constraints: [],
    };
    const { d } = split(s0, { curve: "n1", pieces: [{ from: cut(50), to: cut(10) }] });
    const n = d.sketch.splines![0]!;
    expect(n.id).toBe("n1");
    expect(n.periodic).toBeUndefined();
    expect(n.knots).toEqual([50, 60, 70]);
    expect(n.mults).toEqual([4, 1, 4]);
  });

  it("conic trimmed: new apex and rho (0.4751), refused when rho is a formula", () => {
    const s0: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "x", x: 10, y: 12 },
        { id: "b", x: 25, y: 0 },
      ],
      lines: [],
      circles: [],
      conics: [{ id: "o1", start: "a", apex: "x", end: "b", rho: { value: 0.4 }, construction: false }],
      constraints: [con("k1", "coincident", ["x", "@origin"])],
    };
    const { d } = split(s0, { curve: "o1", pieces: [{ from: cut(0.2), to: cut(0.7) }] });
    const o = d.sketch.conics![0]!;
    expect(o.rho.value).toBeCloseTo(0.4751, 4);
    expect(o.apex).not.toBe("x");
    expect(near(at(d.sketch, o.apex), [9.622, 6.252], 1e-3)).toBe(true);
    // The old apex went, and what referred to it.
    expect(d.sketch.constraints).toEqual([]);
    const formula = structuredClone(s0);
    formula.conics![0]!.rho = { value: 0.4, expression: "r" };
    expect(refused(() => split(formula, { curve: "o1", pieces: [{ from: cut(0.2), to: cut(0.7) }] }))).toBe("conicRhoFormula");
  });

  it("refuses projected geometry, a text and a copy of a pattern", () => {
    const s = crossing();
    expect(refused(() => split(s, { curve: "@edge:e1", pieces: [{ from: { at: "start" }, to: cut(0.5) }] }))).toBe("modifyProjected");
    const text: SketchData = { ...s, texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: mm(5), anchor: "p1", direction: "p2", advance: 3, contours: [], construction: false }] };
    expect(refused(() => split(text, { curve: "t1", pieces: [{ from: { at: "start" }, to: cut(0.5) }] }))).toBe("modifyText");
    expect(modifyRefusal(text, "l1")).toBeNull();
    const pattern: SketchData = { ...s, patterns: [{ id: "m1", kind: "rectangular", sources: ["l2"], count1: 2, spacing1: mm(10), direction1: { value: 0, unit: "deg" }, instances: [{ index: [1, 0], copies: ["l3"] }] }] };
    expect(refused(() => split(pattern, { curve: "l3", pieces: [{ from: { at: "start" }, to: cut(0.5) }] }))).toBe("modifyPatternCopy");
  });

  it("a projected edge as boundary: a line holds the cut point, an arc cannot (the face edges come from the draft when the input has none)", () => {
    const d = new TestDraft(crossing());
    d.projected = {
      points: [{ id: "@vertex:a", x: 15, y: -5 }, { id: "@vertex:b", x: 15, y: 5 }, { id: "@center:r", x: 5, y: 0 }, { id: "@vertex:c", x: 5, y: -2 }, { id: "@vertex:d", x: 5, y: 2 }],
      lines: [{ id: "@edge:e1", p1: "@vertex:a", p2: "@vertex:b" }],
      circles: [],
      arcs: [{ id: "@edge:e2", center: "@center:r", start: "@vertex:c", end: "@vertex:d", radius: 2 }],
    };
    const out = splitCurve(d, { curve: "l1", pieces: [{ from: cut(0.35, "@edge:e2"), to: cut(0.75, "@edge:e1") }] });
    expect(kinds(d.sketch)).toEqual([`pointOnCurve:${out.ends[0]![1]},@edge:e1`]);
  });

  it("refuses two cuts at one place (pointsSame); a malformed input is the tool's mistake (Error)", () => {
    expect(refused(() => split(crossing(), { curve: "l1", pieces: [{ from: cut(0.5), to: cut(0.5) }] }))).toBe("pointsSame");
    expect(() => split(crossing(), { curve: "l99", pieces: [{ from: { at: "start" }, to: cut(0.5) }] })).toThrow(/no curve/);
    expect(() => split(crossing(), { curve: "l1", pieces: [] })).toThrow(Error);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Constraints and dimensions (second table)

describe("constraints and dimensions on a cut line", () => {
  /** l1 with one of every kind on it; l4 (p8, p9) parallel above it; corner point p2 shared with l5. */
  function rich(): SketchData {
    const s = crossing();
    s.points.push({ id: "p8", x: 0, y: 10 }, { id: "p9", x: 20, y: 10 }, { id: "p10", x: 20, y: 20 }, { id: "m", x: 10, y: 0 });
    s.lines.push({ id: "l4", p1: "p8", p2: "p9", construction: false }, { id: "l5", p1: "p2", p2: "p10", construction: false });
    s.constraints = [
      con("k1", "horizontal", ["l1"]),
      con("k2", "parallel", ["l1", "l4"]),
      dim("d1", "distance", ["l1"], 20, 0),
      con("k3", "equal", ["l1", "l4"]),
      con("k4", "midpoint", ["m", "l1"]),
      dim("d2", "distance", ["p7", "l1"], 3, 1),
      dim("d3", "angle", ["l1", "l2"], 90, 2),
      con("k5", "pointOnCurve", ["p7", "l1"]),
      con("k6", "perpendicular", ["l1", "l5"]),
      dim("d4", "distanceX", ["p1", "p2"], 20, 3),
    ];
    return s;
  }

  it("position and shape stay with the kept piece, extent falls, what hangs on the old end falls with it", () => {
    const { d } = split(rich(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }] });
    const ids = d.sketch.constraints.map((c) => c.id);
    // horizontal, parallel, point-line distance, angle, point on curve, perpendicular stay.
    expect(ids).toEqual(expect.arrayContaining(["k1", "k2", "d2", "d3", "k5", "k6"]));
    // The length, equal lengths, the midpoint fall; distanceX to the old end p2 stays: p2 is still l5's point.
    expect(ids).not.toContain("d1");
    expect(ids).not.toContain("k3");
    expect(ids).not.toContain("k4");
    expect(ids).toContain("d4");
    expect(d.sketch.points.some((p) => p.id === "p2")).toBe(true);
  });

  it("a dimension to an end that goes falls with the point", () => {
    const s = crossing();
    s.constraints = [dim("d1", "distance", ["p2", "p6"], 5, 0)];
    const { d } = split(s, { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }] });
    expect(d.sketch.constraints.map((c) => c.id)).not.toContain("d1");
  });

  it("a fixed line: the new piece is fixed too, and nothing else ties it (it would be redundant)", () => {
    const s = crossing();
    s.constraints = [con("k1", "fix", ["l1"])];
    const { d, out } = split(s, { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.25, "l2") }, { from: cut(0.75, "l3"), to: { at: "end" } }] });
    expect(kinds(d.sketch)).toEqual(["fix:l1", `fix:${out.pieces[1]}`]);
  });

  it("a point that becomes the end of the curve loses its 'point on curve' (it would be redundant)", () => {
    const s = crossing();
    // p7 moved onto l1 and lying on it: the tool names it as the existing point at the cut.
    s.points.find((p) => p.id === "p7")!.y = 0;
    s.constraints = [con("k1", "pointOnCurve", ["p7", "l1"])];
    const { d, out } = split(s, { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.4, undefined, "p7") }] });
    expect(out.ends[0]![1]).toBe("p7");
    expect(d.sketch.constraints).toEqual([]);
  });

  describe("tangent at a joint", () => {
    /** l1 from (0,0) to (20,0), arc r1 tangent at p2 going up; l2 crosses l1 at x = 5 and x = 15 (l3). */
    function joint(): SketchData {
      const s = crossing();
      s.points.push({ id: "c", x: 20, y: 10 }, { id: "e", x: 30, y: 10 });
      s.arcs = [{ id: "r1", center: "c", start: "p2", end: "e", construction: false }];
      s.constraints = [con("k1", "tangent", ["l1", "r1"]), con("k2", "tangent", ["r1", "l2"])];
      return s;
    }
    it("stays when the joint stays with the kept piece", () => {
      const { d } = split(joint(), { curve: "l1", pieces: [{ from: cut(0.25, "l2"), to: { at: "end" } }] });
      expect(d.sketch.constraints.map((c) => c.id)).toContain("k1");
    });
    it("falls when the end at the joint is trimmed away (the point stays for the arc)", () => {
      const { d } = split(joint(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }] });
      expect(d.sketch.constraints.map((c) => c.id)).not.toContain("k1");
      expect(d.sketch.points.some((p) => p.id === "p2")).toBe(true);
    });
    it("moves to the new piece that has the joint now", () => {
      const { d, out } = split(joint(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.25, "l2") }, { from: cut(0.25, "l2"), to: { at: "end" } }] });
      expect(d.sketch.constraints.find((c) => c.id === "k1")!.refs).toEqual([out.pieces[1], "r1"]);
    });
    it("a tangency that is no joint stays (a line touching a whole circle)", () => {
      const { d } = split(joint(), { curve: "r1", pieces: [{ from: { at: "start" }, to: cut(Math.PI / 4) }] });
      expect(d.sketch.constraints.find((c) => c.id === "k2")!.refs).toEqual(["r1", "l2"]);
    });
  });

  it("a point on a spline goes to the piece it lies on, and falls with the part that goes", () => {
    const fit = [{ x: 0, y: 0 }, { x: 10, y: 6 }, { x: 20, y: 0 }, { x: 30, y: 6 }];
    const knots = chordKnots(fit);
    const poles = interpolateNatural(fit, knots);
    const g: SplineGeom = { kind: "spline", degree: 3, poles: poles.map((p) => [p.x, p.y] as const), knots, mults: fitMults(4), periodic: false };
    const onAt = (t: number) => pointAt(g, t);
    const s: SketchData = {
      points: [
        ...poles.map((p, i) => ({ id: `q${i}`, x: p.x, y: p.y })),
        { id: "f1", x: 10, y: 6 },
        { id: "f2", x: 20, y: 0 },
        { id: "a", x: onAt(5)[0], y: onAt(5)[1] },
        { id: "b", x: onAt(30)[0], y: onAt(30)[1] },
        { id: "z", x: onAt(18)[0], y: onAt(18)[1] },
      ],
      lines: [],
      circles: [],
      splines: [{ id: "n1", degree: 3, poles: poles.map((_, i) => `q${i}`), knots, mults: fitMults(4), fit: [{ point: "q0", knot: 0 }, { point: "f1", knot: 1 }, { point: "f2", knot: 2 }, { point: `q${poles.length - 1}`, knot: 3 }], construction: false }],
      constraints: [con("k1", "pointOnCurve", ["a", "n1"]), con("k2", "pointOnCurve", ["b", "n1"]), con("k3", "pointOnCurve", ["z", "n1"])],
    };
    // Keep [0, 10] and [25, end]: a lies on the kept piece, b on the new one, z on what goes.
    const { d, out } = split(s, { curve: "n1", pieces: [{ from: { at: "start" }, to: cut(10) }, { from: cut(25), to: { at: "end" } }] });
    expect(kinds(d.sketch)).toEqual(["pointOnCurve:a,n1", `pointOnCurve:b,${out.pieces[1]}`]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Mirror images and patterns

describe("copies change with their source", () => {
  /** l1 from (2,0) to (20,0) mirrored about the centre line lA (x = 0) to l2; l3 crosses both at x = +-10 (it is its own mirror image). */
  function mirrored(): SketchData {
    return {
      points: [
        { id: "a1", x: 0, y: -10 },
        { id: "a2", x: 0, y: 10 },
        { id: "p1", x: 2, y: 0 },
        { id: "p2", x: 20, y: 0 },
        { id: "q1", x: -2, y: 0 },
        { id: "q2", x: -20, y: 0 },
        { id: "b1", x: 10, y: -5 },
        { id: "b2", x: 10, y: 5 },
      ],
      lines: [
        { id: "lA", p1: "a1", p2: "a2", construction: true, role: "centerline" },
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "q1", p2: "q2", construction: false },
        { id: "l3", p1: "b1", p2: "b2", construction: false },
      ],
      circles: [],
      constraints: [con("k1", "symmetric", ["l1", "l2", "lA"])],
    };
  }

  it("the mirror image is trimmed the same way (clicked on the source or on the image)", () => {
    for (const clicked of ["l1", "l2"]) {
      const { d } = split(mirrored(), { curve: clicked, pieces: [{ from: { at: "start" }, to: cut(8 / 18, "l3") }] });
      const s = d.sketch;
      const [l1, l2] = ["l1", "l2"].map((id) => s.lines.find((l) => l.id === id)!);
      expect(near(at(s, l1!.p2), [10, 0])).toBe(true);
      expect(near(at(s, l2!.p2), [-10, 0])).toBe(true);
      expect(s.constraints.find((c) => c.id === "k1")!.refs).toEqual(["l1", "l2", "lA"]);
      // Only the clicked curve's cut point is held to the boundary; the image's follows the mirror.
      expect(s.constraints.filter((c) => c.kind === "pointOnCurve")).toHaveLength(1);
    }
  });

  it("a broken source makes a new mirror pair of the new pieces", () => {
    const { d, out } = split(mirrored(), { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(8 / 18, "l3") }, { from: cut(8 / 18, "l3"), to: { at: "end" } }] });
    const image = out.copies.get("l2")!;
    expect(kinds(d.sketch)).toContain(`symmetric:${out.pieces[1]},${image[1]},lA`);
    expect(near(at(d.sketch, d.sketch.lines.find((l) => l.id === image[1])!.p2), [-20, 0])).toBe(true);
  });

  it("a mirrored arc runs the other way round: the image is cut at the image of the cut, its start at the image of the source's end", () => {
    const s: SketchData = {
      points: [
        { id: "a1", x: 0, y: -10 },
        { id: "a2", x: 0, y: 10 },
        { id: "c", x: 10, y: 0 },
        { id: "s", x: 15, y: 0 },
        { id: "e", x: 5, y: 0 },
        { id: "c'", x: -10, y: 0 },
        { id: "s'", x: -5, y: 0 },
        { id: "e'", x: -15, y: 0 },
      ],
      lines: [{ id: "lA", p1: "a1", p2: "a2", construction: true }],
      circles: [],
      // r2 is the mirror image of r1 as copySources makes it: start at the image of r1's end.
      arcs: [
        { id: "r1", center: "c", start: "s", end: "e", construction: false },
        { id: "r2", center: "c'", start: "s'", end: "e'", construction: false },
      ],
      constraints: [con("k1", "symmetric", ["r1", "r2", "lA"])],
    };
    const { d } = split(s, { curve: "r1", pieces: [{ from: { at: "start" }, to: cut(Math.PI / 2) }] });
    const r1 = d.sketch.arcs!.find((a) => a.id === "r1")!;
    const r2 = d.sketch.arcs!.find((a) => a.id === "r2")!;
    expect(near(at(d.sketch, r1.end), [10, 5])).toBe(true);
    // The image keeps the image of the kept part: from the image of the cut (start) to the image of r1's start (its end).
    expect(near(at(d.sketch, r2.start), [-10, 5])).toBe(true);
    expect(r2.end).toBe("e'");
  });

  /** A rectangular pattern of circle c1 (r 2) along x every 10 mm with `places` places; l1 crosses the source circle. */
  function patterned(places: number): SketchData {
    const points: SketchPoint[] = [
      { id: "c0", x: 0, y: 0 },
      { id: "u1", x: -5, y: 0 },
      { id: "u2", x: 5, y: 0 },
    ];
    const circles = [{ id: "c1", center: "c0", radius: 2, construction: false }];
    const instances: SketchPattern["instances"] = [];
    for (let i = 1; i < places; i += 1) {
      points.push({ id: `cc${i}`, x: 10 * i, y: 0 });
      circles.push({ id: `cp${i}`, center: `cc${i}`, radius: 2, construction: false });
      instances.push({ index: [i, 0], copies: [`cp${i}`] });
    }
    return {
      points,
      lines: [{ id: "l1", p1: "u1", p2: "u2", construction: false }],
      circles,
      patterns: [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: places, spacing1: mm(10), direction1: { value: 0, unit: "deg" }, instances }],
      constraints: [],
    };
  }

  it("a broken pattern source: every place is broken the same way, the new piece is a new source with a copy at every place", () => {
    const { d, out } = split(patterned(3), { curve: "c1", pieces: [{ from: cut(0, "l1"), to: cut(Math.PI, "l1") }, { from: cut(Math.PI, "l1"), to: cut(0, "l1") }], keep: 0 });
    const s = d.sketch;
    const p = s.patterns![0]!;
    expect(p.sources).toEqual(out.pieces);
    for (const instance of p.instances) {
      expect(instance.copies).toHaveLength(2);
      const [a, b] = instance.copies.map((id) => s.arcs!.find((x) => x.id === id)!);
      const dx = instance.index[0]! * 10;
      expect(near(at(s, a!.start), [2 + dx, 0])).toBe(true);
      expect(near(at(s, a!.end), [-2 + dx, 0])).toBe(true);
      expect(b!.start).toBe(a!.end);
    }
    expect(s.circles).toEqual([]);
  });

  it("checks the room of the pattern: refused (patternValues) when the pieces copy more values than the sketch takes", () => {
    const places = 100;
    const s = patterned(places);
    // Other patterns (a point copied in full rows) fill the sketch so that the pattern fits as circles, not as two arcs per place.
    const free = MAX_PATTERN_COPIED_VALUES - copiedValuesPerPlace(s, ["c1"]) * (places - 1);
    let filler = free - 400;
    for (let r = 0; filler > 0; r += 1) {
      const count = Math.min(MAX_PATTERN_INSTANCES, 1 + filler / 2);
      s.points.push({ id: `f${r}`, x: 0, y: 50 + r });
      s.patterns!.push({ id: `fill${r}`, kind: "rectangular", sources: [`f${r}`], count1: count, spacing1: mm(1), direction1: { value: 0, unit: "deg" },
        instances: Array.from({ length: count - 1 }, (_, i) => ({ index: [i + 1, 0], copies: [] })) });
      filler -= 2 * (count - 1);
    }
    expect(copiedValues(s)).toBeLessThanOrEqual(MAX_PATTERN_COPIED_VALUES);
    expect(refused(() => split(s, { curve: "c1", pieces: [{ from: cut(0, "l1"), to: cut(Math.PI, "l1") }, { from: cut(Math.PI, "l1"), to: cut(0, "l1") }], keep: 0 }))).toBe("patternValues");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Formulas

describe("a dimension that formulas use", () => {
  function withFormula() {
    const s = crossing();
    s.constraints = [dim("d1", "distance", ["l1"], 20, 0)];
    const doc = document(s);
    doc.parameters = [{ id: "v1", name: "w", value: mm(40, "d0 * 2"), expression: "d0 * 2" }];
    return { s, doc };
  }

  it("is listed by formulaUses with its name, and splitCurve refuses to let it fall (modifyFormulaInUse)", () => {
    const { s, doc } = withFormula();
    const uses = formulaUses(doc, "f1");
    expect(uses.get("d1")).toMatchObject({ name: "d0" });
    const d = new TestDraft(s);
    let err: unknown;
    try {
      splitCurve(d, { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }], formulaUses: uses });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(Invalid);
    expect((err as Invalid).code).toBe("modifyFormulaInUse");
    expect((err as Invalid).params).toEqual({ name: "d0" });
  });

  type Modify = { modify(id: string, input: unknown): Promise<{ ok: boolean; code?: string; params?: unknown; binding?: unknown }> };
  const trimModule = { id: "trim", step: "trim", apply: (draft: ModifyDraft, input: unknown) => void splitCurve(draft, input as SplitInput) } as unknown as ModifyModule;

  it("the editor's draft reads the uses from the document: a trim without the input's own names the dimension (modifyFormulaInUse), and the sketch stays", async () => {
    const { doc } = withFormula();
    const store = new DocumentStore(doc);
    const editor = await SketchEditorImpl.open({ link: solveLink(), store, modifiers: (id) => (id === "trim" ? trimModule : undefined) }, "f1", () => undefined);
    const before = store.getSnapshot();
    const outcome = await (editor as unknown as Modify).modify("trim", { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.75, "l3") }] });
    expect(outcome).toMatchObject({ ok: false, reason: "invalid", code: "modifyFormulaInUse", params: { name: "d0" } });
    expect(outcome.binding).toBeUndefined();
    expect(store.getSnapshot()).toBe(before);
  });

  it("a modification that drops the dimension without splitCurve is refused by the editor as for deleting it (binding), and the sketch stays", async () => {
    const { doc } = withFormula();
    const store = new DocumentStore(doc);
    const drop = { id: "drop", step: "trim", apply: (draft: ModifyDraft) => draft.remove(["d1"]) } as unknown as ModifyModule;
    const editor = await SketchEditorImpl.open({ link: solveLink(), store, modifiers: (id) => (id === "drop" ? drop : undefined) }, "f1", () => undefined);
    const before = store.getSnapshot();
    const outcome = await (editor as unknown as Modify).modify("drop", {});
    expect(outcome.ok).toBe(false);
    expect(outcome.binding).toMatchObject({ kind: "inUse" });
    expect(store.getSnapshot()).toBe(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// One undo step

describe("through SketchEditor.modify", () => {
  it("a trim is one step and one undo step; undo restores the sketch exactly", async () => {
    const store = new DocumentStore(document(crossing()));
    const trim: ModifyModule = { id: "trim", step: "trim", apply: (draft: ModifyDraft, input: unknown) => void splitCurve(draft, input as SplitInput) } as unknown as ModifyModule;
    const editor = await SketchEditorImpl.open({ link: solveLink(), store, modifiers: (id) => (id === "trim" ? trim : undefined) }, "f1", () => undefined);
    const before = store.getSnapshot();
    const outcome = await (editor as unknown as { modify(id: string, input: unknown): Promise<{ ok: boolean }> }).modify("trim", {
      curve: "l1",
      pieces: [{ from: { at: "start" }, to: cut(0.25, "l2") }, { from: cut(0.75, "l3"), to: { at: "end" } }],
    } satisfies SplitInput);
    expect(outcome).toEqual({ ok: true });
    const sketch = sketchFeature(store.getSnapshot(), "f1")!.sketch;
    expect(sketch.lines).toHaveLength(4);
    const step = sketch.steps!.at(-1)!;
    expect(step).toMatchObject({ kind: "trim", number: 1 });
    // The step's members: the new line, its new end and the two cut points, the collinear and the two point-on-curve constraints.
    expect(step.members).toHaveLength(6);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The corner point

describe("the corner point of a fillet or chamfer", () => {
  /** A corner of l1 and l5 at p2; d1 measures p2 from the origin. */
  function corner(held: boolean): SketchData {
    const s = crossing();
    s.points.push({ id: "p10", x: 20, y: 20 });
    s.lines.push({ id: "l5", p1: "p2", p2: "p10", construction: false });
    s.constraints = [con("k1", "perpendicular", ["l1", "l5"]), ...(held ? [dim("d1", "distanceX", ["@origin", "p2"], 20, 0)] : [])];
    return s;
  }

  it("a fillet keeps it only when something ties it to other geometry; a chamfer always", () => {
    expect(cornerPointRule(corner(false), ["l1", "l5"], ["p2"], "fillet")).toMatchObject({ keep: false, holding: [] });
    expect(cornerPointRule(corner(true), ["l1", "l5"], ["p2"], "fillet")).toMatchObject({ keep: true, holding: ["d1"] });
    expect(cornerPointRule(corner(false), ["l1", "l5"], ["p2"], "chamfer")).toMatchObject({ keep: true });
  });

  it("cannot keep it next to a spline or a conic (no point beyond their end)", () => {
    const s = corner(true);
    s.conics = [{ id: "o1", start: "p2", apex: "p6", end: "p10", rho: { value: 0.5 }, construction: false }];
    expect(cornerPointRule(s, ["l1", "o1"], ["p2"], "fillet")).toMatchObject({ keep: false, extendable: false, holding: ["d1", "l5"] });
  });

  it("kept: an ordinary point with 'point on curve' to both kept pieces; two joined corner points become one", () => {
    const s = corner(true);
    // The corner as two points joined by coincident: p2 (l1) and p11 (l5).
    s.points.push({ id: "p11", x: 20, y: 0 });
    s.lines.find((l) => l.id === "l5")!.p1 = "p11";
    s.constraints.push(con("k2", "coincident", ["p2", "p11"]));
    const rule = cornerPointRule(s, ["l1", "l5"], ["p2", "p11"], "fillet");
    expect(rule.keep).toBe(true);
    const d = new TestDraft(s);
    const a = splitCurve(d, { curve: "l1", pieces: [{ from: { at: "start" }, to: cut(0.85) }], keepPoints: rule.points });
    const b = splitCurve(d, { curve: "l5", pieces: [{ from: cut(0.15), to: { at: "end" } }], keepPoints: rule.points });
    const point = keepCorner(d, rule, [a.kept, b.kept]);
    expect(point).toBe("p2");
    expect(d.sketch.points.some((p) => p.id === "p11")).toBe(false);
    expect(kinds(d.sketch)).toEqual(expect.arrayContaining(["distanceX:@origin,p2", "pointOnCurve:p2,l1", "pointOnCurve:p2,l5", "perpendicular:l1,l5"]));
    expect(kinds(d.sketch).some((k) => k.startsWith("coincident"))).toBe(false);
  });
});
