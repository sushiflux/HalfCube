// What the patterns of a sketch copy into the solver and how many places a new pattern may have (model/pattern-values.ts), counted the way the
// engine counts it (engine/tests/unit/sketch_relations_test.cpp, "at most maxPatternCopiedValues copied values per sketch").
import { describe, expect, it } from "vitest";
import type { SketchData, SketchPattern } from "../../../app/src/document/types.ts";
import { MAX_PATTERN_COPIED_VALUES, MAX_PATTERN_INSTANCES } from "../../../app/src/engine/generated/protocol.ts";
import { copiedValues, copiedValuesPerPlace, patternRoom } from "../../../app/src/model/pattern-values.ts";

/** A rectangular pattern of one source with `places` places in a row; every place but the sources is present (the copies are not named: only the sources count). */
function row(id: string, source: string, places: number, suppressed = 0): SketchPattern {
  return {
    id,
    kind: "rectangular",
    sources: [source],
    count1: places,
    direction1: { value: 0, unit: "deg" },
    spacing1: { value: 10, unit: "mm" },
    instances: Array.from({ length: places - 1 }, (_, i) => ({ index: [i + 1, 0], copies: [], ...(i < suppressed ? { suppressed: true as const } : {}) })),
  };
}

const sketch = (patterns: SketchPattern[] = []): SketchData => ({
  points: [
    { id: "a", x: 0, y: 0 }, { id: "b", x: 0, y: 10 }, { id: "kc", x: 0, y: 20 },
    { id: "r1", x: 30, y: 0 }, { id: "r2", x: 40, y: 0 }, { id: "r3", x: 40, y: 10 }, { id: "r4", x: 30, y: 10 },
    { id: "ac", x: 50, y: 0 }, { id: "as", x: 60, y: 0 }, { id: "ae", x: 50, y: 10 },
    { id: "ec", x: 70, y: 0 }, { id: "em", x: 80, y: 0 }, { id: "en", x: 70, y: 5 },
    { id: "s1", x: 90, y: 0 }, { id: "s2", x: 95, y: 5 }, { id: "s3", x: 100, y: 0 }, { id: "s4", x: 105, y: 5 },
  ],
  lines: [
    { id: "l1", p1: "r1", p2: "r2", construction: false }, { id: "l2", p1: "r2", p2: "r3", construction: false },
    { id: "l3", p1: "r3", p2: "r4", construction: false }, { id: "l4", p1: "r4", p2: "r1", construction: false },
  ],
  circles: [{ id: "k", center: "kc", radius: 2, construction: false }],
  arcs: [{ id: "arc", center: "ac", start: "as", end: "ae", construction: false }],
  ellipses: [{ id: "ell", center: "ec", majorEnd: "em", minorEnd: "en", construction: false }],
  splines: [{ id: "spl", degree: 3, poles: ["s1", "s2", "s3", "s4"], knots: [0, 1], mults: [4, 4], fit: [{ point: "s1", knot: 0 }, { point: "s4", knot: 1 }], construction: false }],
  constraints: [],
  ...(patterns.length > 0 ? { patterns } : {}),
});

describe("what one place of a pattern copies", () => {
  it("a point is its two coordinates, a line its two points, a circle its centre and its radius", () => {
    const s = sketch();
    expect(copiedValuesPerPlace(s, ["a"])).toBe(2);
    expect(copiedValuesPerPlace(s, ["l1"])).toBe(4);
    expect(copiedValuesPerPlace(s, ["k"])).toBe(3);
  });

  it("the four lines of a rectangle copy 8 values (each corner once), and a point shared by two sources is counted once", () => {
    const s = sketch();
    expect(copiedValuesPerPlace(s, ["l1", "l2", "l3", "l4"])).toBe(8);
    expect(copiedValuesPerPlace(s, ["l1", "l2"])).toBe(6);
    expect(copiedValuesPerPlace(s, ["r1", "l1"])).toBe(4);
  });

  it("an arc and an ellipse copy their three points and three values more, a spline every pole and fit point once, a conic and a text no value more", () => {
    const s = sketch();
    expect(copiedValuesPerPlace(s, ["arc"])).toBe(2 * 3 + 3);
    expect(copiedValuesPerPlace(s, ["ell"])).toBe(2 * 3 + 3);
    // Four poles whose first and last are the two fit points: four distinct points.
    expect(copiedValuesPerPlace(s, ["spl"])).toBe(2 * 4);
  });
});

describe("the values the patterns of a sketch copy together", () => {
  it("a place that is not suppressed copies its values, the place of the sources copies nothing: 300 + 100 copies of a point are 800 values", () => {
    const s = sketch([row("m1", "a", 301), row("m2", "b", 101)]);
    expect(copiedValues(s)).toBe(800);
    expect(copiedValues(sketch([row("m1", "a", 301), row("m2", "b", 100), row("m3", "k", 2)]))).toBe(801);
  });

  it("suppressed places copy nothing: 99 of the 200 copies suppressed leave 600 + 2 x 101", () => {
    expect(copiedValues(sketch([row("m1", "a", 301), row("m2", "b", 200, 99)]))).toBe(800);
    expect(copiedValues(sketch())).toBe(0);
  });
});

/** Full rows of the most places of a pattern (998 values each, a point copied 499 times) filling the copied values of a sketch,
 *  and the values they leave. */
function fullRows(): { patterns: SketchPattern[]; rest: number } {
  const perRow = 2 * (MAX_PATTERN_INSTANCES - 1);
  const rows = Math.floor(MAX_PATTERN_COPIED_VALUES / perRow);
  return { patterns: Array.from({ length: rows }, (_, i) => row(`f${i}`, "a", MAX_PATTERN_INSTANCES)), rest: MAX_PATTERN_COPIED_VALUES - rows * perRow };
}

describe("the room a new pattern has", () => {
  it("is 1 + the limit / values of a place next to nothing, never more than the most places of a pattern", () => {
    for (const [sources, perPlace] of [[["a"], 2], [["l1"], 4], [["k"], 3], [["l1", "l2", "l3", "l4"], 8]] as const) {
      expect(patternRoom(sketch(), sources)).toEqual({ perPlace, maxPlaces: Math.min(MAX_PATTERN_INSTANCES, 1 + Math.floor(MAX_PATTERN_COPIED_VALUES / perPlace)) });
    }
  });

  it("is what the other patterns leave: 1 + what is left / 2 places for a point", () => {
    const { patterns, rest } = fullRows();
    expect(rest).toBeGreaterThan(2);
    expect(patternRoom(sketch(patterns), ["b"])).toEqual({ perPlace: 2, maxPlaces: 1 + Math.floor(rest / 2) });
  });

  it("is one place (no copy) when the others leave no room", () => {
    const { patterns, rest } = fullRows();
    const filled = [...patterns, row("last", "b", 1 + Math.floor(rest / 2))];
    expect(copiedValues(sketch(filled))).toBeLessThanOrEqual(MAX_PATTERN_COPIED_VALUES);
    expect(patternRoom(sketch(filled), ["k"]).maxPlaces).toBe(1);
    expect(patternRoom(sketch([...filled, row("over", "kc", 50)]), ["b"]).maxPlaces).toBe(1);
  });
});
