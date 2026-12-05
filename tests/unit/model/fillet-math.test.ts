// The geometry of fillets, chamfers and blend curves (model/fillet-math.ts): the touch points against the numbers of the kernel test
// (the kernel's own fillet function found them for lines, arcs and an ellipse, and none for two splines), which part of each curve stays,
// the refusals with their codes, and the chamfer's lengths and angle.
import { describe, expect, it } from "vitest";
import type { CurveGeom, Pt } from "../../../app/src/model/curve-pieces.ts";
import { derivativesAt, pointAt } from "../../../app/src/model/curve-pieces.ts";
import { blendSamples, cornerAtPoint, endIds, farPicks, planBlend, planChamfer, planChamfers, planFillet, planFillets, type FilletPlan } from "../../../app/src/model/fillet-math.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";

const line = (a: Pt, b: Pt): CurveGeom => ({ kind: "line", p1: a, p2: b });
const arc = (cx: number, cy: number, r: number, from: number, sweep: number): CurveGeom => ({ kind: "arc", center: [cx, cy], radius: r, startAngle: from, sweep });
const cubic = (poles: Pt[]): CurveGeom => ({ kind: "spline", degree: 3, poles, knots: [0, 1], mults: [4, 4], periodic: false });
const near = (p: Pt, x: number, y: number, digits = 3): void => {
  expect(p[0]).toBeCloseTo(x, digits);
  expect(p[1]).toBeCloseTo(y, digits);
};
const side = (id: string, geom: CurveGeom, pick: Pt) => ({ id, geom, pick });
const refusal = (f: () => unknown): Invalid => {
  try {
    f();
  } catch (e) {
    if (e instanceof Invalid) return e;
    throw e;
  }
  throw new Error("expected a refusal");
};
const rad = (deg: number): number => (deg * Math.PI) / 180;

describe("a fillet of two lines", () => {
  const A = line([0, 0], [20, 0]);

  it("90 degrees, radius 3: the touch points (17; 0) and (20; 3), the first line keeps its start, the second its end", () => {
    const B = line([20, 0], [20, 15]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20, 15]), 3);
    near(plan.a.at, 17, 0);
    near(plan.b.at, 20, 3);
    near(plan.center, 17, 3);
    expect(plan.a).toMatchObject({ keep: "before", extended: false, newEnd: "to", goneEnd: "end" });
    expect(plan.b).toMatchObject({ keep: "after", extended: false, newEnd: "from", goneEnd: "start" });
    expect(plan.a.t).toBeCloseTo(0.85, 9);
    expect(plan.b.t).toBeCloseTo(0.2, 9);
    // The short arc, counter-clockwise from the first touch point (at -90 degrees round the centre) to the second (at 0 degrees).
    expect(plan.arcStartsAt).toBe("a");
    expect(plan.startAngle).toBeCloseTo(-Math.PI / 2, 9);
    expect(plan.sweep).toBeCloseTo(Math.PI / 2, 9);
  });

  it("30 degrees: the touch points (8.804; 0) and (10.304; 5.598)", () => {
    const B = line([20, 0], [20 + 15 * Math.cos(rad(150)), 15 * Math.sin(rad(150))]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, B.kind === "line" ? B.p2 : [0, 0]), 3);
    near(plan.a.at, 8.804, 0);
    near(plan.b.at, 10.304, 5.598);
    // Both touch points are 3 / tan(15 degrees) = 11.196 mm from the corner.
    expect(Math.hypot(plan.a.at[0] - 20, plan.a.at[1])).toBeCloseTo(3 / Math.tan(rad(15)), 6);
  });

  it("a flat corner (170 degrees)", () => {
    const B = line([20, 0], [35, 15 * Math.tan(rad(10))]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [35, 2.645]), 3);
    near(plan.a.at, 19.738, 0);
    near(plan.b.at, 20.258, 0.046);
    expect(plan.sweep).toBeCloseTo(rad(10), 9);
  });

  it("the arc runs the other way round when the corner turns the other way", () => {
    const B = line([20, 0], [20, -15]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20, -15]), 3);
    near(plan.center, 17, -3);
    expect(plan.arcStartsAt).toBe("b");
    expect(plan.startAngle).toBeCloseTo(0, 9);
  });

  it("two lines with a gap: the fillet is found on their extensions, and the touch points are on the lines", () => {
    const G = line([0, 0], [20, 0]);
    const H = line([22, 2], [22, 15]);
    const plan = planFillet(side("a", G, [0, 0]), side("b", H, [22, 15]), 3);
    near(plan.a.at, 19, 0);
    near(plan.b.at, 22, 3);
    expect(plan.a.extended).toBe(false);
    expect(plan.b.extended).toBe(false);
  });

  it("a small radius in a gap reaches beyond the end of each line: both are extended", () => {
    const G = line([0, 0], [20, 0]);
    const H = line([22, 2], [22, 15]);
    const plan = planFillet(side("a", G, [0, 0]), side("b", H, [22, 15]), 1);
    near(plan.a.at, 21, 0);
    near(plan.b.at, 22, 1);
    expect(plan.a.extended).toBe(true);
    expect(plan.b.extended).toBe(true);
    expect(plan.a.t).toBeCloseTo(1.05, 9);
  });

  it("the end each curve loses is where the corner was", () => {
    const B = line([20, 0], [20, 15]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20, 15]), 3);
    expect(plan.a.piece).toEqual({ from: { at: "start" }, to: { at: "cut", t: plan.a.t } });
    expect(plan.b.piece).toEqual({ from: { at: "cut", t: plan.b.t }, to: { at: "end" } });
  });

  it("the line given the other way round (end to start) gives the same touch points", () => {
    const B = line([20, 15], [20, 0]);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20, 15]), 3);
    near(plan.b.at, 20, 3);
    expect(plan.b.keep).toBe("before");
  });
});

