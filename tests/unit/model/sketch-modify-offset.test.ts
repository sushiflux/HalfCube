// The modification "offset" (model/sketch-modify/offset.ts) through the real editor: one undo step, one step "offset", the copies and the ONE offset
// dimension over all their pairs, the refusals with their codes, and the fixed approximations of a chain the solver cannot keep at a distance. The
// engine is the stand-in that solves where the sketch is (the real solver of the dimension is tested in the engine and in the integration).
import { beforeEach, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import type { OffsetSpline } from "../../../app/src/engine/generated/protocol.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import type { SolvePlane } from "../../../app/src/model/sketch-frames.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { OffsetInput } from "../../../app/src/model/sketch-modify/offset.ts";
import { modifyIds, modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "./solve-link.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });

/** A 20 x 10 rectangle with a dimension on its bottom line, and a 5 mm circle on its own. */
function base(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 20, y: 10 },
      { id: "p4", x: 0, y: 10 },
      { id: "m", x: 50, y: 0 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
    ],
    circles: [{ id: "c1", center: "m", radius: 5, construction: false }],
    constraints: [{ id: "d1", kind: "distance", refs: ["l1"], number: 0, value: mm(20), driving: true, label: { x: 0, y: 0 } }],
    steps: [{ id: "s1", kind: "rectangle", members: ["l1", "l2", "l3", "l4", "p1", "p2", "p3", "p4"], number: 1 }],
    shapeCounts: { rectangle: 1 },
  };
}

