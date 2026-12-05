// The shapes of the lines, rectangles and circles (model/sketch-shapes/: centerline, line-midpoint, rectangle3p, rectangle-center,
// circle2p, circle3p, circle-tan), made through the real sketch editor on a stand-in solver that moves nothing: what each puts into the sketch
// (points, curves, constraints, dimensions, the one step with its kind) and the messages of what it refuses.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { shapeIds, shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import { circumcircle } from "../../../app/src/model/sketch-shapes/circle3p.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const deg = (value: number) => ({ value, unit: "deg" as const });

async function open(base: Partial<SketchData> = {}) {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [], ...base }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  return { store, editor, sketch };
}

const dimensions = (s: SketchData): Dimension[] => s.constraints.filter((c): c is Dimension => "driving" in c);
const plain = (s: SketchData) => s.constraints.filter((c) => !("driving" in c)).map((c) => ({ kind: c.kind, refs: c.refs }));
const at = (s: SketchData, id: string) => s.points.find((p) => p.id === id)!;

describe("the registry", () => {
  it("finds the seven shapes, each recording the step of its kind", () => {
    const steps = { centerline: "centerline", "line-midpoint": "line", rectangle3p: "rectangle", "rectangle-center": "rectangle", circle2p: "circle", circle3p: "circle", "circle-tan": "circle" } as const;
    for (const [id, step] of Object.entries(steps)) {
      expect([id, shapeIds.includes(id as never)]).toEqual([id, true]);
      expect([id, shapeModule(id)?.step]).toEqual([id, step]);
    }
  });

  it("offers a command to every one of the seven (the hyphen of an id becomes a capital letter in the id of the command)", () => {
    for (const id of ["centerline", "line-midpoint", "rectangle3p", "rectangle-center", "circle2p", "circle3p", "circle-tan"]) {
      expect([id, shapeModule(id)?.command !== undefined]).toEqual([id, true]);
    }
  });
});

describe("centerline", () => {
  it("is a centre line: a construction line with the role, in a step of its own kind, with nothing else", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 } })).toEqual({ ok: true });
    const s = sketch();
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ construction: true, role: "centerline" });
    expect(s.points).toHaveLength(2);
    expect(s.constraints).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "centerline", number: 1, members: expect.arrayContaining([s.lines[0]!.id]) }]);
  });

  it("carries a typed length as a dimension and a typed angle as the horizontal constraint or an angle dimension", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, length: mm(10), angle: deg(0) });
    await editor.addShape("centerline", { a: { x: 0, y: 5 }, b: { x: 8, y: 11 }, angle: deg(30) });
    const s = sketch();
    expect(plain(s)).toEqual([{ kind: "horizontal", refs: [s.lines[0]!.id] }]);
    expect(dimensions(s).map((d) => [d.kind, d.refs, d.value])).toEqual([
      ["distance", [s.lines[0]!.id], mm(10)],
      ["angle", ["@axisU", s.lines[1]!.id], deg(30)],
    ]);
  });

  it("refuses the same point twice and a length that is no positive length in mm", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    const p = sketch().points[0]!.id;
    expect(await editor.addShape("centerline", { a: { snap: p }, b: { snap: p } })).toEqual({ ok: false, reason: "invalid", message: "A centre line needs two different points.", code: "pointsSame" });
    expect(await editor.addShape("centerline", { a: { x: 0, y: 3 }, b: { x: 5, y: 3 }, length: mm(0) })).toMatchObject({ ok: false, reason: "invalid", message: "A line length must be a positive length in mm." });
  });
});

