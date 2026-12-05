// The rules of the pattern kind: what the document check says about its layouts, counts, distances, left-out places and the
// bodies it makes, and which bodies it makes and works on. They are the twins of the engine's check in features/pattern.cpp, so a document
// that fails here is refused when it is opened and an edit never sends it.
import { describe, expect, it } from "vitest";
import { bodiesMadeBy, bodiesUsedBy } from "../../../app/src/document/kinds/derive.ts";
import { patternCopies, patternPlaces } from "../../../app/src/document/kinds/pattern.ts";
import type { HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

const degQ = (value: number) => ({ value, unit: "deg" as const });

const step = (over: Partial<PatternFeature> = {}): PatternFeature => ({
  id: "f3",
  type: "pattern",
  name: "Muster1",
  component: "root",
  source: "bodies",
  objects: ["b1"],
  layout: "rectangular",
  direction1: { kind: "originAxis", axis: "x" },
  count1: { value: 3 },
  distribution: "spacing",
  spacing1: mmQ(30),
  operation: "newBody",
  body: "b2",
  ...over,
});

/** The box b1 (f2) and the bodies the pattern makes: `made` records b2, b3, ... */
const withStep = (feature: PatternFeature, made = feature.operation === "newBody" ? Math.max(0, patternCopies(feature)) : 0): HalfCubeDocument => {
  const doc = document(rectangle(3));
  const records = Array.from({ length: made }, (_, i) => ({ id: `b${i + 2}`, name: `Körper${i + 2}`, createdBy: feature.id, visible: true }));
  return { ...doc, components: doc.components.map((c, i) => (i === 0 ? { ...c, bodies: [...c.bodies, ...records] } : c)), timeline: [...doc.timeline, feature] };
};

const problems = (feature: PatternFeature, made?: number) => documentProblems(withStep(feature, made)).join(" ");

describe("the pattern kind", () => {
  it("accepts every layout with its own references and every operation", () => {
    expect(documentProblems(withStep(step()))).toEqual([]);
    expect(documentProblems(withStep(step({ direction2: { kind: "originAxis", axis: "y" }, count2: { value: 2 }, spacing2: mmQ(-20), skipped: [{ index1: 2, index2: 1 }] })))).toEqual([]);
    expect(documentProblems(withStep(step({ layout: "circular", direction1: undefined, axis: { kind: "originAxis", axis: "z" }, distribution: "extent", spacing1: degQ(360), count1: { value: 6 } })))).toEqual([]);
    expect(documentProblems(withStep(step({ layout: "path", direction1: undefined, path: [{ kind: "sketchCurve", sketch: "f1", curve: "l1" }], orientation: "path" })))).toEqual([]);
    expect(documentProblems(withStep(step({ operation: "join", body: "b1" })))).toEqual([]);
    expect(documentProblems(withStep(step({ source: "steps", objects: ["f2"], operation: "cut", body: "b1" })))).toEqual([]);
  });

  it("counts the places and the copies of every object", () => {
    expect(patternPlaces(step({ direction2: { kind: "originAxis", axis: "y" }, count2: { value: 4 } }))).toBe(12);
    expect(patternCopies(step({ direction2: { kind: "originAxis", axis: "y" }, count2: { value: 4 }, skipped: [{ index1: 1 }], objects: ["b1", "b9"] }))).toBe(20);
  });

  it("makes one body per copy and works on its targets", () => {
    const s = step({ count1: { value: 4 } });
    expect(bodiesMadeBy(s, withStep(s))).toEqual(["b2", "b3", "b4"]);
    expect(bodiesUsedBy(step())).toEqual(expect.arrayContaining([{ body: "b1", change: false }]));
    expect(bodiesUsedBy(step({ operation: "cut", body: "b1" }))).toEqual(expect.arrayContaining([{ body: "b1", change: true }]));
  });

  it("refuses references of another layout and a missing one", () => {
    expect(problems(step({ axis: { kind: "originAxis", axis: "z" } }))).toContain("only allowed with a circular pattern");
    expect(problems(step({ direction1: undefined }))).toContain("direction1 (f3) is missing");
    expect(problems(step({ orientation: "path" }))).toContain("only allowed with a path pattern");
  });

  it("takes the progression only where the layout has it, with sizes of at least 1 %, a last distance the way of the first and radii of at least 0", () => {
    expect(problems(step({ sizeStart: { value: 100 }, sizeEnd: { value: 40 }, spacingEnd: mmQ(12) }))).toBe("");
    expect(problems(step({ sizeEnd: { value: 0.5 } }))).toContain("sizeEnd (f3) is 0.5; a size is at least 1 percent of the source");
    expect(problems(step({ spacingEnd: mmQ(-5) }))).toContain("the last distance is a finite number other than 0 with the sign of spacing1");
    expect(problems(step({ spacingEnd: mmQ(5), distribution: "extent" }))).toContain("only allowed with the distribution spacing");
    expect(problems(step({ radiusEnd: mmQ(30) }))).toContain("radiusEnd (f3) is only allowed with a circular pattern");
    const circular = step({ layout: "circular", direction1: undefined, axis: { kind: "originAxis", axis: "z" }, distribution: "extent", spacing1: degQ(360) });
    expect(problems({ ...circular, radiusStart: mmQ(0), radiusEnd: mmQ(40), sizeEnd: { value: 50 } })).toBe("");
    expect(problems({ ...circular, radiusStart: mmQ(-1) })).toContain("a distance from the axis is at least 0");
    expect(problems({ ...circular, spacingEnd: mmQ(5) })).toContain("spacingEnd (f3) is only allowed with a rectangular pattern");
  });

  it("refuses counts below 2 or not whole, distances of 0 or in the wrong unit, and more than a turn", () => {
    expect(problems(step({ count1: { value: 1 } }), 0)).toContain("whole number of at least 2");
    expect(problems(step({ count1: { value: 2.5 } }), 2)).toContain("whole number of at least 2");
    expect(problems(step({ spacing1: mmQ(0) }))).toContain("other than 0");
    expect(problems(step({ spacing1: degQ(10) }))).toContain("needs the unit mm");
    expect(problems(step({ direction2: { kind: "originAxis", axis: "y" } }), 2)).toContain("count2 (f3) is missing");
    const circular = step({ layout: "circular", direction1: undefined, axis: { kind: "originAxis", axis: "z" }, spacing1: degQ(120), count1: { value: 4 } });
    expect(problems(circular)).toContain("less than a full turn");
    expect(problems({ ...circular, distribution: "extent", spacing1: degQ(361) })).toContain("less than a full turn");
  });

  it("refuses left-out places outside the layout, the source's place, twice the same and all of them", () => {
    expect(problems(step({ skipped: [{ index1: 3 }] }), 1)).toContain("which the pattern does not have");
    expect(problems(step({ skipped: [{ index1: 0 }] }), 3)).toContain("place of the source");
    expect(problems(step({ skipped: [{ index1: 1 }, { index1: 1 }] }), 0)).toContain("twice");
    expect(problems(step({ skipped: [{ index1: 1 }, { index1: 2 }] }), 0)).toContain("would copy nothing");
  });

  it("refuses a body count that is not the number of copies", () => {
    expect(problems(step(), 1)).toContain("makes 2 new bodies, but the components list 1");
    expect(problems(step({ operation: "join", body: "b1" }))).toBe("");
  });
});
