// "Set constraints automatically" for a whole sketch (model/auto-constrain.ts): the pure rules. What counts as the same place and the same
// direction (fixed tolerances: 0.05 mm and 0.5 degrees, just inside and just outside), the order of priority, that nothing is proposed twice or
// against what the sketch says already, a chain instead of all pairs for parallel lines, and that no rule touches equal, symmetric, fix or dimensions.
import { describe, expect, it } from "vitest";
import {
  AUTO_ANGLE_TOLERANCE_DEG,
  AUTO_POINT_TOLERANCE_MM,
  proposeAutoConstraints,
  type AutoSketch,
} from "../../../app/src/model/auto-constrain.ts";

type P = [id: string, x: number, y: number];
const sketch = (parts: { points?: P[]; lines?: [string, string, string][]; constraints?: [string, string[]][] } & Partial<Omit<AutoSketch, "points" | "lines" | "constraints">>): AutoSketch => {
  const { points = [], lines = [], constraints = [], ...rest } = parts;
  return {
    points: points.map(([id, x, y]) => ({ id, x, y })),
    lines: lines.map(([id, p1, p2]) => ({ id, p1, p2 })),
    circles: [],
    ...rest,
    constraints: constraints.map(([kind, refs]) => ({ kind, refs })),
  };
};
/** A sketch built above with more constraints that are "there already". */
const plus = (s: AutoSketch, constraints: [string, string[]][]): AutoSketch => ({ ...s, constraints: [...s.constraints, ...constraints.map(([kind, refs]) => ({ kind, refs }))] });
const kinds = (s: AutoSketch) => proposeAutoConstraints(s).map((p) => p.kind);
const of = (s: AutoSketch, kind: string) => proposeAutoConstraints(s).filter((p) => p.kind === kind);
/** A point at `length` from (x, y) in the direction of `deg` degrees. */
const along = (x: number, y: number, length: number, deg: number): [number, number] => [x + length * Math.cos((deg * Math.PI) / 180), y + length * Math.sin((deg * Math.PI) / 180)];

describe("the tolerances are fixed numbers", () => {
  it("are 0.05 mm and 0.5 degrees, and the function takes the sketch and nothing else (no zoom)", () => {
    expect([AUTO_POINT_TOLERANCE_MM, AUTO_ANGLE_TOLERANCE_DEG]).toEqual([0.05, 0.5]);
    expect(proposeAutoConstraints.length).toBe(1);
  });
});

describe("coincident", () => {
  const ends = (gap: number) =>
    sketch({
      points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 10 + gap, 5], ["p4", 20, 15]],
      lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]],
    });

  it("joins two end points 0.049 mm apart and not two that are 0.051 mm apart", () => {
    expect(of(ends(0.049), "coincident")).toEqual([{ kind: "coincident", refs: ["p2", "p3"] }]);
    expect(of(ends(0.051), "coincident")).toEqual([]);
  });

  it("does not join points that already are one point, or joined by a constraint, or the two ends of one line", () => {
    expect(of(sketch({ points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 20, 15]], lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"]] }), "coincident")).toEqual([]);
    expect(of(plus(ends(0.01), [["coincident", ["p3", "p2"]]]), "coincident")).toEqual([]);
    expect(of(sketch({ points: [["p1", 0, 0], ["p2", 0.02, 0]], lines: [["l1", "p1", "p2"]] }), "coincident")).toEqual([]);
  });

  it("makes a chain for three points at one place: two constraints, never the third pair", () => {
    const s = sketch({
      points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 10.01, 5], ["p4", 10, 5.02], ["p5", 20, 9], ["p6", 30, 9], ["p7", 40, 0]],
      lines: [["l1", "p1", "p2"], ["l2", "p3", "p5"], ["l3", "p4", "p6"]],
    });
    expect(of(s, "coincident")).toEqual([
      { kind: "coincident", refs: ["p2", "p3"] },
      { kind: "coincident", refs: ["p2", "p4"] },
    ]);
  });

  it("leaves a centre point out (a circle centred on a line end is common) and takes a free point", () => {
    const withCircle = sketch({ points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 10.01, 5]], lines: [["l1", "p1", "p2"]], circles: [{ id: "c1", center: "p3", radius: 4 }] });
    expect(of(withCircle, "coincident")).toEqual([]);
    const free = sketch({ points: [["p1", 0, 0], ["p2", 10, 5], ["p3", 10.01, 5]], lines: [["l1", "p1", "p2"]] });
    expect(of(free, "coincident")).toEqual([{ kind: "coincident", refs: ["p2", "p3"] }]);
  });
});

