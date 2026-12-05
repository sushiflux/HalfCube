// The counts and checks adds to the document rules, the engine's own (engine/src/model/document.cpp): an offset dimension counts once per
// reference, an elliptical arc is a curve of the geometry count and has five points as a pattern source, and the note of a parameter is at most
// MAX_PARAMETER_COMMENT_CHARS characters (Unicode code points). The favourite mark is a schema rule.
import { describe, expect, it } from "vitest";
import { MAX_SKETCH_CONSTRAINTS, MAX_SKETCH_GEOMETRY, limitFindingText, sketchLimitFindings } from "../../../app/src/document/model-limits.ts";
import type { Dimension, SketchData } from "../../../app/src/document/types.ts";
import { MAX_PARAMETER_COMMENT_CHARS, documentProblems, parameterCommentLength, serializeDocument } from "../../../app/src/document/validate.ts";
import { document } from "../../fixtures/engine/cases.ts";

const q = (value: number) => ({ value, unit: "mm" as const });
const points = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, x: i % 100, y: Math.floor(i / 100) }));
const empty = (): SketchData => ({ points: [], lines: [], circles: [], constraints: [] });
const offset = (id: string, refs: string[]): Dimension => ({ id, kind: "offset", refs, number: 0, value: q(3), driving: true, label: { x: 0, y: 0 } });

const equations = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "sketchConstraints");
const geometry = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "sketchGeometry");

describe("an offset dimension counts once per reference", () => {
  /** A sketch that sits `room` below the limit with ordinary constraints. */
  const filled = (room: number): SketchData => ({
    ...empty(),
    constraints: Array.from({ length: MAX_SKETCH_CONSTRAINTS - room }, (_, i) => ({ id: `k${i}`, kind: "horizontal" as const, refs: ["l1"] })),
  });

  it("a pair (source and copy) counts 2, a chain of three pairs 6, a single reference 1", () => {
    const s = filled(2);
    expect(equations({ ...s, constraints: [...s.constraints, offset("d1", ["l1", "l2"])] })).toEqual([]);
    expect(equations({ ...s, constraints: [...s.constraints, offset("d1", ["l1", "l2", "l3", "l4"])] })).toHaveLength(1);
    expect(equations({ ...filled(1), constraints: [...filled(1).constraints, offset("d1", ["l1"])] })).toEqual([]);
    const six = equations({ ...filled(0), constraints: [...filled(0).constraints, offset("d1", ["l1", "l2", "l3", "l4", "l5", "l6"])] });
    expect(six[0]).toMatchObject({ actual: MAX_SKETCH_CONSTRAINTS + 6, allowed: MAX_SKETCH_CONSTRAINTS, path: "sketch.constraints" });
    expect(limitFindingText(six[0]!)).toBe("sketch.constraints has 10006 constraints and dimensions; a sketch may have at most 10000.");
  });

  it("a copy that is a line or an arc counts 2 more (the normals at its ends), a circle copy does not, as the engine counts", () => {
    const geometry: SketchData = {
      ...empty(),
      points: points(6),
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p3", p2: "p4", construction: false },
      ],
      circles: [{ id: "c1", center: "p5", radius: 4, construction: false }],
      arcs: [{ id: "r1", center: "p5", start: "p6", end: "p1", construction: false }],
    };
    const room = (n: number): SketchData => ({ ...geometry, constraints: filled(n).constraints });
    // A line pair: 4 rows.
    expect(equations({ ...room(4), constraints: [...room(4).constraints, offset("d1", ["l1", "l2"])] })).toEqual([]);
    expect(equations({ ...room(3), constraints: [...room(3).constraints, offset("d1", ["l1", "l2"])] })[0]).toMatchObject({ actual: MAX_SKETCH_CONSTRAINTS + 1 });
    // An arc copy: 4 rows as well; a circle copy: 2.
    expect(equations({ ...room(3), constraints: [...room(3).constraints, offset("d1", ["c1", "r1"])] })).toHaveLength(1);
    expect(equations({ ...room(2), constraints: [...room(2).constraints, offset("d1", ["r1", "c1"])] })).toEqual([]);
  });

  it("another dimension counts 1 whatever its references, so only the offset is counted by its references", () => {
    const s = filled(1);
    const radius: Dimension = { id: "d1", kind: "radius", refs: ["c1"], number: 0, value: q(3), driving: true, label: { x: 0, y: 0 } };
    expect(equations({ ...s, constraints: [...s.constraints, radius] })).toEqual([]);
  });

  it("adds to the equations of the patterns", () => {
    const line = { id: "l1", p1: "p1", p2: "p2", construction: false };
    const pattern = {
      id: "m1",
      kind: "rectangular" as const,
      sources: ["l1"],
      count1: 3,
      spacing1: q(10),
      direction1: { value: 0, unit: "deg" as const },
      instances: [{ index: [1, 0], copies: [] }, { index: [2, 0], copies: [] }],
    };
    // 2 points per place, 2 equations per point, 2 places = 8 equations.
    const s: SketchData = { ...empty(), points: points(2), lines: [line], patterns: [pattern] };
    const room = MAX_SKETCH_CONSTRAINTS - 8;
    const constraints = Array.from({ length: room - 2 }, (_, i) => ({ id: `k${i}`, kind: "horizontal" as const, refs: ["l1"] }));
    expect(equations({ ...s, constraints: [...constraints, offset("d1", ["l1", "l2"])] })).toEqual([]);
    expect(equations({ ...s, constraints: [...constraints, offset("d1", ["l1", "l2", "l3"])] })).toHaveLength(1);
  });
});

