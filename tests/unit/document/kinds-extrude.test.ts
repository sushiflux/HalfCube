// The rules of the extrusion kind for the fields: what the document check says about the extents twoSides and toObject,
// the taper, the second side, the offset, the further regions and the operations cut and intersect. They are the twins of the engine's
// checkExtended, so a document that fails here is refused when it is opened and an edit never sends it.
import { describe, expect, it } from "vitest";
import { changedBodies, fieldSign, operationOf, stepNeeds, usedBodies } from "../../../app/src/document/kinds/derive.ts";
import { MAX_EXTRUDE_REGIONS } from "../../../app/src/document/kinds/extrude.ts";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

const deg = (value: number) => ({ value, unit: "deg" as const });

const sketchStep = (over: Partial<ExtrudeFeature> = {}): ExtrudeFeature => ({
  id: "f3",
  type: "extrude",
  name: "Extrusion2",
  component: "root",
  profile: { sketch: "f1", region: "l1,l2,l3,l4" },
  extent: "oneSide",
  distance: mmQ(5),
  operation: "join",
  body: "b1",
  ...over,
});

const withSteps = (...steps: ExtrudeFeature[]): HalfCubeDocument => {
  const doc = document(rectangle(3));
  return { ...doc, timeline: [...doc.timeline, ...steps] };
};

const problems = (...steps: ExtrudeFeature[]): string[] => documentProblems(withSteps(...steps));

describe("the extrusion kind: extended fields", () => {
  it("accepts a tapered, two-sided, offset extrusion of several regions", () => {
    expect(problems(sketchStep({ extent: "twoSides", distance2: mmQ(3), taper: deg(5), taper2: deg(-2), startOffset: mmQ(1), regions: ["l5,l6,l7,l8"] }))).toEqual([]);
  });

  it("accepts cut and intersect with more targets, and reads every target as changed", () => {
    const doc = withSteps(sketchStep({ operation: "cut", body: "b1", moreTargets: [] }));
    expect(documentProblems(doc)).toEqual([]);
    const step = sketchStep({ operation: "intersect", body: "b1", moreTargets: ["b2"] });
    expect(operationOf(step)).toMatchObject({ operation: "intersect", body: "b1", moreTargets: ["b2"] });
    expect(usedBodies(step)).toEqual(["b1", "b2"]);
    expect(changedBodies(step).sort()).toEqual(["b1", "b2"]);
  });

  it("refuses a taper of 90 degrees or more, and a taper in the wrong unit", () => {
    expect(problems(sketchStep({ taper: deg(90) }))).toEqual(["document.timeline[2].taper (f3).value is 90 degrees; a taper is between -90 and 90 degrees, both excluded."]);
    expect(problems(sketchStep({ taper: deg(-91) }))).toHaveLength(1);
    expect(problems(sketchStep({ taper: mmQ(5) }))).toEqual(["document.timeline[2].taper (f3) is an angle and needs the unit deg, got mm."]);
    expect(problems(sketchStep({ taper: deg(89.9) }))).toEqual([]);
  });

  it("asks for the second side with twoSides and allows it nowhere else", () => {
    expect(problems(sketchStep({ extent: "twoSides" }))).toEqual(["document.timeline[2] (f3).distance2 is missing; an extrusion to two sides needs the length of the second side."]);
    expect(problems(sketchStep({ distance2: mmQ(3) }))).toEqual(["document.timeline[2].distance2 (f3) is only allowed with the extent twoSides, not with oneSide."]);
    expect(problems(sketchStep({ taper2: deg(3) }))).toEqual(["document.timeline[2].taper2 (f3) is only allowed with the extent twoSides, not with oneSide."]);
  });

  it("asks for the object with toObject and allows it nowhere else; the object is a plane", () => {
    expect(problems(sketchStep({ extent: "toObject" }))).toEqual(["document.timeline[2] (f3).toObject is missing; an extrusion up to an object needs the plane or face it runs up to."]);
    expect(problems(sketchStep({ extent: "toObject", toObject: { kind: "originPlane", plane: "xy" } }))).toEqual([]);
    expect(problems(sketchStep({ toObject: { kind: "originPlane", plane: "xy" } }))).toEqual(["document.timeline[2].toObject (f3) is only allowed with the extent toObject, not with oneSide."]);
    // An axis is no plane.
    expect(problems(sketchStep({ extent: "toObject", toObject: { kind: "originAxis", axis: "x" } }))).toHaveLength(1);
    // The body of a face is a step the extrusion needs, and it must exist before it.
    const missing = sketchStep({ extent: "toObject", toObject: { kind: "bodyFace", face: { body: "b9", face: "f2:end" } } });
    expect(problems(missing)).toHaveLength(1);
    // The step that makes the body of the face is a step this one needs.
    expect(stepNeeds(sketchStep({ extent: "toObject", toObject: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } }), document(rectangle(3)))).toContain("f2");
  });

  it("refuses the further fields on a face input, and twoSides and toObject with it", () => {
    const face = { body: "b1", face: "f2:end" };
    const base = (over: Partial<ExtrudeFeature>): ExtrudeFeature => {
      const { profile: _p, ...rest } = sketchStep();
      return { ...rest, face, ...over };
    };
    expect(problems(base({ taper: deg(3) }))).toEqual([
      "document.timeline[2].taper (f3) is for an extrusion of a sketch region; a face input has none of taper, taper2, distance2, startOffset, regions and toObject.",
    ]);
    expect(problems(base({ startOffset: mmQ(1) }))).toHaveLength(1);
    // distance2 and the extent are two problems of their own.
    expect(problems(base({ extent: "twoSides", distance2: mmQ(2) }))).toHaveLength(2);
    expect(problems(base({ extent: "symmetric" }))).toEqual([]);
  });

  it("refuses regions that are empty, repeated, the profile's own, or too many", () => {
    expect(problems(sketchStep({ regions: [""] }))).toContain("document.timeline[2].regions[0] (f3) is empty; a region is named by its key.");
    expect(problems(sketchStep({ regions: ["a", "a"] }))).toEqual([
      'document.timeline[2].regions[1] (f3) names the region "a" twice (or the region of profile); each region is extruded once.',
    ]);
    expect(problems(sketchStep({ regions: ["l1,l2,l3,l4"] }))).toHaveLength(1);
    const many = Array.from({ length: MAX_EXTRUDE_REGIONS }, (_, i) => `r${i}`);
    expect(problems(sketchStep({ regions: many }))).toHaveLength(1);
    expect(problems(sketchStep({ regions: many.slice(1) }))).toEqual([]);
  });

  it("refuses moreTargets with newBody and join, a target twice, and a target no earlier step makes", () => {
    expect(problems(sketchStep({ operation: "join", moreTargets: ["b1"] }))).toHaveLength(2);
    expect(problems(sketchStep({ operation: "cut", moreTargets: ["b1"] }))).toEqual(['document.timeline[2].moreTargets[0] (f3) names the body "b1" twice as a target.']);
    expect(problems(sketchStep({ operation: "cut", moreTargets: ["b9"] }))).toEqual(['document.timeline[2].moreTargets[0] (f3) names the body "b9" to cut, which no earlier step of the timeline creates.']);
  });

  it("states the sign of the lengths as rules (they bind formulas: a formula that turns the second side negative is refused)", () => {
    expect(fieldSign("extrude", ["distance"])).toBe("nonZero");
    expect(fieldSign("extrude", ["distance2"])).toBe("positive");
    expect(fieldSign("extrude", ["startOffset"])).toBeUndefined();
  });
});
