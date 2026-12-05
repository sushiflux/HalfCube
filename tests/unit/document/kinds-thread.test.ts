// The rules of the thread kind: what the document check says about its face, its size and where it lies on the face, and which bodies it
// makes and works on. They are the twins of the engine's check in features/thread.cpp, so a document that fails here is refused when it is opened and
// an edit never sends it.
import { describe, expect, it } from "vitest";
import { changedBodies, fieldSign, stepNeeds, usedBodies } from "../../../app/src/document/kinds/derive.ts";
import type { HalfCubeDocument, ThreadFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

const step = (over: Partial<ThreadFeature> = {}): ThreadFeature => ({
  id: "f3",
  type: "thread",
  name: "Gewinde1",
  component: "root",
  face: { body: "b1", face: "f2:side:l1" },
  standard: "isoMetric",
  size: "M10",
  pitch: mmQ(1.5),
  fit: "6g",
  full: true,
  modelled: false,
  internal: false,
  ...over,
});

const withStep = (feature: ThreadFeature): HalfCubeDocument => {
  const doc = document(rectangle(3));
  return { ...doc, timeline: [...doc.timeline, feature] };
};
const problems = (feature: ThreadFeature) => documentProblems(withStep(feature)).join("\n");

describe("the thread kind", () => {
  it("accepts a full thread, a partial one with length, offset and reversed, a nominal diameter and an empty tolerance class", () => {
    expect(documentProblems(withStep(step()))).toEqual([]);
    expect(documentProblems(withStep(step({ full: false, length: mmQ(8), offset: mmQ(0), reversed: true, diameter: mmQ(10), fit: "", internal: true })))).toEqual([]);
  });

  it("makes no body and changes none (a cosmetic one); a modelled thread changes the body of its face", () => {
    expect(usedBodies(step())).toEqual(["b1"]);
    expect(changedBodies(step())).toEqual([]);
    expect(changedBodies(step({ modelled: true }))).toEqual(["b1"]);
    expect(stepNeeds(step(), document(rectangle(3)))).toContain("f2");
  });

  it("asks for a standard and a size", () => {
    expect(problems(step({ standard: "" }))).toContain("standard (f3)");
    expect(problems(step({ size: "" }))).toContain("size (f3)");
  });

  it("refuses a pitch, length or diameter of 0 or below", () => {
    for (const field of ["pitch", "length", "diameter"]) expect(fieldSign("thread", [field])).toBe("positive");
    expect(problems(step({ pitch: mmQ(0) }))).toContain("pitch");
    expect(problems(step({ diameter: mmQ(-2) }))).toContain("diameter");
    expect(problems(step({ full: false, length: mmQ(0) }))).toContain("length");
  });

  it("takes nothing about the extent with a full thread, and a length without one", () => {
    expect(problems(step({ length: mmQ(5) }))).toContain("length (f3) is given");
    expect(problems(step({ offset: mmQ(1) }))).toContain("offset (f3) is given");
    expect(problems(step({ reversed: true }))).toContain("reversed (f3) is given");
    expect(problems(step({ full: false }))).toContain("length (f3) is missing");
    expect(problems(step({ full: false, length: mmQ(5), offset: mmQ(-1) }))).toContain("offset.value");
  });

  it("asks for a face of a body an earlier step makes", () => {
    expect(problems(step({ face: { body: "b7", face: "f2:side:l1" } }))).toContain("b7");
  });
});
