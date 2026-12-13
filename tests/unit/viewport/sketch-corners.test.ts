// The imagined sharp corner of a rounded corner as an automatic snap point: where it is (line and line, line and arc, arc and arc), where there
// is none (parallel neighbours such as the cap of a slot, a corner that is not tangent, one curve on both sides), that an existing point or the
// origin wins (a chamfer keeps its corner point), the fixed pixel distances, and that what the display leaves out is not considered.
import { describe, expect, it } from "vitest";
import { cornerMarks, intersections, snapCorner } from "../../../app/src/viewport/sketch/corners.ts";
import { FRACTION_REVEAL_PX, FRACTION_SNAP_PX } from "../../../app/src/viewport/sketch/fractions.ts";
import { filterScene } from "../../../app/src/viewport/sketch/display.ts";
import type { SketchProjector } from "../../../app/src/viewport/sketch/frame.ts";
import type { SceneCurve, ScenePoint, SketchScene, UV } from "../../../app/src/viewport/sketch/scene.ts";

const PX = 10;
const HALF_PI = Math.PI / 2;

const line = (id: string, a: UV, b: UV, extra: object = {}): SceneCurve => ({ id, type: "line", construction: false, state: "under", a, b, ...extra });
const arc = (id: string, c: UV, r: number, start: number, end: number, extra: object = {}): SceneCurve => ({ id, type: "arc", construction: false, state: "under", c, r, start, end, ...extra });
const point = (id: string, u: number, v: number): ScenePoint => ({ id, u, v, state: "under" });

function sceneOf(curves: SceneCurve[], points: ScenePoint[] = []): SketchScene {
  return { points, pointById: new Map(points.map((p) => [p.id, p])), curves, curveById: new Map(curves.map((c) => [c.id, c])), quiet: new Map(), quietOwner: new Map() };
}

/** 10 px per mm, v up. */
function projector(): SketchProjector {
  return {
    frame: {} as SketchProjector["frame"],
    toScreen: (u, v) => ({ x: u * PX, y: -v * PX }),
    toSketch: (x, y) => ({ u: x / PX, v: -y / PX }),
    pxPerMm: PX,
    mmPerPx: 1 / PX,
  };
}
const px = (u: number, v: number): [number, number] => [u * PX, -v * PX];

/** A 100 x 60 rectangle with every corner rounded by radius 10, counter-clockwise from the bottom edge. */
function roundedRectangle(): SceneCurve[] {
  return [
    line("bottom", [10, 0], [90, 0]), arc("br", [90, 10], 10, -HALF_PI, 0),
    line("right", [100, 10], [100, 50]), arc("tr", [90, 50], 10, 0, HALF_PI),
    line("top", [90, 60], [10, 60]), arc("tl", [10, 50], 10, HALF_PI, Math.PI),
    line("left", [0, 50], [0, 10]), arc("bl", [10, 10], 10, Math.PI, 1.5 * Math.PI),
  ];
}

