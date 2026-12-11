// The drawn part of the bill of materials window, rendered to static markup (no browser in the unit tests): the table with its eight columns and the unit in
// the heads, the header rows per component and the sum row, the mark on a hidden body and on a body without a material, the sort state, the marked row,
// the note under the table and the texts for an empty list. The pick by double-click is in the dialog's own state and is tried in a real window.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { buildBom, type BomSort } from "../../../app/src/materials/bom-model.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { body, bomDocument, modelOf } from "../materials/bom-fixture.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { BomView, BomNote } = await load<{ BomView: ComponentType<Record<string, unknown>>; BomNote: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/BomDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));

const noop = () => undefined;
const doc = bomDocument([
  { id: "root", name: "Gehäuse", bodies: [body("b1", "Boden", { material: "x1" }), body("b2", "Deckel", { material: "x2", visible: false }), body("b3", "Schraube")] },
  { id: "c2", name: "Elektronik", bodies: [body("b4", "Platine", { material: "x2" })] },
]);
const model = modelOf({ b1: 10000, b2: 5000, b3: 200, b4: 2000 });

function view(over: Record<string, unknown> = {}, d = doc, m = model): string {
  const bom = buildBom(d, m);
  const props = { bom, sort: { column: "nr", direction: 1 } satisfies BomSort, markedBody: null, language: "de", decimals: 3, actions: { onSort: noop, onMark: noop, onPick: noop }, ...over };
  return renderToStaticMarkup(createElement(BomView, props));
}

