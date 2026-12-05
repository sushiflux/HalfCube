// The model values: the driving dimensions of the sketches and the formula fields of the steps, listed in timeline order and set from
// outside their step. A change is one undo step, everything that follows it is calculated again, a text that cannot be used changes nothing.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { dimensionSlotId, fieldSlotId } from "../../../app/src/document/expression-bindings.ts";
import { modelValues, setModelValue } from "../../../app/src/document/model-values.ts";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { isDimension, type Dimension, type ExtrudeFeature, type HalfCubeDocument, type SketchFeature } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const label = { x: 0, y: 0 };

/** Sketch f1 with the dimensions d5 (first line, 40 mm) and d6 (second line), an extrusion f2 with the given distance. */
function fixture(distance: ReturnType<typeof mm>): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  const dim = (id: string, number: number, refs: string[], value: ReturnType<typeof mm>): Dimension => ({ id, kind: "distance", refs, value, driving: true, number, label });
  const sketch: SketchFeature = {
    id: "f1",
    type: "sketch",
    name: "Skizze1",
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: {
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 40, y: 0 },
        { id: "p3", x: 0, y: 10 },
        { id: "p4", x: 25, y: 10 },
      ],
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p3", p2: "p4", construction: false },
      ],
      circles: [],
      constraints: [dim("d1", 5, ["l1"], mm(40)), dim("d2", 6, ["l2"], mm(25))],
    },
  };
  const extrude: ExtrudeFeature = {
    id: "f2",
    type: "extrude",
    name: "Extrusion1",
    component: "root",
    profile: { sketch: "f1", region: "l1,l2" },
    extent: "oneSide",
    distance,
    operation: "newBody",
    body: "b1",
  };
  return {
    ...base,
    nextId: 20,
    nextParameter: 7,
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }],
    timeline: [sketch, extrude],
  };
}
const store = (distance = mm(20, "d5 / 2")) => new DocumentStore(fixture(distance));
const dimOf = (s: DocumentStore, id: string) => ((s.getSnapshot().timeline[0] as SketchFeature).sketch.constraints.find((c) => c.id === id && isDimension(c)) as Dimension).value;
const distanceOf = (s: DocumentStore) => (s.getSnapshot().timeline[1] as ExtrudeFeature).distance;

describe("modelValues", () => {
  it("lists the driving dimensions of a sketch by their automatic names, then the formula fields of the later steps", () => {
    const list = modelValues(store().getSnapshot());
    expect(list.map((v) => [v.slot, v.featureName, v.where.kind === "dimension" ? v.where.name : v.where.kind === "field" ? v.where.field : "", v.kind, v.value])).toEqual([
      [dimensionSlotId("f1", "d1"), "Skizze1", "d5", "length", 40],
      [dimensionSlotId("f1", "d2"), "Skizze1", "d6", "length", 25],
      [fieldSlotId("f2", ["distance"]), "Extrusion1", "distance", "length", 20],
    ]);
    expect(list[2]).toMatchObject({ expression: "d5 / 2", sign: "nonZero" });
    expect(list[0]).toMatchObject({ sign: "positive" });
    expect(list[0]!.expression).toBeUndefined();
  });

  it("leaves out a field that has no formula (a plain extrusion distance is no value formulas use)", () => {
    expect(modelValues(store(mm(10)).getSnapshot()).map((v) => v.feature)).toEqual(["f1", "f1"]);
  });

  it("leaves out reference dimensions", () => {
    const doc = fixture(mm(10));
    const sketch = doc.timeline[0] as SketchFeature;
    const constraints = sketch.sketch.constraints.map((c, i) => (i === 1 && isDimension(c) ? { ...c, driving: false } : c));
    const next = { ...doc, timeline: [{ ...sketch, sketch: { ...sketch.sketch, constraints } }, doc.timeline[1]!] };
    expect(modelValues(next).map((v) => v.slot)).toEqual([dimensionSlotId("f1", "d1")]);
  });
});

