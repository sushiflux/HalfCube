// The model of the parameter dialog: the rows of the three groups in their order, what a typed text would do (checked without changing the
// document), the words of every problem in both languages, what cannot be deleted, the limit of a comment, and which message line wins.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { addParameter, inferParameterKind, parameterNameError, renameParameter, setParameterComment, setParameterFavorite } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { isDimension, type Dimension, type ExtrudeFeature, type HalfCubeDocument, type SketchFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import {
  allRows,
  buildRows,
  checkComment,
  checkExpression,
  checkName,
  checkNew,
  commentCounter,
  describeProblem,
  fieldInfo,
  filterCounts,
  freeCopyName,
  modelFieldLabel,
  modelRowLabel,
  removeRefusal,
  rowSource,
  stripMessage,
  visibleRows,
  type ParameterFilter,
  type ParameterRow,
} from "../../../app/src/screens/main/parameters-model.ts";
import { bindingRefusalText } from "../../../app/src/model/expression-texts.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const label = { x: 0, y: 0 };

/** Sketch f1 (d5, d6 = 40, 25 mm) and an extrusion f2 whose distance is "d5 / 2"; no parameters yet. */
function model(distance = mm(20, "d5 / 2")): HalfCubeDocument {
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

/** The model above with the parameters Breite (40 mm), Höhe (2 * Breite, favourite, with a note), Neigung (15 deg), in this order. */
function fixture(): { store: DocumentStore; ids: Record<"Breite" | "Höhe" | "Neigung", string> } {
  const store = new DocumentStore(model());
  const a = addParameter(store, "Breite", "40");
  const b = addParameter(store, "Höhe", "2 * Breite");
  const c = addParameter(store, "Neigung", "15°", "angle");
  if (!a.ok || !b.ok || !c.ok) throw new Error("fixture");
  setParameterFavorite(store, b.parameter.id, true);
  setParameterComment(store, b.parameter.id, "Innenhöhe");
  return { store, ids: { Breite: a.parameter.id, Höhe: b.parameter.id, Neigung: c.parameter.id } };
}
const rowsOf = (doc: HalfCubeDocument, over: Partial<{ decimalComma: boolean; sketchOpen: boolean }> = {}) => buildRows(doc, { decimalComma: false, sketchOpen: false, ...over });
const byName = (rows: ParameterRow[], name: string) => rows.find((r) => r.name === name)!;

describe("buildRows", () => {
  it("makes the three groups: favourites (shown only there), the other user parameters in document order, the model values in timeline order", () => {
    const { store } = fixture();
    const rows = rowsOf(store.getSnapshot());
    expect(rows.favorite.map((r) => r.name)).toEqual(["Höhe"]);
    expect(rows.user.map((r) => r.name)).toEqual(["Breite", "Neigung"]);
    expect(rows.model.map((r) => [r.owner, r.field])).toEqual([
      ["Skizze1", { kind: "dimension", name: "d5" }],
      ["Skizze1", { kind: "dimension", name: "d6" }],
      ["Extrusion1", { kind: "field", field: "distance" }],
    ]);
    // The flat table: the user parameters in document order (the favourite among them), then the model values.
    expect(allRows(rows).map((r) => r.group)).toEqual(["user", "favorite", "user", "model", "model", "model"]);
    expect(allRows(rows).map((r) => r.name)).toEqual(["Breite", "Höhe", "Neigung", "", "", ""]);
    expect(new Set(allRows(rows).map((r) => r.key)).size).toBe(6);
  });

  it("fills name, expression, value, unit, comment and favourite mark of a user parameter", () => {
    const rows = rowsOf(fixture().store.getSnapshot());
    expect(rows.favorite[0]).toMatchObject({ kind: "user", name: "Höhe", expression: "2 * Breite", value: "80", unit: "mm", comment: "Innenhöhe", favorite: true, quantity: "length", locked: false });
    expect(byName(rows.user, "Breite")).toMatchObject({ expression: "40 mm", value: "40", unit: "mm", comment: "", favorite: false });
    expect(byName(rows.user, "Neigung")).toMatchObject({ expression: "15°", value: "15", unit: "°", quantity: "angle" });
  });

  it("shows a value without a formula text as the number with its unit, and a model formula as typed", () => {
    const rows = rowsOf(fixture().store.getSnapshot());
    expect(rows.model.map((r) => [r.expression, r.value, r.unit])).toEqual([["40 mm", "40", "mm"], ["25 mm", "25", "mm"], ["d5 / 2", "20", "mm"]]);
  });

  it("follows the document unit and the decimal comma", () => {
    const { store } = fixture();
    changeDocumentSettings(store, { lengthUnit: "in" });
    const rows = rowsOf(store.getSnapshot(), { decimalComma: true });
    expect(byName(rows.user, "Breite")).toMatchObject({ value: "1,575", unit: "in" });
    expect(rows.model[0]).toMatchObject({ expression: "1,575 in", unit: "in" });
  });

  it("locks the model values (never the user parameters) while a sketch is open", () => {
    const rows = rowsOf(fixture().store.getSnapshot(), { sketchOpen: true });
    expect(rows.model.every((r) => r.locked)).toBe(true);
    expect([...rows.favorite, ...rows.user].some((r) => r.locked)).toBe(false);
  });

  it("is empty groups for an empty document", () => {
    expect(rowsOf(createEmptyDocument({ rootName: "Teil", documentId: "d" }))).toEqual({ favorite: [], user: [], model: [], all: [] });
  });
});

describe("the views of the flat table", () => {
  const rows = () => rowsOf(fixture().store.getSnapshot());

  it("counts the rows of each view: all, favourites, user parameters (favourites included) and model values", () => {
    expect(filterCounts(rows())).toEqual({ all: 6, favorite: 1, user: 3, model: 3 });
  });

  it("shows each view with its own rows, in table order", () => {
    const names = (f: ParameterFilter) => visibleRows(rows(), f, "", de).map((r) => (r.kind === "user" ? r.name : modelRowLabel(de, r)));
    expect(names("all")).toEqual(["Breite", "Höhe", "Neigung", "Skizze1 › d5", "Skizze1 › d6", "Extrusion1 › Abstand"]);
    expect(names("favorite")).toEqual(["Höhe"]);
    expect(names("user")).toEqual(["Breite", "Höhe", "Neigung"]);
    expect(names("model")).toEqual(["Skizze1 › d5", "Skizze1 › d6", "Extrusion1 › Abstand"]);
  });

  it("narrows a view by the search text: name, expression, comment, step and the name of the value, ignoring case", () => {
    const find = (f: ParameterFilter, q: string, t: Translate = de) => visibleRows(rows(), f, q, t).map((r) => r.id);
    const r = rows();
    expect(find("all", "innenh")).toEqual([byName(r.all, "Höhe").id]);
    expect(find("all", "  BREITE ")).toEqual([byName(r.all, "Breite").id, byName(r.all, "Höhe").id]);
    expect(find("all", "skizze1")).toEqual(r.model.slice(0, 2).map((x) => x.id));
    expect(find("all", "abstand")).toEqual([r.model[2]!.id]);
    expect(find("all", "distance", en)).toEqual([r.model[2]!.id]);
    expect(find("favorite", "breite")).toEqual([byName(r.all, "Höhe").id]);
    expect(find("model", "breite")).toEqual([]);
    expect(find("all", "zylinder")).toEqual([]);
  });

  it("names the source: Benutzer for a user parameter, the step for a model value", () => {
    const r = rows();
    expect(rowSource(de, r.all[0]!)).toBe("Benutzer");
    expect(rowSource(en, r.all[0]!)).toBe("User");
    expect(rowSource(de, r.model[2]!)).toBe("Extrusion1");
    expect(modelFieldLabel(de, r.model[2]!)).toBe("Abstand");
  });
});

describe("freeCopyName", () => {
  it("adds _2, then _3 ... until no parameter has the name", () => {
    const doc = fixture().store.getSnapshot();
    expect(freeCopyName(doc, "Höhe")).toBe("Höhe_2");
    const store = new DocumentStore(doc);
    addParameter(store, "Höhe_2", "1");
    expect(freeCopyName(store.getSnapshot(), "Höhe")).toBe("Höhe_3");
    expect(freeCopyName(store.getSnapshot(), "höhe")).toBe("höhe_3");
  });

  it("cuts a name of the full length so the copy still fits", () => {
    const store = new DocumentStore(model());
    const long = "a".repeat(64);
    addParameter(store, long, "1");
    const copy = freeCopyName(store.getSnapshot(), long);
    expect(Array.from(copy)).toHaveLength(64);
    expect(copy.endsWith("_2")).toBe(true);
    expect(parameterNameError(store.getSnapshot(), copy)).toBeNull();
  });
});

describe("fieldInfo", () => {
  it("gives the full text of a name or a comment with its counter, and a formula with its value", () => {
    expect(fieldInfo(de, "name", "Wandstärke", null)).toBe("Name (10 von höchstens 64 Zeichen): Wandstärke");
    expect(fieldInfo(en, "name", "wall", null)).toBe("Name (4 of at most 64 characters): wall");
    expect(fieldInfo(de, "comment", "Innenhöhe", null)).toBe("Kommentar (9 von 500 Zeichen): Innenhöhe");
    expect(fieldInfo(de, "comment", "", null)).toBe("0 von 500 Zeichen");
    expect(fieldInfo(de, "expression", "2 * Breite", "80 mm")).toBe("„2 * Breite“ ergibt 80 mm.");
    expect(fieldInfo(en, "expression", "2 * w", "80 mm")).toBe("\"2 * w\" gives 80 mm.");
  });

  it("says nothing for a plain number", () => {
    expect(fieldInfo(de, "expression", "40 mm", null)).toBeNull();
  });
});

describe("modelRowLabel", () => {
  it("names the step, an arrow and the value in it, in both languages", () => {
    const rows = rowsOf(fixture().store.getSnapshot()).model;
    expect(rows.map((r) => modelRowLabel(de, r))).toEqual(["Skizze1 › d5", "Skizze1 › d6", "Extrusion1 › Abstand"]);
    expect(modelRowLabel(en, rows[2]!)).toBe("Extrusion1 › Distance");
  });

  it("shows a field the catalogue does not know by its own key", () => {
    expect(modelRowLabel(de, { owner: "Schritt", field: { kind: "field", field: "taper" } })).toBe("Schritt › taper");
    expect(modelRowLabel(de, { owner: "Schritt", field: null })).toBe("Schritt");
  });
});

describe("checkExpression", () => {
  const { store, ids } = fixture();
  const doc = store.getSnapshot();
  const row = (name: "Breite" | "Höhe" | "Neigung") => allRows(rowsOf(doc)).find((r) => r.id === ids[name])!;

  it("accepts a formula and gives the value it makes, without changing the document", () => {
    const r = checkExpression(doc, row("Breite"), "Höhe / 2 + 5 mm", false);
    expect(r).toEqual({ problem: { kind: "parse", parse: expect.anything(), quantity: "length" }, result: null });
    const ok = checkExpression(doc, row("Höhe"), "3 * Breite", false);
    expect(ok).toEqual({ problem: null, result: "120 mm" });
    expect(store.getSnapshot()).toBe(doc);
  });

  it("gives no echo for a plain number, and the angle result in degrees", () => {
    expect(checkExpression(doc, row("Breite"), "50", false)).toEqual({ problem: null, result: null });
    expect(checkExpression(doc, row("Neigung"), "30° + 10°", false)).toEqual({ problem: null, result: "40°" });
  });

  it("says what is wrong, live, in the words of the expression module (unknown name, loop, unit, empty)", () => {
    const unknown = checkExpression(doc, row("Höhe"), "2 * Wandstaerke", false).problem!;
    expect(describeProblem(de, unknown, false)).toEqual({ head: "Ausdruck nicht lesbar", text: "„Wandstaerke“ ist weder ein Parameter noch ein Maß." });
    expect(describeProblem(en, unknown, false).head).toBe("Expression cannot be read");
    // The loop: Breite uses Höhe, which uses Breite.
    const loop = checkExpression(doc, row("Breite"), "Höhe + 1 mm", false).problem!;
    expect(describeProblem(de, loop, false).text).toContain("Zirkelbezug");
    expect(describeProblem(de, checkExpression(doc, row("Breite"), "", false).problem!, false).text).toBe("Bitte einen Wert eingeben.");
    expect(describeProblem(de, checkExpression(doc, row("Breite"), "5 kg", false).problem!, false).text).toContain("kg");
    expect(describeProblem(de, checkExpression(doc, row("Neigung"), "5 mm", false).problem!, false).text).toContain("Winkel");
  });

  it("refuses a value that would break a formula that follows it, and names where", () => {
    // The extrusion distance is d5 - 35 (5 mm): d5 = 35 would make it 0, which an extrusion cannot have.
    const broken = new DocumentStore(model(mm(5, "d5 - 35"))).getSnapshot();
    const d5 = rowsOf(broken).model[0]!;
    const r = checkExpression(broken, d5, "35", false);
    expect(r.problem).toMatchObject({ kind: "refused", refusal: { kind: "invalid" } });
    expect(describeProblem(de, r.problem!, false).head).toBe("Änderung nicht möglich");
    expect(describeProblem(de, r.problem!, false).text).toContain("d5 - 35");
    expect(checkExpression(broken, d5, "36", false).problem).toBeNull();
  });

  it("checks a model value with the same rules as a parameter (a dimension cannot be negative; a formula over a parameter is fine)", () => {
    const d5 = rowsOf(doc).model[0]!;
    expect(checkExpression(doc, d5, "-4", false).problem).toMatchObject({ kind: "parse" });
    expect(checkExpression(doc, d5, "Breite / 2", false)).toEqual({ problem: null, result: "20 mm" });
  });

  it("marks a row that is gone", () => {
    expect(checkExpression(doc, { ...row("Breite"), id: "q99" }, "5", false).problem).toEqual({ kind: "gone" });
  });
});

describe("checkName", () => {
  const { store, ids } = fixture();
  const doc = store.getSnapshot();

  it("accepts the own name (also in another case) and a free name", () => {
    expect(checkName(doc, ids.Breite, "Breite")).toBeNull();
    expect(checkName(doc, ids.Breite, "BREITE")).toBeNull();
    expect(checkName(doc, ids.Breite, "Weite ")).toBeNull();
  });

  it("names every kind of problem with the text of the catalogue, in both languages", () => {
    const cases: [string, string][] = [
      ["", "empty"],
      ["1a", "notIdentifier"],
      ["a b", "notIdentifier"],
      ["a".repeat(65), "tooLong"],
      ["höhe", "duplicate"],
      ["d3", "reservedDimension"],
      ["mm", "reservedUnit"],
      ["sin", "reservedFunction"],
      ["pi", "reservedConstant"],
    ];
    for (const [text, error] of cases) {
      const p = checkName(doc, ids.Breite, text);
      expect({ text, p }).toMatchObject({ text, p: { kind: "name", error } });
      expect(`${text}: ${describeProblem(de, p!, false).text}`).not.toMatch(/\{\w+\}/);
      expect(`${text}: ${describeProblem(en, p!, false).text}`).not.toMatch(/\{\w+\}/);
    }
    expect(describeProblem(de, checkName(doc, ids.Breite, "Höhe")!, false)).toEqual({ head: "Name nicht möglich", text: "Den Namen „Höhe“ gibt es schon. Groß- und Kleinschreibung zählt nicht." });
  });
});

describe("renaming a parameter", () => {
  it("changes the formulas that use it (the dialog's rename command does exactly this), one undo step", () => {
    const { store, ids } = fixture();
    renameParameter(store, ids.Breite, "Weite");
    const rows = rowsOf(store.getSnapshot());
    expect(rows.favorite[0]!.expression).toBe("2 * Weite");
    expect(store.undo()).toBe(true);
    expect(rowsOf(store.getSnapshot()).favorite[0]!.expression).toBe("2 * Breite");
  });
});

describe("removeRefusal", () => {
  it("refuses a parameter that formulas use and lists the users in words", () => {
    const { store, ids } = fixture();
    const refusal = removeRefusal(store.getSnapshot(), ids.Breite)!;
    expect(refusal).toMatchObject({ kind: "inUse", what: { kind: "parameter", name: "Breite" } });
    expect(bindingRefusalText(de, refusal)).toBe("Der Parameter „Breite“ wird noch gebraucht, und zwar vom Parameter „Höhe“. Ändere oder entferne zuerst diese Formeln.");
  });

  it("lets a parameter that nothing uses go", () => {
    const { store, ids } = fixture();
    expect(removeRefusal(store.getSnapshot(), ids.Neigung)).toBeNull();
    expect(removeRefusal(store.getSnapshot(), ids.Höhe)).toBeNull();
  });
});

describe("checkComment", () => {
  it("allows 500 characters, counted in code points, and names the excess beyond", () => {
    expect(checkComment("ä😀".repeat(250))).toBeNull();
    const over = checkComment(`${"ä😀".repeat(250)}x`)!;
    expect(over).toEqual({ kind: "comment", chars: 501, max: 500 });
    expect(describeProblem(de, over, false)).toEqual({ head: "Kommentar zu lang", text: "Der Kommentar ist zu lang: 501 von höchstens 500 Zeichen, 1 zu viel." });
    expect(describeProblem(en, over, false).text).toBe("The comment is too long: 501 of at most 500 characters, 1 too many.");
  });

  it("counts for the quiet line under the field", () => {
    expect(commentCounter(de, "😀😀")).toBe("2 von 500 Zeichen");
    expect(commentCounter(en, "abc")).toBe("3 of 500 characters");
  });
});

describe("the new parameter", () => {
  const doc = fixture().store.getSnapshot();

  it("is ready when name and expression are fine, not before, and an empty field is no problem yet", () => {
    expect(checkNew(doc, "", "", "length")).toEqual({ name: null, expression: null, ready: false });
    expect(checkNew(doc, "Tiefe", "", "length").ready).toBe(false);
    expect(checkNew(doc, "Tiefe", "3 * Breite", "length")).toEqual({ name: null, expression: null, ready: true });
  });

  it("shows a bad name and a bad value at the same time, each in its own field", () => {
    const r = checkNew(doc, "Breite", "2 * Wandstaerke", "length");
    expect(r.name).toMatchObject({ kind: "name", error: "duplicate" });
    expect(r.expression).toMatchObject({ kind: "parse" });
    expect(r.ready).toBe(false);
  });

  it("takes the kind from the text unless it is chosen: an angle for an angle unit, else a length", () => {
    expect(inferParameterKind(doc, "30°")).toBe("angle");
    expect(inferParameterKind(doc, "30")).toBe("length");
    expect(inferParameterKind(doc, "2 * Breite")).toBe("length");
    expect(inferParameterKind(doc, "if(Breite > 10 mm; 2; 1)")).toBe("scalar");
    expect(inferParameterKind(doc, "if(Breite > 10 mm; 2 mm; 1)")).toBe("length");
    expect(inferParameterKind(doc, "round(Breite / 10 mm)")).toBe("scalar");
    expect(checkNew(doc, "Winkel", "30°", "length").expression).toMatchObject({ kind: "parse" });
    expect(checkNew(doc, "Winkel", "30°", "angle").ready).toBe(true);
  });
});

describe("the message line", () => {
  const words = (text: string) => ({ head: "H", text });
  const note = "Hinweis";

  it("shows the problem of the focused field first, then the failed action, then another field's problem, then the quiet line, then the note", () => {
    const all = { focusedProblem: words("fokus"), notice: words("meldung"), otherProblem: words("anderes"), info: "= 5 mm", note };
    expect(stripMessage(all)).toEqual({ kind: "error", head: "H", text: "fokus" });
    expect(stripMessage({ ...all, focusedProblem: null })).toMatchObject({ kind: "error", text: "meldung" });
    expect(stripMessage({ ...all, focusedProblem: null, notice: null })).toMatchObject({ kind: "error", text: "anderes" });
    expect(stripMessage({ ...all, focusedProblem: null, notice: null, otherProblem: null })).toEqual({ kind: "info", text: "= 5 mm" });
    expect(stripMessage({ focusedProblem: null, notice: null, otherProblem: null, info: null, note })).toEqual({ kind: "note", text: note });
  });
});

describe("the model rows and the document", () => {
  it("the dimension rows only list driving dimensions (the dialog never offers a reference dimension)", () => {
    const doc = model();
    const sketch = doc.timeline[0] as SketchFeature;
    const constraints = sketch.sketch.constraints.map((c, i) => (i === 0 && isDimension(c) ? { ...c, driving: false } : c));
    const next = { ...doc, timeline: [{ ...sketch, sketch: { ...sketch.sketch, constraints } }, doc.timeline[1]!] };
    expect(rowsOf(next).model.map((r) => r.field)).toEqual([{ kind: "dimension", name: "d6" }, { kind: "field", field: "distance" }]);
  });
});