describe("line-midpoint", () => {
  it("makes the line from the middle and one end: the other end is the mirror image, tied to the middle with the midpoint constraint", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("line-midpoint", { mid: { x: 0, y: 0 }, end: { x: 10, y: 5 } })).toEqual({ ok: true });
    const s = sketch();
    const line = s.lines[0]!;
    expect(line.construction).toBe(false);
    expect(at(s, line.p2)).toMatchObject({ x: 10, y: 5 });
    expect(at(s, line.p1)).toMatchObject({ x: -10, y: -5 });
    const middle = s.points.find((p) => p.id !== line.p1 && p.id !== line.p2)!;
    expect(middle).toMatchObject({ x: 0, y: 0 });
    expect(plain(s)).toEqual([{ kind: "midpoint", refs: [middle.id, line.id] }]);
    expect(dimensions(s)).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "line", number: 1 }]);
  });

  it("the length typed is the length of the whole line; the angle is the direction from the middle to the end", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("line-midpoint", { mid: { x: 0, y: 0 }, end: { x: 0, y: 20 }, length: mm(40), angle: deg(90) });
    const s = sketch();
    expect(plain(s).map((c) => c.kind).sort()).toEqual(["midpoint", "vertical"]);
    expect(dimensions(s).map((d) => [d.kind, d.value])).toEqual([["distance", mm(40)]]);
  });

  it("may be a construction line, and the middle may be an existing point", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: 5, y: 5 }, b: { x: 6, y: 6 } });
    const existing = sketch().points[0]!.id;
    await editor.addShape("line-midpoint", { mid: { snap: existing }, end: { x: 15, y: 5 }, construction: true });
    const s = sketch();
    expect(s.lines[1]).toMatchObject({ construction: true });
    expect(plain(s)).toEqual([{ kind: "midpoint", refs: [existing, s.lines[1]!.id] }]);
  });

  it("refuses a middle and an end that are the same point or the same place", async () => {
    const { editor, sketch } = await open();
    const message = "A line from its middle needs two different points.";
    expect(await editor.addShape("line-midpoint", { mid: { x: 1, y: 1 }, end: { x: 1, y: 1 } })).toEqual({ ok: false, reason: "invalid", message, code: "pointsSame" });
    expect(sketch().lines).toEqual([]);
  });
});

describe("rectangle3p", () => {
  it("makes four lines, parallel in pairs and with a right angle: three constraints and no dimension", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("rectangle3p", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, width: 5 })).toEqual({ ok: true });
    const s = sketch();
    const [l1, l2, l3, l4] = s.lines.map((l) => l.id);
    expect(s.lines).toHaveLength(4);
    expect(s.points.map((p) => [p.x, p.y])).toEqual([[0, 0], [10, 0], [10, 5], [0, 5]]);
    expect(plain(s)).toEqual([
      { kind: "parallel", refs: [l1, l3] },
      { kind: "parallel", refs: [l2, l4] },
      { kind: "perpendicular", refs: [l1, l2] },
    ]);
    expect(dimensions(s)).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "rectangle", number: 1 }]);
    // The four lines close one outline: every corner is shared by two lines.
    const ends = s.lines.flatMap((l) => [l.p1, l.p2]);
    for (const p of s.points) expect(ends.filter((e) => e === p.id)).toHaveLength(2);
  });

  it("a negative width puts the opposite edge on the right of the way from a to b; a turned edge keeps the right angles", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("rectangle3p", { a: { x: 0, y: 0 }, b: { x: 10, y: 10 }, width: -Math.SQRT2 * 5 });
    const [a, b, c, d] = sketch().points;
    expect([c!.x, c!.y]).toEqual([expect.closeTo(15, 9), expect.closeTo(5, 9)]);
    expect([d!.x, d!.y]).toEqual([expect.closeTo(5, 9), expect.closeTo(-5, 9)]);
    expect(Math.hypot(c!.x - b!.x, c!.y - b!.y)).toBeCloseTo(5 * Math.SQRT2, 9);
    expect((b!.x - a!.x) * (c!.x - b!.x) + (b!.y - a!.y) * (c!.y - b!.y)).toBeCloseTo(0, 9);
  });

  it("the sizes typed become the dimensions of the first two edges", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("rectangle3p", { a: { x: 0, y: 0 }, b: { x: 20, y: 0 }, width: 8, lengthValue: mm(20), widthValue: mm(8) });
    const s = sketch();
    expect(dimensions(s).map((d) => [d.kind, d.refs, d.value])).toEqual([
      ["distance", [s.lines[0]!.id], mm(20)],
      ["distance", [s.lines[1]!.id], mm(8)],
    ]);
  });

  it("refuses the same end twice, a width of 0 and a size that is no positive length", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
    const p = sketch().points[0]!.id;
    expect(await editor.addShape("rectangle3p", { a: { snap: p }, b: { snap: p }, width: 3 })).toMatchObject({ ok: false, message: "The first edge of a rectangle needs two different points." });
    expect(await editor.addShape("rectangle3p", { a: { x: 0, y: 5 }, b: { x: 4, y: 5 }, width: 0 })).toMatchObject({ ok: false, message: "The width of a rectangle must be a length other than 0." });
    expect(await editor.addShape("rectangle3p", { a: { x: 0, y: 5 }, b: { x: 4, y: 5 }, width: 2, lengthValue: mm(-1) })).toMatchObject({ ok: false, message: "A rectangle length must be a positive length in mm." });
  });
});