describe("setModelValue", () => {
  it("sets a dimension from a plain number, calculates what follows it, in one undo step", () => {
    const s = store();
    const r = setModelValue(s, dimensionSlotId("f1", "d1"), "50");
    expect(r).toMatchObject({ ok: true, value: { value: 50 } });
    expect(dimOf(s, "d1")).toEqual({ value: 50, unit: "mm" });
    expect(distanceOf(s)).toMatchObject({ value: 25, expression: "d5 / 2" });
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    expect(s.undo()).toBe(true);
    expect(dimOf(s, "d1").value).toBe(40);
    expect(distanceOf(s).value).toBe(20);
    expect(s.canUndo).toBe(false);
  });

  it("sets a dimension from a formula over a parameter and keeps the formula", () => {
    const s = store();
    addParameter(s, "Breite", "30");
    expect(setModelValue(s, dimensionSlotId("f1", "d2"), "Breite * 2 + 1 mm")).toMatchObject({ ok: true });
    expect(dimOf(s, "d2")).toEqual({ value: 61, unit: "mm", expression: "Breite * 2 + 1 mm" });
  });

  it("sets a formula field to a plain number and keeps its text, so it stays a listed value", () => {
    const s = store();
    expect(setModelValue(s, fieldSlotId("f2", ["distance"]), "12")).toMatchObject({ ok: true });
    expect(distanceOf(s)).toEqual({ value: 12, unit: "mm", expression: "12 mm" });
    expect(modelValues(s.getSnapshot()).map((v) => v.slot)).toContain(fieldSlotId("f2", ["distance"]));
  });

  it("writes the document unit into the text of a plain number typed without one", () => {
    const s = store();
    changeDocumentSettings(s, { lengthUnit: "in" });
    expect(setModelValue(s, fieldSlotId("f2", ["distance"]), "2")).toMatchObject({ ok: true });
    expect(distanceOf(s)).toMatchObject({ value: 50.8, expression: "2 in" });
  });

  it("refuses what cannot be read, naming the reason, and changes nothing", () => {
    const s = store();
    const before = s.getSnapshot();
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "abc")).toMatchObject({ ok: false, field: "value", error: "notANumber" });
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "Gibtsnicht * 2")).toMatchObject({ ok: false, field: "value", error: "expression", expression: { code: "unknownName" } });
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "-3")).toMatchObject({ ok: false, field: "value", error: "notPositive" });
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "")).toMatchObject({ ok: false, field: "value", error: "empty" });
    expect(s.getSnapshot()).toBe(before);
  });

  it("refuses a loop: a dimension cannot use the value that uses it", () => {
    const s = store();
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "d5 + 1")).toMatchObject({ ok: false, field: "value", error: "expression", expression: { code: "cycle" } });
  });

  it("refuses a change that would break a formula that follows it (an extrusion distance must not become 0)", () => {
    const s = store(mm(5, "d5 - 35"));
    const before = s.getSnapshot();
    expect(setModelValue(s, dimensionSlotId("f1", "d1"), "35")).toMatchObject({ ok: false, field: "value", error: "refused", refusal: { kind: "invalid" } });
    expect(s.getSnapshot()).toBe(before);
  });

  it("names a value that is not there", () => {
    expect(setModelValue(store(), "dimension:f1/d99", "1")).toEqual({ ok: false, field: "id", error: "notFound", id: "dimension:f1/d99" });
  });
});

describe("the dimensions that must be greater than 0 (one list, POSITIVE_DIMENSION_KINDS)", () => {
  /** Sketch f1 with an offset dimension d1 (5 mm, driving, between two lines) that follows the parameter "Breite". */
  function offsetFixture(): DocumentStore {
    const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
    const sketch: SketchFeature = {
      id: "f1",
      type: "sketch",
      name: "Skizze1",
      component: "root",
      visible: true,
      plane: { kind: "originPlane", plane: "xy" },
      sketch: {
        points: [
          { id: "p1", x: 0, y: 0 },
          { id: "p2", x: 40, y: 0 },
          { id: "p3", x: 0, y: 5 },
          { id: "p4", x: 40, y: 5 },
        ],
        lines: [
          { id: "l1", p1: "p1", p2: "p2", construction: false },
          { id: "l2", p1: "p3", p2: "p4", construction: false },
        ],
        circles: [],
        constraints: [{ id: "d1", kind: "offset", refs: ["l1", "l2"], value: mm(5, "Breite"), driving: true, number: 1, label }],
      },
    };
    return new DocumentStore({ ...base, nextId: 20, nextParameter: 7, parameters: [{ id: "q1", name: "Breite", value: mm(5), expression: "5 mm" }], timeline: [sketch] });
  }

  it("lists an offset as a positive value", () => {
    expect(modelValues(offsetFixture().getSnapshot())[0]).toMatchObject({ sign: "positive" });
  });

  it("refuses an offset of 0 or less, typed, over a formula or over a parameter, and changes nothing", () => {
    const s = offsetFixture();
    const before = s.getSnapshot();
    const slot = dimensionSlotId("f1", "d1");
    expect(setModelValue(s, slot, "-3")).toMatchObject({ ok: false, field: "value", error: "notPositive" });
    expect(setModelValue(s, slot, "0")).toMatchObject({ ok: false, field: "value", error: "notPositive" });
    expect(setModelValue(s, slot, "Breite - 8 mm")).toMatchObject({ ok: false, field: "value", error: "notPositive" });
    expect(setParameterValue(s, "q1", "0 mm")).toMatchObject({
      ok: false,
      field: "value",
      error: "refused",
      refusal: { kind: "invalid", problems: [{ where: { kind: "dimension", name: "d1", sketch: "Skizze1" }, error: { code: "notPositive" } }] },
    });
    expect(s.getSnapshot()).toBe(before);
  });
});
