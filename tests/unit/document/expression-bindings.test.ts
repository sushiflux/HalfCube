// Formulas in the document: values that follow the parameter or dimension they use inside one undo step, a rename that changes the
// formulas with it, what cannot be removed, loops and unknown names refused, a document opened with a value that differs from its
// formula, and documents without formulas that stay exactly as they were.
import { describe, expect, it } from "vitest";
import {
  dimensionSlotId,
  documentScope,
  expressionProblems,
  fieldSlotId,
  parameterSlotId,
  recalculateOpened,
  removalRefusal,
  renameInFormulas,
  settleExpressions,
} from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, removeParameter, renameParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { isDimension, type Dimension, type ExtrudeFeature, type HalfCubeDocument, type SketchFeature } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const label = { x: 0, y: 0 };

/** Two lines in one sketch (f1) with the dimensions d0 (first line) and d1 (second line), and an extrusion f2 of a region of it. */
function fixture(d0: number, d1: ReturnType<typeof mm>, distance: ReturnType<typeof mm> = mm(10)): HalfCubeDocument {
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
        { id: "p2", x: d0, y: 0 },
        { id: "p3", x: 0, y: 10 },
        { id: "p4", x: d1.value, y: 10 },
      ],
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p3", p2: "p4", construction: false },
      ],
      circles: [],
      constraints: [dim("d1", 5, ["l1"], mm(d0)), dim("d2", 6, ["l2"], d1)],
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
// d5 and d6 are the names (Dimension.number): d5 is the first line, d6 the second.
const dims = (doc: HalfCubeDocument): Dimension[] => (doc.timeline[0] as SketchFeature).sketch.constraints as Dimension[];
const distanceOf = (doc: HalfCubeDocument): ExtrudeFeature["distance"] => (doc.timeline[1] as ExtrudeFeature).distance;
/** The document with the dimension at `index` of the sketch changed (and the other one as it was). */
function withDim(doc: HalfCubeDocument, index: number, patch: Partial<Dimension>): HalfCubeDocument {
  const sketch = doc.timeline[0] as SketchFeature;
  const constraints = sketch.sketch.constraints.map((c, i) => (i === index && isDimension(c) ? { ...c, ...patch } : c));
  return { ...doc, timeline: [{ ...sketch, sketch: { ...sketch.sketch, constraints } }, ...doc.timeline.slice(1)] };
}

describe("a document without formulas", () => {
  it("is never changed: the same object, byte for byte", () => {
    const doc = fixture(40, mm(25));
    const settled = settleExpressions(doc);
    expect(settled).toEqual({ ok: true, doc, changes: [] });
    expect(settled.ok && settled.doc).toBe(doc);
    expect(recalculateOpened(doc).doc).toBe(doc);
    expect(serializeDocument(recalculateOpened(doc).doc)).toBe(serializeDocument(doc));
    expect(documentProblems(doc)).toEqual([]);
  });
  it("keeps plain parameters as they are, also texts a formula would read differently", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    addParameter(store, "a", "4 cm");
    addParameter(store, "b", "40");
    addParameter(store, "w", "45", "angle");
    const doc = store.getSnapshot();
    expect(doc.parameters.map((p) => p.expression)).toEqual(["4 cm", "40 mm", "45"]);
    expect(doc.parameters.every((p) => p.value.expression === undefined)).toBe(true);
    expect(settleExpressions(doc).ok && (settleExpressions(doc) as { doc: HalfCubeDocument }).doc).toBe(doc);
  });
  it("a parameter text that is a plain number is a fixed value even when the number differs (the value counts)", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    addParameter(store, "a", "40");
    const doc = { ...store.getSnapshot(), parameters: store.getSnapshot().parameters.map((p) => ({ ...p, value: { ...p.value, value: 99 } })) };
    expect(recalculateOpened(doc)).toEqual({ doc, count: 0 });
  });
});

