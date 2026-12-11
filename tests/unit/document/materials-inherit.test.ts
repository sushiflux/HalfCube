// New bodies that a step makes of another body (copy, pattern, mirror, split) take its material and appearance; its faces' appearances are not
// handed on (a face name of one body says nothing about another), and records that exist already keep what they have.
import { describe, expect, it } from "vitest";
import { settleExpressions } from "../../../app/src/document/expression-bindings.ts";
import { inheritLook, replaceStepBodies } from "../../../app/src/document/kinds/reconcile.ts";
import type { Body, HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { KIND_SAMPLES, NEW_BODY, STEP } from "../../fixtures/kinds/samples.ts";

const LOOK = {
  materials: [{ id: "x1", name: "Messing", density: 8.47, source: "custom" as const }],
  appearances: [{ id: "y2", name: "Gold", baseColor: "#e8c76b", metalness: 1, roughness: 0.2, source: "custom" as const }],
};

/** The sample document of a kind with body b1 made of material x1 and drawn with y2 and with a face of its own, and without the step's records. */
function withoutRecords(doc: HalfCubeDocument): HalfCubeDocument {
  const [root] = doc.components;
  const bodies = root!.bodies.map((b) => (b.id === "b1" ? { ...b, material: "x1", appearance: "y2", faceAppearances: [{ face: "f2:end", appearance: "y2" }] } : b)).filter((b) => b.createdBy !== STEP);
  return { ...doc, ...LOOK, components: [{ ...root!, bodies }] };
}

const record = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: STEP, visible: true, ...extra });
const bodyOf = (doc: HalfCubeDocument, id: string): Body => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)!;

describe("inheritLook", () => {
  const source: Body = { id: "b1", name: "A", createdBy: "f1", visible: true, material: "x1", appearance: "y2", faceAppearances: [{ face: "f2:end", appearance: "y2" }], transparency: 50 };

  it("hands on the material and the appearance, nothing else", () => {
    expect(inheritLook(record("b2"), source)).toEqual(record("b2", { material: "x1", appearance: "y2" }));
  });

  it("keeps what the record has, and fills only what is missing", () => {
    expect(inheritLook(record("b2", { material: "x5" }), source)).toEqual(record("b2", { material: "x5", appearance: "y2" }));
    const own = record("b2", { material: "x5", appearance: "y3" });
    expect(inheritLook(own, source)).toBe(own);
  });

  it("changes nothing for a source without look or without source", () => {
    const rec = record("b2");
    expect(inheritLook(rec, undefined)).toBe(rec);
    expect(inheritLook(rec, { ...source, material: undefined, appearance: undefined })).toBe(rec);
    expect(inheritLook(rec, { id: "b1", name: "A", createdBy: "f1", visible: true })).toBe(rec);
  });
});