describe("an elliptical arc in the geometry count", () => {
  it("counts like the other curves", () => {
    const s: SketchData = { ...empty(), points: points(MAX_SKETCH_GEOMETRY - 1) };
    expect(geometry(s)).toEqual([]);
    const withArc: SketchData = { ...s, ellipseArcs: [{ id: "u1", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction: false }] };
    expect(geometry(withArc)).toEqual([]); // 10000 passes
    const two: SketchData = { ...withArc, ellipseArcs: [...withArc.ellipseArcs!, { id: "u2", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p6", construction: false }] };
    expect(geometry(two)[0]).toMatchObject({ actual: MAX_SKETCH_GEOMETRY + 1, widened: true });
    expect(limitFindingText(geometry(two)[0]!)).toBe("sketch has 10001 points, curves and text outline segments; a sketch may have at most 10000.");
  });

  it("brings five points into a pattern: 2 equations each, per place that is not suppressed", () => {
    const arc = { id: "u1", center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction: false };
    const pattern = { id: "m1", kind: "rectangular" as const, sources: ["u1"], count1: 2, spacing1: q(10), direction1: { value: 0, unit: "deg" as const }, instances: [{ index: [1, 0], copies: [] }] };
    const s: SketchData = { ...empty(), points: points(5), ellipseArcs: [arc], patterns: [pattern] };
    // 5 points x 2 equations x 1 place = 10 equations.
    const room = MAX_SKETCH_CONSTRAINTS - 10;
    const constraints = Array.from({ length: room }, (_, i) => ({ id: `k${i}`, kind: "horizontal" as const, refs: ["p1"] }));
    expect(equations({ ...s, constraints })).toEqual([]);
    expect(equations({ ...s, constraints: [...constraints, { id: "kx", kind: "vertical", refs: ["p1"] }] })).toHaveLength(1);
  });
});

describe("the note and the favourite mark of a parameter", () => {
  const withParameter = (parameter: Record<string, unknown>) => {
    const doc = document({ points: [], lines: [], circles: [], constraints: [] });
    return { ...doc, parameters: [{ id: "q1", name: "Breite", value: q(40), ...parameter }] } as never;
  };

  it("counts characters as Unicode code points, the way the engine does", () => {
    expect(parameterCommentLength("Äußere Breite")).toBe(13);
    expect(parameterCommentLength("a😀b")).toBe(3);
    expect(parameterCommentLength("")).toBe(0);
    expect(MAX_PARAMETER_COMMENT_CHARS).toBe(500);
  });

  it("takes a note of exactly the limit, with umlauts and characters outside the basic plane", () => {
    expect(documentProblems(withParameter({ comment: "ä".repeat(MAX_PARAMETER_COMMENT_CHARS) }))).toEqual([]);
    // 500 smilies are 1000 UTF-16 units: the limit counts code points.
    expect(documentProblems(withParameter({ comment: "😀".repeat(MAX_PARAMETER_COMMENT_CHARS) }))).toEqual([]);
  });

  it("refuses a longer note, naming the parameter's place and the numbers", () => {
    expect(documentProblems(withParameter({ comment: "x".repeat(MAX_PARAMETER_COMMENT_CHARS + 1) }))).toEqual([
      "document.parameters[0].comment has 501 characters; a comment has at most 500.",
    ]);
  });

  it("takes the favourite mark only as true, and a document without either as before", () => {
    expect(documentProblems(withParameter({ favorite: true }))).toEqual([]);
    expect(documentProblems(withParameter({ favorite: false }))).toEqual(["document.parameters[0].favorite must be true, got false."]);
    expect(documentProblems(withParameter({}))).toEqual([]);
  });

  it("writes the note and the mark after the expression, in the order of the type, and reads them back unchanged", () => {
    const doc = withParameter({ favorite: true, comment: "Breite außen", expression: "40 mm" });
    const text = serializeDocument(doc);
    const parameter = JSON.parse(text).parameters[0] as Record<string, unknown>;
    expect(Object.keys(parameter)).toEqual(["id", "name", "value", "expression", "comment", "favorite"]);
    expect(documentProblems(JSON.parse(text))).toEqual([]);
    expect(parameter).toEqual({ id: "q1", name: "Breite", value: q(40), expression: "40 mm", comment: "Breite außen", favorite: true });
  });
});
