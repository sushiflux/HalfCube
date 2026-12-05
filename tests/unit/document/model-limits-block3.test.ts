// The counts adds to the document rules, the engine's own (bundleEquations in engine/src/model/document.cpp): a polygon of n lines counts
// 2n - 1 constraints (n corners on its circle, n - 1 equal sides), a curvature constraint 2 (the tangent and the curvature row).
import { describe, expect, it } from "vitest";
import { MAX_SKETCH_CONSTRAINTS, sketchLimitFindings } from "../../../app/src/document/model-limits.ts";
import type { GeometricConstraint, SketchData } from "../../../app/src/document/types.ts";

const empty = (): SketchData => ({ points: [], lines: [], circles: [], constraints: [] });
const equations = (s: unknown) => sketchLimitFindings(s, "sketch").filter((f) => f.what === "sketchConstraints");
/** A sketch that sits `room` below the limit with ordinary constraints, plus `extra`. */
const filled = (room: number, ...extra: GeometricConstraint[]): SketchData => ({
  ...empty(),
  constraints: [...Array.from({ length: MAX_SKETCH_CONSTRAINTS - room }, (_, i) => ({ id: `k${i}`, kind: "horizontal" as const, refs: ["l1"] })), ...extra],
});
const polygon = (sides: number): GeometricConstraint => ({ id: "g1", kind: "polygon", refs: ["c1", ...Array.from({ length: sides }, (_, i) => `l${i + 1}`)] });
const curvature = (id: string): GeometricConstraint => ({ id, kind: "curvature", refs: ["r1", "n1"] });

describe("a polygon counts 2n - 1 constraints, a curvature constraint 2", () => {
  it("a hexagon counts 11", () => {
    expect(equations(filled(11, polygon(6)))).toEqual([]);
    const over = equations(filled(10, polygon(6)));
    expect(over).toHaveLength(1);
    expect(over[0]).toMatchObject({ actual: MAX_SKETCH_CONSTRAINTS + 1, allowed: MAX_SKETCH_CONSTRAINTS, path: "sketch.constraints" });
  });

  it("a triangle counts 5; a polygon short of references counts once (reading it refuses it)", () => {
    expect(equations(filled(5, polygon(3)))).toEqual([]);
    expect(equations(filled(4, polygon(3)))).toHaveLength(1);
    expect(equations(filled(1, { id: "g1", kind: "polygon", refs: ["c1"] }))).toEqual([]);
    expect(equations(filled(1, { id: "g1", kind: "polygon", refs: [] }))).toEqual([]);
  });

  it("a curvature constraint counts 2", () => {
    expect(equations(filled(4, curvature("g1"), curvature("g2")))).toEqual([]);
    expect(equations(filled(3, curvature("g1"), curvature("g2")))[0]).toMatchObject({ actual: MAX_SKETCH_CONSTRAINTS + 1 });
  });

  it("counts like the engine: 5001 sides are 10001 rows", () => {
    const findings = equations({ ...empty(), constraints: [polygon(5001)] });
    expect(findings[0]).toMatchObject({ actual: 10001 });
    expect(equations({ ...empty(), constraints: [polygon(5000), { id: "k1", kind: "horizontal", refs: ["l1"] }] })).toEqual([]);
  });
});
