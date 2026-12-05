// Deleting elements of a sketch: the rules for every kind of element (curves fall with their points, points that only fallen curves used go
// too, constraints fall with their references), the hooks a kind can bring, and that no empty list is left behind.
import { describe, expect, it } from "vitest";
import { curveElements, elementIds, patternRefs } from "../../../app/src/document/sketch-elements.ts";
import type { SketchData, SketchPattern, SketchSpline } from "../../../app/src/document/types.ts";
import { defaultFate, removeElements, type RemovalHooks } from "../../../app/src/model/sketch-removal.ts";
import { collectNormalizers, collectRemovalHooks } from "../../../app/src/model/sketch-shape-registry.ts";
import type { ShapeModule } from "../../../app/src/model/sketch-shape.ts";

const q = (value: number) => ({ value, unit: "mm" as const });
const p = (id: string, x = 0, y = 0) => ({ id, x, y });

/** One of every kind of curve, each on points of its own, plus a loose point and two constraints. */
function sketch(): SketchData {
  return {
    points: [
      p("p1"), p("p2", 10), // line
      p("p3", 0, 20), // circle centre
      p("p4", 20), p("p5", 25, 5), p("p6", 20, 10), // arc: centre, start, end
      p("p7", 40), p("p8", 50), p("p9", 40, 5), // ellipse
      p("p10", 60), p("p11", 62, 4), p("p12", 64, 0), // spline poles
      p("p13", 70), p("p14", 72, 5), p("p15", 75, 0), // conic
      p("p16", 80), p("p17", 90), // text
      p("p18", 100), // loose
    ],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    circles: [{ id: "c1", center: "p3", radius: 4, construction: false }],
    arcs: [{ id: "r1", center: "p4", start: "p5", end: "p6", construction: false }],
    ellipses: [{ id: "e1", center: "p7", majorEnd: "p8", minorEnd: "p9", construction: false }],
    splines: [{ id: "n1", degree: 2, poles: ["p10", "p11", "p12"], knots: [0, 1], mults: [3, 3], construction: false }],
    conics: [{ id: "o1", start: "p13", apex: "p14", end: "p15", rho: q(0.5), construction: false }],
    texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: q(5), anchor: "p16", direction: "p17", advance: 10, contours: [{ path: [0, 0, 0, 1, 1, 1, 1, 0, 0] }], construction: false }],
    constraints: [
      { id: "k1", kind: "horizontal", refs: ["l1"] },
      { id: "k2", kind: "concentric", refs: ["c1", "r1"] },
      { id: "k3", kind: "coincident", refs: ["p18", "@origin"] },
      { id: "d1", kind: "radius", refs: ["r1"], value: q(5), driving: true, label: { x: 0, y: 0 } },
    ],
    steps: [
      { id: "s1", kind: "line", members: ["p1", "p2", "l1", "k1"], number: 1 },
      { id: "s2", kind: "circle", members: ["p3", "c1"], number: 1 },
      { id: "s3", kind: "arc", members: ["p4", "p5", "p6", "r1", "d1"], number: 1 },
      { id: "s4", kind: "ellipse", members: ["p7", "p8", "p9", "e1"], number: 1 },
      { id: "s5", kind: "spline", members: ["p10", "p11", "p12", "n1"], number: 1 },
      { id: "s6", kind: "conic", members: ["p13", "p14", "p15", "o1"], number: 1 },
      { id: "s7", kind: "text", members: ["p16", "p17", "t1"], number: 1 },
      { id: "s8", kind: "constraint", members: ["k2"] },
      { id: "s9", kind: "constraint", members: ["k3"] },
    ],
  };
}

const ids = (s: SketchData) => new Set(elementIds(s));

