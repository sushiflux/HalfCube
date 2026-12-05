// The normaliser of a sketch: empty lists are never written (so the step key of a sketch that had none stays), the forms follow the sketch,
// and the shape modules can add rules of their own that run between the two.
import { describe, expect, it } from "vitest";
import type { SketchArc, SketchData, SketchSpline } from "../../../app/src/document/types.ts";
import { normalizeSketch, withoutEmptyLists, type Normalizer } from "../../../app/src/model/sketch-normalize.ts";

const base = (): SketchData => ({
  points: [
    { id: "p1", x: 0, y: 0 },
    { id: "p2", x: 10, y: 0 },
    { id: "p3", x: 0, y: 10 },
  ],
  lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
  circles: [],
  constraints: [],
  steps: [{ id: "s1", kind: "line", members: ["p1", "p2", "l1"], number: 1 }],
  shapeCounts: { line: 1 },
});

const arc: SketchArc = { id: "r1", center: "p1", start: "p2", end: "p3", construction: false };

describe("empty lists", () => {
  it("are removed: deleting the last arc leaves no arcs key behind", () => {
    const s: SketchData = { ...base(), arcs: [] };
    const n = withoutEmptyLists(s);
    expect("arcs" in n).toBe(false);
    // The same JSON as a sketch that never had an arc, so the step key of the engine stays.
    expect(JSON.stringify(n)).toBe(JSON.stringify(base()));
  });

  it("are removed for every optional list, and only the empty ones", () => {
    const s: SketchData = { ...base(), arcs: [arc], ellipses: [], splines: [], conics: [], texts: [], patterns: [] };
    const n = withoutEmptyLists(s);
    expect(Object.keys(n).sort()).toEqual(["arcs", "circles", "constraints", "lines", "points", "shapeCounts", "steps"]);
    expect(n.arcs).toEqual([arc]);
  });

  it("leave the very same object when nothing is empty (a sketch that is normal stays the same object)", () => {
    const s: SketchData = { ...base(), arcs: [arc] };
    expect(withoutEmptyLists(s)).toBe(s);
    const plain = base();
    expect(withoutEmptyLists(plain)).toBe(plain);
  });

  it("take an empty fit list out of a spline: a control point spline has no fit at all", () => {
    const spline: SketchSpline = { id: "n1", degree: 3, poles: ["p1", "p2", "p3", "p1"], knots: [0, 1], mults: [4, 4], fit: [], construction: false };
    const n = withoutEmptyLists({ ...base(), splines: [spline] });
    expect("fit" in n.splines![0]!).toBe(false);
    // A fit that has points stays.
    const fitted: SketchSpline = { ...spline, fit: [{ point: "p1", knot: 0 }, { point: "p2", knot: 1 }] };
    const kept = { ...base(), splines: [fitted] };
    expect(withoutEmptyLists(kept)).toBe(kept);
  });
});

describe("normalizeSketch", () => {
  it("brings the forms up to date after the clean-up", () => {
    const s: SketchData = {
      ...base(),
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p2", p2: "p3", construction: false },
      ],
      steps: [
        { id: "s1", kind: "line", members: ["p1", "p2", "l1"], number: 1 },
        { id: "s2", kind: "line", members: ["p3", "l2"], number: 2 },
      ],
      shapeCounts: { line: 2 },
      arcs: [],
    };
    const n = normalizeSketch(s);
    expect("arcs" in n).toBe(false);
    // The two lines share p2: they are one Form.
    expect(n.forms).toEqual([{ number: 1, shapes: ["s1", "s2"] }]);
    expect(n.shapeCounts).toEqual({ line: 2, form: 1 });
  });

  it("makes an arc a member of the group like a line: an arc on a point of a line joins the line's Form", () => {
    const s: SketchData = {
      ...base(),
      arcs: [arc],
      steps: [
        { id: "s1", kind: "line", members: ["p1", "p2", "l1"], number: 1 },
        { id: "s2", kind: "arc", members: ["p3", "r1"], number: 1 },
      ],
      shapeCounts: { line: 1, arc: 1 },
    };
    expect(normalizeSketch(s).forms).toEqual([{ number: 1, shapes: ["s1", "s2"] }]);
  });

  it("returns the same object when the sketch is normal already", () => {
    const once = normalizeSketch({ ...base(), arcs: [] });
    expect(normalizeSketch(once)).toBe(once);
  });

  it("runs the rules of the shape modules after the clean-up and before the forms, in the order of their ids", () => {
    const seen: string[] = [];
    const rule = (id: string): Normalizer => ({
      id,
      run: (s) => {
        // The clean-up has run (no empty list), the forms have not (none yet).
        seen.push(`${id}:${"arcs" in s ? "arcs" : "no-arcs"}:${s.forms === undefined ? "no-forms" : "forms"}`);
        return s;
      },
    });
    normalizeSketch({ ...base(), arcs: [] }, [rule("splineEnds"), rule("alpha")]);
    expect(seen).toEqual(["alpha:no-arcs:no-forms", "splineEnds:no-arcs:no-forms"]);
  });

  it("lets a rule change the sketch", () => {
    const mark: Normalizer = { id: "mark", run: (s) => ({ ...s, shapeCounts: { ...s.shapeCounts, marked: 1 } }) };
    expect(normalizeSketch(base(), [mark]).shapeCounts).toEqual({ line: 1, marked: 1 });
  });

  it("refuses a rule whose id is used twice or is one of the built-in ones", () => {
    const a: Normalizer = { id: "x", run: (s) => s };
    expect(() => normalizeSketch(base(), [a, { ...a }])).toThrow(/"x" is registered twice/);
    expect(() => normalizeSketch(base(), [{ id: "forms", run: (s) => s }])).toThrow(/"forms" is registered twice/);
  });
});