async function open(sketch: SketchData = base(), plane: SolvePlane = {}) {
  const store = new DocumentStore(document(sketch));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined, plane);
  const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const offset = (input: OffsetInput): Promise<EditOutcome> => (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify("offset", input);
  return { store, editor, now, offset };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

const pointAt = (sk: SketchData, id: string) => {
  const p = sk.points.find((q) => q.id === id)!;
  return [Number(p.x.toFixed(9)) + 0, Number(p.y.toFixed(9)) + 0];
};
const offsetDimension = (sk: SketchData) => sk.constraints.find((c) => c.kind === "offset") as Dimension | undefined;

describe("the module", () => {
  it("is registered with its step", () => {
    expect(modifyIds).toContain("offset");
    expect(modifyModule("offset")).toMatchObject({ id: "offset", step: "offset" });
  });
});

describe("a rectangle, outside", () => {
  it("makes four lines that share their corners and ONE offset dimension over the four pairs, as one step and one undo step", async () => {
    const before = s.store.getSnapshot();
    expect(await s.offset({ curve: "l2", distance: mm(10), toward: { x: 40, y: 5 } })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.lines).toHaveLength(8);
    expect(sk.points).toHaveLength(5 + 4);
    const copies = sk.lines.slice(4);
    // The corners of the copies: the miters of the offset lines.
    expect(copies.map((l) => [pointAt(sk, l.p1), pointAt(sk, l.p2)])).toEqual([
      [[30, -10], [30, 20]],
      [[30, 20], [-10, 20]],
      [[-10, 20], [-10, -10]],
      [[-10, -10], [30, -10]],
    ]);
    const dim = offsetDimension(sk)!;
    // The clicked line first, then the others in the order the chain runs; always driving, value 10 mm.
    expect(dim.refs).toEqual(["l2", copies[0]!.id, "l3", copies[1]!.id, "l4", copies[2]!.id, "l1", copies[3]!.id]);
    expect(dim).toMatchObject({ kind: "offset", driving: true, value: { value: 10, unit: "mm" } });
    expect(sk.constraints.filter((c) => c.kind === "fix")).toHaveLength(0);
    const step = sk.steps!.at(-1)!;
    expect(step).toMatchObject({ kind: "offset", number: 1 });
    expect(step.members).toEqual(expect.arrayContaining([...copies.map((l) => l.id), dim.id]));
    expect(sk.shapeCounts).toMatchObject({ rectangle: 1, offset: 1 });
    expect(s.store.undo()).toBe(true);
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("puts the number between the clicked line and its copy", async () => {
    await s.offset({ curve: "l2", distance: mm(10), toward: { x: 40, y: 5 } });
    const dim = offsetDimension(s.now())!;
    // Stored relative to the segment from the source to the copy, at its middle: no shift along it, none across it.
    expect(dim.label.x).toBeCloseTo(0, 9);
    expect(dim.label.y).toBeCloseTo(0, 9);
  });

  it("keeps a formula of the distance on the dimension", async () => {
    await s.offset({ curve: "l1", distance: mm(10, "d0 / 2"), toward: { x: 5, y: -4 } });
    expect(offsetDimension(s.now())!.value).toEqual(mm(10, "d0 / 2"));
  });

  it("only the clicked line when the chain is off: open ends on the normals", async () => {
    await s.offset({ curve: "l1", chain: false, distance: mm(4), toward: { x: 5, y: 4 } });
    const sk = s.now();
    expect(sk.lines).toHaveLength(5);
    const copy = sk.lines.at(-1)!;
    expect([pointAt(sk, copy.p1), pointAt(sk, copy.p2)]).toEqual([[0, 4], [20, 4]]);
    expect(offsetDimension(sk)!.refs).toEqual(["l1", copy.id]);
  });

  it("copies of a construction curve are construction curves", async () => {
    const sketch = base();
    sketch.lines = sketch.lines.map((l) => (l.id === "l1" ? { ...l, construction: true } : l));
    s = await open(sketch);
    await s.offset({ curve: "l1", distance: mm(3), toward: { x: 5, y: -4 } });
    expect(s.now().lines.at(-1)!.construction).toBe(true);
    expect(s.now().lines.at(-1)!.p1).not.toBe("p1");
  });
});

describe("a circle", () => {
  it("makes a circle about the same centre with the pair in the dimension", async () => {
    await s.offset({ curve: "c1", distance: mm(3), toward: { x: 60, y: 0 } });
    const sk = s.now();
    const copy = sk.circles.at(-1)!;
    expect(copy).toMatchObject({ center: "m", radius: 8 });
    expect(offsetDimension(sk)!.refs).toEqual(["c1", copy.id]);
    expect(sk.points).toHaveLength(5);
  });

  it("inside by its whole radius is too large and changes nothing", async () => {
    const before = s.store.getSnapshot();
    expect(await s.offset({ curve: "c1", distance: mm(5), toward: { x: 51, y: 0 } })).toMatchObject({ ok: false, reason: "invalid", code: "offsetTooLarge" });
    expect(s.store.getSnapshot()).toBe(before);
  });
});

describe("a slot", () => {
  const slot = (): SketchData => ({
    points: [
      { id: "a", x: 0, y: -5 },
      { id: "b", x: 20, y: -5 },
      { id: "c", x: 20, y: 5 },
      { id: "e", x: 0, y: 5 },
      { id: "mr", x: 20, y: 0 },
      { id: "ml", x: 0, y: 0 },
    ],
    lines: [
      { id: "bottom", p1: "a", p2: "b", construction: false },
      { id: "top", p1: "c", p2: "e", construction: false },
    ],
    circles: [],
    arcs: [
      { id: "right", center: "mr", start: "b", end: "c", construction: false },
      { id: "left", center: "ml", start: "e", end: "a", construction: false },
    ],
    constraints: [
      { id: "k1", kind: "tangent", refs: ["bottom", "right"] },
      { id: "k2", kind: "tangent", refs: ["top", "left"] },
    ],
    steps: [{ id: "s1", kind: "slot", members: ["bottom", "top", "right", "left"], number: 1 }],
    shapeCounts: { slot: 1 },
  });

  it("inside by more than the radius is too large", async () => {
    s = await open(slot());
    expect(await s.offset({ curve: "bottom", distance: mm(5), toward: { x: 10, y: 0 } })).toMatchObject({ ok: false, reason: "invalid", code: "offsetTooLarge" });
    expect(await s.offset({ curve: "bottom", distance: mm(6), toward: { x: 10, y: 0 } })).toMatchObject({ ok: false, code: "offsetTooLarge" });
  });

  it("outside: pairs of lines and arcs in one dimension, the arcs share their centres with the sources", async () => {
    s = await open(slot());
    expect(await s.offset({ curve: "bottom", distance: mm(3), toward: { x: 10, y: -20 } })).toEqual({ ok: true });
    const sk = s.now();
    const arcs = sk.arcs!.slice(2);
    expect(arcs.map((a) => a.center)).toEqual(["mr", "ml"]);
    expect(arcs.map((a) => pointAt(sk, a.start))).toEqual([[20, -8], [0, 8]]);
    expect(offsetDimension(sk)!.refs).toHaveLength(8);
    // A smooth joint: the line copy and the arc copy end in the same point.
    const line = sk.lines.at(-2)!;
    expect(line.p2).toBe(arcs[0]!.start);
  });
});

describe("a projected edge as the source, without the tool handing the edges over (a command or a script)", () => {
  const face: SolvePlane = {
    projected: {
      points: [
        { id: "@vertex:a", x: 0, y: 0 },
        { id: "@vertex:b", x: 30, y: 0 },
        { id: "@center:c", x: 50, y: 0 },
      ],
      lines: [{ id: "@edge:top", p1: "@vertex:a", p2: "@vertex:b" }],
      circles: [{ id: "@edge:hole", center: "@center:c", radius: 5 }],
      arcs: [],
    },
  };
  const empty = (): SketchData => ({ points: [], lines: [], circles: [], constraints: [], steps: [], shapeCounts: {} });

  it("offsets a projected line from the draft's own edges: a new line, one dimension pairing it with the fixed edge", async () => {
    s = await open(empty(), face);
    expect(await s.offset({ curve: "@edge:top", chain: false, distance: mm(4), toward: { x: 15, y: 3 } })).toEqual({ ok: true });
    const sk = s.now();
    const copy = sk.lines.at(-1)!;
    expect([pointAt(sk, copy.p1), pointAt(sk, copy.p2)]).toEqual([[0, 4], [30, 4]]);
    expect(offsetDimension(sk)!.refs).toEqual(["@edge:top", copy.id]);
  });

  it("offsets a projected circle: a circle about a point of its own at the centre", async () => {
    s = await open(empty(), face);
    expect(await s.offset({ curve: "@edge:hole", distance: mm(2), toward: { x: 60, y: 0 } })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.circles.at(-1)).toMatchObject({ radius: 7 });
    expect(pointAt(sk, sk.circles.at(-1)!.center)).toEqual([50, 0]);
  });

  it("an origin plane has no projected edges: the curve is unknown", async () => {
    expect(await s.offset({ curve: "@edge:top", distance: mm(4) })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("the edges the tool hands over still win", async () => {
    s = await open(empty(), face);
    const own = { points: [{ id: "@vertex:x", x: 0, y: 10 }, { id: "@vertex:y", x: 10, y: 10 }], lines: [{ id: "@edge:top", p1: "@vertex:x", p2: "@vertex:y" }], circles: [], arcs: [] };
    await s.offset({ curve: "@edge:top", chain: false, distance: mm(4), toward: { x: 5, y: 20 }, projected: own });
    const sk = s.now();
    expect([pointAt(sk, sk.lines.at(-1)!.p1), pointAt(sk, sk.lines.at(-1)!.p2)]).toEqual([[0, 14], [10, 14]]);
  });
});

describe("what it refuses", () => {
  it("a distance that is not greater than 0 mm", async () => {
    expect(await s.offset({ curve: "l1", distance: mm(0), toward: { x: 5, y: 4 } })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(await s.offset({ curve: "l1", distance: { value: 5, unit: "deg" }, toward: { x: 5, y: 4 } })).toMatchObject({ ok: false, code: "dimensionNotPositive" });
    expect(s.now().lines).toHaveLength(4);
  });

  it("a distance that turns the rectangle inside out, and an unknown curve", async () => {
    expect(await s.offset({ curve: "l1", distance: mm(6), toward: { x: 10, y: 5 } })).toMatchObject({ ok: false, code: "offsetTooLarge" });
    expect(await s.offset({ curve: "nope", distance: mm(6) })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("a copy of a pattern", async () => {
    const sketch = base();
    sketch.patterns = [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: 2, instances: [{ index: [1, 0], copies: ["l4"] }] }];
    s = await open(sketch);
    expect(await s.offset({ curve: "l1", distance: mm(2), toward: { x: 5, y: -3 } })).toMatchObject({ ok: false, code: "modifyPatternCopy" });
  });
});

describe("a chain the solver cannot keep at a distance", () => {
  const ellipseSketch = (): SketchData => ({
    points: [
      { id: "c", x: 0, y: 0 },
      { id: "m", x: 20, y: 0 },
      { id: "n", x: 0, y: 10 },
    ],
    lines: [],
    circles: [],
    ellipses: [{ id: "e1", center: "c", majorEnd: "m", minorEnd: "n", construction: false }],
    constraints: [],
    steps: [{ id: "s1", kind: "ellipse", members: ["e1", "c", "m", "n"], number: 1 }],
    shapeCounts: { ellipse: 1 },
  });
  /** What the engine answers for the offset of the ellipse: a closed curve as an open clamped spline whose first and last pole are one place. */
  const spline: OffsetSpline = {
    degree: 3,
    poles: [{ x: 23, y: 0 }, { x: 23, y: 8 }, { x: 0, y: 13 }, { x: -23, y: 8 }, { x: 23, y: 0 }],
    knots: [0, 1, 2],
    mults: [4, 1, 4],
    maxError: 0.0006,
  };

  it("makes the approximation as a fixed spline with no offset dimension", async () => {
    s = await open(ellipseSketch());
    expect(await s.offset({ curve: "e1", distance: mm(3), toward: { x: 30, y: 0 }, approx: { e1: spline } })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.splines).toHaveLength(1);
    const copy = sk.splines![0]!;
    expect(copy).toMatchObject({ degree: 3, knots: [0, 1, 2], mults: [4, 1, 4], construction: false });
    expect(copy.poles).toHaveLength(5);
    // The end poles are two points at one place, never one pole listed twice.
    expect(new Set(copy.poles).size).toBe(5);
    expect(pointAt(sk, copy.poles[0]!)).toEqual(pointAt(sk, copy.poles[4]!));
    expect(offsetDimension(sk)).toBeUndefined();
    expect(sk.constraints.filter((c) => c.kind === "fix").map((c) => c.refs)).toEqual([[copy.id]]);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "offset" });
  });

  it("refuses without the engine's approximation, with the code of a failed approximation", async () => {
    s = await open(ellipseSketch());
    expect(await s.offset({ curve: "e1", distance: mm(3), toward: { x: 30, y: 0 } })).toMatchObject({ ok: false, code: "offsetApproxFailed" });
    expect(s.now().splines).toBeUndefined();
  });

  it("shares the end of an approximation with the exact copy of a line next to it where they meet smoothly", async () => {
    // A line from (0, 0) to (10, 0), then the ellipse part is stood in for by an open spline starting at (10, 0) and running up.
    const sketch: SketchData = {
      points: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 10, y: 0 },
        { id: "s1", x: 10, y: 0 },
        { id: "s2", x: 20, y: 0 },
        { id: "s3", x: 20, y: 10 },
      ],
      lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
      circles: [],
      splines: [{ id: "n1", degree: 2, poles: ["s1", "s2", "s3"], knots: [0, 1], mults: [3, 3], construction: false }],
      constraints: [{ id: "k1", kind: "coincident", refs: ["b", "s1"] }],
      steps: [],
    };
    s = await open(sketch);
    const fit: OffsetSpline = { degree: 2, poles: [{ x: 10, y: 2.0004 }, { x: 18, y: 2 }, { x: 18, y: 10 }], knots: [0, 1], mults: [3, 3], maxError: 0.0004 };
    expect(await s.offset({ curve: "l1", distance: mm(2), toward: { x: 5, y: 3 }, approx: { n1: fit } })).toEqual({ ok: true });
    const sk = s.now();
    const line = sk.lines.at(-1)!;
    expect(sk.splines!.at(-1)!.poles[0]).toBe(line.p2);
  });
});
