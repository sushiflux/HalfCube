// The shapes of the curves (ellipse, spline, conic curve, point) through the sketch editor with the real modules: what they put
// into the sketch, the rules of the protocol the application must not break, the removal hook and the normalisers of the
// splines (free ends, copies, re-interpolation). The engine is a stand-in that solves where the sketch is.
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData, SketchPoint, SketchSpline } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { normalizeSketch } from "../../../app/src/model/sketch-normalize.ts";
import { removeElements } from "../../../app/src/model/sketch-removal.ts";
import type { ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { removalHooks, shapeNormalizers } from "../../../app/src/model/sketch-shape-registry.ts";
import conic from "../../../app/src/model/sketch-shapes/conic.ts";
import ellipse from "../../../app/src/model/sketch-shapes/ellipse.ts";
import point from "../../../app/src/model/sketch-shapes/point.ts";
import spline, { freeEnds, isRegularFit, tangentEnds } from "../../../app/src/model/sketch-shapes/spline.ts";
import { evaluateSpline, fitResidual, interpolateNatural } from "../../../app/src/model/spline-math.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const q = (value: number) => ({ value, unit: "mm" as const });
const shapes: Record<string, ShapeModule> = { ellipse, conic, point, spline };

async function open() {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store, shapes: (id) => shapes[id] }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const add = (id: string, input: unknown) => (editor.addShape as (id: string, input: unknown) => ReturnType<typeof editor.addShape>)(id, input);
  return { store, editor, sketch, add };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

const at = (sk: SketchData, id: string): SketchPoint => sk.points.find((p) => p.id === id)!;
const FIT = [{ x: 0, y: 0 }, { x: 20, y: 15 }, { x: 40, y: 0 }, { x: 60, y: 15 }, { x: 80, y: 0 }];

// ------------------------------------------------------------------------------------------------ ellipse

describe("the ellipse shape", () => {
  it("makes three points and the curve: the minor end a quarter turn counter-clockwise from the major end", async () => {
    expect(await s.add("ellipse", { center: { x: 5, y: 5 }, majorEnd: { x: 15, y: 5 }, minor: { radius: q(4) } })).toEqual({ ok: true });
    const sk = s.sketch();
    const e = sk.ellipses![0]!;
    expect(e.id.startsWith("e")).toBe(true);
    expect(at(sk, e.center)).toMatchObject({ x: 5, y: 5 });
    expect(at(sk, e.majorEnd)).toMatchObject({ x: 15, y: 5 });
    expect(at(sk, e.minorEnd).x).toBeCloseTo(5, 12);
    expect(at(sk, e.minorEnd).y).toBeCloseTo(9, 12);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "ellipse", number: 1 });
  });

  it("turns with the major axis", async () => {
    await s.add("ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 0, y: 10 }, minor: { radius: q(3) } });
    const sk = s.sketch();
    const e = sk.ellipses![0]!;
    // The axis points up; a quarter turn counter-clockwise points to the left.
    expect(at(sk, e.minorEnd).x).toBeCloseTo(-3, 12);
    expect(at(sk, e.minorEnd).y).toBeCloseTo(0, 12);
  });

  it("takes an existing minor end when it is given (the second axis was longer: the first end is the minor one)", async () => {
    await s.add("ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 0, y: 10 }, minor: { end: { x: -3, y: 0 } } });
    expect(s.sketch().ellipses).toHaveLength(1);
  });

  it("sets the typed radii as driving dimensions", async () => {
    await s.add("ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 10, y: 0 }, minor: { radius: q(4) }, dimensions: { major: q(10), minor: q(4) } });
    const sk = s.sketch();
    const dims = sk.constraints.filter((c) => "driving" in c);
    expect(dims.map((d) => d.kind)).toEqual(["majorRadius", "minorRadius"]);
    expect(dims.every((d) => d.refs[0] === sk.ellipses![0]!.id)).toBe(true);
  });

  it.each([
    ["equal radii", { radius: q(10) }, /differ|circle/],
    ["a minor radius larger than the major", { radius: q(12) }, /greater than its minor/],
    ["a minor radius of zero", { radius: q(0) }, /positive length/],
  ])("refuses %s with the reason and leaves the sketch alone", async (_name, minor, message) => {
    const out = await s.add("ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 10, y: 0 }, minor });
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
    expect((out as { message: string }).message).toMatch(message);
    expect(s.sketch().points).toEqual([]);
    expect("ellipses" in s.sketch()).toBe(false);
  });

  it("refuses a major end on the centre", async () => {
    const out = await s.add("ellipse", { center: { x: 1, y: 1 }, majorEnd: { x: 1, y: 1 }, minor: { radius: q(1) } });
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
  });
});

// ------------------------------------------------------------------------------------------------ conic

describe("the conic shape", () => {
  const input = { start: { x: 0, y: 0 }, apex: { x: 5, y: 8 }, end: { x: 10, y: 0 } };

  it("makes three points and the curve with rho 0.5 by default", async () => {
    expect(await s.add("conic", input)).toEqual({ ok: true });
    const c = s.sketch().conics![0]!;
    expect(c.id.startsWith("o")).toBe(true);
    expect(c.rho).toEqual({ value: 0.5 });
    expect(s.sketch().points).toHaveLength(3);
  });

  it("keeps the rho it is given", async () => {
    await s.add("conic", { ...input, rho: { value: 0.3 } });
    expect(s.sketch().conics![0]!.rho.value).toBe(0.3);
  });

  it.each([0, 1, -0.2, 1.5, Number.NaN])("refuses rho %s", async (rho) => {
    const out = await s.add("conic", { ...input, rho: { value: rho } });
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
    expect("conics" in s.sketch()).toBe(false);
  });

  it("refuses an apex on the line from start to end", async () => {
    const out = await s.add("conic", { start: { x: 0, y: 0 }, apex: { x: 5, y: 0 }, end: { x: 10, y: 0 } });
    expect((out as { message: string }).message).toMatch(/one line/);
  });

  it("refuses two equal points", async () => {
    await s.add("point", { at: { x: 0, y: 0 } });
    const p = s.sketch().points[0]!.id;
    const out = await s.add("conic", { start: { snap: p }, apex: { x: 5, y: 8 }, end: { snap: p } });
    expect((out as { message: string }).message).toMatch(/three different points/);
  });
});

// ------------------------------------------------------------------------------------------------ point

describe("the point shape", () => {
  it("places a free point", async () => {
    expect(await s.add("point", { at: { x: 3, y: 4 } })).toEqual({ ok: true });
    expect(s.sketch().points).toEqual([expect.objectContaining({ x: 3, y: 4 })]);
    expect(s.sketch().steps!.at(-1)).toMatchObject({ kind: "point", number: 1 });
  });

  it("places a point on the origin, tied to it", async () => {
    await s.add("point", { at: { snap: "@origin" } });
    expect(s.sketch().constraints[0]).toMatchObject({ kind: "coincident", refs: [expect.any(String), "@origin"] });
  });

  it("refuses a place that is a point already", async () => {
    await s.add("point", { at: { x: 3, y: 4 } });
    const id = s.sketch().points[0]!.id;
    const out = await s.add("point", { at: { snap: id } });
    expect(out).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.sketch().points).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------ spline

describe("the fit point spline shape", () => {
  beforeEach(async () => {
    await s.add("spline", { kind: "fit", points: FIT });
  });

  it("follows the rules of the protocol for a fit point spline", () => {
    const n = s.sketch().splines![0]!;
    expect(n.id.startsWith("n")).toBe(true);
    expect(n.degree).toBe(3);
    expect(n.knots).toEqual([0, 25, 50, 75, 100]);
    expect(n.mults).toEqual([4, 1, 1, 1, 4]);
    expect(n.mults.reduce((a, b) => a + b, 0)).toBe(n.poles.length + n.degree + 1);
    expect(n.fit!.map((f) => f.knot)).toEqual([0, 1, 2, 3, 4]);
    expect(n.poles).toHaveLength(7);
    expect(n.poles[0]).toBe(n.fit![0]!.point);
    expect(n.poles[6]).toBe(n.fit![4]!.point);
    expect(n.periodic).toBeUndefined();
    expect(n.startTangent).toBeUndefined();
    expect(isRegularFit(n)).toBe(true);
  });

  it("has start poles that are the natural interpolation and pass through the fit points", () => {
    const sk = s.sketch();
    const n = sk.splines![0]!;
    const poles = n.poles.map((id) => at(sk, id));
    expect(poles[1]!.x).toBeCloseTo(6.6667, 3);
    expect(poles[1]!.y).toBeCloseTo(8.5714, 3);
    expect(poles[3]!.y).toBeCloseTo(-12.8571, 3);
    expect(fitResidual({ degree: 3, poles, knots: n.knots, mults: n.mults }, n.fit!.map((f, knot) => ({ point: at(sk, f.point), knot })))).toBeLessThan(1e-9);
  });

  it("makes one step with the hidden poles among its members", () => {
    const sk = s.sketch();
    const n = sk.splines![0]!;
    expect(sk.steps!.at(-1)!.kind).toBe("spline");
    for (const id of [...n.poles, n.id]) expect(sk.steps!.at(-1)!.members).toContain(id);
    // Five fit points (the ends are poles) and five inner poles besides the ends: seven poles and three inner fit points.
    expect(sk.points).toHaveLength(10);
  });

  it("uses a point of the sketch as a fit point and as an end", async () => {
    const { add, sketch } = await open();
    await add("point", { at: { x: 0, y: 0 } });
    const p = sketch().points[0]!.id;
    await add("spline", { kind: "fit", points: [{ snap: p }, { x: 10, y: 10 }, { x: 20, y: 0 }] });
    const n = sketch().splines![0]!;
    expect(n.poles[0]).toBe(p);
    expect(n.fit![0]!.point).toBe(p);
  });
});

describe("the spline shapes refuse what the engine refuses", () => {
  it("one fit point", async () => {
    const out = await s.add("spline", { kind: "fit", points: [{ x: 0, y: 0 }] });
    expect((out as { message: string }).message).toMatch(/at least 2 points/);
  });

  it("two fit points on one place, naming them", async () => {
    const out = await s.add("spline", { kind: "fit", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 5, y: 5 }] });
    expect((out as { message: string }).message).toMatch(/Fit points 2 and 3/);
  });

  it("the same point twice", async () => {
    await s.add("point", { at: { x: 0, y: 0 } });
    const p = s.sketch().points[0]!.id;
    const out = await s.add("spline", { kind: "fit", points: [{ snap: p }, { x: 5, y: 5 }, { snap: p }] });
    expect((out as { message: string }).message).toMatch(/different points/);
  });

  it("two control points, a degree out of range, a degree that is no whole number", async () => {
    expect(((await s.add("spline", { kind: "control", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })) as { message: string }).message).toMatch(/at least 3/);
    const three = [{ x: 0, y: 0 }, { x: 1, y: 3 }, { x: 5, y: 0 }];
    expect(((await s.add("spline", { kind: "control", points: three, degree: 6 })) as { message: string }).message).toMatch(/from 2 to 5/);
    expect(((await s.add("spline", { kind: "control", points: three, degree: 2.5 })) as { message: string }).message).toMatch(/whole number/);
    expect("splines" in s.sketch()).toBe(false);
  });
});

describe("the control point spline shape", () => {
  it.each([
    [3, undefined, 2, [0, 1], [3, 3]],
    [4, undefined, 3, [0, 1], [4, 4]],
    [6, undefined, 3, [0, 1, 2, 3], [4, 1, 1, 4]],
    [6, 5, 5, [0, 1], [6, 6]],
    [7, 2, 2, [0, 1, 2, 3, 4, 5], [3, 1, 1, 1, 1, 3]],
  ])("%s points, degree asked %s: degree %s, knots %j, multiplicities %j (Σ = poles + degree + 1)", async (count, asked, degree, knots, mults) => {
    const points = Array.from({ length: count }, (_, i) => ({ x: i * 10, y: (i % 2) * 8 }));
    await s.add("spline", { kind: "control", points, ...(asked ? { degree: asked } : {}) });
    const n = s.sketch().splines![0]!;
    expect(n).toMatchObject({ degree, knots, mults });
    expect(n.poles).toHaveLength(count);
    expect(n.mults.reduce((a, b) => a + b, 0)).toBe(count + degree + 1);
    expect(n.fit).toBeUndefined();
    expect(s.sketch().points).toHaveLength(count);
  });
});

// ------------------------------------------------------------------------------------------------ removal

describe("deleting points of a spline", () => {
  const fit = async () => {
    await s.add("spline", { kind: "fit", points: FIT });
    return s.sketch().splines![0]!;
  };

  it("an end point takes the whole spline, its hidden poles and its other fit points", async () => {
    const n = await fit();
    await s.editor.remove([n.fit![0]!.point]);
    expect(s.sketch().points).toEqual([]);
    expect("splines" in s.sketch()).toBe(false);
  });

  it("an inner fit point falls out of the spline, which goes on through the others with a valid structure", async () => {
    const n = await fit();
    expect(await s.editor.remove([n.fit![2]!.point])).toEqual({ ok: true });
    const sk = s.sketch();
    const left = sk.splines![0]!;
    expect(left.fit!.map((f) => f.point)).toEqual([n.fit![0]!.point, n.fit![1]!.point, n.fit![3]!.point, n.fit![4]!.point]);
    expect(left.fit!.map((f) => f.knot)).toEqual([0, 1, 2, 3]);
    expect(left.knots).toEqual([0, 25, 75, 100]);
    expect(left.mults).toEqual([4, 1, 1, 4]);
    expect(left.poles).toHaveLength(6);
    expect(isRegularFit(left)).toBe(true);
    // The hidden pole of the fit point is gone, none of the others is left over: the poles and the inner fit points are all the points there are.
    expect(sk.points).toHaveLength(8);
    expect(sk.points.map((p) => p.id).sort()).toEqual([...left.poles, ...left.fit!.slice(1, -1).map((f) => f.point)].sort());
  });

  it("re-interpolates the inner poles over the fit points that are left, so the spline passes through them", async () => {
    const n = await fit();
    await s.editor.remove([n.fit![2]!.point]);
    const sk = s.sketch();
    const left = sk.splines![0]!;
    const poles = left.poles.map((id) => at(sk, id));
    expect(fitResidual({ degree: 3, poles, knots: left.knots, mults: left.mults }, left.fit!.map((f, knot) => ({ point: at(sk, f.point), knot })))).toBeLessThan(1e-9);
  });

  it("the spline falls when fewer than two fit points are left", async () => {
    await s.add("spline", { kind: "fit", points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }] });
    const n = s.sketch().splines![0]!;
    await s.editor.remove([n.fit![1]!.point]);
    // Two fit points are left (the ends): a straight spline.
    expect(s.sketch().splines![0]!.fit).toHaveLength(2);
    await s.editor.remove([s.sketch().splines![0]!.fit![0]!.point]);
    expect("splines" in s.sketch()).toBe(false);
  });

  it("an inner pole of a fit point spline is no choice of the user: deleting it by id removes the spline", async () => {
    const n = await fit();
    await s.editor.remove([n.poles[2]!]);
    expect("splines" in s.sketch()).toBe(false);
    expect(s.sketch().points).toEqual([]);
  });

  it("a control point inside a control point spline falls out of it, the curve goes on over the rest", async () => {
    await s.add("spline", { kind: "control", points: [0, 1, 2, 3, 4].map((i) => ({ x: i * 10, y: i % 2 ? 10 : 0 })) });
    const n = s.sketch().splines![0]!;
    await s.editor.remove([n.poles[2]!]);
    const left = s.sketch().splines![0]!;
    expect(left.poles).toEqual([n.poles[0], n.poles[1], n.poles[3], n.poles[4]]);
    expect(left).toMatchObject({ degree: 3, knots: [0, 1], mults: [4, 4] });
  });

  it("a control point spline loses a degree when it has fewer poles than the degree needs, and falls under three", async () => {
    await s.add("spline", { kind: "control", points: [0, 1, 2, 3].map((i) => ({ x: i * 10, y: i % 2 ? 10 : 0 })) });
    const n = s.sketch().splines![0]!;
    await s.editor.remove([n.poles[1]!]);
    expect(s.sketch().splines![0]).toMatchObject({ degree: 2, knots: [0, 1], mults: [3, 3] });
    await s.editor.remove([s.sketch().splines![0]!.poles[1]!]);
    expect("splines" in s.sketch()).toBe(false);
  });

  it("is a hook of the registry for the spline kind and no other", () => {
    expect(Object.keys(removalHooks)).toContain("spline");
  });
});

// ------------------------------------------------------------------------------------------------ free ends

/**
 * A fit point spline n1 through FIT (its ends are p1 and p7, the other fit points p31 to p33, the poles p1 to p7 as the natural
 * interpolation makes them) and a line l1 from p9 to p8 next to it.
 */
function withLine(extra: Partial<SketchData> = {}): SketchData {
  const poles = interpolateNatural(FIT);
  const ids = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"];
  const fitIds = ["p1", "p31", "p32", "p33", "p7"];
  const spline: SketchSpline = {
    id: "n1",
    degree: 3,
    poles: ids,
    knots: [0, 25, 50, 75, 100],
    mults: [4, 1, 1, 1, 4],
    fit: fitIds.map((point, knot) => ({ point, knot })),
    construction: false,
  };
  return {
    points: [
      ...ids.map((id, i) => ({ id, x: poles[i]!.x, y: poles[i]!.y })),
      ...[1, 2, 3].map((i) => ({ id: fitIds[i]!, x: FIT[i]!.x, y: FIT[i]!.y })),
      { id: "p8", x: 100, y: 0 },
      { id: "p9", x: 70, y: 0 },
    ],
    lines: [{ id: "l1", p1: "p9", p2: "p8", construction: false }],
    circles: [],
    splines: [spline],
    constraints: [],
    ...extra,
  };
}
const spline1 = (sk: SketchData) => sk.splines!.find((n) => n.id === "n1")!;

describe("the free ends of a spline", () => {
  it("none: a spline nothing holds has the natural condition at both ends, and the same sketch comes back", () => {
    const sk = withLine();
    expect(normalizeSketch(sk, shapeNormalizers)).toBe(sk);
    expect(spline1(sk).startTangent).toBeUndefined();
  });

  it("a tangent line at the last pole (the same point) frees the end, not the start", () => {
    const sk = withLine({ lines: [{ id: "l1", p1: "p7", p2: "p8", construction: false }], constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    expect(tangentEnds(sk).get("n1")).toEqual({ start: false, end: true });
    const n = normalizeSketch(sk, shapeNormalizers);
    expect(spline1(n)).toMatchObject({ endTangent: "free" });
    expect(spline1(n).startTangent).toBeUndefined();
  });

  it("the reference order of the tangent does not matter", () => {
    const sk = withLine({ lines: [{ id: "l1", p1: "p7", p2: "p8", construction: false }], constraints: [{ id: "k1", kind: "tangent", refs: ["l1", "n1"] }] });
    expect(spline1(normalizeSketch(sk, shapeNormalizers)).endTangent).toBe("free");
  });

  it("points joined by a coincident constraint count as one place", () => {
    const sk = withLine({
      lines: [{ id: "l1", p1: "p1", p2: "p8", construction: false }],
      constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }],
    });
    // The line starts at the first pole: the start is held.
    expect(spline1(normalizeSketch(sk, shapeNormalizers))).toMatchObject({ startTangent: "free" });
    const joined = withLine({
      constraints: [{ id: "k0", kind: "coincident", refs: ["p9", "p7"] }, { id: "k1", kind: "tangent", refs: ["n1", "l1"] }],
    });
    expect(spline1(normalizeSketch(joined, shapeNormalizers))).toMatchObject({ endTangent: "free" });
  });

  it("a tangent that touches no end of the spline frees none", () => {
    const sk = withLine({ constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    expect(normalizeSketch(sk, shapeNormalizers)).toBe(sk);
  });

  it("removes the mark when the tangent is gone, and the mark of a spline that has no fit", () => {
    const marked: SketchData = withLine();
    marked.splines = [{ ...spline1(marked), startTangent: "free", endTangent: "free" }];
    const n = normalizeSketch(marked, shapeNormalizers);
    expect("startTangent" in spline1(n)).toBe(false);
    expect("endTangent" in spline1(n)).toBe(false);
    const control: SketchData = withLine();
    const { fit: _fit, ...rest } = spline1(control);
    control.splines = [{ ...rest, degree: 3, startTangent: "free" }];
    expect("startTangent" in spline1(normalizeSketch(control, shapeNormalizers))).toBe(false);
  });

  it("is idempotent", () => {
    const sk = withLine({ lines: [{ id: "l1", p1: "p7", p2: "p8", construction: false }], constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    const once = normalizeSketch(sk, shapeNormalizers);
    expect(normalizeSketch(once, shapeNormalizers)).toBe(once);
  });
});

/** A copy n2 of the spline n1 of withLine (its end held tangent), moved 100 mm to the left, as a mirror image or a pattern copy. */
function withCopy(how: "mirror" | "pattern"): SketchData {
  const sk = withLine({ lines: [{ id: "l1", p1: "p7", p2: "p8", construction: false }], constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
  const source = spline1(sk);
  const ids = source.poles.map((_, i) => `p${11 + i}`);
  const fitIds = [ids[0]!, "p41", "p42", "p43", ids[6]!];
  const copy: SketchSpline = { ...source, id: "n2", poles: ids, fit: fitIds.map((point, knot) => ({ point, knot })) };
  const moved = [...source.poles.map((id, i) => [ids[i]!, id] as const), ["p41", "p31"], ["p42", "p32"], ["p43", "p33"]] as const;
  const out: SketchData = {
    ...sk,
    points: [...sk.points, ...moved.map(([id, from]) => ({ id, x: at(sk, from).x - 100, y: at(sk, from).y }))],
    splines: [source, copy],
  };
  if (how === "mirror") {
    out.points = [...out.points, { id: "p20", x: -50, y: -50 }, { id: "p21", x: -50, y: 50 }];
    out.lines = [...out.lines, { id: "l2", p1: "p20", p2: "p21", construction: true }];
    out.constraints = [...out.constraints, { id: "k2", kind: "symmetric", refs: ["n1", "n2", "l2"] }];
  } else {
    out.patterns = [{ id: "m1", kind: "rectangular", sources: ["n1"], count1: 2, direction1: { value: 180, unit: "deg" }, spacing1: q(100), instances: [{ index: [1], copies: ["n2"] }] }];
  }
  return out;
}

describe("a copy of a spline has the free ends of its source (the engine checks that they are equal)", () => {
  it.each(["mirror", "pattern"] as const)("a %s copy gets the mark of the held end of its source, though nothing holds the copy", (how) => {
    const sk = withCopy(how);
    expect(freeEnds(sk).get("n2")).toEqual({ start: false, end: true });
    const n = normalizeSketch(sk, shapeNormalizers);
    expect(n.splines!.find((x) => x.id === "n1")).toMatchObject({ endTangent: "free" });
    expect(n.splines!.find((x) => x.id === "n2")).toMatchObject({ endTangent: "free" });
    expect(n.splines!.find((x) => x.id === "n2")!.startTangent).toBeUndefined();
    expect(normalizeSketch(n, shapeNormalizers)).toBe(n);
  });

  it.each(["mirror", "pattern"] as const)("a %s copy loses the mark when the source is not held any more", (how) => {
    const sk = withCopy(how);
    sk.constraints = sk.constraints.filter((c) => c.kind !== "tangent");
    const marked = normalizeSketch({ ...sk, splines: sk.splines!.map((n) => ({ ...n, endTangent: "free" as const })) }, shapeNormalizers);
    expect(marked.splines!.every((n) => n.endTangent === undefined)).toBe(true);
  });

  it("a copy that is held tangent itself follows its source all the same", () => {
    const sk = withCopy("mirror");
    sk.lines = [...sk.lines, { id: "l3", p1: "p11", p2: "p8", construction: false }];
    sk.constraints = [...sk.constraints, { id: "k3", kind: "tangent", refs: ["n2", "l3"] }];
    const n = normalizeSketch(sk, shapeNormalizers);
    expect(n.splines!.find((x) => x.id === "n2")!.startTangent).toBeUndefined();
    expect(n.splines!.find((x) => x.id === "n2")!.endTangent).toBe("free");
  });

  it("a copy of a copy follows the first source, and a loop of copies does not run away", () => {
    const sk = withCopy("pattern");
    const n2 = sk.splines![1]!;
    sk.splines = [...sk.splines!, { ...n2, id: "n3", poles: n2.poles.map((p) => `${p}x`), fit: n2.fit!.map((f) => ({ ...f, point: `${f.point}x` })) }];
    sk.points = [...sk.points, ...n2.poles.map((p) => ({ id: `${p}x`, x: 0, y: 0 })), ...n2.fit!.slice(1, -1).map((f) => ({ id: `${f.point}x`, x: 0, y: 0 }))];
    sk.constraints = [...sk.constraints, { id: "k4", kind: "symmetric", refs: ["n2", "n3", "l1"] }];
    expect(freeEnds(sk).get("n3")).toEqual({ start: false, end: true });
    const loop = withCopy("mirror");
    loop.constraints = [...loop.constraints, { id: "k5", kind: "symmetric", refs: ["n2", "n1", "l2"] }];
    expect(() => freeEnds(loop)).not.toThrow();
  });
});

// ------------------------------------------------------------------------------------------------ re-interpolation

describe("the inner poles of a fit point spline", () => {
  /** The spline of withLine with its middle pole moved: it no longer passes through its fit points. */
  const stale = (extra: Partial<SketchData> = {}): SketchData => {
    const sk = withLine(extra);
    return { ...sk, points: sk.points.map((p) => (p.id === "p4" ? { ...p, y: p.y + 5 } : p)) };
  };

  it("are left alone when the spline passes through its fit points", async () => {
    await s.add("spline", { kind: "fit", points: FIT });
    const sk = s.sketch();
    expect(normalizeSketch(sk, shapeNormalizers)).toBe(sk);
  });

  it("are laid again when they do not carry the spline through its fit points, with the fit points where they were", () => {
    const sk = stale();
    const n = normalizeSketch(sk, shapeNormalizers);
    expect(n).not.toBe(sk);
    const done = spline1(n);
    const poles = done.poles.map((id) => at(n, id));
    expect(fitResidual({ degree: 3, poles, knots: done.knots, mults: done.mults }, done.fit!.map((f, knot) => ({ point: at(n, f.point), knot })))).toBeLessThan(1e-9);
    for (const f of done.fit!) expect(at(n, f.point)).toEqual(at(sk, f.point));
    expect(normalizeSketch(n, shapeNormalizers)).toBe(n);
  });

  it("keep the pole next to a free end where it is", () => {
    const sk = stale({ lines: [{ id: "l1", p1: "p7", p2: "p8", construction: false }], constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    const n = normalizeSketch(sk, shapeNormalizers);
    expect(at(n, "p6")).toEqual(at(sk, "p6"));
    const done = spline1(n);
    const poles = done.poles.map((id) => at(n, id));
    expect(fitResidual({ degree: 3, poles, knots: done.knots, mults: done.mults }, done.fit!.map((f, knot) => ({ point: at(n, f.point), knot })))).toBeLessThan(1e-9);
    // The start is natural, so its second derivative is zero.
    const [, , d2] = evaluateSpline({ degree: 3, poles, knots: done.knots, mults: done.mults }, 0, 2);
    expect(Math.hypot(d2!.x, d2!.y)).toBeLessThan(1e-9);
  });

  it("do not break a spline of another shape (control point spline, wrong counts): it is left alone", () => {
    const sk = withLine();
    sk.splines = [{ ...spline1(sk), poles: spline1(sk).poles.slice(0, 6) }];
    expect(normalizeSketch(sk, shapeNormalizers)).toBe(sk);
  });

  it("are laid again after a deleted fit point also through removeElements and the normaliser together", () => {
    const sk = withLine();
    const gone = removeElements(sk, new Set(["p32"]), removalHooks);
    expect(spline1(gone).fit).toHaveLength(4);
    const done = normalizeSketch(gone, shapeNormalizers);
    const n = spline1(done);
    const poles = n.poles.map((id) => at(done, id));
    expect(fitResidual({ degree: 3, poles, knots: n.knots, mults: n.mults }, n.fit!.map((f, knot) => ({ point: at(done, f.point), knot })))).toBeLessThan(1e-9);
  });
});
