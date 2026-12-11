// The mass unit of the document settings: g, kg or lb; absent means g and is the one stored form of g.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DEFAULT_MASS_UNIT, MASS_UNITS, changeDocumentSettings, isMassUnit, massUnitOf } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";

const fresh = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));

describe("the mass unit", () => {
  it("is grams in a document that says nothing, and the three units are known", () => {
    expect(DEFAULT_MASS_UNIT).toBe("g");
    expect([...MASS_UNITS]).toEqual(["g", "kg", "lb"]);
    expect(massUnitOf(fresh().getSnapshot().settings)).toBe("g");
    expect(massUnitOf({ massUnit: "lb" })).toBe("lb");
    for (const v of ["g", "kg", "lb"]) expect(isMassUnit(v)).toBe(true);
    for (const v of ["oz", "G", "", null, 3]) expect(isMassUnit(v)).toBe(false);
  });

  it("changes as one undo step and leaves the other settings alone", () => {
    const store = fresh();
    const result = changeDocumentSettings(store, { massUnit: "kg" });
    expect(result).toEqual({ ok: true, settings: { lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3, massUnit: "kg" } });
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(store.undo()).toBe(true);
    expect("massUnit" in store.getSnapshot().settings).toBe(false);
    expect(store.canUndo).toBe(false);
    expect(store.redo()).toBe(true);
    expect(store.getSnapshot().settings.massUnit).toBe("kg");
  });

  it("is stored only when it is not grams: setting g takes the field out", () => {
    const store = fresh();
    changeDocumentSettings(store, { massUnit: "lb" });
    changeDocumentSettings(store, { massUnit: "g" });
    expect("massUnit" in store.getSnapshot().settings).toBe(false);
    expect(changeDocumentSettings(fresh(), { massUnit: "g" })).toMatchObject({ ok: true });
  });

  it("makes no undo step when nothing changes, and refuses a unit that does not exist", () => {
    const store = fresh();
    const before = store.getSnapshot();
    expect(changeDocumentSettings(store, { massUnit: "g" })).toEqual({ ok: true, settings: before.settings });
    changeDocumentSettings(store, { massUnit: "kg" });
    const kg = store.getSnapshot();
    changeDocumentSettings(store, { massUnit: "kg" });
    expect(store.getSnapshot()).toBe(kg);
    expect(changeDocumentSettings(store, { massUnit: "oz" as never })).toEqual({ ok: false, field: "massUnit", error: "invalid" });
    expect(store.getSnapshot()).toBe(kg);
  });

  it("changes together with a length unit in one step", () => {
    const store = fresh();
    changeDocumentSettings(store, { lengthUnit: "in", massUnit: "lb" });
    expect(store.getSnapshot().settings).toMatchObject({ lengthUnit: "in", massUnit: "lb" });
    store.undo();
    expect(store.canUndo).toBe(false);
  });
});