describe("a fillet of lines and arcs", () => {
  it("a line and an arc that leaves its end: the circle on the side where the arc is (the kernel's choice is its mirror image, 20.270; -2.308)", () => {
    // The arc about (30, 0) with radius 10 from 90 to 180 degrees ends at (20, 0), where the line ends too.
    const A = line([0, 0], [20, 0]);
    const B = arc(30, 0, 10, Math.PI / 2, Math.PI / 2);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [30, 10]), 3);
    near(plan.a.at, 17.351, 0);
    near(plan.b.at, 20.27, 2.308);
    near(plan.center, 17.351, 3);
    expect(plan.b).toMatchObject({ keep: "before", extended: false });
    // The circle touches the arc's circle on the outside.
    expect(Math.hypot(plan.center[0] - 30, plan.center[1])).toBeCloseTo(13, 9);
  });

  it("the mirror image the kernel found (touch point 20.270; -2.308) needs the arc made longer, so it is the second choice", () => {
    const A = line([0, 0], [20, 0]);
    const B = arc(30, 0, 10, Math.PI / 2, Math.PI / 2);
    // Pointed at where the arc would run on (below the line) the mirror circle is the one nearest.
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20.27, -2.308]), 3);
    near(plan.b.at, 20.27, -2.308);
    expect(plan.b.extended).toBe(true);
    near(plan.a.at, 17.351, 0);
  });

  it("two arcs: the touch points (9.780; 7.913) and (12.087; 10.220)", () => {
    const A = arc(0, 10, 10, -Math.PI / 2, Math.PI / 2);
    const B = arc(10, 20, 10, 1.5 * Math.PI, Math.PI / 2);
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [20, 20]), 3);
    near(plan.a.at, 9.78, 7.913);
    near(plan.b.at, 12.087, 10.22);
    expect(plan.a.keep).toBe("before");
    expect(plan.b.keep).toBe("after");
  });

  it("an arc that ends short of the line is made longer to reach the touch point (the circle, extended)", () => {
    const A = line([0, 0], [20, 0]);
    // The arc about (30, 0) from 100 to 180 degrees: it ends at (20, 0) too, but the fillet's touch point lies at 166.6 degrees, inside it.
    const B = arc(30, 0, 10, rad(100), rad(80));
    const plan = planFillet(side("a", A, [0, 0]), side("b", B, [28.2, 9.8]), 3);
    expect(plan.b.extended).toBe(false);
    // With a radius so small that the touch point lies beyond the end of the arc (at 179 degrees), the arc is extended.
    const small = planFillet(side("a", A, [0, 0]), side("b", arc(30, 0, 10, rad(100), rad(60)), [28.2, 9.8]), 3);
    expect(small.b.extended).toBe(true);
  });
});

