// The pure parts of the modification seam (model/sketch-modify.ts): how references are rewritten, how an element is replaced in its place, how
// "nothing changed" is told, and the registry of modification modules. The editor's modify() that uses them is tested in
// sketch-modify-editor.test.ts.
import { describe, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { buildModifyRegistry, modifyIds, modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { elementIdsOf, replaceElement, rewriteRefs, sameElements, type ModifyModule } from "../../../app/src/model/sketch-modify.ts";

const q = (value: number) => ({ value, unit: "mm" as const });

/** A circle with a dimension and a constraint on it, an arc, an ellipse arc, a spline, a conic, a text and a pattern of the circle. */
function sketch(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 0, y: 10 },
      { id: "p4", x: 20, y: 0 },
      { id: "p5", x: 0, y: 5 },
      { id: "p6", x: 5, y: 5 },
    ],
    lines: [{ id: "l1", p1: "p2", p2: "p3", construction: false }],
    circles: [{ id: "c1", center: "p1", radius: 10, construction: false }],
    arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
    ellipseArcs: [{ id: "u1", center: "p1", majorEnd: "p4", minorEnd: "p5", start: "p2", end: "p3", construction: false }],
    splines: [{ id: "n1", degree: 2, poles: ["p1", "p2", "p3"], knots: [0, 1], mults: [3, 3], fit: [{ point: "p2", knot: 0 }, { point: "p3", knot: 1 }], construction: false }],
    conics: [{ id: "o1", start: "p2", apex: "p6", end: "p3", rho: { value: 0.5 }, construction: false }],
    texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: q(5), anchor: "p1", direction: "p2", advance: 10, contours: [], construction: false }],
    patterns: [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: 2, spacing1: q(5), instances: [{ index: [1], copies: ["c2"] }] }],
    constraints: [
      { id: "k1", kind: "coincident", refs: ["p1", "p2"] },
      { id: "d1", kind: "radius", refs: ["c1"], value: q(10), driving: true, label: { x: 1, y: 0 }, number: 0 },
      { id: "k2", kind: "tangent", refs: ["c1", "l1", "p2"] },
    ],
    steps: [
      { id: "s1", kind: "circle", members: ["c1", "p1"], number: 1 },
      { id: "s2", kind: "dimension", members: ["d1"] },
    ],
  };
}

describe("rewriteRefs", () => {
  it("points every reference to a key at its value: constraints, dimensions, curves, patterns and steps", () => {
    const out = rewriteRefs(sketch(), new Map([["c1", "r9"], ["p2", "p7"]]));
    expect(out.constraints.find((c) => c.id === "d1")!.refs).toEqual(["r9"]);
    expect(out.constraints.find((c) => c.id === "k1")!.refs).toEqual(["p1", "p7"]);
    expect(out.constraints.find((c) => c.id === "k2")!.refs).toEqual(["r9", "l1", "p7"]);
    expect(out.lines[0]).toMatchObject({ p1: "p7", p2: "p3" });
    expect(out.arcs![0]).toMatchObject({ center: "p1", start: "p7", end: "p3" });
    expect(out.ellipseArcs![0]).toMatchObject({ center: "p1", majorEnd: "p4", minorEnd: "p5", start: "p7", end: "p3" });
    expect(out.splines![0]).toMatchObject({ poles: ["p1", "p7", "p3"], fit: [{ point: "p7", knot: 0 }, { point: "p3", knot: 1 }] });
    expect(out.conics![0]).toMatchObject({ start: "p7", apex: "p6", end: "p3" });
    expect(out.texts![0]).toMatchObject({ anchor: "p1", direction: "p7" });
    expect(out.patterns![0]).toMatchObject({ sources: ["r9"] });
    expect(out.steps![0]).toMatchObject({ members: ["r9", "p1"] });
    // The elements named as keys are not touched.
    expect(out.circles).toEqual(sketch().circles);
  });

  it("rewrites the centre and the copies of a pattern", () => {
    const s = sketch();
    s.patterns = [{ id: "m1", kind: "circular", sources: ["l1"], center: "p1", count1: 3, instances: [{ index: [1], copies: ["l2"] }, { index: [2], suppressed: true, copies: [] }] }];
    const out = rewriteRefs(s, { p1: "p9", l2: "l8" });
    expect(out.patterns![0]).toMatchObject({ center: "p9", instances: [{ index: [1], copies: ["l8"] }, { index: [2], suppressed: true, copies: [] }] });
  });

  it("changes only what refers to a key: unchanged elements stay the very same objects, and nothing to do gives the same sketch back", () => {
    const s = sketch();
    expect(rewriteRefs(s, new Map())).toBe(s);
    expect(rewriteRefs(s, new Map([["p99", "p98"]]))).toBe(s);
    const out = rewriteRefs(s, new Map([["p5", "p6"]]));
    expect(out.ellipseArcs![0]).not.toBe(s.ellipseArcs![0]);
    expect(out.lines[0]).toBe(s.lines[0]);
    expect(out.circles[0]).toBe(s.circles[0]);
    expect(out.constraints[0]).toBe(s.constraints[0]);
    expect(out.splines).toBe(s.splines);
  });

  it("does not change the input sketch", () => {
    const s = sketch();
    const before = JSON.stringify(s);
    rewriteRefs(s, new Map([["c1", "r9"], ["p2", "p7"]]));
    expect(JSON.stringify(s)).toBe(before);
  });

  it("accepts the map as a plain object too", () => {
    expect(rewriteRefs(sketch(), { c1: "r9" }).constraints.find((c) => c.id === "d1")!.refs).toEqual(["r9"]);
  });
});