describe("pointOnCurve", () => {
  const tee = (offset: number) =>
    sketch({
      points: [["p1", 0, 0], ["p2", 100, 0], ["p3", 50, offset], ["p4", 50, 40]],
      lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]],
    });

  it("puts an end point that lies within 0.049 mm of a line on it, and not one 0.051 mm away", () => {
    expect(of(tee(0.049), "pointOnCurve")).toEqual([{ kind: "pointOnCurve", refs: ["p3", "l1"] }]);
    expect(of(tee(0.051), "pointOnCurve")).toEqual([]);
  });

  it("leaves the ends of the curve to the coincident rule, and the line's own points alone", () => {
    const nearEnd = sketch({ points: [["p1", 0, 0], ["p2", 100, 0], ["p3", 100.01, 0.01], ["p4", 100, 40]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
    expect(kinds(nearEnd).filter((k) => k !== "vertical" && k !== "horizontal")).toEqual(["coincident"]);
    expect(of(tee(0), "pointOnCurve").map((p) => p.refs[1])).toEqual(["l1"]);
  });

  it("proposes it once for points that are joined at the same place, and not at all when a constraint says it", () => {
    const s = sketch({
      points: [["p1", 0, 0], ["p2", 100, 0], ["p3", 50, 0.02], ["p4", 50, 40], ["p5", 50.01, 0], ["p6", 80, -30]],
      lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"], ["l3", "p5", "p6"]],
    });
    expect(of(s, "pointOnCurve")).toEqual([{ kind: "pointOnCurve", refs: ["p3", "l1"] }]);
    expect(of(plus(tee(0.01), [["pointOnCurve", ["p3", "l1"]]]), "pointOnCurve")).toEqual([]);
  });

  it("works for a circle, an arc (only on the arc itself) and an ellipse", () => {
    const circle = sketch({ points: [["p1", 0, 0], ["p2", 10.02, 0], ["p3", 30, 0]], lines: [["l1", "p2", "p3"]], circles: [{ id: "c1", center: "p1", radius: 10 }] });
    expect(of(circle, "pointOnCurve")).toEqual([{ kind: "pointOnCurve", refs: ["p2", "c1"] }]);
    const quarter = {
      points: [["a", 0, 0], ["s", 10, 0], ["e", 0, 10], ["in", 7.0711, 7.0711], ["out", 7.0711, -7.0711], ["x", 12, 0]] as P[],
      lines: [["l1", "in", "x"], ["l2", "out", "x"]] as [string, string, string][],
      arcs: [{ id: "r1", center: "a", start: "s", end: "e" }],
    };
    expect(of(sketch(quarter), "pointOnCurve")).toEqual([{ kind: "pointOnCurve", refs: ["in", "r1"] }]);
    const ellipse = sketch({
      points: [["c", 0, 0], ["m", 20, 0], ["n", 0, 10], ["q", 0, 10.03], ["z", 0, 30]],
      lines: [["l1", "q", "z"]],
      ellipses: [{ id: "e1", center: "c", majorEnd: "m", minorEnd: "n" }],
    });
    expect(of(ellipse, "pointOnCurve")).toEqual([{ kind: "pointOnCurve", refs: ["q", "e1"] }]);
  });
});

describe("horizontal and vertical", () => {
  const slanted = (deg: number, from = 0) => {
    const [x, y] = along(0, 0, 100, from + deg);
    return sketch({ points: [["p1", 0, 0], ["p2", x, y]], lines: [["l1", "p1", "p2"]] });
  };

  it("takes a line within 0.49 degrees of an axis and not one at 0.51", () => {
    expect(of(slanted(0.49), "horizontal")).toEqual([{ kind: "horizontal", refs: ["l1"] }]);
    expect(of(slanted(0.51), "horizontal")).toEqual([]);
    expect(of(slanted(-0.49), "horizontal")).toHaveLength(1);
    expect(of(slanted(180.3), "horizontal")).toHaveLength(1);
    expect(of(slanted(0.49, 90), "vertical")).toEqual([{ kind: "vertical", refs: ["l1"] }]);
    expect(of(slanted(0.51, 90), "vertical")).toEqual([]);
    expect(of(slanted(-0.49, 270), "vertical")).toHaveLength(1);
  });

  it("leaves a line that is horizontal or vertical already (also by two points) and a degenerate line alone", () => {
    expect(of(plus(slanted(0.2), [["horizontal", ["l1"]]]), "horizontal")).toEqual([]);
    expect(of(plus(slanted(0.2), [["horizontal", ["p2", "p1"]]]), "horizontal")).toEqual([]);
    expect(of(plus(slanted(0.2), [["parallel", ["l1", "@axisU"]]]), "horizontal")).toEqual([]);
    expect(kinds(sketch({ points: [["p1", 0, 0], ["p2", 0.03, 0.001]], lines: [["l1", "p1", "p2"]] }))).toEqual([]);
  });
});

describe("tangent", () => {
  /** A line ending at (10, 0) and a quarter arc that starts there and curves up to (15, 5). tilt: the line's angle against the arc's tangent there. */
  const runOn = (tilt: number, shared = false) => {
    const [sx, sy] = along(10, 0, -10, tilt);
    return sketch({
      points: [["l0", sx, sy], ["l1", 10, 0], ...(shared ? [] : [["a0", 10, 0] as P]), ["ac", 10, 5], ["a1", 15, 5]],
      lines: [["ln", "l0", "l1"]],
      arcs: [{ id: "ar", center: "ac", start: shared ? "l1" : "a0", end: "a1" }],
    });
  };

  it("proposes it where a line and an arc end at one point and run on within 0.49 degrees, not at 0.51", () => {
    expect(of(runOn(0.49), "tangent")).toEqual([{ kind: "tangent", refs: ["ln", "ar"] }]);
    expect(of(runOn(0.51), "tangent")).toEqual([]);
    expect(of(runOn(0.3, true), "tangent")).toEqual([{ kind: "tangent", refs: ["ln", "ar"] }]);
  });

  it("comes after the coincident constraint that joins the two ends, and only once for a pair", () => {
    expect(kinds(runOn(0.3))).toEqual(["coincident", "horizontal", "tangent"]);
    expect(of(plus(runOn(0.3), [["tangent", ["ar", "ln"]]]), "tangent")).toEqual([]);
    expect(of(plus(runOn(0.3), [["curvature", ["ln", "ar"]]]), "tangent")).toEqual([]);
  });

  it("is made for two arcs that run on, never for two lines, and not for curves that do not meet", () => {
    const arcs = sketch({
      points: [["c1", 0, 0], ["s1", 10, 0], ["e1", 0, 10], ["c2", 20, 0], ["s2", 10, 0], ["e2", 20, 10]],
      arcs: [{ id: "r1", center: "c1", start: "s1", end: "e1" }, { id: "r2", center: "c2", start: "s2", end: "e2" }],
    });
    expect(of(arcs, "tangent")).toEqual([{ kind: "tangent", refs: ["r1", "r2"] }]);
    const lines = sketch({ points: [["a", 0, 0], ["b", 10, 0], ["c", 20, 0]], lines: [["l1", "a", "b"], ["l2", "b", "c"]] });
    expect(of(lines, "tangent")).toEqual([]);
    const apart = sketch({
      points: [["l0", 0, 0], ["l1", 10, 0], ["ac", 30, 5], ["a0", 30, 0], ["a1", 35, 5]],
      lines: [["ln", "l0", "l1"]],
      arcs: [{ id: "ar", center: "ac", start: "a0", end: "a1" }],
    });
    expect(of(apart, "tangent")).toEqual([]);
  });
});

describe("perpendicular and parallel", () => {
  /** Two lines from one corner, the second turned by `turn` degrees against the first's right angle. */
  const corner = (turn: number, extra: { constraints?: [string, string[]][] } = {}) => {
    const [x, y] = along(0, 0, 50, 30 + 90 + turn);
    return sketch({ points: [["c", 0, 0], ["a", ...along(0, 0, 80, 30)], ["b", x, y]], lines: [["l1", "c", "a"], ["l2", "c", "b"]], ...extra });
  };

  it("takes two lines that meet at a right angle within 0.49 degrees and not at 0.51", () => {
    expect(of(corner(0.49), "perpendicular")).toEqual([{ kind: "perpendicular", refs: ["l1", "l2"] }]);
    expect(of(corner(-0.49), "perpendicular")).toHaveLength(1);
    expect(of(corner(0.51), "perpendicular")).toEqual([]);
    // Lines that cross without a shared end point are no corner.
    const apart = sketch({ points: [["a", 0, 0], ["b", 10, 0], ["c", 20, 20], ["d", 20, 30]], lines: [["l1", "a", "b"], ["l2", "c", "d"]] });
    expect(of(apart, "perpendicular")).toEqual([]);
  });

  it("proposes no perpendicular between a horizontal and a vertical line, or where two right angles say it", () => {
    const hv = sketch({ points: [["c", 0, 0], ["a", 50, 0.1], ["b", 0.1, 40]], lines: [["l1", "c", "a"], ["l2", "c", "b"]] });
    expect(kinds(hv)).toEqual(["horizontal", "vertical"]);
    expect(of(plus(corner(0), [["perpendicular", ["l2", "l1"]]]), "perpendicular")).toEqual([]);
  });

  it("a rectangle drawn free: the four corners, then the horizontal and vertical sides, nothing else", () => {
    const s = sketch({
      points: [["a1", 0, 0], ["b1", 80, 0.01], ["b2", 80.01, 0], ["c1", 80, 40], ["c2", 80, 40.02], ["d1", 0, 40], ["d2", 0.01, 40.01], ["a2", 0, 0.02]],
      lines: [["ab", "a1", "b1"], ["bc", "b2", "c1"], ["cd", "c2", "d1"], ["da", "d2", "a2"]],
    });
    expect(kinds(s)).toEqual(["coincident", "coincident", "coincident", "coincident", "horizontal", "vertical", "horizontal", "vertical"]);
  });

  it("a rectangle turned by 30 degrees: three right angles, no parallels (the fourth and the parallels follow)", () => {
    const [bx, by] = along(0, 0, 80, 30);
    const [dx, dy] = along(0, 0, 40, 120);
    const s = sketch({
      points: [["a", 0, 0], ["b", bx, by], ["c", bx + dx, by + dy], ["d", dx, dy]],
      lines: [["ab", "a", "b"], ["bc", "b", "c"], ["cd", "c", "d"], ["da", "d", "a"]],
    });
    expect(kinds(s)).toEqual(["perpendicular", "perpendicular", "perpendicular"]);
  });

  it("makes a chain of parallels per direction and not all pairs, and leaves horizontal and vertical lines out", () => {
    const line = (n: number, deg: number, y: number): [P, P] => {
      const [x, z] = along(0, y, 50, deg);
      return [[`a${n}`, 0, y], [`b${n}`, x, z]];
    };
    const [a1, b1] = line(1, 30, 0);
    const [a2, b2] = line(2, 30.3, 100);
    const [a3, b3] = line(3, 29.8, 200);
    const [a4, b4] = line(4, 60, 300);
    const [a5, b5] = line(5, 0.2, 400);
    const [a6, b6] = line(6, 0.1, 500);
    const s = sketch({
      points: [a1, b1, a2, b2, a3, b3, a4, b4, a5, b5, a6, b6],
      lines: [["l1", "a1", "b1"], ["l2", "a2", "b2"], ["l3", "a3", "b3"], ["l4", "a4", "b4"], ["l5", "a5", "b5"], ["l6", "a6", "b6"]],
    });
    // 29.8, 30.0 and 30.3 degrees: the class starts at its first line (29.8) and takes up to 0.5 degrees after it.
    expect(of(s, "parallel")).toEqual([
      { kind: "parallel", refs: ["l3", "l1"] },
      { kind: "parallel", refs: ["l1", "l2"] },
    ]);
    expect(of(s, "horizontal").map((p) => p.refs[0])).toEqual(["l5", "l6"]);
  });

  it("starts a new class where the angle leaves the tolerance of the class's first line", () => {
    const at = (n: number, deg: number): [P, P] => {
      const [x, y] = along(0, n * 100, 50, deg);
      return [[`a${n}`, 0, n * 100], [`b${n}`, x, y]];
    };
    const [a1, b1] = at(1, 30);
    const [a2, b2] = at(2, 30.4);
    const [a3, b3] = at(3, 30.8);
    const s = sketch({ points: [a1, b1, a2, b2, a3, b3], lines: [["l1", "a1", "b1"], ["l2", "a2", "b2"], ["l3", "a3", "b3"]] });
    expect(of(s, "parallel")).toEqual([{ kind: "parallel", refs: ["l1", "l2"] }]);
  });

  it("does not repeat a parallel the sketch has already, nor one that two right angles to one line give", () => {
    const [a1, b1, a2, b2] = [["a1", 0, 0], ["b1", ...along(0, 0, 50, 30)], ["a2", 0, 100], ["b2", ...along(0, 100, 50, 30.2)]] as P[];
    const base = { points: [a1!, b1!, a2!, b2!], lines: [["l1", "a1", "b1"], ["l2", "a2", "b2"]] as [string, string, string][] };
    expect(of(sketch(base), "parallel")).toHaveLength(1);
    expect(of(sketch({ ...base, constraints: [["parallel", ["l2", "l1"]]] }), "parallel")).toEqual([]);
    expect(of(sketch({ ...base, constraints: [["collinear", ["l1", "l2"]]] }), "parallel")).toEqual([]);
    // Both lines are at a right angle to a third (l3): they are parallel.
    const withThird = {
      points: [...base.points, ["a3", 200, 0] as P, ["b3", ...along(200, 0, 50, 120)] as P],
      lines: [...base.lines, ["l3", "a3", "b3"] as [string, string, string]],
    };
    expect(of(sketch({ ...withThird, constraints: [["perpendicular", ["l1", "l3"]], ["perpendicular", ["l2", "l3"]]] }), "parallel")).toEqual([]);
  });
});

describe("concentric", () => {
  const rings = (gap: number) =>
    sketch({ points: [["p1", 0, 0], ["p2", gap, 0]], circles: [{ id: "c1", center: "p1", radius: 10 }, { id: "c2", center: "p2", radius: 20 }] });

  it("takes circles whose centres are 0.049 mm apart and not 0.051 mm", () => {
    expect(of(rings(0.049), "concentric")).toEqual([{ kind: "concentric", refs: ["c1", "c2"] }]);
    expect(of(rings(0.051), "concentric")).toEqual([]);
  });

  it("is not proposed for a shared centre point, for what a constraint says, and goes in a chain for three", () => {
    const shared = sketch({ points: [["p1", 0, 0]], circles: [{ id: "c1", center: "p1", radius: 10 }, { id: "c2", center: "p1", radius: 20 }] });
    expect(of(shared, "concentric")).toEqual([]);
    expect(of(plus(rings(0.01), [["concentric", ["c2", "c1"]]]), "concentric")).toEqual([]);
    const three = sketch({
      points: [["p1", 0, 0], ["p2", 0.01, 0], ["p3", 0, 0.02]],
      circles: [{ id: "c1", center: "p1", radius: 10 }, { id: "c2", center: "p2", radius: 20 }, { id: "c3", center: "p3", radius: 30 }],
    });
    expect(of(three, "concentric")).toEqual([{ kind: "concentric", refs: ["c1", "c2"] }, { kind: "concentric", refs: ["c1", "c3"] }]);
  });

  it("an arc and a circle count, joined centre points do not need it", () => {
    const arc = sketch({
      points: [["p1", 0, 0], ["p2", 0.02, 0], ["s", 10, 0], ["e", 0, 10]],
      circles: [{ id: "c1", center: "p1", radius: 5 }],
      arcs: [{ id: "r1", center: "p2", start: "s", end: "e" }],
    });
    expect(of(arc, "concentric")).toEqual([{ kind: "concentric", refs: ["c1", "r1"] }]);
  });
});

describe("what is never proposed, and what is left alone", () => {
  it("proposes in the order of priority and only the seven kinds", () => {
    const [bx, by] = along(0, 0, 60, 30);
    const [cx, cy] = along(0, 0, 40, 120);
    const s = sketch({
      points: [
        ["a", 0, 0], ["b", bx, by], ["b2", bx + 0.01, by], ["c", bx + cx, by + cy], ["c2", bx + cx, by + cy + 0.01], ["d", cx, cy],
        ["h1", 200, 0], ["h2", 300, 0.2], ["k", 400, 0], ["k2", 400.02, 0], ["r", 10, 0],
        ["m", 100, 100], ["m2", 100.01, 100],
      ],
      lines: [["ab", "a", "b"], ["bc", "b2", "c"], ["cd", "c2", "d"], ["da", "d", "a"], ["h", "h1", "h2"]],
      circles: [{ id: "k1", center: "m", radius: 7 }, { id: "k2", center: "m2", radius: 9 }],
    });
    const order = ["coincident", "pointOnCurve", "horizontal", "vertical", "tangent", "perpendicular", "parallel", "concentric"];
    const seen = kinds(s);
    expect(new Set(seen)).toEqual(new Set(["coincident", "horizontal", "perpendicular", "concentric"]));
    expect(seen.map((k) => order.indexOf(k))).toEqual([...seen.map((k) => order.indexOf(k))].sort((x, y) => x - y));
    for (const k of seen) expect(["equal", "symmetric", "midpoint", "curvature", "fix", "polygon", "collinear"]).not.toContain(k);
  });

  it("changes nothing in the sketch it reads and gives the same answer twice", () => {
    const s = sketch({ points: [["p1", 0, 0], ["p2", 10, 0.01], ["p3", 10.02, 0]], lines: [["l1", "p1", "p2"]], constraints: [["fix", ["p1"]]] });
    const before = JSON.stringify(s);
    const first = proposeAutoConstraints(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(proposeAutoConstraints(s)).toEqual(first);
  });

  it("leaves the copies of a pattern alone (the pattern places them)", () => {
    const s = sketch({
      points: [["p1", 0, 0], ["p2", 10, 0.01], ["q1", 0, 30], ["q2", 10, 30.01]],
      lines: [["l1", "p1", "p2"], ["l2", "q1", "q2"]],
      patterns: [{ instances: [{ copies: ["l2"] }] }],
    });
    expect(of(s, "horizontal")).toEqual([{ kind: "horizontal", refs: ["l1"] }]);
  });

  it("does not stumble on references to things that are not there, nor on an empty sketch", () => {
    expect(proposeAutoConstraints(sketch({}))).toEqual([]);
    const s = sketch({
      points: [["p1", 0, 0]],
      lines: [["l1", "p1", "ghost"]],
      circles: [{ id: "c1", center: "ghost", radius: 3 }],
      constraints: [["horizontal", ["nothing"]], ["coincident", ["x"]], ["perpendicular", ["@axisU", "@axisV"]]],
    });
    expect(proposeAutoConstraints(s)).toEqual([]);
  });
});
