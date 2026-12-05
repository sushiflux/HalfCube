// The rules of the mirror kind: what the document check says about its objects, plane and the bodies it makes, and which bodies
// it makes and works on. They are the twins of the engine's check in features/mirror.cpp, so a document that fails here is refused when it is
// opened and an edit never sends it.
import { describe, expect, it } from "vitest";
import { bodiesMadeBy, bodiesUsedBy } from "../../../app/src/document/kinds/derive.ts";
import type { HalfCubeDocument, MirrorFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const step = (over: Partial<MirrorFeature> = {}): MirrorFeature => ({
  id: "f3",
  type: "mirror",
  name: "Spiegeln1",
  component: "root",
  source: "bodies",
  objects: ["b1"],
  plane: { kind: "originPlane", plane: "yz" },
  operation: "newBody",
  body: "b2",
  ...over,
});

/** The box b1 (f2) and the bodies the mirror makes: `made` records b2, b3, ... (one per object by default). */
const withStep = (feature: MirrorFeature, made = feature.operation === "newBody" ? feature.objects.length : 0): HalfCubeDocument => {
  const doc = document(rectangle(3));
  const records = Array.from({ length: made }, (_, i) => ({ id: `b${i + 2}`, name: `Körper${i + 2}`, createdBy: feature.id, visible: true }));
  return { ...doc, components: doc.components.map((c, i) => (i === 0 ? { ...c, bodies: [...c.bodies, ...records] } : c)), timeline: [...doc.timeline, feature] };
};

const problems = (feature: MirrorFeature, made?: number) => documentProblems(withStep(feature, made)).join(" ");

describe("the mirror kind", () => {
  it("accepts every operation and every kind of plane", () => {
    expect(documentProblems(withStep(step()))).toEqual([]);
    expect(documentProblems(withStep(step({ operation: "join", body: "b1" })))).toEqual([]);
    expect(documentProblems(withStep(step({ source: "steps", objects: ["f2"], operation: "cut", body: "b1" })))).toEqual([]);
    expect(documentProblems(withStep(step({ plane: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } })))).toEqual([]);
      });

  it("makes one body per object and works on its targets", () => {
    const s = step({ source: "bodies", objects: ["b1", "b9"] });
    expect(bodiesMadeBy(s, withStep(s))).toEqual(["b2", "b3"]);
    expect(bodiesUsedBy(step())).toEqual(expect.arrayContaining([{ body: "b1", change: false }]));
    expect(bodiesUsedBy(step({ operation: "cut", body: "b1" }))).toEqual(expect.arrayContaining([{ body: "b1", change: true }]));
  });

  it("refuses a reference that is never a plane, with the field it sits in", () => {
    expect(problems(step({ plane: { kind: "originAxis", axis: "x" } }))).toContain("plane");
    expect(problems(step({ plane: { kind: "construction", step: "f9" } }))).toContain("f9");
    expect(problems(step({ plane: { kind: "bodyFace", face: { body: "b9", face: "f2:end" } } }))).toContain("b9");
  });

  it("refuses no objects, objects that do not exist and an object named twice", () => {
    expect(problems(step({ objects: [] }), 0)).toContain("is empty");
    expect(problems(step({ objects: ["b9"] }))).toContain("b9");
    expect(problems(step({ source: "steps", objects: ["f9"], operation: "join", body: "b1" }))).toContain("f9");
    expect(problems(step({ objects: ["b1", "b1"] }), 2)).toContain("names \"b1\" twice");
  });

  it("refuses a body count that is not the number of objects", () => {
    expect(problems(step(), 2)).toContain("makes 1 new bodies, but the components list 2");
    expect(problems(step({ objects: ["b1", "b1x"] }), 1)).toContain("makes 2 new bodies, but the components list 1");
    expect(problems(step({ operation: "join", body: "b1" }))).toBe("");
  });
});
