// The rules of the thicken kind: what the document check says about its faces and its thickness, and which bodies it makes and works on.
// They are the twins of the engine's check in features/thicken.cpp, so a document that fails here is refused when it is opened and an edit never sends it.
import { describe, expect, it } from "vitest";
import { changedBodies, fieldSign, operationOf, stepNeeds, usedBodies } from "../../../app/src/document/kinds/derive.ts";
import { MIN_THICKEN_MM } from "../../../app/src/document/kinds/thicken.ts";
import type { HalfCubeDocument, ThickenFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

const step = (over: Partial<ThickenFeature> = {}): ThickenFeature => ({
  id: "f3",
  type: "thicken",
  name: "Verdicken1",
  component: "root",
  faces: [{ body: "b1", face: "f2:end" }],
  thickness: mmQ(5),
  side: "outside",
  operation: "newBody",
  body: "b2",
  ...over,
});

/** The box b1 (f2) and the body b2 the thickening makes; with `made` false the document lists no body for it. */
const withStep = (feature: ThickenFeature, made = true): HalfCubeDocument => {
  const doc = document(rectangle(3));
  const withBody = made && feature.operation === "newBody" ? { ...doc, components: doc.components.map((c, i) => (i === 0 ? { ...c, bodies: [...c.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] } : c)) } : doc;
  return { ...withBody, timeline: [...withBody.timeline, feature] };
};

describe("the thicken kind", () => {
  it("accepts faces of one body, a thickness of any side and every operation", () => {
    expect(documentProblems(withStep(step()))).toEqual([]);
    expect(documentProblems(withStep(step({ faces: [{ body: "b1", face: "f2:end" }, { body: "b1", face: "f2:start" }], side: "both" })))).toEqual([]);
    expect(documentProblems(withStep(step({ operation: "cut", body: "b1", side: "inside" })))).toEqual([]);
    expect(documentProblems(withStep(step({ operation: "intersect", body: "b1", moreTargets: [] })))).toEqual([]);
  });

  it("makes the body it names, works on the body of its faces and on its targets", () => {
    const s = step();
    expect(operationOf(s)).toMatchObject({ operation: "newBody", body: "b2" });
    expect(usedBodies(s)).toEqual(["b1"]);
    expect(changedBodies(s)).toEqual([]);
    const cut = step({ operation: "cut", body: "b1", moreTargets: ["b2"] });
    expect(changedBodies(cut).sort()).toEqual(["b1", "b2"]);
    expect(stepNeeds(s, document(rectangle(3)))).toContain("f2");
  });

  it("asks for at least one face, each of a body an earlier step makes", () => {
    expect(documentProblems(withStep(step({ faces: [] })))).not.toEqual([]);
    expect(documentProblems(withStep(step({ faces: [{ body: "b7", face: "f2:end" }] })))).not.toEqual([]);
  });

  it("refuses faces of two bodies, with the path of the second", () => {
    const doc = withStep(step({ faces: [{ body: "b1", face: "f2:end" }, { body: "b2", face: "f3:offset:f2:end" }] }));
    expect(documentProblems(doc).join("\n")).toContain("faces[1].body (f3)");
  });

  it("refuses a thickness of 0 or below, and one thinner than the engine builds", () => {
    expect(fieldSign("thicken", ["thickness"])).toBe("positive");
    expect(documentProblems(withStep(step({ thickness: mmQ(0) }))).join("\n")).toContain("thickness");
    const thin = documentProblems(withStep(step({ thickness: mmQ(MIN_THICKEN_MM / 10) })));
    expect(thin).toHaveLength(1);
    expect(thin[0]).toContain(`at least ${MIN_THICKEN_MM} mm`);
    expect(documentProblems(withStep(step({ thickness: mmQ(MIN_THICKEN_MM) })))).toEqual([]);
  });

  it("refuses a new body that no component lists", () => {
    expect(documentProblems(withStep(step(), false)).join("\n")).toContain("b2");
  });
});