describe("values that follow", () => {
  const doc = fixture(40, mm(80, "d5 * 2"), mm(80, "d6"));
  it("are calculated in the order of what they use", () => {
    expect(documentProblems(doc)).toEqual([]);
    const changed = withDim(doc, 0, { value: mm(50) });
    const settled = settleExpressions(changed);
    if (!settled.ok) throw new Error("should settle");
    expect(dims(settled.doc)[1]!.value).toEqual(mm(100, "d5 * 2"));
    expect(distanceOf(settled.doc)).toEqual(mm(100, "d6"));
    expect(settled.changes.map((c) => [c.where, c.before, c.after])).toEqual([
      [{ kind: "dimension", name: "d6", sketch: "Skizze1" }, 80, 100],
      [{ kind: "field", feature: "Extrusion1", field: "distance" }, 80, 100],
    ]);
    // What did not change is the same object.
    expect(settled.doc.components).toBe(doc.components);
    expect(dims(settled.doc)[0]).toBe(dims(changed)[0]);
  });
  it("follow a parameter, a dimension of another sketch and a chain, in the commit of the change (one undo step)", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc" }));
    expect(addParameter(store, "Breite", "40")).toMatchObject({ ok: true });
    // The fixture's document with the parameter in; formulas use it by name.
    const withDims = fixture(40, mm(80, "Breite * 2"), mm(80, "d6"));
    store.commit({ ...withDims, parameters: store.getSnapshot().parameters });
    const before = store.getSnapshot();
    expect(setParameterValue(store, "q1", "50 mm")).toMatchObject({ ok: true });
    const after = store.getSnapshot();
    expect(dims(after)[1]!.value.value).toBe(100);
    expect(distanceOf(after).value).toBe(100);
    // One commit for the parameter and everything that follows it: one undo takes all of it back.
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot()).toBe(after);
  });
  it("the store settles every commit, also one that only changes the value a formula uses", () => {
    const store = new DocumentStore(doc);
    const changed = withDim(doc, 0, { value: mm(10) });
    store.commit(changed);
    expect(dims(store.getSnapshot())[1]!.value.value).toBe(20);
    expect(distanceOf(store.getSnapshot()).value).toBe(20);
    store.undo();
    expect(dims(store.getSnapshot())[1]!.value.value).toBe(80);
  });
  it("a value within rounding noise of its formula is left as it is", () => {
    const noisy = fixture(40, mm(80.00000000001, "d5 * 2"));
    const settled = settleExpressions(noisy);
    expect(settled.ok && settled.doc).toBe(noisy);
  });
});

describe("what cannot follow is refused, nothing is written", () => {
  it("names the formula, the value it belongs to and why", () => {
    // d6 = d5 - 30: with d5 = 40 it is 10; d5 = 20 would give -10, no length for a distance.
    const doc = fixture(40, mm(10, "d5 - 30"));
    const changed = withDim(doc, 0, { value: mm(20) });
    const settled = settleExpressions(changed);
    expect(settled).toMatchObject({
      ok: false,
      problems: [{ where: { kind: "dimension", name: "d6", sketch: "Skizze1" }, expression: "d5 - 30", error: { code: "notPositive" } }],
    });
    expect(() => new DocumentStore(doc).commit(changed)).toThrow(/formula/);
  });
  it("refuses an extrusion that would get the length 0, and an angle between lines beyond 180", () => {
    const doc = fixture(40, mm(10), mm(10, "d5 - 30"));
    const changed = withDim(doc, 0, { value: mm(30) });
    expect(settleExpressions(changed)).toMatchObject({ ok: false, problems: [{ where: { kind: "field", field: "distance" }, error: { code: "zero" } }] });
    const angle = fixture(40, mm(10));
    const sketch = angle.timeline[0] as SketchFeature;
    const rays: Dimension = { id: "d9", kind: "angle", refs: ["l1", "l2"], value: { value: 200, unit: "deg", expression: "d5 / 1 mm * 5°" }, driving: true, number: 9, reverse: [false, false], label };
    const withAngle: HalfCubeDocument = { ...angle, timeline: [{ ...sketch, sketch: { ...sketch.sketch, constraints: [...sketch.sketch.constraints, rays] } }, ...angle.timeline.slice(1)] };
    expect(settleExpressions(withAngle)).toMatchObject({ ok: false, problems: [{ error: { code: "outOfRange", args: { min: 0, max: 180 } } }] });
  });
  it("finds a loop and an unknown name", () => {
    const loop = fixture(40, mm(80, "d6 * 2"), mm(1));
    const loopy = withDim(loop, 0, { value: mm(40, "d6 / 2") });
    expect(settleExpressions(loopy)).toMatchObject({ ok: false, problems: expect.arrayContaining([expect.objectContaining({ error: expect.objectContaining({ code: "cycle" }) })]) });
    const unknown = fixture(40, mm(80, "d5 * nothere"));
    expect(settleExpressions(unknown)).toMatchObject({ ok: false, problems: [{ error: { code: "unknownName" } }] });
  });
});