describe("a fillet of other curves", () => {
  it("a line and an elliptical arc: the touch points (22.427; 0) and (19.631; 1.911)", () => {
    const A = line([35, 0], [20, 0]);
    const B: CurveGeom = { kind: "ellipseArc", center: [0, 0], major: [20, 0], minor: [0, 10], t0: 0, t1: Math.PI / 2 };
    const plan = planFillet(side("a", A, [35, 0]), side("b", B, [0, 10]), 3);
    near(plan.a.at, 22.427, 0);
    near(plan.b.at, 19.631, 1.911);
    near(plan.center, 22.427, 3);
    expect(plan.a.keep).toBe("before");
    expect(plan.b.keep).toBe("after");
  });

  it("two splines (the kernel finds no fillet for them): a circle of the radius that touches both, found by Newton's method", () => {
    const A = cubic([[0, 0], [10, 5], [20, 0], [30, 5]]);
    const B = cubic([[30, 5], [34, 12], [36, 18], [30, 25]]);
    for (const radius of [0.5, 2]) {
      const plan = planFillet(side("a", A, [0, 0]), side("b", B, [30, 25]), radius);
      // Touch points lie on the curves and the circle is tangent to both there.
      const [pa, da] = derivativesAt(A, plan.a.t);
      const [pb, db] = derivativesAt(B, plan.b.t);
      near(pa, plan.a.at[0], plan.a.at[1], 8);
      near(pb, plan.b.at[0], plan.b.at[1], 8);
      for (const [p, d] of [[pa, da], [pb, db]] as const) {
        const r: Pt = [plan.center[0] - p[0], plan.center[1] - p[1]];
        expect(Math.hypot(r[0], r[1])).toBeCloseTo(radius, 8);
        expect(Math.abs(r[0] * d[0] + r[1] * d[1]) / (Math.hypot(r[0], r[1]) * Math.hypot(d[0], d[1]))).toBeLessThan(1e-8);
      }
      expect(plan.a).toMatchObject({ keep: "before", extended: false });
      expect(plan.b).toMatchObject({ keep: "after", extended: false });
      expect(plan.sweep).toBeGreaterThan(0);
      expect(plan.sweep).toBeLessThan(Math.PI);
    }
  });

  it("a line and a spline: the touch point on the line is where the circle stands on it", () => {
    const A = line([0, -15], [0, 0]);
    const B = cubic([[0, 0], [10, 5], [20, 0], [30, 5]]);
    const plan = planFillet(side("a", A, [0, -15]), side("b", B, [30, 5]), 2);
    // The circle lies beside the line (its centre 2 mm from it), and touches the spline.
    expect(Math.abs(plan.center[0])).toBeCloseTo(2, 8);
    expect(plan.a.at[0]).toBeCloseTo(0, 8);
    expect(plan.a.keep).toBe("before");
    expect(plan.b.keep).toBe("after");
  });

  it("a spline that is too short for the radius refuses (it cannot be made longer)", () => {
    const A = line([0, 0], [20, 0]);
    const B = cubic([[20, 0], [20, 1], [20, 2], [20, 3]]);
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", B, [20, 3]), 5)).code).toBe("filletTooLarge");
  });
});

describe("what is refused", () => {
  const A = line([0, 0], [20, 0]);
  const B = line([20, 0], [20, 15]);

  it("a radius that is no length", () => {
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", B, [20, 15]), 0)).code).toBe("dimensionNotPositive");
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", B, [20, 15]), Number.NaN)).code).toBe("dimensionNotPositive");
  });

  it("a radius too large for a short side, with the code and no change", () => {
    const short = line([5, 0], [5, 5]);
    const flat = line([0, 0], [5, 0]);
    expect(refusal(() => planFillet(side("a", flat, [0, 0]), side("b", short, [5, 5]), 20)).code).toBe("filletTooLarge");
    // The radius that just fits: 5 mm in a 5 x 5 corner.
    expect(planFillet(side("a", flat, [0, 0]), side("b", short, [5, 5]), 4.999).radius).toBeCloseTo(4.999, 9);
    expect(refusal(() => planFillet(side("a", flat, [0, 0]), side("b", short, [5, 5]), 5)).code).toBe("filletTooLarge");
  });

  it("curves that meet tangentially: filletTangent", () => {
    const tangent = arc(20, 10, 10, -Math.PI / 2, Math.PI / 2);
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", tangent, [30, 10]), 3)).code).toBe("filletTangent");
    // Two lines in one line.
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", line([20, 0], [40, 0]), [40, 0]), 3)).code).toBe("cornerNoCorner");
  });

  it("parallel lines, the same curve twice, a circle: no corner", () => {
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("b", line([0, 10], [20, 10]), [20, 10]), 3)).code).toBe("cornerNoCorner");
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("a", A, [20, 0]), 3)).code).toBe("cornerNoCorner");
    expect(refusal(() => planFillet(side("a", A, [0, 0]), side("c", { kind: "circle", center: [20, 10], radius: 5 }, [25, 10]), 3)).code).toBe("cornerNoCorner");
  });

  it("curves that cross: the part beyond the corner would go too, so the corner is refused (trim first)", () => {
    const horizontal = line([0, 0], [30, 0]);
    const vertical = line([10, -10], [10, 10]);
    expect(refusal(() => planFillet(side("a", horizontal, [30, 0]), side("b", vertical, [10, 10]), 3)).code).toBe("cornerNoCorner");
    // A line that ends on another one (a T): the same.
    const stem = line([10, 0], [10, 10]);
    expect(refusal(() => planFillet(side("a", horizontal, [30, 0]), side("b", stem, [10, 10]), 3)).code).toBe("cornerNoCorner");
  });
});