describe("rectangle-center", () => {
  it("makes the axis-parallel rectangle round the centre, with the diagonal as a construction line the centre is the midpoint of", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("rectangle-center", { center: { x: 0, y: 0 }, corner: { x: 10, y: 5 } })).toEqual({ ok: true });
    const s = sketch();
    const sides = s.lines.filter((l) => !l.construction);
    const diagonal = s.lines.find((l) => l.construction)!;
    expect(sides).toHaveLength(4);
    expect(diagonal.role).toBeUndefined();
    const corners = s.points.filter((p) => p.x !== 0 || p.y !== 0).map((p) => [p.x, p.y]);
    expect(corners).toEqual(expect.arrayContaining([[-10, -5], [10, -5], [10, 5], [-10, 5]]));
    expect(at(s, diagonal.p1)).toMatchObject({ x: -10, y: -5 });
    expect(at(s, diagonal.p2)).toMatchObject({ x: 10, y: 5 });
    const centre = s.points.find((p) => p.x === 0 && p.y === 0)!;
    expect(plain(s)).toEqual([
      { kind: "horizontal", refs: [sides[0]!.id] },
      { kind: "horizontal", refs: [sides[2]!.id] },
      { kind: "vertical", refs: [sides[1]!.id] },
      { kind: "vertical", refs: [sides[3]!.id] },
      { kind: "midpoint", refs: [centre.id, diagonal.id] },
    ]);
    expect(dimensions(s)).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "rectangle", number: 1 }]);
  });

  it("works for a corner in any quadrant, and the sizes typed become the dimensions of two sides", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("rectangle-center", { center: { x: 2, y: 2 }, corner: { x: -3, y: 4 }, width: mm(10), height: mm(4) });
    const s = sketch();
    const sides = s.lines.filter((l) => !l.construction);
    expect(s.points.map((p) => [p.x, p.y])).toEqual(expect.arrayContaining([[7, 0], [-3, 0], [-3, 4], [7, 4]]));
    expect(dimensions(s).map((d) => [d.kind, d.refs, d.value])).toEqual([
      ["distance", [sides[0]!.id], mm(10)],
      ["distance", [sides[1]!.id], mm(4)],
    ]);
  });

  it.each([
    ["upper right", 10, 5],
    ["upper left", -10, 5],
    ["lower left", -10, -5],
    ["lower right", 10, -5],
  ])("puts both numbers outside the rectangle, whichever corner was clicked (%s)", async (_name, cx, cy) => {
    const { editor } = await open();
    await editor.addShape("rectangle-center", { center: { x: 0, y: 0 }, corner: { x: cx, y: cy }, width: mm(20), height: mm(10) });
    const [width, height] = editor.getView().dimensions.map((d) => d.label);
    // The width is the number of the horizontal side that lies on the far side of the centre from the clicked corner: outside, above or below it.
    expect(width!.x).toBeCloseTo(0, 9);
    expect(width!.y).toBeCloseTo(-Math.sign(cy) * (Math.abs(cy) + 6), 9);
    // The height is the number of the vertical side through the clicked corner: outside, beside it.
    expect(height!.x).toBeCloseTo(Math.sign(cx) * (Math.abs(cx) + 6), 9);
    expect(height!.y).toBeCloseTo(0, 9);
  });

  it("refuses a corner on the centre's row or column, and the centre as the corner", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("rectangle-center", { center: { x: 0, y: 0 }, corner: { x: 5, y: 0 } })).toEqual({
      ok: false,
      reason: "invalid",
      message: "The corner of a rectangle must differ from its centre in both directions.",
      code: "rectangleFlat",
    });
    await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } });
    const p = sketch().points[0]!.id;
    expect(await editor.addShape("rectangle-center", { center: { snap: p }, corner: { snap: p } })).toMatchObject({ ok: false, message: "The centre and the corner of a rectangle must be two different points." });
  });
});

