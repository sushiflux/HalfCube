// Mirror and patterns (model/sketch-shapes/mirror.ts, pattern.ts, model/sketch-relations.ts): what the shapes put into the document. The engine
// is a stand-in that solves where the sketch is, so these tests look at the document that results: the copies (kind, role, position at
// the target), the constraints and the pattern with its instances, and what the shapes refuse. Real solving comes with the integration.
import { beforeEach, describe, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { applyTransform, checkedSources, circularInstances, circularStep, copyableSources, rectangularInstances } from "../../../app/src/model/sketch-relations.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number): Quantity => ({ value, unit: "mm" });
const deg = (value: number): Quantity => ({ value, unit: "deg" });

/** A sketch of the given points ([id, x, y]) and lines ([id, p1, p2]) with whatever else a test adds. */
function sketchOf(parts: Partial<SketchData> & { pts: [string, number, number][] }): SketchData {
  const { pts, ...rest } = parts;
  return { points: pts.map(([id, x, y]) => ({ id, x, y })), lines: [], circles: [], constraints: [], ...rest };
}

const noLine = (id: string, p1: string, p2: string, extra: object = {}) => ({ id, p1, p2, construction: false, ...extra });

/** The sketch every test starts from: a vertical mirror line l9 at x = 20 and a rectangle l1..l4 from (0,0) to (10,5). */
function start(extra: Partial<SketchData> = {}, extraPoints: [string, number, number][] = []): SketchData {
  return sketchOf({
    pts: [["p1", 0, 0], ["p2", 10, 0], ["p3", 10, 5], ["p4", 0, 5], ["p8", 20, -10], ["p9", 20, 10], ...extraPoints],
    lines: [noLine("l1", "p1", "p2"), noLine("l2", "p2", "p3"), noLine("l3", "p3", "p4"), noLine("l4", "p4", "p1"), noLine("l9", "p8", "p9")],
    ...extra,
  });
}

async function open(sketch: SketchData) {
  const store = new DocumentStore(document(sketch));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  return { store, editor, now };
}

const at = (s: SketchData, id: string): [number, number] => {
  const p = s.points.find((q) => q.id === id)!;
  return [Number(p.x.toFixed(9)), Number(p.y.toFixed(9))];
};
/** A position rounded to nanometres, so float noise does not matter and -0 is 0. */
const near = (a: readonly number[]): number[] => a.map((v) => Math.round(v * 1e9) / 1e9 + 0);

describe("the transformations", () => {
  it("mirrors a point at a slanted line, and twice gives the point back", () => {
    const t = { kind: "mirror", a: [0, 0], b: [1, 1] } as const;
    expect(near(applyTransform(t, [3, 1]))).toEqual([1, 3]);
    expect(near(applyTransform(t, applyTransform(t, [3, 1])))).toEqual([3, 1]);
  });

  it("turns counter-clockwise about a centre and translates", () => {
    expect(near(applyTransform({ kind: "rotate", center: [1, 1], angle: Math.PI / 2 }, [2, 1]))).toEqual([1, 2]);
    expect(near(applyTransform({ kind: "translate", dx: 3, dy: -1 }, [1, 1]))).toEqual([4, 0]);
  });

  it("spreads a full circle evenly round and a partial one end to end", () => {
    expect(circularStep(4, 360)).toBe(90);
    expect(circularStep(4, 90)).toBe(30);
    expect(circularInstances(4, 360, [0, 0]).map((i) => i.index)).toEqual([[1], [2], [3]]);
  });

  it("lists the rectangular instances i outer, j inner, without [0, 0]", () => {
    const list = rectangularInstances({ count1: 2, count2: 3, direction1: 0, spacing1: 10, direction2: 90, spacing2: 4 });
    expect(list.map((i) => i.index)).toEqual([[0, 1], [0, 2], [1, 0], [1, 1], [1, 2]]);
    expect(list[4]!.transform).toMatchObject({ kind: "translate", dx: 10, dy: 8 });
  });
});

describe("what can be copied", () => {
  it("keeps points and curves, drops everything else and the end points of a listed curve", () => {
    const s = start({}, [["p5", 3, 3]]);
    expect(copyableSources(s, ["l1", "p1", "p5", "k1", "@origin", "l1"])).toEqual(["l1", "p5"]);
  });

  it("refuses an unknown element, a duplicate, nothing at all and a copy of a pattern, with the reason", () => {
    const s = start({
      patterns: [{ id: "m1", kind: "rectangular", sources: ["l1"], count1: 2, instances: [{ index: [1], copies: ["l5"] }] }],
      lines: [...start().lines, noLine("l5", "p1", "p2")],
    });
    expect(() => checkedSources(s, ["nope"], "A mirror")).toThrow(/"nope" is no point or curve/);
    expect(() => checkedSources(s, ["l1", "l1"], "A mirror")).toThrow(/lists an element twice/);
    expect(() => checkedSources(s, [], "A pattern")).toThrow(/at least one point or curve/);
    expect(() => checkedSources(s, ["l5"], "A pattern")).toThrow(/copy of a pattern/);
  });
});

describe("mirror", () => {
  let s: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    s = await open(start());
  });

  it("copies a line to its mirror image and ties the two with symmetric (source, copy, mirror line)", async () => {
    expect(await s.editor.addShape("mirror", { sources: ["l1"], axis: "l9" })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.lines).toHaveLength(6);
    const copy = sk.lines.at(-1)!;
    expect(copy.id).not.toBe("l1");
    expect(near(at(sk, copy.p1))).toEqual([40, 0]);
    expect(near(at(sk, copy.p2))).toEqual([30, 0]);
    expect(sk.constraints).toEqual([{ id: expect.any(String), kind: "symmetric", refs: ["l1", copy.id, "l9"] }]);
    const step = sk.steps!.at(-1)!;
    expect(step.kind).toBe("mirror");
    expect(step.members).toContain(copy.id);
    expect(step.number).toBe(1);
  });

  it("copies a rectangle as four lines that share four new points", async () => {
    await s.editor.addShape("mirror", { sources: ["l1", "l2", "l3", "l4"], axis: "l9" });
    const sk = s.now();
    const copies = sk.lines.slice(5);
    expect(copies).toHaveLength(4);
    expect(sk.points).toHaveLength(6 + 4);
    expect(new Set(copies.flatMap((l) => [l.p1, l.p2])).size).toBe(4);
    expect(sk.constraints.map((c) => c.refs.slice(0, 1))).toEqual([["l1"], ["l2"], ["l3"], ["l4"]]);
    expect(sk.constraints.every((c) => c.kind === "symmetric" && c.refs[2] === "l9")).toBe(true);
    // The copy of the corner (10, 5) is at (30, 5).
    expect(near(at(sk, copies[1]!.p2))).toEqual([30, 5]);
  });

  it("keeps the kind and the role of the source: a construction circle and a centre line", async () => {
    s = await open(start({ circles: [{ id: "c1", center: "p5", radius: 2, construction: true }], lines: [...start().lines, noLine("l5", "p6", "p7", { construction: true, role: "centerline" })] }, [["p5", 3, 1], ["p6", 0, 8], ["p7", 6, 8]]));
    await s.editor.addShape("mirror", { sources: ["c1", "l5"], axis: "l9" });
    const sk = s.now();
    const circle = sk.circles.at(-1)!;
    expect(circle).toMatchObject({ radius: 2, construction: true });
    expect(near(at(sk, circle.center))).toEqual([37, 1]);
    expect(sk.lines.at(-1)).toMatchObject({ construction: true, role: "centerline" });
  });

  it("starts an arc at the image of the end point, so the copy still runs counter-clockwise", async () => {
    s = await open(start({ arcs: [{ id: "r1", center: "p5", start: "p6", end: "p7", construction: false }] }, [["p5", 0, 10], ["p6", 4, 10], ["p7", 0, 14]]));
    await s.editor.addShape("mirror", { sources: ["r1"], axis: "l9" });
    const sk = s.now();
    const arc = sk.arcs!.at(-1)!;
    expect(near(at(sk, arc.center))).toEqual([40, 10]);
    expect(near(at(sk, arc.start))).toEqual([40, 14]); // the image of the end (0, 14)
    expect(near(at(sk, arc.end))).toEqual([36, 10]); // the image of the start (4, 10)
    const [c, st, en] = [arc.center, arc.start, arc.end].map((id) => at(sk, id));
    const cross = (st![0] - c![0]) * (en![1] - c![1]) - (st![1] - c![1]) * (en![0] - c![0]);
    expect(cross).toBeGreaterThan(0);
  });

  it("puts the minor end of a mirrored ellipse a quarter turn counter-clockwise from the major end", async () => {
    s = await open(start({ ellipses: [{ id: "e1", center: "p5", majorEnd: "p6", minorEnd: "p7", construction: false }] }, [["p5", 0, 10], ["p6", 6, 10], ["p7", 0, 12]]));
    await s.editor.addShape("mirror", { sources: ["e1"], axis: "l9" });
    const sk = s.now();
    const e = sk.ellipses!.at(-1)!;
    const [c, major, minor] = [e.center, e.majorEnd, e.minorEnd].map((id) => at(sk, id));
    expect(near(major!)).toEqual([34, 10]);
    expect((major![0] - c![0]) * (minor![1] - c![1]) - (major![1] - c![1]) * (minor![0] - c![0])).toBeGreaterThan(0);
    expect(Math.hypot(minor![0] - c![0], minor![1] - c![1])).toBeCloseTo(2, 9);
  });

  it("copies a fit point spline in the same pole order with its fit points, and a conic with its fullness", async () => {
    s = await open(
      start(
        {
          splines: [{ id: "n1", degree: 3, poles: ["p5", "p6", "p7"], knots: [0, 1, 2], mults: [4, 1, 4], fit: [{ point: "p5", knot: 0 }, { point: "p6", knot: 1 }, { point: "p7", knot: 2 }], construction: false }],
          conics: [{ id: "o1", start: "p5", apex: "p6", end: "p7", rho: { value: 0.3 }, construction: false }],
        },
        [["p5", 0, 10], ["p6", 4, 12], ["p7", 8, 10]],
      ),
    );
    await s.editor.addShape("mirror", { sources: ["n1", "o1"], axis: "l9" });
    const sk = s.now();
    const spline = sk.splines!.at(-1)!;
    expect(spline.poles.map((id) => at(sk, id))).toEqual([[40, 10], [36, 12], [32, 10]]);
    expect(spline.fit!.map((f) => f.knot)).toEqual([0, 1, 2]);
    expect(spline.fit!.map((f) => f.point)).toEqual(spline.poles);
    expect(spline).toMatchObject({ degree: 3, knots: [0, 1, 2], mults: [4, 1, 4] });
    expect(sk.conics!.at(-1)).toMatchObject({ rho: { value: 0.3 } });
    expect(sk.constraints.map((c) => c.refs.slice(0, 1))).toEqual([["n1"], ["o1"]]);
  });

  it("copies a loose point and ties it with symmetric", async () => {
    s = await open(start({}, [["p5", 3, 3]]));
    await s.editor.addShape("mirror", { sources: ["p5"], axis: "l9" });
    const sk = s.now();
    const copy = sk.points.at(-1)!;
    expect(near([copy.x, copy.y])).toEqual([37, 3]);
    expect(sk.constraints[0]).toMatchObject({ kind: "symmetric", refs: ["p5", copy.id, "l9"] });
  });

  it("uses a point on the mirror line itself instead of copying it, and makes no copy of what is its own mirror image", async () => {
    // l5 runs from the mirror line (20, 0) to (15, 0); l6 lies on the mirror line; a circle is centred on it.
    s = await open(
      start(
        { lines: [...start().lines, noLine("l5", "p5", "p6"), noLine("l6", "p5", "p7")], circles: [{ id: "c1", center: "p5", radius: 1, construction: false }] },
        [["p5", 20, 0], ["p6", 15, 0], ["p7", 20, 5]],
      ),
    );
    const before = s.now();
    await s.editor.addShape("mirror", { sources: ["l5", "l6", "c1"], axis: "l9" });
    const sk = s.now();
    expect(sk.lines).toHaveLength(before.lines.length + 1);
    const copy = sk.lines.at(-1)!;
    expect(copy.p1).toBe("p5"); // the point on the axis is its own image
    expect(near(at(sk, copy.p2))).toEqual([25, 0]);
    expect(sk.circles).toHaveLength(1);
    expect(sk.constraints.map((c) => c.refs[0])).toEqual(["l5"]);
  });

  it("refuses with the reason and leaves the document alone", async () => {
    const before = s.now();
    const refused = async (input: { sources: string[]; axis: string }) => {
      const outcome = await s.editor.addShape("mirror", input);
      expect(s.now()).toBe(before);
      return outcome;
    };
    expect(await refused({ sources: ["l1"], axis: "nope" })).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining('"nope" is no line') });
    expect(await refused({ sources: ["l1"], axis: "p1" })).toMatchObject({ reason: "invalid" });
    expect(await refused({ sources: ["l9", "l1"], axis: "l9" })).toMatchObject({ reason: "invalid", message: expect.stringContaining("cannot be one of the elements") });
    expect(await refused({ sources: [], axis: "l9" })).toMatchObject({ reason: "invalid" });
    expect(await refused({ sources: ["zz"], axis: "l9" })).toMatchObject({ reason: "invalid", message: expect.stringContaining('"zz"') });
  });

  it("refuses text, and a mirror line without length", async () => {
    s = await open(
      start(
        { texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: mm(5), anchor: "p5", direction: "p6", advance: 4, contours: [{ path: [0, 0, 0, 1, 1, 0, 1, 1, 1] }], construction: false }], lines: [...start().lines, noLine("l5", "p7", "p8x")] },
        [["p5", 0, 10], ["p6", 4, 10], ["p7", 50, 50], ["p8x", 50, 50]],
      ),
    );
    expect(await s.editor.addShape("mirror", { sources: ["t1"], axis: "l9" })).toMatchObject({ reason: "invalid", message: expect.stringContaining("Text cannot be mirrored") });
    expect(await s.editor.addShape("mirror", { sources: ["l1"], axis: "l5" })).toMatchObject({ reason: "invalid", message: expect.stringContaining("no length") });
  });

  it("refuses when everything lies on the mirror line", async () => {
    s = await open(start({ lines: [...start().lines, noLine("l5", "p5", "p6")] }, [["p5", 20, 1], ["p6", 20, 2]]));
    expect(await s.editor.addShape("mirror", { sources: ["l5"], axis: "l9" })).toMatchObject({ reason: "invalid", message: expect.stringContaining("nothing to copy") });
  });
});