describe("several corners", () => {
  it("a rectangle: every corner sees the lines as the earlier corners left them", () => {
    const geoms = new Map<string, CurveGeom>([
      ["l1", line([0, 0], [20, 0])],
      ["l2", line([20, 0], [20, 10])],
      ["l3", line([20, 10], [0, 10])],
      ["l4", line([0, 10], [0, 0])],
    ]);
    const look = (id: string): CurveGeom | null => geoms.get(id) ?? null;
    const plans = planFillets(
      look,
      [
        { a: "l1", b: "l2", pickA: [0, 0], pickB: [20, 10] },
        { a: "l2", b: "l3", pickA: [20, 0], pickB: [0, 10] },
        { a: "l3", b: "l4", pickA: [20, 10], pickB: [0, 0] },
        { a: "l4", b: "l1", pickA: [0, 10], pickB: [20, 0] },
      ],
      3,
    );
    expect(plans.every((p) => !(p instanceof Invalid))).toBe(true);
    const ok = plans as FilletPlan[];
    near(ok[0]!.center, 17, 3);
    near(ok[1]!.center, 17, 7);
    near(ok[2]!.center, 3, 7);
    near(ok[3]!.center, 3, 3);
  });

  it("the second corner of a short line is refused when the first one used it up", () => {
    const geoms = new Map<string, CurveGeom>([
      ["l1", line([0, 0], [10, 0])],
      ["l2", line([10, 0], [10, 10])],
      ["l3", line([10, 10], [0, 10])],
    ]);
    const plans = planFillets(
      (id) => geoms.get(id) ?? null,
      [
        { a: "l1", b: "l2", pickA: [0, 0], pickB: [10, 10] },
        { a: "l2", b: "l3", pickA: [10, 0], pickB: [0, 10] },
      ],
      6,
    );
    expect(plans[0] instanceof Invalid).toBe(false);
    expect(plans[1] instanceof Invalid && plans[1].code).toBe("filletTooLarge");
  });
});

describe("the corners a point and the ends of a curve name", () => {
  const source = {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 20, y: 10 },
      { id: "q", x: 20, y: 0 },
      { id: "p9", x: 50, y: 50 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2" },
      { id: "l2", p1: "q", p2: "p3" },
    ],
  };

  it("a point where exactly two curves end is a corner, also when each has its own point at the same place", () => {
    expect(cornerAtPoint(source, "p2")).toEqual(["l1", "l2"]);
    expect(cornerAtPoint(source, "q")).toEqual(["l1", "l2"]);
    expect(cornerAtPoint(source, "p1")).toBeNull();
    expect(cornerAtPoint(source, "p9")).toBeNull();
    expect(cornerAtPoint(source, "nope")).toBeNull();
  });

  it("names the ends of an open curve and none for a closed one", () => {
    expect(endIds(source, "l1")).toEqual({ start: "p1", end: "p2" });
    expect(endIds(source, "x")).toBeNull();
    expect(endIds({ ...source, splines: [{ id: "n1", degree: 3, poles: ["a", "b"], knots: [0, 1], mults: [4, 4], periodic: true }] }, "n1")).toBeNull();
  });

  it("points at the far end of each curve when only the corner is known", () => {
    const [a, b] = farPicks(line([0, 0], [20, 0]), line([20, 0], [20, 10]));
    expect(a).toEqual([0, 0]);
    expect(b).toEqual([20, 10]);
  });
});

