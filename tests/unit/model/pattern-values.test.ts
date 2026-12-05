// What the patterns of a sketch copy into the solver and how many places a new pattern may have (model/pattern-values.ts), counted the way the
// engine counts it: the numbers are those of engine/tests/unit/sketch_relations_test.cpp ("at most 800 copied values per sketch").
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

describe("the room a new pattern has", () => {
  it("is 1 + 800 / values of a place next to nothing: 401 places for a point, 201 for a line, 267 for a circle", () => {
    expect(patternRoom(sketch(), ["a"])).toEqual({ perPlace: 2, maxPlaces: 401 });
    expect(patternRoom(sketch(), ["l1"])).toEqual({ perPlace: 4, maxPlaces: 201 });
    expect(patternRoom(sketch(), ["k"])).toEqual({ perPlace: 3, maxPlaces: 267 });
    expect(patternRoom(sketch(), ["l1", "l2", "l3", "l4"])).toEqual({ perPlace: 8, maxPlaces: 101 });
  });

  it("is what the other patterns leave: after 600 values a point has 1 + 200 / 2 = 101 places", () => {
    expect(patternRoom(sketch([row("m1", "a", 301)]), ["b"])).toEqual({ perPlace: 2, maxPlaces: 101 });
  });

  it("is one place (no copy) when the others leave no room, and never more than the most places of a pattern", () => {
    expect(patternRoom(sketch([row("m1", "a", 401)]), ["b"]).maxPlaces).toBe(1);
    expect(patternRoom(sketch([row("m1", "a", 501)]), ["b"]).maxPlaces).toBe(1);
    expect(MAX_PATTERN_COPIED_VALUES).toBe(800);
    expect(patternRoom(sketch(), ["a"]).maxPlaces).toBeLessThanOrEqual(MAX_PATTERN_INSTANCES);
  });
});