describe("a curve falls with its points, whatever its kind", () => {
  it.each([
    ["line", "p2", "l1", ["p1", "p2"]],
    ["circle", "p3", "c1", ["p3"]],
    ["arc", "p5", "r1", ["p4", "p5", "p6"]],
    ["ellipse", "p9", "e1", ["p7", "p8", "p9"]],
    ["spline", "p11", "n1", ["p10", "p11", "p12"]],
    ["conic", "p14", "o1", ["p13", "p14", "p15"]],
    ["text", "p17", "t1", ["p16", "p17"]],
  ])("a %s: deleting its point %s takes %s and the points only it used", (_kind, point, curve, points) => {
    const before = sketch();
    const after = removeElements(before, new Set([point]));
    expect(ids(after).has(curve)).toBe(false);
    for (const gone of points) expect(ids(after).has(gone)).toBe(false);
    // Everything else stays.
    const expectedLeft = [...ids(before)].filter((id) => ![curve, ...points].includes(id) && !before.constraints.some((c) => c.id === id && c.refs.includes(curve)));
    expect(expectedLeft.filter((id) => !ids(after).has(id))).toEqual([]);
  });

  it("deleting a curve itself takes its points as well, but a loose point nobody used stays", () => {
    const after = removeElements(sketch(), new Set(["r1"]));
    expect(ids(after).has("r1")).toBe(false);
    for (const gone of ["p4", "p5", "p6"]) expect(ids(after).has(gone)).toBe(false);
    expect(ids(after).has("p18")).toBe(true);
  });

  it("keeps a point that another curve still uses", () => {
    const s = sketch();
    // The arc's centre is also the circle's centre.
    s.circles = [{ id: "c1", center: "p4", radius: 4, construction: false }];
    s.points = s.points.filter((x) => x.id !== "p3");
    const after = removeElements(s, new Set(["r1"]));
    expect(ids(after).has("r1")).toBe(false);
    expect(ids(after).has("p4")).toBe(true);
    expect(ids(after).has("c1")).toBe(true);
    expect(ids(after).has("p5")).toBe(false);
  });
});

describe("constraints, dimensions and steps follow", () => {
  it("a constraint or dimension falls with any element it refers to, including a curve that fell", () => {
    const after = removeElements(sketch(), new Set(["p5"]));
    // The arc fell: its dimension d1 and the concentric constraint k2 with it.
    expect(after.constraints.map((c) => c.id)).toEqual(["k1", "k3"]);
  });

  it("the steps lose what is gone and a step with nothing left is dropped", () => {
    const after = removeElements(sketch(), new Set(["r1"]));
    expect(after.steps!.map((s) => s.id)).toEqual(["s1", "s2", "s4", "s5", "s6", "s7", "s9"]);
    // s8 (the concentric constraint) lost its only member; s3 lost all of its.
    const circleStep = after.steps!.find((s) => s.id === "s2");
    expect(circleStep!.members).toEqual(["p3", "c1"]);
  });

  it("a step keeps the members that stay", () => {
    const after = removeElements(sketch(), new Set(["k1"]));
    expect(after.steps!.find((s) => s.id === "s1")!.members).toEqual(["p1", "p2", "l1"]);
  });

  it("works on a sketch without steps (an older document)", () => {
    const s = sketch();
    delete s.steps;
    const after = removeElements(s, new Set(["c1"]));
    expect("steps" in after).toBe(false);
    expect(ids(after).has("c1")).toBe(false);
  });
});

describe("no empty list is left behind", () => {
  it("deleting the last arc removes the list, so the sketch is written as if it never had one", () => {
    const s = sketch();
    const after = removeElements(s, new Set(["r1"]));
    expect("arcs" in after).toBe(false);
    for (const list of ["ellipses", "splines", "conics", "texts"] as const) expect(after[list]).toHaveLength(1);
  });

  it("deleting every curve of the optional lists leaves none of those keys", () => {
    const after = removeElements(sketch(), new Set(["r1", "e1", "n1", "o1", "t1"]));
    expect(["arcs", "ellipses", "splines", "conics", "texts", "patterns"].filter((list) => list in after)).toEqual([]);
    expect(after.lines).toHaveLength(1);
  });

  it("a sketch that never had them is not given any", () => {
    const plain: SketchData = { points: [p("p1"), p("p2", 1)], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] };
    const after = removeElements(plain, new Set(["p1"]));
    expect(Object.keys(after).sort()).toEqual(["circles", "constraints", "lines", "points"]);
  });

  it("keeps the order of what stays (lists are appended to or shortened, never reordered)", () => {
    const s = sketch();
    s.lines = [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p18", construction: false },
      { id: "l3", p1: "p18", p2: "p1", construction: false },
    ];
    expect(removeElements(s, new Set(["l2"])).lines.map((l) => l.id)).toEqual(["l1", "l3"]);
  });
});