describe("a chamfer", () => {
  const A = line([0, 0], [20, 0]);
  const B = line([20, 0], [20, 15]);
  const result = (spec: Parameters<typeof planChamfer>[2], a = A, b = B, pa: Pt = [0, 0], pb: Pt = [20, 15]) => planChamfer(side("a", a, pa), side("b", b, pb), spec);
  const planOf = (r: ReturnType<typeof planChamfer>) => {
    if (!r.ok) throw r.error;
    return r.plan;
  };

  it("two legs, 2 and 3 from the corner: the chamfer from (18; 0) to (20; 3), as the kernel measured it from the corner", () => {
    const plan = planOf(result({ mode: "twoDist", distance: 2, distance2: 3 }));
    near(plan.a.at, 18, 0);
    near(plan.b.at, 20, 3);
    near(plan.corner, 20, 0);
    expect(plan.legA).toBe(2);
    expect(plan.legB).toBe(3);
  });

  it("equal legs", () => {
    const plan = planOf(result({ mode: "equal", distance: 4 }));
    near(plan.a.at, 16, 0);
    near(plan.b.at, 20, 4);
    expect(plan.angleRad).toBeCloseTo(Math.PI / 4, 9);
  });

  it("a leg and an angle: the angle is the one inside the triangle at the first end", () => {
    // 45 degrees at the end of a 4 mm leg in a 90 degree corner: equal legs.
    const equal = planOf(result({ mode: "distAngle", distance: 4, angleDeg: 45 }));
    near(equal.b.at, 20, 4);
    // 30 degrees: the second leg is 4 sin 30 / sin 120 = 2.309 mm.
    const thirty = planOf(result({ mode: "distAngle", distance: 4, angleDeg: 30 }));
    near(thirty.b.at, 20, 4 * Math.sin(rad(30)) / Math.sin(rad(120)));
    // The chamfer and the first line make 30 degrees at the first end.
    const [u, v]: [Pt, Pt] = [[thirty.corner[0] - thirty.a.at[0], thirty.corner[1] - thirty.a.at[1]], [thirty.b.at[0] - thirty.a.at[0], thirty.b.at[1] - thirty.a.at[1]]];
    const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]));
    expect((Math.acos(cos) * 180) / Math.PI).toBeCloseTo(30, 6);
  });

  it("a corner that is not 90 degrees", () => {
    const slanted = line([20, 0], [20 + 15 * Math.cos(rad(150)), 15 * Math.sin(rad(150))]);
    const plan = planOf(result({ mode: "equal", distance: 5 }, A, slanted, [0, 0], slanted.kind === "line" ? slanted.p2 : [0, 0]));
    near(plan.a.at, 15, 0);
    near(plan.b.at, 20 + 5 * Math.cos(rad(150)), 5 * Math.sin(rad(150)));
    expect(plan.legB).toBe(5);
  });

  it("lines that do not reach each other: the corner is where their extensions cross and the lines are made longer", () => {
    const G = line([0, 0], [18, 0]);
    const H = line([20, 2], [20, 15]);
    const plan = planOf(result({ mode: "equal", distance: 1 }, G, H, [0, 0], [20, 15]));
    near(plan.corner, 20, 0);
    near(plan.a.at, 19, 0);
    near(plan.b.at, 20, 1);
    expect(plan.a.extended).toBe(true);
    expect(plan.b.extended).toBe(true);
  });

  it("the side that stays is the side pointed at", () => {
    // The first line runs through the corner ... no: the corner is at its end, so only one side exists; the other end is refused as no corner.
    const flipped = line([20, 15], [20, 0]);
    const plan = planOf(result({ mode: "equal", distance: 4 }, A, flipped, [0, 0], [20, 15]));
    near(plan.b.at, 20, 4);
    expect(plan.b.keep).toBe("before");
  });

  it("a leg as long as the line, or longer, does not fit: the refusal names the field", () => {
    const r = result({ mode: "twoDist", distance: 2, distance2: 15 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe("chamferNoFit");
    expect(!r.ok && r.field).toBe("second");
    const first = result({ mode: "twoDist", distance: 20, distance2: 3 });
    expect(!first.ok && first.field).toBe("first");
  });

  it("an angle that leads away from the second line does not fit", () => {
    const r = result({ mode: "distAngle", distance: 4, angleDeg: 100 });
    expect(!r.ok && r.error.code).toBe("chamferNoFit");
    expect(!r.ok && r.field).toBe("angle");
  });

  it("an angle out of range, a length that is no length", () => {
    const r = result({ mode: "distAngle", distance: 4, angleDeg: 0 });
    expect(!r.ok && r.error.code).toBe("angleRange");
    const l = result({ mode: "equal", distance: -1 });
    expect(!l.ok && l.error.code).toBe("dimensionNotPositive");
  });

  it("only lines; no corner; crossing lines are refused like at the fillet", () => {
    const circle = arc(30, 0, 10, Math.PI / 2, Math.PI / 2);
    const r = result({ mode: "equal", distance: 2 }, A, circle);
    expect(!r.ok && r.error.code).toBe("chamferNotLines");
    const parallel = result({ mode: "equal", distance: 2 }, A, line([0, 10], [20, 10]));
    expect(!parallel.ok && parallel.error.code).toBe("cornerNoCorner");
    const crossing = result({ mode: "equal", distance: 2 }, line([0, 0], [30, 0]), line([10, -10], [10, 10]), [30, 0], [10, 10]);
    expect(!crossing.ok && crossing.error.code).toBe("cornerNoCorner");
  });

  it("several corners one after the other", () => {
    const geoms = new Map<string, CurveGeom>([
      ["l1", line([0, 0], [20, 0])],
      ["l2", line([20, 0], [20, 10])],
      ["l3", line([20, 10], [0, 10])],
    ]);
    const plans = planChamfers(
      (id) => geoms.get(id) ?? null,
      [
        { a: "l1", b: "l2", pickA: [0, 0], pickB: [20, 10] },
        { a: "l2", b: "l3", pickA: [20, 0], pickB: [0, 10] },
      ],
      { mode: "equal", distance: 3 },
    );
    expect(plans.every((p) => p.ok)).toBe(true);
    const [first, second] = plans;
    if (first?.ok && second?.ok) {
      near(first.plan.b.at, 20, 3);
      near(second.plan.a.at, 20, 7);
    }
  });
});

