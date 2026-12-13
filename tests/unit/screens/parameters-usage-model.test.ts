// The model of the side panel "Wird benutzt von" of the parameter dialog (screens/main/parameters-usage-model.ts): the formula split at the marked name, the count with its
// breakdown (direct uses only, the indirect ones named next to it), the entries with what a click does, the reverse direction for a value of the model, the text for a
// value nothing uses and for nothing chosen, in German and English, and that a rename keeps the panel true. Pure: no window.
import { describe, expect, it } from "vitest";
import { buildUsageIndex } from "../../../app/src/document/expression-bindings.ts";
import { renameParameter } from "../../../app/src/document/parameters.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { buildRows, type ParameterRow } from "../../../app/src/screens/main/parameters-model.ts";
import { formulaParts, usagePanel, type UsagePanel } from "../../../app/src/screens/main/parameters-usage-model.ts";
import { usageFixture } from "../document/usage-fixture.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

function panelFor(pick: (rows: ParameterRow[]) => ParameterRow | null, t: Translate = de, fixture = usageFixture()): UsagePanel {
  const { doc } = fixture;
  const decimalComma = t === de;
  const rows = buildRows(doc, { decimalComma, sketchOpen: false }).all;
  return usagePanel({ doc, index: buildUsageIndex(doc), row: pick(rows), rows, t, decimalComma });
}
const user = (name: string) => (rows: ParameterRow[]) => rows.find((r) => r.name === name) ?? null;
const model = (owner: string, field: string) => (rows: ParameterRow[]) => rows.find((r) => r.owner === owner && r.field?.kind === "dimension" && r.field.name === field) ?? null;
const used = (p: UsagePanel) => {
  if (p.kind !== "row") throw new Error("expected a row panel");
  return p;
};

describe("formulaParts", () => {
  it("marks every place that names the value, and only those", () => {
    expect(formulaParts("Breite - 2 * Wand", "Breite")).toEqual([
      { text: "Breite", mark: true },
      { text: " - 2 * Wand", mark: false },
    ]);
    expect(formulaParts("Breite + Innen * Breite", "Breite").filter((p) => p.mark)).toHaveLength(2);
  });
  it("matches without regard to case and never inside a longer name", () => {
    expect(formulaParts("breite * 2", "Breite")[0]).toEqual({ text: "breite", mark: true });
    expect(formulaParts("Breite_2 + 1", "Breite").some((p) => p.mark)).toBe(false);
  });
  it("leaves a formula that does not read, or a value without a name, as one plain piece", () => {
    expect(formulaParts("Breite +", "Breite")).toEqual([{ text: "Breite +", mark: false }]);
    expect(formulaParts("Breite", undefined)).toEqual([{ text: "Breite", mark: false }]);
  });
});

describe("a parameter that is used", () => {
  it("counts the direct uses, names what they are and the indirect ones next to them", () => {
    const p = used(panelFor(user("Breite")));
    expect(p.title).toBe("Wird benutzt von");
    expect(p.name).toBe("Breite");
    expect(p.formula).toBe("40 mm");
    expect(p.count).toEqual({ total: "4 Verwendungen", detail: "2 Maße, 2 Formeln · dazu 3 mittelbar" });
    expect(p.unused).toBeNull();
    expect(p.references).toBeNull();
  });

  it("has the direct uses first: titles in the words of the product, the name marked in the formula, the result with its unit", () => {
    const p = used(panelFor(user("Breite")));
    expect(p.direct.map((e) => e.title)).toEqual(["Maß d5 in Skizze1", "Maß d9 in Skizze1", "Parameter „Innen“", "Parameter „Loch“"]);
    const d9 = p.direct[1]!;
    expect(d9.parts).toEqual([
      { text: "Breite", mark: true },
      { text: " + Innen", mark: false },
    ]);
    expect(d9.result).toBe("72 mm");
    expect(p.direct.map((e) => e.kind)).toEqual(["dimension", "dimension", "parameter", "parameter"]);
  });

  it("says what a click does: a dimension goes to its sketch, a formula chooses the row of the other parameter", () => {
    const fx = usageFixture();
    const p = used(panelFor(user("Breite"), de, fx));
    expect(p.direct[0]!.go).toEqual({ kind: "place", place: { kind: "dimension", sketch: "f1", constraint: "c1" } });
    expect(p.direct[2]!.go).toEqual({ kind: "row", rowKey: `user:${fx.id.Innen}` });
    expect(p.direct[0]!.tip).toContain("Das Fenster schließt sich");
    expect(p.direct[2]!.tip).toContain("Das Fenster bleibt offen");
    const wand = used(panelFor(user("Wand"), de, fx));
    expect(wand.direct[0]!.title).toBe("Feld „Abstand“ von Extrusion1");
    expect(wand.direct[0]!.go).toEqual({ kind: "place", place: { kind: "field", step: "f2" } });
  });

  it("groups the indirect uses under the formula they go through, with the name of that formula marked", () => {
    const p = used(panelFor(user("Breite")));
    expect(p.groups.map((g) => g.label)).toEqual(["Mittelbar, über d5", "Mittelbar, über „Innen“", "Mittelbar, über „Loch“"]);
    const innen = p.groups[1]!;
    expect(innen.entries.map((e) => e.title)).toEqual(["Maß d6 in Skizze1"]);
    expect(innen.entries[0]!.parts).toEqual([{ text: "Innen", mark: true }]);
  });

  it("counts only direct uses, like the refusal of Löschen: the number is the number of names in its sentence", () => {
    const p = used(panelFor(user("Breite")));
    expect(p.count!.total).toBe("4 Verwendungen");
    expect(p.direct).toHaveLength(4);
  });
});