describe("the table", () => {
  it("has the eight columns, the units in the heads and a sort button on each", () => {
    const html = view();
    for (const head of ["Nr.", "Komponente", "Körper", "Anz.", "Material", "Dichte [g/cm³]", "Volumen [cm³]", "Masse [g]"]) expect(html).toContain(head);
    for (const column of ["nr", "component", "body", "quantity", "material", "density", "volume", "mass"]) expect(html).toContain(`data-testid="bom-sort-${column}"`);
  });

  it("shows the mass unit of the document in the head", () => {
    expect(view({}, bomDocument(doc.components, "kg"))).toContain("Masse [kg]");
  });

  it("shows one row per body with the numbers in the German form", () => {
    const html = view();
    expect(html).toContain('data-testid="bom-row-b1"');
    expect(html).toContain("7,85");
    // A mass keeps at least three significant digits and drops trailing zeros (massNumber), like the material dialog and measuring.
    expect(html).toContain(">78,5<");
    // The volume follows the same rule: 10 cm³ is "10", not "10,000".
    expect(html).toContain(">10<");
  });

  it("groups under a header row per component, with its mass, while the order is that of the document", () => {
    const html = view();
    expect(html).toContain('data-testid="bom-group-root"');
    expect(html).toContain('data-testid="bom-group-c2"');
    // The component with a body without a material has no sum, and says so in its header row; the other one sums.
    expect(html).toMatch(/data-testid="bom-group-root".*?1 Körper ohne Material.*?<td[^>]*>–<\/td><\/tr>/);
    expect(html).toMatch(/data-testid="bom-group-c2"[^>]*><td[^>]*>Elektronik<\/td><td[^>]*><\/td><td[^>]*>Summe<\/td><td[^>]*>2,48<\/td>/);
  });

  it("shows no header rows with one component, or when another order is chosen", () => {
    expect(view({}, bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A", { material: "x1" })] }]), modelOf({ b1: 1000 }))).not.toContain("bom-group-");
    expect(view({ sort: { column: "mass", direction: -1 } })).not.toContain("bom-group-");
  });

  it("has the sum row with the quantity and, once every body has a material, the total mass", () => {
    const all = bomDocument(doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: b.material ?? "x1" })) })));
    const html = view({}, all);
    expect(html).toMatch(/data-testid="bom-sum"[^>]*>.*Summe.*88,75/);
    expect(html).not.toContain("bom-sum-missing");
  });

  it("leaves the sum at a dash and says how many bodies are the reason, never a total without them or 0", () => {
    const html = view();
    expect(html).toMatch(/data-testid="bom-sum-missing"[^>]*>.*1 Körper ohne Material/);
    expect(html).toMatch(/data-testid="bom-sum-mass"[^>]*>–</);
    expect(html).not.toMatch(/data-testid="bom-sum-mass"[^>]*>0</);
    expect(html).not.toContain("87,18");
    expect(html).not.toContain("84,7");
  });

  it("names a body with a material and no volume: a dash in the mass and the count in the sum row", () => {
    const html = view({}, doc, modelOf({ b1: 0, b2: 5000, b3: 200, b4: 2000 }));
    expect(html).toContain('data-testid="bom-no-volume-b1"');
    expect(html).toMatch(/data-testid="bom-sum-missing"[^>]*>.*1 Körper ohne Material · 1 Körper ohne Volumen/);
    expect(html).toMatch(/data-testid="bom-sum-mass"[^>]*>–</);
  });

  it("writes a small mass with its significant digits instead of rounding it to 0", () => {
    const tiny = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "Zahn", { material: "x2" })] }]);
    // 0.5 mm^3 of PLA is 0.00062 g: three decimals would read 0.
    const html = view({}, tiny, modelOf({ b1: 0.5 }));
    expect(html).toContain(">0,00062<");
    expect(html).not.toMatch(/data-testid="bom-sum-mass"[^>]*>0[,.]?0*</);
    expect(view({}, bomDocument(tiny.components, "kg"), modelOf({ b1: 0.5 }))).toContain("Masse [kg]");
    expect(view({}, bomDocument(tiny.components, "kg"), modelOf({ b1: 0.5 }))).toContain(">0,00000062<");
  });

  it("marks a hidden body and a body without a material", () => {
    const html = view();
    expect(html).toMatch(/data-testid="bom-row-b2"[^>]*data-hidden="true"/);
    expect(html).toContain("ausgeblendet");
    expect(html).not.toMatch(/data-testid="bom-row-b1"[^>]*data-hidden/);
    expect(html).toContain("kein Material");
  });

  it("says which column is sorted and in which direction", () => {
    expect(view({ sort: { column: "mass", direction: 1 } })).toMatch(/aria-sort="ascending"[^>]*>\s*<button[^>]*data-testid="bom-sort-mass"/);
    expect(view({ sort: { column: "body", direction: -1 } })).toMatch(/aria-sort="descending"[^>]*>\s*<button[^>]*data-testid="bom-sort-body"/);
  });

  it("sorts the rows when another order is chosen", () => {
    const html = view({ sort: { column: "volume", direction: -1 } });
    expect(html.indexOf("bom-row-b1")).toBeLessThan(html.indexOf("bom-row-b2"));
    expect(html.indexOf("bom-row-b2")).toBeLessThan(html.indexOf("bom-row-b4"));
    expect(html.indexOf("bom-row-b4")).toBeLessThan(html.indexOf("bom-row-b3"));
  });

  it("marks the chosen row", () => {
    const html = view({ markedBody: "b4" });
    expect(html).toMatch(/aria-selected="true"[^>]*data-testid="bom-row-b4"/);
    expect(html).toMatch(/aria-selected="false"[^>]*data-testid="bom-row-b1"/);
  });

  it("says that nothing is listed for a document without a body", () => {
    const html = view({}, bomDocument([{ id: "root", name: "Teil", bodies: [] }]), modelOf({}));
    expect(html).toContain('data-testid="bom-empty"');
    expect(html).toContain("Keine Körper im Dokument");
    expect(html).not.toContain("<table");
  });
});

describe("the note", () => {
  const note = (doc2 = doc) => renderToStaticMarkup(createElement(BomNote, { totals: buildBom(doc2, model).totals }));

  it("says the mass is that of a full body", () => {
    expect(note()).toContain("Masse = Volumen × Dichte eines vollen Körpers");
  });

  it("says how many bodies leave the sum empty for want of a material, in the singular and the plural", () => {
    expect(note()).toContain("1 Körper hat kein Material. Ohne Material gibt es keine Masse, deshalb bleibt die Summe leer.");
    const two = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A"), body("b2", "B"), body("b4", "C", { material: "x1" })] }]);
    expect(renderToStaticMarkup(createElement(BomNote, { totals: buildBom(two, modelOf({ b1: 1, b2: 1, b4: 1 })).totals }))).toContain("2 Körper haben kein Material.");
  });

  it("has no warning when every body has a material", () => {
    const all = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A", { material: "x1" })] }]);
    expect(renderToStaticMarkup(createElement(BomNote, { totals: buildBom(all, modelOf({ b1: 1 })).totals }))).not.toContain("bom-missing");
  });
});