describe("circle2p", () => {
  it("makes the circle with the two points across: one on the circle, the other its mirror image through the centre, and no dimension", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("circle2p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } })).toEqual({ ok: true });
    const s = sketch();
    const circle = s.circles[0]!;
    expect(circle).toMatchObject({ radius: 5, construction: false });
    expect(at(s, circle.center)).toMatchObject({ x: 5, y: 0 });
    const [a, b] = s.points;
    expect(plain(s)).toEqual([
      { kind: "pointOnCurve", refs: [a!.id, circle.id] },
      { kind: "symmetric", refs: [a!.id, b!.id, circle.center] },
    ]);
    // The two points give the size; only a typed diameter is a dimension.
    expect(dimensions(s)).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "circle", number: 1 }]);
  });

  it("a typed diameter is the dimension, as typed", async () => {
    const { editor, sketch } = await open();
    const typed = { value: 12, unit: "mm" as const, expression: "6 * 2" };
    await editor.addShape("circle2p", { p1: { x: 0, y: 0 }, p2: { x: 12, y: 0 }, diameter: typed });
    expect(dimensions(sketch())[0]!.value).toEqual(typed);
  });

  it("refuses two points that are the same, and a diameter that is no positive length", async () => {
    const { editor } = await open();
    const same = { ok: false, reason: "invalid", message: "A circle from two points needs two different points.", code: "pointsSame" };
    expect(await editor.addShape("circle2p", { p1: { x: 1, y: 1 }, p2: { x: 1, y: 1 } })).toEqual(same);
    expect(await editor.addShape("circle2p", { p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 }, diameter: mm(-1) })).toMatchObject({ ok: false, message: "A circle diameter must be a positive length in mm." });
  });
});