describe("a parameter nothing uses", () => {
  it("says so in words and that it can be deleted without consequences, and has no count and no entries", () => {
    const p = used(panelFor(user("Reserve")));
    expect(p.count).toBeNull();
    expect(p.direct).toEqual([]);
    expect(p.groups).toEqual([]);
    expect(p.unused).toEqual({ head: "Wird nirgends benutzt", text: "Kein Maß, kein Feld und keine Formel nennt „Reserve“. Der Parameter lässt sich ohne Folgen löschen." });
  });
});

describe("a value of the model", () => {
  it("shows the reverse direction: the parameters its own formula uses, each one a way to its row", () => {
    const fx = usageFixture();
    const p = used(panelFor(model("Skizze1", "d9"), de, fx));
    expect(p.title).toBe("Wert im Modell");
    expect(p.name).toBe("Skizze1 › d9");
    expect(p.formula).toBe("Breite + Innen = 72 mm");
    expect(p.references?.heading).toBe("Benutzt 2 Parameter");
    expect(p.references?.items.map((i) => [i.name, i.rowKey])).toEqual([
      ["Breite", `user:${fx.id.Breite}`],
      ["Innen", `user:${fx.id.Innen}`],
    ]);
    expect(p.unused).toEqual({ head: "Wird nirgends benutzt", text: "Keine Formel nennt diesen Wert." });
  });

  it("a plain number uses no parameter", () => {
    const fx = usageFixture();
    const p = used(panelFor(model("Skizze2", "d10"), de, fx));
    expect(p.references?.items).toEqual([]);
    expect(p.references?.heading).toBe("Benutzt keinen Parameter");
    expect(p.references?.none).toBe("Enthält nur Zahlen, keine Parameter.");
  });

  it("a dimension that is named in another formula has uses of its own, and the chip of another dimension chooses that dimension's row", () => {
    const fx = usageFixture();
    const d5 = used(panelFor(model("Skizze1", "d5"), de, fx));
    expect(d5.count).toEqual({ total: "1 Verwendung", detail: "1 Maß" });
    expect(d5.direct[0]!.title).toBe("Maß d8 in Skizze2");
    const d8 = used(panelFor(model("Skizze2", "d8"), de, fx));
    expect(d8.references?.items[0]).toMatchObject({ name: "d5", rowKey: expect.stringMatching(/^model:dimension:f1\/c1$/) });
  });
});

describe("nothing chosen, and the other language", () => {
  it("nothing chosen: a hint, no content", () => {
    const p = panelFor(() => null);
    expect(p).toMatchObject({ kind: "none", title: "Wird benutzt von" });
    expect(p.kind === "none" && p.text).toContain("Wähle eine Zeile");
  });

  it("the English texts have the same shape", () => {
    const p = used(panelFor(user("Breite"), en));
    expect(p.title).toBe("Used by");
    expect(p.count).toEqual({ total: "4 uses", detail: "2 dimensions, 2 formulas · plus 3 indirect" });
    expect(p.direct[0]!.title).toBe("Dimension d5 in Skizze1");
    expect(p.groups[1]!.label).toBe("Indirect, through “Innen”");
    expect(used(panelFor(user("Reserve"), en)).unused?.head).toBe("Not used anywhere");
    expect(panelFor(() => null, en)).toMatchObject({ kind: "none", title: "Used by" });
  });

  it("a single use is not plural, and nothing indirect is mentioned when there is none", () => {
    const p = used(panelFor(user("Loch")));
    expect(p.count).toEqual({ total: "1 Verwendung", detail: "1 Maß" });
    expect(p.groups).toEqual([]);
  });
});

describe("after a rename", () => {
  it("the panel follows the new name: the formulas show it marked, the uses are the same", () => {
    const fx = usageFixture();
    const before = used(panelFor(user("Breite"), de, fx));
    expect(renameParameter(fx.store, fx.id.Breite, "Weite")).toMatchObject({ ok: true });
    const after = used(panelFor(user("Weite"), de, { ...fx, doc: fx.store.getSnapshot() }));
    expect(after.name).toBe("Weite");
    expect(after.count).toEqual(before.count);
    expect(after.direct.map((e) => e.key)).toEqual(before.direct.map((e) => e.key));
    expect(after.direct[0]!.parts).toEqual([{ text: "Weite", mark: true }]);
  });
});
