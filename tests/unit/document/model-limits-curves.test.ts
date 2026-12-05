// The model limits for the sketches of protocol 9: the counts are the engine's (checkSketchLimits in engine/src/model/document.cpp):
// "constraints, dimensions and pattern equations" and "points, curves and text outline segments", and the new values are held to the extent.
import { describe, expect, it } from "vitest";
import { MAX_MODEL_EXTENT_MM, MAX_SKETCH_CONSTRAINTS, MAX_SKETCH_GEOMETRY, limitFindingText, sketchLimitFindings } from "../../../app/src/document/model-limits.ts";
import type { SketchData } from "../../../app/src/document/types.ts";

const q = (value: number) => ({ value, unit: "mm" as const });
const points = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, x: i % 100, y: Math.floor(i / 100) }));
const empty = (): SketchData => ({ points: [], lines: [], circles: [], constraints: [] });

const geometry = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "sketchGeometry");
const equations = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "sketchConstraints");

describe("points, curves and text outline segments", () => {
  it("count the arcs, ellipses, splines and conics like the points and lines", () => {
    const s: SketchData = { ...empty(), points: points(9998), arcs: [], ellipses: [], splines: [], conics: [] };
    s.arcs = [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }];
    expect(geometry(s)).toEqual([]); // 9999
    s.ellipses = [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }];
    expect(geometry(s)).toEqual([]); // 10000 passes
    s.conics = [{ id: "o1", start: "p1", apex: "p2", end: "p3", rho: q(0.5), construction: false }];
    const f = geometry(s);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ actual: 10001, allowed: MAX_SKETCH_GEOMETRY, widened: true });
    expect(limitFindingText(f[0]!)).toBe("sketch has 10001 points, curves and text outline segments; a sketch may have at most 10000.");
  });

  it("count the segments of the outlines of a text (the start of an outline is no segment), not its characters", () => {
    // An outline: the start (no segment), two lines, a quadratic piece and a cubic piece are 4 segments.
    const contour = { path: [0, 0, 0, 1, 1, 0, 1, 1, 1, 2, 0.5, 1.5, 0, 1, 3, 0, 0.7, 0, 0.3, 0, 0] };
    const text = { id: "t1", text: "A", font: "Geist" as const, weight: 400, height: q(5), anchor: "p1", direction: "p2", advance: 10, contours: [contour, contour], construction: false };
    const s: SketchData = { ...empty(), points: points(9990), texts: [text] };
    // Two outlines of 4 segments: 9990 points and 8 segments are 9998 in all.
    expect(geometry(s)).toEqual([]);
    const more = { ...s, points: points(9993) };
    expect(geometry(more)[0]).toMatchObject({ actual: 10001, widened: true });
  });

  it("leave a sketch without the new lists with the old count and the old words", () => {
    const f = geometry({ ...empty(), points: points(MAX_SKETCH_GEOMETRY + 1) });
    expect(f[0]).toMatchObject({ actual: MAX_SKETCH_GEOMETRY + 1 });
    expect(f[0]!.widened).toBeUndefined();
    expect(limitFindingText(f[0]!)).toBe("sketch has 10001 points, lines and circles; a sketch may have at most 10000.");
  });

  it("a broken outline path stops the count without throwing (the engine refuses it when it reads the sketch)", () => {
    const text = { id: "t1", contours: [{ path: [0, 0, 0, 9, 9, 9, 1, 1, 1] }, { path: [0, 0] }, { path: "x" }] };
    expect(() => sketchLimitFindings({ ...empty(), texts: [text] }, "sketch")).not.toThrow();
  });
});

