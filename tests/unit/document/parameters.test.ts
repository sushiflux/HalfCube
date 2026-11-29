// Parameter scaffold: name rules, add, rename, set value, remove; each change is one undo step.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, parameterNameError, removeParameter, renameParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { parseQuantity } from "../../../app/src/document/quantity.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";

const fresh = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
const names = (s: DocumentStore) => s.getSnapshot().parameters.map((p) => p.name);

describe("parameter names", () => {
  const doc = createEmptyDocument({ rootName: "Teil", documentId: "d" });
  it("accepts identifiers, also with umlauts, digits and underscores", () => {
    for (const n of ["width", "Breite", "Länge", "_x", "a1", "wall_thickness", "d", "dd1", "d1x", "x2"]) expect({ n, error: parameterNameError(doc, n) }).toEqual({ n, error: null });
  });
  it("refuses what is not an identifier", () => {
    expect(parameterNameError(doc, "")).toBe("empty");
    for (const n of ["1a", "a b", "a-b", "a.b", "a+b", "a(b)", "Ü€", " a", "a\n"]) expect({ n, error: parameterNameError(doc, n) }).toEqual({ n, error: "notIdentifier" });
    expect(parameterNameError(doc, "a".repeat(64))).toBeNull();
    expect(parameterNameError(doc, "a".repeat(65))).toBe("tooLong");
  });
  it("reserves the whole pattern of the automatic dimension names, ignoring case", () => {
    for (const n of ["d0", "d1", "D1", "d42", "d007", "d999999"]) expect({ n, error: parameterNameError(doc, n) }).toEqual({ n, error: "reservedDimension" });
  });
  it("reserves unit words so a later formula stays unambiguous", () => {
    for (const n of ["mm", "cm", "m", "in", "IN", "ft", "deg", "rad"]) expect({ n, error: parameterNameError(doc, n) }).toEqual({ n, error: "reservedUnit" });
    expect(parameterNameError(doc, "mm2")).toBeNull();
  });
});