describe("replaceElement", () => {
  it("puts the element in the place of the one with its id, in every kind of list", () => {
    const s = sketch();
    expect(replaceElement(s, { id: "p3", x: 1, y: 2 })!.points[2]).toEqual({ id: "p3", x: 1, y: 2 });
    expect(replaceElement(s, { id: "l1", p1: "p1", p2: "p3", construction: true })!.lines[0]).toMatchObject({ p1: "p1", construction: true });
    expect(replaceElement(s, { id: "c1", center: "p2", radius: 3, construction: false })!.circles[0]).toMatchObject({ center: "p2", radius: 3 });
    expect(replaceElement(s, { id: "u1", center: "p1", majorEnd: "p4", minorEnd: "p5", start: "p3", end: "p2", construction: false })!.ellipseArcs![0]).toMatchObject({ start: "p3", end: "p2" });
    expect(replaceElement(s, { id: "k1", kind: "coincident", refs: ["p1", "p3"] })!.constraints[0]!.refs).toEqual(["p1", "p3"]);
    expect(replaceElement(s, { ...s.patterns![0]!, count1: 4 })!.patterns![0]!.count1).toBe(4);
  });

  it("keeps the place in the list and every other element as it is", () => {
    const s = sketch();
    const out = replaceElement(s, { id: "p2", x: 99, y: 0 })!;
    expect(out.points.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(out.points[0]).toBe(s.points[0]);
    expect(out.lines).toBe(s.lines);
    expect(s.points[1]).toEqual({ id: "p2", x: 10, y: 0 });
  });

  it("answers null for an id the sketch does not have", () => {
    expect(replaceElement(sketch(), { id: "p99", x: 0, y: 0 })).toBeNull();
  });
});

describe("sameElements and elementIdsOf", () => {
  it("tells a sketch that holds the very same elements from one that does not, whatever its steps say", () => {
    const s = sketch();
    expect(sameElements(s, { ...s, steps: [] })).toBe(true);
    expect(sameElements(s, rewriteRefs(s, new Map([["p99", "p98"]])))).toBe(true);
    expect(sameElements(s, replaceElement(s, { id: "p2", x: 11, y: 0 })!)).toBe(false);
    expect(sameElements(s, { ...s, points: s.points.slice(1) })).toBe(false);
    expect(sameElements(s, { ...s, ellipseArcs: [] })).toBe(false);
  });

  it("lists the ids of points, curves (the elliptical arcs too), patterns and constraints", () => {
    expect([...elementIdsOf(sketch())].sort((a, b) => (a < b ? -1 : 1))).toEqual(["c1", "d1", "k1", "k2", "l1", "m1", "n1", "o1", "p1", "p2", "p3", "p4", "p5", "p6", "r1", "t1", "u1"]);
  });
});

describe("the registry of modification modules", () => {
  const module = (id: string): ModifyModule => ({ id, apply: () => undefined }) as unknown as ModifyModule;

  it("is sorted by id and finds a module by its id", () => {
    const registry = buildModifyRegistry([module("trim"), module("extend"), module("break")]);
    expect([...registry.keys()]).toEqual(["break", "extend", "trim"]);
    expect(registry.get("extend")!.id).toBe("extend");
  });

  it("refuses an id used twice, naming it", () => {
    expect(() => buildModifyRegistry([module("trim"), module("trim")])).toThrow('The sketch modification "trim" is registered twice.');
  });

  it("lists the modules of sketch-modify/ sorted by id (none while no package has put one there) and answers undefined for an id nobody registered", () => {
    expect(modifyIds).toEqual([...modifyIds].sort((a, b) => (a < b ? -1 : 1)));
    expect(modifyModule("no-such-modification")).toBeUndefined();
  });
});
