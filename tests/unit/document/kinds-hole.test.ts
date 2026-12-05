// The rules of the hole kind: what the document check says about its places, its end and the fields of its type, and which bodies it
// works on. They are the twins of the engine's checks in features/hole.cpp and hole_ops.cpp, so a document that fails here is refused when it is
// opened and an edit never sends it.
import { describe, expect, it } from "vitest";
import { changedBodies, fieldSign, stepNeeds, usedBodies } from "../../../app/src/document/kinds/derive.ts";
import { countersinkHeight } from "../../../app/src/document/kinds/hole.ts";
import type { HalfCubeDocument, HoleFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { faceDisc, faceSketchDocument, mmQ } from "../../fixtures/engine/cases.ts";

const deg = (value: number) => ({ value, unit: "deg" as const });

const step = (over: Partial<HoleFeature> = {}): HoleFeature => ({
  id: "f6",
  type: "hole",
  name: "Bohrung1",
  component: "root",
  placement: { kind: "points", points: [{ kind: "sketchCurve", sketch: "f5", curve: "c5" }] },
  holeType: "simple",
  diameter: mmQ(6),
  depth: mmQ(8),
  body: "b1",
  ...over,
});

const onFace = (over: Partial<Extract<HoleFeature["placement"], { kind: "face" }>> = {}): HoleFeature["placement"] => ({
  kind: "face",
  face: { body: "b1", face: "f2:end" },
  edge1: { body: "b1", edge: "f2:end:l1" },
  distance1: mmQ(10),
  edge2: { body: "b1", edge: "f2:end:l2" },
  distance2: mmQ(10),
  ...over,
});

const withStep = (feature: HoleFeature): HalfCubeDocument => {
  const doc = faceSketchDocument(faceDisc());
  return { ...doc, timeline: [...doc.timeline, feature] };
};
const problems = (feature: HoleFeature) => documentProblems(withStep(feature)).join("\n");

describe("the hole kind", () => {
  it("accepts a plain hole, a blind one with a drill point, one through all, and every type with its fields", () => {
    expect(documentProblems(withStep(step()))).toEqual([]);
    expect(documentProblems(withStep(step({ tipAngle: deg(118) })))).toEqual([]);
    expect(documentProblems(withStep(step({ depth: undefined, throughAll: true })))).toEqual([]);
    expect(documentProblems(withStep(step({ holeType: "counterbore", counterboreDiameter: mmQ(11), counterboreDepth: mmQ(6) })))).toEqual([]);
    expect(documentProblems(withStep(step({ holeType: "countersink", countersinkDiameter: mmQ(12), countersinkAngle: deg(90) })))).toEqual([]);
    expect(documentProblems(withStep(step({ placement: onFace() })))).toEqual([]);
  });

  it("changes the body it is cut into and makes none", () => {
    expect(usedBodies(step())).toContain("b1");
    expect(changedBodies(step())).toEqual(["b1"]);
    expect(stepNeeds(step(), faceSketchDocument(faceDisc()))).toContain("f5");
    expect(stepNeeds(step({ placement: onFace() }), faceSketchDocument(faceDisc()))).toContain("f2");
  });

  it("asks for a size above 0 in every field that has one", () => {
    for (const field of ["diameter", "depth", "tipAngle", "counterboreDiameter", "counterboreDepth", "countersinkDiameter", "countersinkAngle"]) {
      expect(fieldSign("hole", [field])).toBe("positive");
    }
    expect(fieldSign("hole", ["thread", "pitch"])).toBe("positive");
    expect(fieldSign("hole", ["thread", "length"])).toBe("positive");
  });

  it("wants exactly one of depth and throughAll", () => {
    expect(problems(step({ throughAll: true }))).toContain("both depth and throughAll");
    expect(problems(step({ depth: undefined }))).toContain("neither depth nor throughAll");
  });

  it("allows a drill point on a blind hole only, between 0 and 180 degrees", () => {
    expect(problems(step({ depth: undefined, throughAll: true, tipAngle: deg(118) }))).toContain("tipAngle");
    expect(problems(step({ tipAngle: deg(180) }))).toContain("tipAngle.value");
    expect(problems(step({ tipAngle: deg(0.5) }))).toBe("");
  });

  it("keeps the fields of the other types out and the fields of its own type in", () => {
    expect(problems(step({ counterboreDiameter: mmQ(11) }))).toContain("only allowed with the hole type counterbore");
    expect(problems(step({ countersinkAngle: deg(90) }))).toContain("only allowed with the hole type countersink");
    expect(problems(step({ holeType: "counterbore", counterboreDiameter: mmQ(11) }))).toContain("counterboreDepth");
    expect(problems(step({ holeType: "countersink", countersinkAngle: deg(90) }))).toContain("countersinkDiameter");
  });

  it("wants a counterbore wider than the hole and less deep, and a countersink that fits in the depth", () => {
    const bore = (diameter: number, depth: number) => step({ holeType: "counterbore", counterboreDiameter: mmQ(diameter), counterboreDepth: mmQ(depth) });
    expect(problems(bore(6, 3))).toContain("counterboreDiameter.value");
    expect(problems(bore(11, 8))).toContain("counterboreDepth.value");
    expect(documentProblems(withStep({ ...bore(11, 20), depth: undefined, throughAll: true }))).toEqual([]);
    const sink = (diameter: number, angle: number) => step({ holeType: "countersink", countersinkDiameter: mmQ(diameter), countersinkAngle: deg(angle) });
    expect(problems(sink(5, 90))).toContain("countersinkDiameter.value");
    expect(problems(sink(12, 180))).toContain("countersinkAngle.value");
    // 90 degrees from 30 to 6 mm goes 12 mm deep, below the depth of 8.
    expect(countersinkHeight(6, 30, 90)).toBeCloseTo(12, 9);
    expect(problems(sink(30, 90))).toContain("deep");
  });

  it("keeps the face and its edges on the body that is drilled, and wants two different edges and distances of at least 0", () => {
    expect(problems(step({ placement: onFace({ face: { body: "b2", face: "f2:end" } }) }))).toContain("placement.face.body");
    expect(problems(step({ placement: onFace({ edge2: { body: "b1", edge: "f2:end:l1" } }) }))).toContain("same edge");
    expect(problems(step({ placement: onFace({ distance1: mmQ(-1) }) }))).toContain("distance1");
    expect(problems(step({ placement: onFace({ distance2: mmQ(0) }) }))).toBe("");
  });

  it("holds a cosmetic thread to the depth of the hole", () => {
    const thread = (length: number): HoleFeature["thread"] => ({ standard: "ISO metric", size: "M6", pitch: mmQ(1), fit: "6H", length: mmQ(length) });
    expect(problems(step({ thread: thread(6) }))).toBe("");
    expect(problems(step({ thread: thread(9) }))).toContain("thread.length.value");
  });
});