describe("what a field may use while it is typed", () => {
  const doc = fixture(40, mm(80, "d5 * 2"), mm(80, "d6"));
  it("sees parameters and driving dimensions with their values", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    addParameter(store, "Breite", "1 cm");
    const scope = documentScope({ ...doc, parameters: store.getSnapshot().parameters });
    expect(scope.resolve("breite")).toEqual({ value: 10, kind: "length" });
    expect(scope.resolve("d5")).toEqual({ value: 40, kind: "length" });
    expect(scope.resolve("d6")).toEqual({ value: 80, kind: "length" });
    expect(scope.resolve("nothere")).toBeUndefined();
  });
  it("does not know a reference dimension, and not a dimension without a number", () => {
    const reference = withDim(withDim(doc, 0, { driving: false, value: mm(40) }), 1, { number: undefined });
    const scope = documentScope(reference);
    expect(scope.resolve("d5")).toBeUndefined();
    expect(scope.resolve("d6")).toBeUndefined();
  });
  it("refuses what would close a loop: the edited value and everything that uses it", () => {
    const scope = documentScope(doc, dimensionSlotId("f1", "d1"));
    const read = (text: string) => parseValueInput(text, { kind: "length", scope, sign: "positive" });
    expect(read("d5 + 1 mm")).toMatchObject({ ok: false, expression: { code: "cycle", args: { cycle: "d5 → d5 → d5" } } });
    expect(read("d6 * 2")).toMatchObject({ ok: false, expression: { code: "cycle" } });
    expect(documentScope(doc, dimensionSlotId("f1", "d2")).closesLoop?.("d5")).toBe(false);
    expect(parseValueInput("d5 / 2", { kind: "length", scope: documentScope(doc, dimensionSlotId("f1", "d2")) })).toMatchObject({ ok: true, value: { value: 20, expression: "d5 / 2" } });
    // The length of the extrusion is used by nothing, so it may use anything.
    expect(parseValueInput("d6 + 1 mm", { kind: "length", scope: documentScope(doc, fieldSlotId("f2", ["distance"])) })).toMatchObject({ ok: true });
  });
});