describe("addParameter", () => {
  it("adds a parameter with a stored mm value and the typed text", () => {
    const store = fresh();
    const r = addParameter(store, "  Breite ", " 4 cm ");
    expect(r).toMatchObject({ ok: true, parameter: { id: "q1", name: "Breite", value: { value: 40, unit: "mm" }, expression: "4 cm" } });
    expect(store.getSnapshot().parameters).toHaveLength(1);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
  it("is one undo step and ids are not reused after undo", () => {
    const store = fresh();
    addParameter(store, "a", "1");
    expect(store.undo()).toBe(true);
    expect(store.canUndo).toBe(false);
    expect(store.getSnapshot().parameters).toEqual([]);
    const r = addParameter(store, "a", "1");
    expect(r.ok && r.parameter.id).toBe("q2");
    expect(store.redo()).toBe(false);
  });
  it("reads a number without unit in the document unit", () => {
    const store = fresh();
    changeDocumentSettings(store, { lengthUnit: "in" });
    expect(addParameter(store, "w", "2")).toMatchObject({ ok: true, parameter: { value: { value: 50.8, unit: "mm" }, expression: "2 in" } });
    expect(addParameter(store, "angle", "45", "angle")).toMatchObject({ ok: true, parameter: { value: { value: 45, unit: "deg" } } });
  });
  it("keeps the unit that applied when the text was typed: a bare number gets the document unit written in", () => {
    const store = fresh();
    const a = addParameter(store, "w", " 40 ");
    expect(a).toMatchObject({ ok: true, parameter: { value: { value: 40, unit: "mm" }, expression: "40 mm" } });
    // The document unit changes later: the stored value (mm) and the expression still agree.
    changeDocumentSettings(store, { lengthUnit: "in" });
    expect(store.getSnapshot().parameters[0]).toMatchObject({ value: { value: 40 }, expression: "40 mm" });
    expect(parseQuantity(store.getSnapshot().parameters[0]!.expression ?? "", "length", { settings: store.getSnapshot().settings })).toMatchObject({ ok: true, value: { value: 40 } });
  });
  it("keeps a unit the user typed exactly as typed, also in another document unit", () => {
    const store = fresh();
    changeDocumentSettings(store, { lengthUnit: "in" });
    expect(addParameter(store, "a", "4 cm")).toMatchObject({ ok: true, parameter: { expression: "4 cm" } });
    expect(addParameter(store, "b", '1,5"')).toMatchObject({ ok: true, parameter: { expression: '1,5"' } });
    expect(addParameter(store, "c", "2.5")).toMatchObject({ ok: true, parameter: { expression: "2.5 in" } });
    expect(addParameter(store, "d", ",5")).toMatchObject({ ok: true, parameter: { expression: ",5 in" } });
    expect(addParameter(store, "e", "1e2")).toMatchObject({ ok: true, parameter: { expression: "1e2 in" } });
  });
  it("an angle keeps its text (degrees need no unit)", () => {
    const store = fresh();
    expect(addParameter(store, "ang", "45", "angle")).toMatchObject({ ok: true, parameter: { expression: "45" } });
    expect(addParameter(store, "ang2", "0.5 rad", "angle")).toMatchObject({ ok: true, parameter: { expression: "0.5 rad" } });
  });
  it("setParameterValue writes the unit in as well", () => {
    const store = fresh();
    changeDocumentSettings(store, { lengthUnit: "cm" });
    const a = addParameter(store, "w", "1 mm");
    const id = a.ok ? a.parameter.id : "";
    expect(setParameterValue(store, id, "3")).toMatchObject({ ok: true, parameter: { value: { value: 30 }, expression: "3 cm" } });
  });
  it("refuses a duplicate name ignoring case and leaves the document untouched", () => {
    const store = fresh();
    addParameter(store, "Breite", "10");
    const before = store.getSnapshot();
    expect(addParameter(store, "breite", "20")).toEqual({ ok: false, field: "name", error: "duplicate", name: "breite" });
    expect(addParameter(store, "BREITE", "20")).toMatchObject({ error: "duplicate" });
    expect(addParameter(store, "LÄNGE", "1")).toMatchObject({ ok: true });
    expect(addParameter(store, "länge", "1")).toMatchObject({ error: "duplicate" });
    expect(store.getSnapshot().parameters).toHaveLength(2);
    expect(store.getSnapshot()).not.toBe(before);
  });
  it("names a clash with a dimension name and a bad value", () => {
    const store = fresh();
    const before = store.getSnapshot();
    expect(addParameter(store, "d1", "10")).toMatchObject({ ok: false, field: "name", error: "reservedDimension" });
    expect(addParameter(store, "ok", "abc")).toMatchObject({ ok: false, field: "value", error: "notANumber", text: "abc" });
    expect(addParameter(store, "ok", "3 yd")).toMatchObject({ ok: false, field: "value", error: "unknownUnit", unit: "yd" });
    expect(addParameter(store, "ok", "")).toMatchObject({ ok: false, field: "value", error: "empty" });
    expect(addParameter(store, "ok", "30 deg")).toMatchObject({ ok: false, field: "value", error: "wrongUnit" });
    expect(addParameter(store, "ok", "600 m")).toMatchObject({ ok: false, field: "value", error: "tooLarge" });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });
  it("does not use up an id when the input is refused", () => {
    const store = fresh();
    addParameter(store, "1bad", "1");
    addParameter(store, "ok", "x");
    expect(addParameter(store, "good", "1")).toMatchObject({ parameter: { id: "q1" } });
  });
});

describe("renameParameter", () => {
  it("renames in one undo step", () => {
    const store = fresh();
    const a = addParameter(store, "a", "1");
    const id = a.ok ? a.parameter.id : "";
    expect(renameParameter(store, id, " b ")).toMatchObject({ ok: true, parameter: { name: "b" } });
    expect(names(store)).toEqual(["b"]);
    store.undo();
    expect(names(store)).toEqual(["a"]);
  });
  it("lets a parameter change only the case of its own name", () => {
    const store = fresh();
    const a = addParameter(store, "a", "1");
    const id = a.ok ? a.parameter.id : "";
    expect(renameParameter(store, id, "A")).toMatchObject({ ok: true });
    expect(names(store)).toEqual(["A"]);
  });
  it("refuses a name another parameter has and one that breaks the rules", () => {
    const store = fresh();
    addParameter(store, "a", "1");
    const b = addParameter(store, "b", "2");
    const id = b.ok ? b.parameter.id : "";
    expect(renameParameter(store, id, "A")).toMatchObject({ ok: false, error: "duplicate" });
    expect(renameParameter(store, id, "d3")).toMatchObject({ ok: false, error: "reservedDimension" });
    expect(renameParameter(store, id, "x y")).toMatchObject({ ok: false, error: "notIdentifier" });
    expect(names(store)).toEqual(["a", "b"]);
  });
  it("makes no undo step for the same name and reports an unknown id", () => {
    const store = fresh();
    const a = addParameter(store, "a", "1");
    const id = a.ok ? a.parameter.id : "";
    const before = store.getSnapshot();
    expect(renameParameter(store, id, "a")).toMatchObject({ ok: true });
    expect(store.getSnapshot()).toBe(before);
    expect(renameParameter(store, "q99", "z")).toEqual({ ok: false, field: "id", error: "notFound", id: "q99" });
  });
});

describe("setParameterValue", () => {
  it("sets value and typed text in one undo step and keeps the kind", () => {
    const store = fresh();
    const a = addParameter(store, "w", "10");
    const id = a.ok ? a.parameter.id : "";
    expect(setParameterValue(store, id, "1,5 in")).toMatchObject({ ok: true, parameter: { value: { value: 38.1, unit: "mm" }, expression: "1,5 in" } });
    expect(store.getSnapshot().parameters[0]).toMatchObject({ value: { value: 38.1 }, expression: "1,5 in" });
    store.undo();
    expect(store.getSnapshot().parameters[0]).toMatchObject({ value: { value: 10 }, expression: "10 mm" });
    expect(store.canUndo).toBe(true);
  });
  it("keeps an angle an angle", () => {
    const store = fresh();
    const a = addParameter(store, "turn", "45", "angle");
    const id = a.ok ? a.parameter.id : "";
    expect(setParameterValue(store, id, "90")).toMatchObject({ ok: true, parameter: { value: { value: 90, unit: "deg" } } });
    expect(setParameterValue(store, id, "5 mm")).toMatchObject({ ok: false, field: "value", error: "wrongUnit" });
  });
  it("leaves the document alone on a bad value or an unknown id", () => {
    const store = fresh();
    const a = addParameter(store, "w", "10");
    const id = a.ok ? a.parameter.id : "";
    const before = store.getSnapshot();
    expect(setParameterValue(store, id, "ten")).toMatchObject({ ok: false, error: "notANumber" });
    expect(setParameterValue(store, "q99", "1")).toMatchObject({ ok: false, field: "id", error: "notFound" });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("removeParameter", () => {
  it("removes in one undo step and undo brings it back in place", () => {
    const store = fresh();
    addParameter(store, "a", "1");
    const b = addParameter(store, "b", "2");
    addParameter(store, "c", "3");
    expect(removeParameter(store, b.ok ? b.parameter.id : "")).toEqual({ ok: true });
    expect(names(store)).toEqual(["a", "c"]);
    store.undo();
    expect(names(store)).toEqual(["a", "b", "c"]);
  });
  it("frees the name for a new parameter but not the id", () => {
    const store = fresh();
    const a = addParameter(store, "a", "1");
    removeParameter(store, a.ok ? a.parameter.id : "");
    expect(addParameter(store, "a", "2")).toMatchObject({ ok: true, parameter: { id: "q2" } });
  });
  it("reports an unknown id", () => {
    const store = fresh();
    expect(removeParameter(store, "q1")).toEqual({ ok: false, field: "id", error: "notFound", id: "q1" });
    expect(store.canUndo).toBe(false);
  });
});