describe("the records a step makes anew", () => {
  it("a mirror's image takes the look of the body it mirrors, and not its faces", () => {
    const doc = withoutRecords(KIND_SAMPLES.mirror());
    const after = replaceStepBodies(doc, STEP, [record(NEW_BODY)], "root");
    expect(bodyOf(after, NEW_BODY)).toEqual(record(NEW_BODY, { material: "x1", appearance: "y2" }));
    expect(documentProblems(after)).toEqual([]);
  });

  it("a split's new piece takes the look of the body that is split", () => {
    const after = replaceStepBodies(withoutRecords(KIND_SAMPLES.splitBody()), STEP, [record(NEW_BODY)], "root");
    expect(bodyOf(after, NEW_BODY)).toMatchObject({ material: "x1", appearance: "y2" });
    expect("faceAppearances" in bodyOf(after, NEW_BODY)).toBe(false);
  });

  it("the copies of a pattern take the look of the object they copy", () => {
    const after = replaceStepBodies(withoutRecords(KIND_SAMPLES.pattern()), STEP, [record("b2"), record("b3")], "root");
    expect(["b2", "b3"].map((id) => bodyOf(after, id).material)).toEqual(["x1", "x1"]);
  });

  it("a pattern of several objects hands each copy the look of its own object", () => {
    const doc = withoutRecords(KIND_SAMPLES.pattern());
    const root = doc.components[0]!;
    const b9: Body = { id: "b9", name: "Anderer", createdBy: "f1", visible: true, material: "x1" };
    const two = { ...doc, components: [{ ...root, bodies: [...root.bodies.map((b) => (b.id === "b1" ? { ...b, material: undefined, appearance: "y2" } : b)), b9] }] };
    const step = two.timeline.find((f) => f.id === STEP) as PatternFeature;
    const placed = { ...two, timeline: two.timeline.map((f) => (f.id === STEP ? { ...step, objects: ["b1", "b9"], count1: { value: 2 } } : f)) };
    const after = replaceStepBodies(placed, STEP, [record("b2"), record("b3")], "root");
    // Copy 1 of b1 has the appearance only, copy 1 of b9 has the material only.
    expect(bodyOf(after, "b2")).toMatchObject({ appearance: "y2" });
    expect("material" in bodyOf(after, "b2")).toBe(false);
    expect(bodyOf(after, "b3")).toMatchObject({ material: "x1" });
    expect("appearance" in bodyOf(after, "b3")).toBe(false);
  });

  it("a move or align that copies takes the look of the moved body; one that moves makes no record", () => {
    for (const kind of ["move", "align"] as const) {
      const doc = withoutRecords(KIND_SAMPLES[kind]());
      const step = doc.timeline.find((f) => f.id === STEP)!;
      const copying = { ...doc, timeline: doc.timeline.map((f) => (f.id === STEP ? { ...step, copy: true } : f)) };
      const after = replaceStepBodies(copying, STEP, [record(NEW_BODY)], "root");
      expect(bodyOf(after, NEW_BODY), `${kind}`).toMatchObject({ material: "x1", appearance: "y2" });
    }
  });

  it("a pattern of steps names no body, so nothing is guessed", () => {
    const doc = withoutRecords(KIND_SAMPLES.pattern());
    const step = doc.timeline.find((f) => f.id === STEP) as PatternFeature;
    const ofSteps = { ...doc, timeline: doc.timeline.map((f) => (f.id === STEP ? { ...step, source: "steps" as const, objects: ["f2"] } : f)) };
    const after = replaceStepBodies(ofSteps, STEP, [record("b2"), record("b3")], "root");
    expect(["b2", "b3"].map((id) => "material" in bodyOf(after, id))).toEqual([false, false]);
  });

  it("records the document lists already keep what they have, even when the source changed its look", () => {
    const doc = withoutRecords(KIND_SAMPLES.mirror());
    const root = doc.components[0]!;
    const listed = record(NEW_BODY, { material: "x1" });
    const kept = { ...doc, components: [{ ...root, bodies: [...root.bodies, listed, record("b7")] }] };
    // b2 stays (as it is), b7 leaves, nothing is inherited again.
    const after = replaceStepBodies(kept, STEP, [record(NEW_BODY)], "root");
    expect(bodyOf(after, NEW_BODY)).toBe(listed);
  });
});

describe("the copies the expression values add", () => {
  it("new copies of a pattern take the look of the source, the existing copies stay as they are", () => {
    // The sample's pattern as it stands: records b2 and b3, three places; the count becomes 5.
    const full = KIND_SAMPLES.pattern();
    const patterned: HalfCubeDocument = {
      ...full,
      ...LOOK,
      components: [{ ...full.components[0]!, bodies: full.components[0]!.bodies.map((b) => (b.id === "b1" ? { ...b, material: "x1", appearance: "y2" } : b)) }],
      parameters: [{ id: "q1", name: "N", value: { value: 5, unit: "mm" } }],
      timeline: full.timeline.map((f) => (f.type === "pattern" ? { ...f, count1: { value: 3, expression: "N / 1 mm" } } : f)),
    };
    const result = settleExpressions(patterned);
    if (!result.ok) throw new Error("should settle");
    const made = result.doc.components.flatMap((c) => c.bodies).filter((b) => b.createdBy === STEP);
    expect(made).toHaveLength(4);
    expect(made.slice(0, 2).map((b) => b.material)).toEqual([undefined, undefined]);
    expect(made.slice(2).map((b) => [b.material, b.appearance])).toEqual([["x1", "y2"], ["x1", "y2"]]);
    expect(made.every((b) => !("faceAppearances" in b))).toBe(true);
    expect(documentProblems(result.doc)).toEqual([]);
  });
});