describe("the imagined sharp corner between two lines", () => {
  it("is the crossing of the two extended lines, one per rounded corner", () => {
    const marks = cornerMarks(sceneOf(roundedRectangle()));
    expect(marks).toHaveLength(4);
    const at = (arcId: string) => marks.find((m) => m.arc === arcId)!;
    expect(at("br")).toMatchObject({ u: 100, v: 0, curves: ["bottom", "right"] });
    expect(at("tr")).toMatchObject({ u: 100, v: 60, curves: ["right", "top"] });
    expect(at("tl")).toMatchObject({ u: 0, v: 60, curves: ["top", "left"] });
    expect(at("bl")).toMatchObject({ u: 0, v: 0, curves: ["left", "bottom"] });
  });

  it("carries the two ends of the rounding, where the dashed hints start", () => {
    const m = cornerMarks(sceneOf(roundedRectangle())).find((c) => c.arc === "br")!;
    expect(m.hints[0][0]).toBeCloseTo(90, 9);
    expect(m.hints[0][1]).toBeCloseTo(0, 9);
    expect(m.hints[1][0]).toBeCloseTo(100, 9);
    expect(m.hints[1][1]).toBeCloseTo(10, 9);
  });

  it("works for corners that are not square", () => {
    // A fillet of radius 5 between the x axis and a line at 60 degrees through (40, 0): the centre lies 5 above the axis on the bisector.
    const corner: UV = [40, 0];
    const dir: UV = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
    const half = (Math.PI - Math.PI / 3) / 2; // the opening angle is 120 degrees at the left of the corner; the fillet sits inside it
    const dist = 5 / Math.tan(half);
    const t1: UV = [corner[0] - dist, 0];
    const t2: UV = [corner[0] + dir[0] * dist, corner[1] + dir[1] * dist];
    const centre: UV = [t1[0], 5];
    const a1 = Math.atan2(t1[1] - centre[1], t1[0] - centre[0]);
    const a2 = Math.atan2(t2[1] - centre[1], t2[0] - centre[0]);
    const curves = [line("a", [0, 0], t1), arc("r", centre, 5, a1, a2), line("b", t2, [corner[0] + dir[0] * 40, corner[1] + dir[1] * 40])];
    const [m] = cornerMarks(sceneOf(curves));
    expect(m!.u).toBeCloseTo(40, 6);
    expect(m!.v).toBeCloseTo(0, 6);
  });
});

describe("where there is none", () => {
  it("parallel neighbours (the cap of a slot) have no corner", () => {
    // The cap runs counter-clockwise from -90 degrees round the right side to 90 degrees: its ends meet two parallel lines.
    const slot = [line("bottom", [10, -10], [50, -10]), arc("cap", [50, 0], 10, -HALF_PI, HALF_PI), line("top", [50, 10], [10, 10])];
    expect(cornerMarks(sceneOf(slot))).toEqual([]);
  });

  it("an arc that is not tangent to a neighbour makes no corner", () => {
    const curves = [line("a", [0, 0], [10, 0]), arc("r", [10, 10], 10, -HALF_PI, 0), line("b", [20, 10], [20, 50])];
    expect(cornerMarks(sceneOf(curves))).toHaveLength(1);
    // The same arc with the second line tilted by about 6 degrees: no longer tangent at its end.
    const tilted = [line("a", [0, 0], [10, 0]), arc("r", [10, 10], 10, -HALF_PI, 0), line("b", [20, 10], [24, 50])];
    expect(cornerMarks(sceneOf(tilted))).toEqual([]);
  });

  it("an arc with a free end, one curve on both sides, or a circle made of two arcs makes none", () => {
    expect(cornerMarks(sceneOf([arc("r", [0, 0], 10, 0, HALF_PI), line("a", [10, 0], [10, -20])]))).toEqual([]);
    // A single line that touches both ends of an arc tangentially cannot happen; the same neighbour on both sides is refused anyway.
    expect(cornerMarks(sceneOf([arc("r", [0, 0], 10, 0, Math.PI), arc("s", [0, 0], 10, Math.PI, 2 * Math.PI)]))).toEqual([]);
  });

  it("a corner of lines without a rounding (a chamfer, a polygon) has none: its corner point is an existing point", () => {
    const chamfered = [line("a", [0, 0], [40, 0]), line("chamfer", [40, 0], [50, 10]), line("b", [50, 10], [50, 40])];
    expect(cornerMarks(sceneOf(chamfered))).toEqual([]);
  });

  it("a projected rounding between projected lines is a corner, and a projected arc that does not meet the rounding is no neighbour", () => {
    const own = [line("a", [10, 0], [90, 0]), arc("r", [90, 10], 10, -HALF_PI, 0), line("b", [100, 10], [100, 50])];
    const apart = [line("a", [10, 0], [90, 0]), arc("r", [90, 10], 10, -HALF_PI, 0), arc("@edge:n", [90, 30], 10, 0, Math.PI, { projected: true })];
    expect(cornerMarks(sceneOf(apart))).toEqual([]);
    const projectedAll = own.map((c) => ({ ...c, id: `@edge:${c.id}`, projected: true }));
    expect(cornerMarks(sceneOf(projectedAll))).toHaveLength(1);
  });

  it("a projected ellipse or spline is no neighbour: the corner maths knows only lines and whole circles", () => {
    // The rounding ends at (100, 10) tangent to the vertical line x = 100; an ellipse or spline that ends there is not taken as that neighbour.
    const ellipseArc: SceneCurve = { id: "@edge:e", type: "ellipseArc", construction: false, state: "full", c: [100, 30], a: 20, b: 10, angle: HALF_PI, start: -HALF_PI, end: HALF_PI, projected: true };
    const spline: SceneCurve = { id: "@edge:s", type: "spline", construction: false, state: "full", degree: 3, poles: [[100, 10], [100, 20], [100, 30], [100, 50]], knots: [0, 1], mults: [4, 4], periodic: false, projected: true };
    const base = [line("a", [10, 0], [90, 0]), arc("r", [90, 10], 10, -HALF_PI, 0)];
    expect(cornerMarks(sceneOf([...base, ellipseArc]))).toEqual([]);
    expect(cornerMarks(sceneOf([...base, spline]))).toEqual([]);
  });
});