describe("circle3p", () => {
  it("makes the circle through three points, each tied to it, and sets no dimension", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("circle3p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, p3: { x: 5, y: 5 } })).toEqual({ ok: true });
    const s = sketch();
    const circle = s.circles[0]!;
    expect(circle.radius).toBeCloseTo(5, 9);
    expect(at(s, circle.center).x).toBeCloseTo(5, 9);
    expect(at(s, circle.center).y).toBeCloseTo(0, 9);
    const [a, b, c] = s.points;
    expect(plain(s)).toEqual([a, b, c].map((p) => ({ kind: "pointOnCurve", refs: [p!.id, circle.id] })));
    expect(dimensions(s)).toEqual([]);
    expect(s.steps).toMatchObject([{ kind: "circle", number: 1 }]);
  });

  it("takes points that lie on a curve already, and ties them to it as well", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: -20, y: 0 }, b: { x: 20, y: 0 } });
    const line = sketch().lines[0]!.id;
    await editor.addShape("circle3p", { p1: { x: 0, y: 0, onCurve: line }, p2: { x: 10, y: 0, onCurve: line }, p3: { x: 5, y: 5 } });
    expect(plain(sketch()).filter((c) => c.refs[1] === line)).toHaveLength(2);
  });

  it("refuses three points on one line, and the same point twice", async () => {
    const { editor, sketch } = await open();
    expect(await editor.addShape("circle3p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, p3: { x: 20, y: 0 } })).toEqual({
      ok: false,
      reason: "invalid",
      message: "The three points lie on one line, so no circle passes through them.",
      code: "circleCollinear",
    });
    expect(await editor.addShape("circle3p", { p1: { x: 0, y: 0 }, p2: { x: 0, y: 0 }, p3: { x: 5, y: 5 } })).toMatchObject({ ok: false });
    expect(sketch().circles).toEqual([]);
  });

  it("the circumcircle is right for a point set far from the origin and refuses a sliver", () => {
    const c = circumcircle({ x: 1000, y: 2000 }, { x: 1010, y: 2000 }, { x: 1005, y: 2005 })!;
    expect([c.x, c.y, c.r]).toEqual([expect.closeTo(1005, 6), expect.closeTo(2000, 6), expect.closeTo(5, 6)]);
    expect(circumcircle({ x: 0, y: 0 }, { x: 1, y: 1e-12 }, { x: 2, y: 0 })).toBeNull();
  });
});