describe("rectangular pattern", () => {
  let s: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    s = await open(start());
  });
  const rect = { kind: "rectangular" as const, sources: ["l1"] };

  it("makes the copies at their places, with one instance each and the values it was given", async () => {
    expect(await s.editor.addShape("pattern", { ...rect, count1: 3, direction1: deg(90), spacing1: mm(10) })).toEqual({ ok: true });
    const sk = s.now();
    const pattern = sk.patterns![0]!;
    expect(pattern).toMatchObject({ kind: "rectangular", sources: ["l1"], count1: 3, direction1: deg(90), spacing1: mm(10) });
    expect("count2" in pattern).toBe(false);
    expect(pattern.instances.map((i) => i.index)).toEqual([[1, 0], [2, 0]]);
    expect(pattern.instances.every((i) => i.copies.length === 1 && !i.suppressed)).toBe(true);
    const copies = pattern.instances.map((i) => sk.lines.find((l) => l.id === i.copies[0])!);
    expect(near(at(sk, copies[0]!.p1))).toEqual([0, 10]);
    expect(near(at(sk, copies[1]!.p2))).toEqual([10, 20]);
    expect(sk.constraints).toEqual([]);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "pattern", number: 1 });
    expect(sk.steps!.at(-1)!.members).toContain(pattern.id);
  });

  it("starts at the defaults: direction 0 degrees, spacing 10 mm", async () => {
    await s.editor.addShape("pattern", { ...rect, count1: 2 });
    const pattern = s.now().patterns![0]!;
    expect(pattern.direction1).toEqual(deg(0));
    expect(pattern.spacing1).toEqual(mm(10));
  });

  it("makes a grid with the second direction a quarter turn from the first, and keeps formulas of spacing and direction", async () => {
    // The formulas are calculated with the values they name (a formula that names nothing the document has is refused).
    addParameter(s.store, "Abstand", "5");
    addParameter(s.store, "Winkel", "0°", "angle");
    await s.editor.addShape("pattern", { ...rect, count1: 2, count2: 2, direction1: { value: 0, unit: "deg", expression: "Winkel" }, spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" }, spacing2: mm(7) });
    const sk = s.now();
    const pattern = sk.patterns![0]!;
    expect(pattern.instances.map((i) => i.index)).toEqual([[0, 1], [1, 0], [1, 1]]);
    expect(pattern).toMatchObject({ count2: 2, direction2: deg(90), spacing2: mm(7), direction1: { expression: "Winkel" }, spacing1: { expression: "Abstand * 3" } });
    const diagonal = sk.lines.find((l) => l.id === pattern.instances[2]!.copies[0])!;
    expect(near(at(sk, diagonal.p1))).toEqual([15, 7]);
  });

  it("calculates the formula of a spacing with the value it names, and refuses one that names nothing or gives no length", async () => {
    addParameter(s.store, "Abstand", "5");
    const before = s.now();
    const unknown = await s.editor.addShape("pattern", { ...rect, count1: 2, spacing1: { value: 15, unit: "mm", expression: "Nichts * 3" } });
    expect(unknown.ok).toBe(false);
    expect(s.now()).toBe(before);
    // The stored number follows the formula, not what the tool sent: 15 becomes 5 * 2 = 10.
    expect((await s.editor.addShape("pattern", { ...rect, count1: 2, spacing1: { value: 15, unit: "mm", expression: "Abstand * 2" } })).ok).toBe(true);
    expect(s.now().patterns![0]!.spacing1).toEqual({ value: 10, unit: "mm", expression: "Abstand * 2" });
    // Then the parameter changes and the pattern follows, in one undo step.
    const changed = setParameterValue(s.store, s.store.getSnapshot().parameters[0]!.id, "8 mm");
    expect(changed).toMatchObject({ ok: true });
    expect(s.now().patterns![0]!.spacing1?.value).toBe(16);
  });

  it("copies a rectangle as four lines per instance with shared points, and a loose point and a circle with it", async () => {
    s = await open(start({ circles: [{ id: "c1", center: "p5", radius: 1, construction: false }] }, [["p5", 3, 2], ["p6", 5, 5]]));
    // l1..l4 and c1 and the loose point p6; p1..p4 are brought by the lines, p5 by the circle.
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["l1", "l2", "l3", "l4", "c1", "p6", "p1", "p5"], count1: 2, spacing1: mm(30) });
    const sk = s.now();
    const pattern = sk.patterns![0]!;
    expect(pattern.sources).toEqual(["l1", "l2", "l3", "l4", "c1", "p6"]);
    const copies = pattern.instances[0]!.copies;
    expect(copies).toHaveLength(6);
    const lines = sk.lines.filter((l) => copies.includes(l.id));
    expect(lines).toHaveLength(4);
    expect(new Set(lines.flatMap((l) => [l.p1, l.p2])).size).toBe(4);
    const circle = sk.circles.find((c) => c.id === copies[4])!;
    expect(near(at(sk, circle.center))).toEqual([33, 2]);
    expect(near(at(sk, copies[5]!))).toEqual([35, 5]);
  });

  it("refuses a count that is not a whole number or too small, bad values, an unknown source and a copy as source", async () => {
    const before = s.now();
    const refused = async (input: object, text: RegExp) => {
      const outcome = await s.editor.addShape("pattern", { ...rect, count1: 2, ...input });
      expect(outcome).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(text) });
      expect(s.now()).toBe(before);
    };
    await refused({ count1: 0 }, /whole number of at least 1/);
    await refused({ count1: 2.5 }, /whole number/);
    await refused({ count1: 1 }, /at least two places/);
    await refused({ count2: 1.5 }, /second direction must be a whole number/);
    await refused({ spacing1: mm(0) }, /greater than 0/);
    await refused({ spacing1: deg(5) }, /length in mm/);
    await refused({ direction1: mm(5) }, /angle in degrees/);
    await refused({ count1: 100000 }, /at most 500/);
    await refused({ sources: [] }, /at least one/);
    await refused({ sources: ["zz"] }, /"zz"/);
    await s.editor.addShape("pattern", { ...rect, count1: 2 });
    const copy = s.now().patterns![0]!.instances[0]!.copies[0]!;
    expect(await s.editor.addShape("pattern", { ...rect, sources: [copy], count1: 2 })).toMatchObject({ reason: "invalid", message: expect.stringContaining("copy of a pattern") });
  });
});