describe("projected arcs as neighbours", () => {
  /** The rounding "round" (radius 10) between the x axis and the big circle of radius 100 around the origin; the corner is (100, 0). */
  function lineAndBig(bigId: string, extra: object): SceneCurve[] {
    const cx = Math.sqrt(90 * 90 - 10 * 10);
    const tCircle: UV = [cx * (100 / 90), 10 * (100 / 90)];
    const mid = Math.atan2(tCircle[1], tCircle[0]);
    return [
      line("axis", [20, 0], [cx, 0]),
      arc("round", [cx, 10], 10, -HALF_PI, Math.atan2(tCircle[1] - 10, tCircle[0] - cx)),
      arc(bigId, [0, 0], 100, mid, mid + 1, extra),
    ];
  }

  it("a projected arc next to an own rounding gives the corner, bound to the projected arc", () => {
    const [m] = cornerMarks(sceneOf(lineAndBig("@edge:big", { projected: true })));
    expect(m!.u).toBeCloseTo(100, 6);
    expect(m!.v).toBeCloseTo(0, 6);
    expect(m!.curves).toEqual(["axis", "@edge:big"]);
    expect(m!.arc).toBe("round");
  });

  it("an own arc as the neighbour gives the same corner as the projected one", () => {
    const own = cornerMarks(sceneOf(lineAndBig("big", {})))[0]!;
    const projected = cornerMarks(sceneOf(lineAndBig("@edge:big", { projected: true })))[0]!;
    expect([projected.u, projected.v]).toEqual([own.u, own.v]);
  });

  it("an own rounding between a projected line and a projected arc gives a corner too, and the pointer is offered it", () => {
    const curves = lineAndBig("@edge:big", { projected: true }).map((c) => (c.id === "axis" ? { ...c, id: "@edge:axis", projected: true } : c));
    const [m] = cornerMarks(sceneOf(curves));
    expect(m!.curves).toEqual(["@edge:axis", "@edge:big"]);
    const [x, y] = px(100, 0);
    expect(snapCorner({ scene: sceneOf(curves), projector: projector() }, x, y)).toMatchObject({ u: 100, v: 0, active: true, curves: ["@edge:axis", "@edge:big"] });
  });

  it("two projected arcs around an own rounding (arc and arc) give the crossing of both whole circles", () => {
    // Two circles of radius 10 around (0, 0) and (16, 0) cross at (8, 6); a rounding of radius 2 touches both from outside, beside that crossing.
    const dA = 12, dB = 12; // distance of the rounding's centre from each circle centre (10 + 2)
    const cx = 8, cy = Math.sqrt(dA * dA - cx * cx); // the point 12 from both (0, 0) and (16, 0)
    const tA: UV = [(cx * 10) / dA, (cy * 10) / dA];
    const tB: UV = [16 + ((cx - 16) * 10) / dB, (cy * 10) / dB];
    const centre: UV = [cx, cy];
    const toA = Math.atan2(tA[1] - cy, tA[0] - cx), toB = Math.atan2(tB[1] - cy, tB[0] - cx);
    // The rounding runs counter-clockwise from the touching point on B to the one on A through the side facing the crossing (down).
    const curves = [
      arc("@edge:a", [0, 0], 10, 0.3, 0.6, { projected: true }),
      arc("round", centre, 2, toB, toA),
      arc("@edge:b", [16, 0], 10, Math.PI - 0.6, Math.PI - 0.3, { projected: true }),
    ];
    // The arcs' ends are not at the touching points here, so no joint: the rule needs a real meeting place.
    expect(cornerMarks(sceneOf(curves))).toEqual([]);
    const meet = [
      arc("@edge:a", [0, 0], 10, Math.atan2(tA[1], tA[0]), Math.atan2(tA[1], tA[0]) - 0.3, { projected: true }),
      arc("round", centre, 2, toB, toA),
      arc("@edge:b", [16, 0], 10, Math.atan2(tB[1], tB[0] - 16) + 0.3, Math.atan2(tB[1], tB[0] - 16), { projected: true }),
    ];
    const marks = cornerMarks(sceneOf(meet));
    expect(marks).toHaveLength(1);
    expect(marks[0]!.curves).toEqual(["@edge:b", "@edge:a"]);
    expect(marks[0]!.u).toBeCloseTo(8, 6);
    expect(Math.abs(marks[0]!.v)).toBeCloseTo(6, 6);
  });
});

