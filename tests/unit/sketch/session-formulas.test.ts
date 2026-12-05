// A formula in the value box of a dimension: it opens with the formula, every keystroke is read with the names of the document,
// Enter on unchanged text changes nothing, a changed formula is a change even when the number stays, and a plain number typed over
// a formula replaces it.
import { beforeEach, describe, expect, it } from "vitest";
import type { NameScope } from "../../../app/src/document/expression-input.ts";
import { nameKey } from "../../../app/src/document/expressions.ts";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";

const settings: DocumentSettings = { lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3 };
const values = new Map([
  [nameKey("d1"), { value: 20, kind: "length" as const }],
  [nameKey("Breite"), { value: 100, kind: "length" as const }],
]);
const scope: NameScope = { resolve: (key) => values.get(key), closesLoop: (key) => key === "d1", editedLabel: "d0" };

let editor: FakeEditor;
let session: SketchSession;
const calls = (name: string) => editor.calls.filter((c) => c.name === name);

beforeEach(() => {
  editor = new FakeEditor();
  const layer = new FakeLayer(editor);
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
    settings: () => settings,
    scope: (editing) => (editing === "d9" ? scope : { ...scope, closesLoop: () => false }),
  });
  editor.seed({ points: [["p1", 0, 0], ["p2", 40, 0]], lines: [["l1", "p1", "p2"]], circles: [] });
  editor.view.dimensions.push({ id: "d9", kind: "distance", refs: ["l1"], number: 0, value: { value: 40, unit: "mm", expression: "Breite / 2.5" }, driving: true, label: { x: 20, y: 5 }, state: "ok" });
});

describe("the value box of a dimension that has a formula", () => {
  it("opens with the formula, and Enter on it changes nothing", async () => {
    session.editDimension("d9");
    expect(session.getState().dimEdit).toMatchObject({ text: "Breite / 2.5", error: null });
    await session.commitDimEdit();
    expect(calls("setDimension")).toHaveLength(0);
  });

  it("reads a typed formula with the names of the document, previews it and commits it with its text", async () => {
    session.editDimension("d9");
    session.setDimText("Breite / 4");
    expect(calls("previewDimension").at(-1)!.args).toEqual(["d9", { value: 25, unit: "mm", expression: "Breite / 4" }]);
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual(["d9", { value: 25, unit: "mm", expression: "Breite / 4" }]);
  });

  it("a changed formula with the same number is a change; a plain number replaces the formula", async () => {
    session.editDimension("d9");
    session.setDimText("Breite * 0.4");
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual(["d9", { value: 40, unit: "mm", expression: "Breite * 0.4" }]);
    session.editDimension("d9");
    session.setDimText("40");
    await session.commitDimEdit();
    expect(calls("setDimension")[1]!.args).toEqual(["d9", { value: 40, unit: "mm" }]);
  });

  it("names what is wrong while typing: an unknown name, an unfinished formula and a loop", () => {
    session.editDimension("d9");
    session.setDimText("Hoehe * 2");
    expect(session.getState().dimEdit?.error).toMatchObject({ error: "expression", expression: { code: "unknownName" } });
    session.setDimText("Breite *");
    expect(session.getState().dimEdit?.error).toMatchObject({ error: "expression", expression: { code: "unexpectedEnd" } });
    session.setDimText("d1 + 1 mm");
    expect(session.getState().dimEdit?.error).toMatchObject({ error: "expression", expression: { code: "cycle" } });
    session.setDimText("d1");
    expect(session.getState().dimEdit?.error).toMatchObject({ expression: { code: "cycle" } });
  });

  it("a wrong text is not committed", async () => {
    session.editDimension("d9");
    session.setDimText("Hoehe * 2");
    await session.commitDimEdit();
    expect(calls("setDimension")).toHaveLength(0);
  });

  it("hands the names and the rule of the dimension to its box", () => {
    expect(session.dimNames()).toBeUndefined();
    session.editDimension("d9");
    expect(session.dimNames()).toMatchObject({ kind: "length", sign: "positive", settings, decimalComma: false });
  });
});

describe("a dimension without a formula", () => {
  it("opens with the number and a number typed stays plain, also with names around", async () => {
    editor.view.dimensions[0] = { ...editor.view.dimensions[0]!, value: { value: 40, unit: "mm" } };
    session.editDimension("d9");
    expect(session.getState().dimEdit?.text).toBe("40");
    session.setDimText("30");
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual(["d9", { value: 30, unit: "mm" }]);
  });
});

describe("the values typed while drawing", () => {
  it("take a formula over the names of the document and keep a plain number plain", async () => {
    const { TypedFields } = await import("../../../app/src/screens/sketch/typed-fields.ts");
    const typed = new TypedFields([{ id: "length", kind: "length", sign: "positive" }, { id: "angle", kind: "angle", sign: "any" }], () => settings, () => scope);
    typed.open("B");
    typed.setText("length", "Breite / 4");
    expect(typed.value("length")).toEqual({ value: 25, unit: "mm", expression: "Breite / 4" });
    typed.setText("length", "12,5");
    expect(typed.value("length")).toEqual({ value: 12.5, unit: "mm" });
    typed.setText("angle", "2 * 30°");
    expect(typed.value("angle")).toEqual({ value: 60, unit: "deg", expression: "2 * 30°" });
    typed.setText("length", "Hoehe");
    expect(typed.parse("length")).toMatchObject({ ok: false, error: "notANumber" });
    typed.setText("length", "Hoehe + 1 mm");
    expect(typed.parse("length")).toMatchObject({ ok: false, error: "expression", expression: { code: "unknownName" } });
    expect(typed.hasError()).toBe(true);
  });
});