describe("parameters with formulas", () => {
  const fresh = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
  it("takes a formula over other parameters and keeps the number it gives", () => {
    const store = fresh();
    addParameter(store, "Breite", "40");
    expect(addParameter(store, "Halb", "Breite / 2")).toMatchObject({ ok: true, parameter: { name: "Halb", value: { value: 20, unit: "mm" }, expression: "Breite / 2" } });
    expect(addParameter(store, "Winkel", "2 * 30°", "angle")).toMatchObject({ ok: true, parameter: { value: { value: 60, unit: "deg" }, expression: "2 * 30°" } });
    expect(store.getSnapshot().parameters.every((p) => p.value.expression === undefined)).toBe(true);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
  it("calculates what follows when the parameter changes, in one undo step", () => {
    const store = fresh();
    addParameter(store, "Breite", "40");
    addParameter(store, "Halb", "Breite / 2");
    addParameter(store, "Viertel", "Halb / 2");
    const before = store.getSnapshot();
    expect(setParameterValue(store, "q1", "100")).toMatchObject({ ok: true });
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([100, 50, 25]);
    store.undo();
    expect(store.getSnapshot()).toBe(before);
    expect(before.parameters.map((p) => p.value.value)).toEqual([40, 20, 10]);
  });
  it("refuses a value that closes a loop, an unknown name and a value that breaks a formula; nothing changes", () => {
    const store = fresh();
    addParameter(store, "A", "40");
    addParameter(store, "B", "A * 2");
    const before = store.getSnapshot();
    expect(setParameterValue(store, "q1", "B + 1 mm")).toMatchObject({ ok: false, field: "value", error: "expression", expression: { code: "cycle" } });
    expect(setParameterValue(store, "q1", "A + 1 mm")).toMatchObject({ ok: false, error: "expression", expression: { code: "cycle" } });
    expect(setParameterValue(store, "q2", "C + 1 mm")).toMatchObject({ ok: false, error: "expression", expression: { code: "unknownName" } });
    expect(addParameter(store, "X", "Y * 2")).toMatchObject({ ok: false, error: "expression", expression: { code: "unknownName" } });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(true);
    // A parameter that formulas use cannot go to a value that makes them fail.
    const doc = fixture(40, mm(10, "A - 30"), mm(10));
    const s2 = new DocumentStore({ ...doc, parameters: store.getSnapshot().parameters });
    const bad = fixture(40, mm(10, "A - 30 mm"));
    s2.commit({ ...bad, parameters: store.getSnapshot().parameters });
    expect(setParameterValue(s2, "q1", "20 mm")).toMatchObject({ ok: false, field: "value", error: "refused", refusal: { kind: "invalid", problems: [{ where: { kind: "dimension", name: "d6" }, error: { code: "notPositive" } }] } });
    expect(s2.getSnapshot().parameters[0]!.value.value).toBe(40);
  });
  it("renames the formulas that use the name, in the same undo step", () => {
    const store = fresh();
    addParameter(store, "Breite", "40");
    addParameter(store, "Halb", "breite / 2 + Breite * 0");
    const bad = fixture(40, mm(80, "BREITE * 2"), mm(80, "d6"));
    store.commit({ ...bad, parameters: store.getSnapshot().parameters });
    const before = store.getSnapshot();
    expect(renameParameter(store, "q1", "Stärke")).toMatchObject({ ok: true, parameter: { name: "Stärke" } });
    const doc = store.getSnapshot();
    expect(doc.parameters.map((p) => [p.name, p.expression])).toEqual([["Stärke", "40 mm"], ["Halb", "Stärke / 2 + Stärke * 0"]]);
    expect(dims(doc)[1]!.value.expression).toBe("Stärke * 2");
    expect(distanceOf(doc).expression).toBe("d6");
    expect(documentProblems(doc)).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    // The values did not move.
    expect(doc.parameters.map((p) => p.value.value)).toEqual([40, 20]);
  });
  it("renames only whole names and keeps the rest of the text where it was", () => {
    const doc = fixture(40, mm(80, "Breite2 * 2 + Breite*2"), mm(80, "d6"));
    const next = renameInFormulas(doc, "Breite", "W");
    expect(dims(next)[1]!.value.expression).toBe("Breite2 * 2 + W*2");
    expect(renameInFormulas(doc, "nothing", "x")).toBe(doc);
  });
  it("does not accept a name that stands for a function or pi", () => {
    const store = fresh();
    for (const name of ["sin", "pi", "MAX", "round"]) expect(addParameter(store, name, "1")).toMatchObject({ ok: false, field: "name" });
    expect(addParameter(store, "sin", "1")).toMatchObject({ error: "reservedFunction" });
    expect(addParameter(store, "pi", "1")).toMatchObject({ error: "reservedConstant" });
  });
  it("cannot remove a parameter that a formula uses, and says which value does", () => {
    const store = fresh();
    addParameter(store, "Breite", "40");
    addParameter(store, "Halb", "Breite / 2");
    const before = store.getSnapshot();
    expect(removeParameter(store, "q1")).toEqual({
      ok: false,
      field: "id",
      error: "inUse",
      id: "q1",
      refusal: { kind: "inUse", what: { kind: "parameter", name: "Breite" }, users: [{ kind: "parameter", name: "Halb" }] },
    });
    expect(store.getSnapshot()).toBe(before);
    // The one that uses it may go, and then the other may too.
    expect(removeParameter(store, "q2")).toEqual({ ok: true });
    expect(removeParameter(store, "q1")).toEqual({ ok: true });
  });
  it("lets values go together that only use each other", () => {
    const store = fresh();
    addParameter(store, "A", "40");
    addParameter(store, "B", "A * 2");
    expect(removalRefusal(store.getSnapshot(), [parameterSlotId("q1"), parameterSlotId("q2")])).toBeNull();
    expect(removalRefusal(store.getSnapshot(), [parameterSlotId("q1")])).toMatchObject({ kind: "inUse" });
  });
});

describe("the document unit and stored formulas", () => {
  it("a formula typed in a millimetre document gives the same values after the unit changed", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    addParameter(store, "A", "40");
    const read = parseValueInput("A + 10", { kind: "length", settings: store.getSnapshot().settings, scope: documentScope(store.getSnapshot()) });
    if (!read.ok) throw new Error("should read");
    expect(read.value).toMatchObject({ value: 50, expression: "A + 10 mm" });
    expect(addParameter(store, "B", "A + 10")).toMatchObject({ ok: true, parameter: { expression: "A + 10 mm", value: { value: 50 } } });
    changeDocumentSettings(store, { lengthUnit: "in" });
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([40, 50]);
    expect(setParameterValue(store, "q1", "2 in")).toMatchObject({ ok: true });
    expect(store.getSnapshot().parameters.map((p) => p.value.value)).toEqual([50.8, 60.8]);
  });
});

describe("opening", () => {
  it("replaces a stored value that differs from its formula, and counts them", () => {
    const stale = fixture(40, mm(81, "d5 * 2"), mm(79, "d6"));
    const opened = recalculateOpened(stale);
    expect(opened.count).toBe(2);
    expect(dims(opened.doc)[1]!.value.value).toBe(80);
    expect(distanceOf(opened.doc).value).toBe(80);
    expect(recalculateOpened(opened.doc)).toEqual({ doc: opened.doc, count: 0 });
  });
  it("names an invalid formula of a file, with the place and the cause, instead of correcting it", () => {
    expect(expressionProblems(fixture(40, mm(80, "d5 * nothere")))).toEqual([
      'document.timeline[0].sketch.constraints[1].value.expression: the formula "d5 * nothere" cannot be used (unknownName at 5).',
    ]);
    expect(expressionProblems(fixture(40, mm(80, "d5 +")))[0]).toContain('"d5 +" cannot be used (unexpectedEnd');
    expect(expressionProblems(fixture(40, mm(80), mm(10, "d9 + 1")))[0]).toContain("document.timeline[1].distance.expression");
    const loop = fixture(40, mm(80, "d6"));
    const loopy = withDim(loop, 0, { value: mm(1, "d6") });
    expect(expressionProblems(loopy).join("\n")).toContain("cycle");
    expect(documentProblems(loopy).join("\n")).toContain("cycle");
    // A stored value that only differs is no problem.
    expect(documentProblems(fixture(40, mm(81, "d5 * 2")))).toEqual([]);
  });
  it("says that a reference dimension cannot have a formula", () => {
    const doc = fixture(40, mm(80));
    const bad = withDim(doc, 0, { driving: false, value: mm(40, "5 mm") });
    expect(expressionProblems(bad)[0]).toContain("reference dimension only measures");
  });
});

describe("saving", () => {
  it("writes the formulas with the values and reads them back the same", () => {
    const doc = fixture(40, mm(80, "d5 * 2"), mm(80, "d6"));
    const text = serializeDocument(doc);
    expect(text).toContain('"expression": "d5 * 2"');
    const back = JSON.parse(text) as HalfCubeDocument;
    expect(back).toEqual(doc);
    expect(documentProblems(back)).toEqual([]);
    expect(recalculateOpened(back).count).toBe(0);
  });
  it("writes a document without formulas as before: no expression anywhere", () => {
    expect(serializeDocument(fixture(40, mm(25)))).not.toContain("expression");
  });
});

describe("the quantities of a pattern of a sketch", () => {
  const deg = (value: number, expression?: string) => ({ value, unit: "deg" as const, ...(expression !== undefined ? { expression } : {}) });

  interface Quantities {
    spacing1?: ReturnType<typeof mm>;
    spacing2?: ReturnType<typeof mm>;
    direction2?: ReturnType<typeof deg>;
    angle?: ReturnType<typeof deg>;
  }

  /** The fixture's sketch with a rectangular pattern m1 of its first line and a circular pattern m2 of its second, with the given quantities. */
  function withPatterns(q: Quantities, only?: "m1" | "m2"): HalfCubeDocument {
    const doc = fixture(40, mm(80));
    const sketch = doc.timeline[0] as SketchFeature;
    const all = [
      {
        id: "m1",
        kind: "rectangular" as const,
        sources: ["l1"],
        count1: 3,
        count2: 2,
        direction1: deg(0),
        spacing1: q.spacing1 ?? mm(20),
        direction2: q.direction2 ?? deg(90),
        spacing2: q.spacing2 ?? mm(20),
        instances: [],
      },
      { id: "m2", kind: "circular" as const, sources: ["l2"], count1: 4, center: "p1", angle: q.angle ?? deg(360), instances: [] },
    ];
    const patterns = only ? all.filter((p) => p.id === only) : all;
    return { ...doc, timeline: [{ ...sketch, sketch: { ...sketch.sketch, patterns } }, ...doc.timeline.slice(1)] };
  }
  const patternsOf = (doc: HalfCubeDocument) => (doc.timeline[0] as SketchFeature).sketch.patterns!;
  /** A store holding the document and the parameters Abstand (20 mm), Winkel (270 deg) and Richtung (30 deg). */
  function storeWith(q: Quantities, only?: "m1" | "m2") {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc" }));
    addParameter(store, "Abstand", "20");
    addParameter(store, "Winkel", "270°", "angle");
    addParameter(store, "Richtung", "30°", "angle");
    store.commit({ ...withPatterns(q, only), parameters: store.getSnapshot().parameters });
    return store;
  }

  it("follow a parameter: spacings, direction and angle are calculated with the commit that changes it, one undo step each", () => {
    const store = storeWith({ spacing1: mm(20, "Abstand"), spacing2: mm(10, "Abstand / 2"), direction2: deg(120, "Richtung + 90 deg"), angle: deg(270, "Winkel") });
    const before = store.getSnapshot();
    expect(setParameterValue(store, "q1", "30 mm")).toMatchObject({ ok: true });
    const afterSpacing = store.getSnapshot();
    expect(setParameterValue(store, "q3", "45°")).toMatchObject({ ok: true });
    expect(setParameterValue(store, "q2", "180°")).toMatchObject({ ok: true });
    const [rect, circ] = patternsOf(store.getSnapshot());
    expect(rect).toMatchObject({ spacing1: mm(30, "Abstand"), spacing2: mm(15, "Abstand / 2"), direction2: deg(135, "Richtung + 90 deg") });
    expect(circ).toMatchObject({ angle: deg(180, "Winkel") });
    // A quantity without a formula stays as it was.
    expect(rect!.direction1).toEqual(deg(0));
    // The first change took spacing1 and spacing2 together: one undo gives the document before it back.
    expect(store.undo() && store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(afterSpacing);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(patternsOf(before)[0]!.spacing1?.value).toBe(20);
  });

  it("settle a stored value that differs from the formula, naming it by the field, and keep the formula text", () => {
    // Not through a store (it settles every commit): a document as a file can hold it.
    const parameters = storeWith({}).getSnapshot().parameters;
    const settled = settleExpressions({ ...withPatterns({ spacing1: mm(7, "Abstand") }), parameters });
    if (!settled.ok) throw new Error("should settle");
    expect(patternsOf(settled.doc)[0]!.spacing1).toEqual(mm(20, "Abstand"));
    expect(settled.changes.map((c) => [c.where, c.before, c.after])).toEqual([[{ kind: "field", feature: "Skizze1", field: "patternSpacing1" }, 7, 20]]);
  });

  it("refuse a result that is not allowed for what it is: a spacing of 0, an angle beyond 360; nothing changes", () => {
    const store = storeWith({ spacing1: mm(20, "Abstand"), angle: deg(270, "Winkel") });
    const before = store.getSnapshot();
    const zero = setParameterValue(store, "q1", "0");
    expect(zero).toMatchObject({ ok: false });
    expect(JSON.stringify(zero)).toContain("patternSpacing1");
    const over = setParameterValue(store, "q2", "400°");
    expect(over).toMatchObject({ ok: false });
    expect(JSON.stringify(over)).toContain("patternAngle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("are named in the problems of a file with their place in the document", () => {
    expect(expressionProblems(withPatterns({ spacing1: mm(20, "nothere") }))).toEqual([
      'document.timeline[0].sketch.patterns[0].spacing1.expression: the formula "nothere" cannot be used (unknownName at 0).',
    ]);
    const two = expressionProblems(withPatterns({ spacing1: mm(20, "nothere"), angle: deg(90, "alsonot") }));
    expect(two).toHaveLength(2);
    expect(two[1]).toContain("document.timeline[0].sketch.patterns[1].angle.expression");
  });

  it("find the pattern by its place in the list when patterns before it are gone", () => {
    const store = storeWith({ angle: deg(270, "Winkel") }, "m2");
    expect(setParameterValue(store, "q2", "90°")).toMatchObject({ ok: true });
    expect(patternsOf(store.getSnapshot())).toMatchObject([{ id: "m2", angle: deg(90, "Winkel") }]);
  });

  it("a document without pattern formulas is not changed: the same object", () => {
    const doc = withPatterns({});
    const settled = settleExpressions(doc);
    expect(settled).toMatchObject({ ok: true, changes: [] });
    expect(settled.ok && settled.doc).toBe(doc);
  });

  it("are saved and read back with their formulas, and the file check accepts them", () => {
    const doc = withPatterns({ spacing1: mm(20, "10 mm + 10 mm"), angle: deg(90, "3 * 30°") });
    const back = JSON.parse(serializeDocument(doc)) as HalfCubeDocument;
    expect(back).toEqual(doc);
    expect(documentProblems(back)).toEqual([]);
  });
});