describe("a line and an arc, two arcs", () => {
  it("a rounding between a line and a larger arc: the corner is the crossing of the line with the whole circle, the one beside the rounding", () => {
    // Circle of radius 100 around the origin and the x axis; a rounding of radius 10 inside both: centre at (sqrt(90^2 - 10^2), 10).
    const cx = Math.sqrt(90 * 90 - 10 * 10);
    const tCircle: UV = [cx * (100 / 90), 10 * (100 / 90)];
    const mid = Math.atan2(tCircle[1], tCircle[0]);
    const curves = [
      line("axis", [20, 0], [cx, 0]),
      arc("round", [cx, 10], 10, -HALF_PI, Math.atan2(tCircle[1] - 10, tCircle[0] - cx)),
      arc("big", [0, 0], 100, mid, mid + 1),
    ];
    const [m] = cornerMarks(sceneOf(curves));
    expect(m!.u).toBeCloseTo(100, 6);
    expect(m!.v).toBeCloseTo(0, 6);
    expect(m!.curves).toEqual(["axis", "big"]);
  });

  it("the crossings of two circles and of a line with a circle", () => {
    expect(intersections({ kind: "circle", c: [0, 0], r: 5 }, { kind: "circle", c: [8, 0], r: 5 }, 1e-9).map((p) => [p[0], Math.abs(p[1])])).toEqual([[4, 3], [4, 3]]);
    expect(intersections({ kind: "circle", c: [0, 0], r: 5 }, { kind: "circle", c: [0, 0], r: 5 }, 1e-9)).toEqual([]);
    expect(intersections({ kind: "circle", c: [0, 0], r: 5 }, { kind: "circle", c: [20, 0], r: 5 }, 1e-9)).toEqual([]);
    expect(intersections({ kind: "line", a: [0, 5], d: [1, 0] }, { kind: "circle", c: [0, 0], r: 5 }, 1e-9)).toEqual([[0, 5]]);
    expect(intersections({ kind: "line", a: [0, 0], d: [1, 0] }, { kind: "line", a: [0, 3], d: [1, 0] }, 1e-9)).toEqual([]);
  });
});