describe("a blend curve", () => {
  it("poles on the tangents at a third of the distance of the ends", () => {
    const A = line([0, 0], [10, 0]);
    const B = line([20, 10], [30, 10]);
    const plan = planBlend({ geom: A, end: "end" }, { geom: B, end: "start" });
    const chord = Math.hypot(10, 10);
    near(plan.poles[0], 10, 0);
    near(plan.poles[1], 10 + chord / 3, 0);
    near(plan.poles[2], 20 - chord / 3, 10);
    near(plan.poles[3], 20, 10);
    expect(plan.outA).toEqual([1, 0]);
    expect(plan.outB[0]).toBeCloseTo(-1, 12);
    expect(plan.outB[1]).toBeCloseTo(0, 12);
  });

  it("leaves a curve at its start the other way", () => {
    const A = line([10, 0], [0, 0]);
    const B = line([20, 10], [30, 10]);
    const plan = planBlend({ geom: A, end: "start" }, { geom: B, end: "start" });
    near(plan.poles[0], 10, 0);
    // The line runs from (10, 0) to (0, 0): going on past its start means to +x.
    expect(plan.outA[0]).toBeCloseTo(1, 12);
  });

  it("the curve starts and ends smoothly: the first pole lies on the curve's own tangent at its end, the last on the other curve's", () => {
    const A = cubic([[0, 0], [5, 0], [10, 5], [15, 5]]);
    const B = line([30, 20], [40, 20]);
    const plan = planBlend({ geom: A, end: "end" }, { geom: B, end: "start" });
    const own = derivativesAt(A, 1)[1];
    const first: Pt = [plan.poles[1][0] - plan.poles[0][0], plan.poles[1][1] - plan.poles[0][1]];
    // Parallel to the tangent, and the same way (going on past the end).
    expect(Math.abs(first[0] * own[1] - first[1] * own[0]) / (Math.hypot(first[0], first[1]) * Math.hypot(own[0], own[1]))).toBeLessThan(1e-12);
    expect(first[0] * own[0] + first[1] * own[1]).toBeGreaterThan(0);
    const last: Pt = [plan.poles[2][0] - plan.poles[3][0], plan.poles[2][1] - plan.poles[3][1]];
    expect(last[0]).toBeLessThan(0);
    expect(last[1]).toBeCloseTo(0, 12);
    const samples = blendSamples(plan, 100);
    near(samples[0]!, pointAt(A, 1)[0], pointAt(A, 1)[1], 9);
    near(samples.at(-1)!, 30, 20, 9);
  });

  it("two ends at one place: pointsSame", () => {
    const A = line([0, 0], [10, 0]);
    const B = line([10, 0], [10, 10]);
    expect(refusal(() => planBlend({ geom: A, end: "end" }, { geom: B, end: "start" })).code).toBe("pointsSame");
  });
});