describe("circle-tan", () => {
  /** Two lines that meet at the origin: the x axis and the line to (30, 80); and a third that closes a triangle. */
  async function lines() {
    const rig = await open();
    await rig.editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } });
    await rig.editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 30, y: 80 } });
    await rig.editor.addShape("centerline", { a: { x: 100, y: 0 }, b: { x: 30, y: 80 } });
    return { ...rig, ids: rig.sketch().lines.map((l) => l.id) };
  }

  it("two curves and a radius: the circle in the angle the clicks were in, a tangent constraint to each curve, and the radius as a dimension", async () => {
    const { editor, sketch, ids } = await lines();
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, ids[1]!], near: [{ x: 30, y: 0 }, { x: 9, y: 24 }], radius: mm(10) })).toEqual({ ok: true });
    const s = sketch();
    const circle = s.circles[0]!;
    expect(circle.radius).toBe(10);
    expect(at(s, circle.center).x).toBeCloseTo(14.4300, 3);
    expect(at(s, circle.center).y).toBeCloseTo(10, 9);
    // The curve comes first: the solver reads a line's partner in that order.
    expect(plain(s)).toEqual([
      { kind: "tangent", refs: [ids[0], circle.id] },
      { kind: "tangent", refs: [ids[1], circle.id] },
    ]);
    expect(dimensions(s).map((d) => [d.kind, d.refs, d.value])).toEqual([["radius", [circle.id], mm(10)]]);
    expect(s.steps!.at(-1)).toMatchObject({ kind: "circle", number: 1 });
  });

  it("the clicks decide among the four circles: the other side of the corner gives the other circle", async () => {
    const { editor, sketch, ids } = await lines();
    await editor.addShape("circle-tan", { targets: [ids[0]!, ids[1]!], near: [{ x: -30, y: 0 }, { x: -9, y: -24 }], radius: mm(10) });
    const circle = sketch().circles[0]!;
    expect(at(sketch(), circle.center).x).toBeCloseTo(-14.43, 2);
    expect(at(sketch(), circle.center).y).toBeCloseTo(-10, 9);
  });

  it("three curves: the incircle for clicks near its touch points, tangent to each, and no dimension", async () => {
    const { editor, sketch, ids } = await lines();
    expect(await editor.addShape("circle-tan", { targets: ids, near: [{ x: 40, y: 0 }, { x: 60, y: 34 }, { x: 11.5, y: 30.7 }] })).toEqual({ ok: true });
    const s = sketch();
    const circle = s.circles[0]!;
    expect(circle.radius).toBeCloseTo(27.4215, 3);
    expect(at(s, circle.center).x).toBeCloseTo(39.5693, 3);
    expect(at(s, circle.center).y).toBeCloseTo(27.4215, 3);
    expect(plain(s).map((c) => c.refs)).toEqual(ids.map((id) => [id, circle.id]));
    expect(dimensions(s)).toEqual([]);
  });

  it("works with a circle and an arc of the sketch as targets", async () => {
    // A line along the x axis, and a quarter arc round the origin (r 10, from (10, 0) to (0, 10)).
    const { editor, sketch } = await open({
      points: [
        { id: "p1", x: -50, y: 0 },
        { id: "p2", x: 50, y: 0 },
        { id: "p3", x: 0, y: 0 },
        { id: "p4", x: 10, y: 0 },
        { id: "p5", x: 0, y: 10 },
      ],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
      arcs: [{ id: "r1", center: "p3", start: "p4", end: "p5", construction: false }],
    });
    expect(await editor.addShape("circle-tan", { targets: ["l1", "r1"], near: [{ x: 4.47, y: 0 }, { x: 7.45, y: 6.67 }], radius: mm(4) })).toEqual({ ok: true });
    const s = sketch();
    const circle = s.circles[0]!;
    expect(at(s, circle.center).x).toBeCloseTo(Math.sqrt(20), 6);
    expect(at(s, circle.center).y).toBeCloseTo(4, 9);
    expect(plain(s)).toEqual([
      { kind: "tangent", refs: ["l1", circle.id] },
      { kind: "tangent", refs: ["r1", circle.id] },
    ]);
  });

  it("answers in its own words when it cannot be made", async () => {
    const { editor, sketch, ids } = await lines();
    const near = [{ x: 30, y: 0 }, { x: 9, y: 24 }];
    const invalid = (message: string) => ({ ok: false, reason: "invalid", message });
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!], near: [near[0]!] })).toEqual(invalid("A tangent circle touches two or three curves, got 1."));
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, ids[0]!], near, radius: mm(5) })).toEqual(invalid("A tangent circle needs different curves."));
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, ids[1]!], near: [near[0]!], radius: mm(5) })).toEqual(invalid("A tangent circle needs one clicked point on each of its curves."));
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, ids[1]!], near })).toEqual(invalid("A circle that touches two curves needs a radius."));
    expect(await editor.addShape("circle-tan", { targets: ids, near: [...near, near[0]!], radius: mm(5) })).toEqual(invalid("A circle that touches three curves has no radius to choose."));
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, ids[1]!], near, radius: mm(-5) })).toEqual(invalid("A circle radius must be a positive length in mm."));
    const point = sketch().points[0]!.id;
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, point], near, radius: mm(5) })).toEqual(invalid(`"${point}" is no line, circle or arc of the sketch a circle can touch.`));
    expect(await editor.addShape("circle-tan", { targets: [ids[0]!, "l999"], near, radius: mm(5) })).toEqual(invalid('"l999" is no line, circle or arc of the sketch a circle can touch.'));
    expect(sketch().circles).toEqual([]);
  });

  it("says so when no circle of that radius touches the curves: two parallel lines too far apart", async () => {
    const { editor, sketch } = await open();
    await editor.addShape("centerline", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    await editor.addShape("centerline", { a: { x: 0, y: 30 }, b: { x: 10, y: 30 } });
    const [a, b] = sketch().lines.map((l) => l.id);
    expect(await editor.addShape("circle-tan", { targets: [a!, b!], near: [{ x: 5, y: 0 }, { x: 5, y: 30 }], radius: mm(4) })).toEqual({
      ok: false,
      reason: "invalid",
      message: "No circle with the radius 4 mm touches these curves.",
      code: "noTangentCircleRadius",
    });
  });
});