describe("a pattern, without a hook", () => {
  const pattern: SketchPattern = {
    id: "m1",
    kind: "rectangular",
    sources: ["l1"],
    count1: 2,
    direction1: { value: 0, unit: "deg" },
    spacing1: q(20),
    instances: [{ index: [1], copies: ["l2"] }],
  };
  const withPattern = (): SketchData => ({
    ...sketch(),
    lines: [...sketch().lines, { id: "l2", p1: "p10", p2: "p11", construction: false }],
    patterns: [pattern],
  });

  it("falls with a source, so it never names an element that is gone", () => {
    const after = removeElements(withPattern(), new Set(["l1"]));
    expect(after.patterns).toBeUndefined();
    expect("patterns" in after).toBe(false);
  });

  it("falls with a copy as well (a kind that suppresses the instance instead brings its own hook)", () => {
    const after = removeElements(withPattern(), new Set(["l2"]));
    expect("patterns" in after).toBe(false);
  });

  it("stays when nothing it refers to is touched", () => {
    const after = removeElements(withPattern(), new Set(["c1"]));
    expect(after.patterns).toHaveLength(1);
    expect(patternRefs(after.patterns![0]!)).toEqual(["l1", "l2"]);
  });
});

describe("hooks", () => {
  it("a hook decides for its kind: a spline that only loses a pole stays, changed, and the pole's point goes", () => {
    const dropPole: RemovalHooks = {
      spline: {
        fate(spline: SketchSpline, removed) {
          const gone = spline.poles.filter((id) => removed.has(id));
          if (gone.length === 0 || spline.poles.length - gone.length < 3) return gone.length === 0 ? "keep" : "remove";
          return { replace: { ...spline, poles: spline.poles.filter((id) => !removed.has(id)), knots: [0, 1], mults: [3, 3] } };
        },
      },
    };
    const s = sketch();
    s.points.push(p("p19", 66, 2));
    s.splines = [{ id: "n1", degree: 2, poles: ["p10", "p11", "p19", "p12"], knots: [0, 1, 2], mults: [3, 1, 3], construction: false }];
    const after = removeElements(s, new Set(["p19"]), dropPole);
    expect(after.splines).toHaveLength(1);
    expect(after.splines![0]!.poles).toEqual(["p10", "p11", "p12"]);
    expect(ids(after).has("p19")).toBe(false);
    // Without the hook the same deletion takes the whole spline.
    expect(removeElements(s, new Set(["p19"])).splines).toBeUndefined();
  });

  it("a hook can name ids that go together with the named ones, asked once on the sketch as it was; they go as if they had been named", () => {
    const asked: string[][] = [];
    const hooks: RemovalHooks = {
      circle: {
        fate: (circle, removed, points) => defaultFate(circle, removed, points),
        together(sketch, removed) {
          asked.push([...removed].sort());
          // The invented rule: when the line l1 is named, the circle c1 goes with it (its centre p3 is named, so the curve falls by the usual rule).
          return removed.has("l1") && sketch.circles.some((c) => c.id === "c1") ? ["p3"] : [];
        },
      },
    };
    const after = removeElements(sketch(), new Set(["l1"]), hooks);
    expect(asked).toEqual([["l1"]]);
    expect(ids(after).has("c1")).toBe(false);
    expect(ids(after).has("p3")).toBe(false);
    // Nothing named that is in the sketch: nothing is asked, and the very same sketch comes back. Without the line nothing goes along.
    const untouched = sketch();
    expect(removeElements(untouched, new Set(["nope"]), hooks)).toBe(untouched);
    expect(asked).toHaveLength(1);
    expect(ids(removeElements(sketch(), new Set(["p18"]), hooks)).has("c1")).toBe(true);
  });

  it("a changed element gives up the points it no longer uses, when nothing else uses them", () => {
    const hooks: RemovalHooks = {
      spline: {
        fate(spline: SketchSpline, removed) {
          // A rule of an invented kind: when the line l1 goes, the spline gives up its last pole.
          if (!removed.has("l1")) return "keep";
          return spline.poles.length === 3 ? "keep" : { replace: { ...spline, poles: spline.poles.slice(0, 3) } };
        },
      },
    };
    const s = sketch();
    s.points.push(p("p19"));
    s.splines = [{ id: "n1", degree: 2, poles: ["p10", "p11", "p12", "p19"], knots: [0, 1], mults: [3, 3], construction: false }];
    const after = removeElements(s, new Set(["l1"]), hooks);
    expect(after.splines![0]!.poles).toEqual(["p10", "p11", "p12"]);
    expect(ids(after).has("p19")).toBe(false);
  });

  it("a pattern hook can suppress an instance when its copy is deleted instead of taking the pattern", () => {
    const hooks: RemovalHooks = {
      pattern: {
        fate(pattern, removed) {
          const hit = pattern.instances.filter((i) => !i.suppressed && i.copies.some((c) => removed.has(c)));
          if (hit.length === 0) return pattern.sources.some((s) => removed.has(s)) ? "remove" : "keep";
          return { replace: { ...pattern, instances: pattern.instances.map((i) => (hit.includes(i) ? { index: i.index, copies: [], suppressed: true as const } : i)) } };
        },
      },
    };
    const s = sketch();
    s.lines.push({ id: "l2", p1: "p10", p2: "p11", construction: false });
    s.patterns = [{ id: "m1", kind: "rectangular", sources: ["l1"], count1: 2, direction1: { value: 0, unit: "deg" }, spacing1: q(20), instances: [{ index: [1], copies: ["l2"] }] }];
    const after = removeElements(s, new Set(["l2"]), hooks);
    expect(after.patterns![0]!.instances).toEqual([{ index: [1], copies: [], suppressed: true }]);
    expect(ids(after).has("l2")).toBe(false);
  });
});