describe("constraints, dimensions and pattern equations", () => {
  const line = (id: string, p1: string, p2: string) => ({ id, p1, p2, construction: false });
  const patternOf = (sources: string[], instances: number, suppressed = 0) => ({
    id: "m1",
    kind: "rectangular" as const,
    sources,
    count1: instances + 1,
    spacing1: q(10),
    direction1: { value: 0, unit: "deg" as const },
    instances: Array.from({ length: instances }, (_, i) => ({ index: [i + 1], copies: [], ...(i < suppressed ? { suppressed: true as const } : {}) })),
  });

  it("count 2 equations per point of the sources per copy that is not suppressed", () => {
    // A line has 2 points, an arc 3, a point 1, a circle 1 (its centre), a spline its poles, a text 2.
    const base: SketchData = {
      ...empty(),
      points: points(6),
      lines: [line("l1", "p1", "p2")],
      circles: [{ id: "c1", center: "p3", radius: 1, construction: false }],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      splines: [{ id: "n1", degree: 2, poles: ["p1", "p2", "p3", "p4"], knots: [0, 1, 2], mults: [3, 1, 3], construction: false }],
    };
    // l1 (2) + c1 (1) + r1 (3) + n1 (4) + p5 (1) = 11 points, 3 copies: 66 equations, plus 2 constraints.
    const s: SketchData = { ...base, constraints: [{ id: "k1", kind: "horizontal", refs: ["l1"] }, { id: "k2", kind: "vertical", refs: ["l1"] }], patterns: [patternOf(["l1", "c1", "r1", "n1", "p5"], 3)] };
    // Lower the limit by counting what must be there: build a sketch that sits exactly on the limit.
    const needed = MAX_SKETCH_CONSTRAINTS - (2 + 66);
    const filler = Array.from({ length: needed }, (_, i) => ({ id: `k${i + 3}`, kind: "horizontal" as const, refs: ["l1"] }));
    expect(equations({ ...s, constraints: [...s.constraints, ...filler] })).toEqual([]);
    const over = equations({ ...s, constraints: [...s.constraints, ...filler, { id: "k99999", kind: "vertical", refs: ["l1"] }] });
    expect(over).toHaveLength(1);
    expect(over[0]).toMatchObject({ actual: MAX_SKETCH_CONSTRAINTS + 1, widened: true, path: "sketch.constraints" });
    expect(limitFindingText(over[0]!)).toBe("sketch.constraints has 10001 constraints, dimensions and pattern equations; a sketch may have at most 10000.");
  });

  it("leave out the suppressed copies and sources that are no element", () => {
    const s: SketchData = {
      ...empty(),
      points: points(4),
      lines: [line("l1", "p1", "p2")],
      // 5000 copies of a line = 20000 equations if all counted; 4999 of them suppressed leave 4.
      patterns: [patternOf(["l1", "nothing"], 5000, 4999)],
    };
    expect(equations(s)).toEqual([]);
    expect(equations({ ...s, patterns: [patternOf(["l1"], 5000, 0)] })).toHaveLength(1);
  });

  it("a sketch without patterns keeps the old count and the old words", () => {
    const constraints = Array.from({ length: MAX_SKETCH_CONSTRAINTS + 1 }, (_, i) => ({ id: `k${i}`, kind: "horizontal" as const, refs: ["l1"] }));
    const f = equations({ ...empty(), constraints });
    expect(f[0]!.widened).toBeUndefined();
    expect(limitFindingText(f[0]!)).toBe("sketch.constraints has 10001 constraints and dimensions; a sketch may have at most 10000.");
  });
});

describe("the new values are held to the model extent", () => {
  const beyond = MAX_MODEL_EXTENT_MM + 1;
  const extentFindings = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "modelExtent");

  it("spline knots, text size and outline coordinates, pattern spacings", () => {
    const spline = { id: "n1", degree: 1, poles: ["p1", "p2"], knots: [0, beyond], mults: [2, 2], construction: false };
    expect(extentFindings({ ...empty(), splines: [spline] }).map((f) => f.path)).toEqual(["sketch.splines[0].knots[1]"]);
    const text = { id: "t1", advance: beyond, height: q(beyond), contours: [{ path: [0, 0, beyond] }], construction: false };
    expect(extentFindings({ ...empty(), texts: [text] }).map((f) => f.path)).toEqual([
      "sketch.texts[0].advance",
      "sketch.texts[0].height.value",
      "sketch.texts[0].contours[0].path[2]",
    ]);
    const pattern = { id: "m1", spacing1: q(beyond), spacing2: q(5), instances: [] };
    expect(extentFindings({ ...empty(), patterns: [pattern] }).map((f) => f.path)).toEqual(["sketch.patterns[0].spacing1.value"]);
  });

  it("an angle of a pattern is no length", () => {
    const pattern = { id: "m1", direction1: { value: 99999999, unit: "deg" }, instances: [] };
    expect(extentFindings({ ...empty(), patterns: [pattern] })).toEqual([]);
  });

  it("none of these are named by the document schema, so the document check names them", () => {
    const spline = { id: "n1", knots: [beyond] };
    expect(extentFindings({ ...empty(), splines: [spline] })[0]!.inSchema).toBe(false);
  });
});