describe("circular pattern", () => {
  let s: Awaited<ReturnType<typeof open>>;
  beforeEach(async () => {
    s = await open(start({}, [["p5", 5, 0], ["p6", 7, 0]]));
  });

  it("turns the copies about a centre tied to the origin, evenly over a full circle", async () => {
    s = await open(start({ lines: [...start().lines, noLine("l5", "p5", "p6")] }, [["p5", 5, 0], ["p6", 7, 0]]));
    expect(await s.editor.addShape("pattern", { kind: "circular", sources: ["l5"], count1: 4, center: { snap: "@origin" } })).toEqual({ ok: true });
    const sk = s.now();
    const pattern = sk.patterns![0]!;
    expect(pattern).toMatchObject({ kind: "circular", count1: 4, angle: deg(360) });
    expect(pattern.instances.map((i) => i.index)).toEqual([[1], [2], [3]]);
    const centre = sk.points.find((p) => p.id === pattern.center)!;
    expect([centre.x, centre.y]).toEqual([0, 0]);
    // The centre is tied to the origin like any point placed on it.
    expect(sk.constraints).toEqual([{ id: expect.any(String), kind: "coincident", refs: [pattern.center, "@origin"] }]);
    const copies = pattern.instances.map((i) => sk.lines.find((l) => l.id === i.copies[0])!);
    expect(near(at(sk, copies[0]!.p1))).toEqual([0, 5]);
    expect(near(at(sk, copies[1]!.p1))).toEqual([-5, 0]);
    expect(near(at(sk, copies[2]!.p2))).toEqual([0, -7]);
  });

  it("spreads a partial angle from the sources to the last copy", async () => {
    s = await open(start({ lines: [...start().lines, noLine("l5", "p5", "p6")] }, [["p5", 5, 0], ["p6", 7, 0]]));
    await s.editor.addShape("pattern", { kind: "circular", sources: ["l5"], count1: 4, center: { x: 0, y: 0 }, angle: deg(90) });
    const sk = s.now();
    const pattern = sk.patterns![0]!;
    const last = sk.lines.find((l) => l.id === pattern.instances[2]!.copies[0])!;
    expect(near(at(sk, last.p1))).toEqual([0, 5]);
    expect(sk.constraints).toEqual([]);
  });

  it("turns an arc by the same angle at both ends", async () => {
    s = await open(start({ arcs: [{ id: "r1", center: "p5", start: "p6", end: "p7", construction: false }] }, [["p5", 10, 10], ["p6", 12, 10], ["p7", 10, 12]]));
    await s.editor.addShape("pattern", { kind: "circular", sources: ["r1"], count1: 2, center: { x: 0, y: 0 } });
    const sk = s.now();
    const arc = sk.arcs!.at(-1)!;
    expect(near(at(sk, arc.center))).toEqual([-10, -10]);
    expect(near(at(sk, arc.start))).toEqual([-12, -10]);
    expect(near(at(sk, arc.end))).toEqual([-10, -12]);
  });

  it("refuses a count of 1, an angle out of range and a centre that is one of the copied points", async () => {
    const before = s.now();
    const refused = async (input: object, text: RegExp) => {
      const outcome = await s.editor.addShape("pattern", { kind: "circular", sources: ["l1"], count1: 3, center: { x: 0, y: 20 }, ...input } as never);
      expect(outcome).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(text) });
      expect(s.now()).toBe(before);
    };
    await refused({ count1: 1 }, /at least two places/);
    await refused({ angle: deg(0) }, /greater than 0 and at most 360/);
    await refused({ angle: deg(361) }, /greater than 0 and at most 360/);
    await refused({ angle: mm(90) }, /angle in degrees/);
    await refused({ center: { snap: "p1" } }, /centre of a circular pattern cannot be one of the points/);
  });
});