describe("the list of curves", () => {
  it("names every curve with its kind and its points, list by list", () => {
    const list = curveElements(sketch()).map((c) => `${c.kind}:${c.id}:${c.points.join("+")}`);
    expect(list).toEqual([
      "line:l1:p1+p2",
      "circle:c1:p3",
      "arc:r1:p4+p5+p6",
      "ellipse:e1:p7+p8+p9",
      "spline:n1:p10+p11+p12",
      "conic:o1:p13+p14+p15",
      "text:t1:p16+p17",
    ]);
  });

  it("counts the fit points of a spline among its points", () => {
    const s = sketch();
    s.splines = [{ id: "n1", degree: 3, poles: ["p10", "p11", "p12"], knots: [0, 1], mults: [4, 4], fit: [{ point: "p10", knot: 0 }, { point: "p12", knot: 1 }], construction: false }];
    expect(curveElements(s).find((c) => c.id === "n1")!.points).toEqual(["p10", "p11", "p12", "p10", "p12"]);
  });
});

describe("what the shape modules bring", () => {
  const module = (id: string, extra: Partial<ShapeModule> = {}): ShapeModule => ({ id, step: "line", build: () => undefined, ...extra }) as unknown as ShapeModule;

  it("collects one removal hook per kind and refuses two for the same kind, naming both shapes", () => {
    const hook = { fate: () => "keep" as const };
    const hooks = collectRemovalHooks([module("spline", { removal: { spline: hook } }), module("pattern", { removal: { pattern: hook } }), module("none")]);
    expect(Object.keys(hooks).sort()).toEqual(["pattern", "spline"]);
    expect(() => collectRemovalHooks([module("a", { removal: { spline: hook } }), module("b", { removal: { spline: hook } })])).toThrow(/"a" and "b" both set a removal hook for spline/);
  });

  it("collects the normalisers of the modules, one or a list, in the order of the shape ids", () => {
    const rule = (id: string) => ({ id, run: (s: SketchData) => s });
    const found = collectNormalizers([module("b", { normalize: rule("two") }), module("a", { normalize: [rule("one"), rule("one-b")] }), module("c")]);
    expect(found.map((n) => n.id)).toEqual(["one", "one-b", "two"]);
  });
});