describe("what the pointer is offered", () => {
  const ctx = (curves: SceneCurve[], points: ScenePoint[] = []) => ({ scene: sceneOf(curves, points), projector: projector() });

  it("a corner within the reveal distance is shown quietly, within the snap distance it is the one a click takes", () => {
    const c = ctx(roundedRectangle());
    const [cx, cy] = px(100, 0);
    expect(snapCorner(c, cx, cy)).toMatchObject({ u: 100, v: 0, active: true });
    expect(snapCorner(c, cx + FRACTION_SNAP_PX - 1, cy)).toMatchObject({ active: true });
    expect(snapCorner(c, cx + FRACTION_SNAP_PX + 2, cy)).toMatchObject({ u: 100, v: 0, active: false });
    expect(snapCorner(c, cx + FRACTION_REVEAL_PX + 2, cy)).toBeNull();
  });

  it("the distances are pixels: the same pointer offset gives the same answer at every zoom", () => {
    for (const scale of [2, 10, 80]) {
      const zoomed: SketchProjector = { ...projector(), toScreen: (u, v) => ({ x: u * scale, y: -v * scale }), toSketch: (x, y) => ({ u: x / scale, v: -y / scale }), pxPerMm: scale, mmPerPx: 1 / scale };
      const c = { scene: sceneOf(roundedRectangle()), projector: zoomed };
      expect(snapCorner(c, 100 * scale + FRACTION_SNAP_PX - 1, 0), `scale ${scale}`).toMatchObject({ active: true });
      expect(snapCorner(c, 100 * scale + FRACTION_SNAP_PX + 2, 0), `scale ${scale}`).toMatchObject({ active: false });
    }
  });

  it("an existing point wins: near it nothing is offered, and a corner that has a point (a chamfer's, a held fillet's) is not offered at all", () => {
    const corner = point("p9", 100, 0);
    const c = ctx(roundedRectangle(), [corner]);
    const [cx, cy] = px(100, 0);
    expect(snapCorner(c, cx, cy)).toBeNull();
    expect(snapCorner(c, cx + 5, cy - 3)).toBeNull();
    // Further than the tolerance from the point, the other corners still show.
    const [tx, ty] = px(100, 60);
    expect(snapCorner(c, tx, ty)).toMatchObject({ u: 100, v: 60 });
    // The corner that would lie within the tolerance of an existing point is not shown from further away either.
    const near = ctx(roundedRectangle(), [point("p8", 100.5, 0)]);
    expect(snapCorner(near, cx + 20, cy)).toBeNull();
  });

  it("the origin wins too", () => {
    const [ox, oy] = px(0, 0);
    expect(snapCorner(ctx(roundedRectangle()), ox, oy)).toBeNull();
    expect(snapCorner(ctx(roundedRectangle()), ox + 15, oy - 15)).toBeNull();
  });

  it("hidden helper geometry is not considered: a construction rounding or construction neighbour gives no corner", () => {
    const curves = roundedRectangle().map((c) => (c.id === "br" ? { ...c, construction: true } : c));
    const scene = sceneOf(curves);
    const shown = filterScene(scene, { curves: new Set(["br"]), points: new Set() });
    expect(cornerMarks(shown).map((m) => m.arc).sort()).toEqual(["bl", "tl", "tr"]);
    const noNeighbour = filterScene(sceneOf(roundedRectangle()), { curves: new Set(["right"]), points: new Set() });
    expect(cornerMarks(noNeighbour).map((m) => m.arc).sort()).toEqual(["bl", "tl"]);
    const [x, y] = px(100, 0);
    expect(snapCorner({ scene: shown, projector: projector() }, x, y)).toBeNull();
  });
});
