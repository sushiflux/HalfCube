// The table of the bill of materials: which bodies make rows, the numbers (mass = volume x density, units), the sums, the marks, the grouping and the sorting.
import { describe, expect, it } from "vitest";
import {
  BOM_DEFAULT_SORT,
  buildBom,
  isDocumentOrder,
  sortBomRows,
} from "../../../app/src/materials/bom-model.ts";
import { fromGrams, GRAMS_PER_POUND, massInGrams } from "../../../app/src/materials/physical.ts";
import { body, bomDocument, modelOf } from "./bom-fixture.ts";

describe("mass of a full body", () => {
  it("is volume times density, with the volume in mm3 and the density in g/cm3", () => {
    // 10 mm cube = 1 cm3
    expect(massInGrams(1000, 7.85)).toBeCloseTo(7.85, 12);
    expect(massInGrams(1000, 1.24)).toBeCloseTo(1.24, 12);
  });

  it("converts to kilograms and pounds (a pound is 453.59237 g)", () => {
    expect(fromGrams(1500, "g")).toBe(1500);
    expect(fromGrams(1500, "kg")).toBeCloseTo(1.5, 12);
    expect(fromGrams(453.59237, "lb")).toBeCloseTo(1, 12);
    expect(GRAMS_PER_POUND).toBe(453.59237);
  });
});

describe("buildBom", () => {
  const doc = bomDocument([
    { id: "root", name: "Gehäuse", bodies: [body("b1", "Boden", { material: "x1" }), body("b2", "Deckel", { material: "x2", visible: false }), body("b3", "Schraube")] },
    { id: "c2", name: "Elektronik", bodies: [body("b4", "Platine", { material: "x2" })] },
  ]);
  const model = modelOf({ b1: 10000, b2: 5000, b3: 200, b4: 2000 });

  it("lists every body of the model once, numbered in the order of the document, grouped by component", () => {
    const bom = buildBom(doc, model);
    expect(bom.rows.map((r) => [r.nr, r.component, r.body])).toEqual([
      [1, "Gehäuse", "Boden"],
      [2, "Gehäuse", "Deckel"],
      [3, "Gehäuse", "Schraube"],
      [4, "Elektronik", "Platine"],
    ]);
    expect(bom.groups.map((g) => [g.component, g.rows.length])).toEqual([
      ["Gehäuse", 3],
      ["Elektronik", 1],
    ]);
  });

  it("follows the tree: the sum of a component covers those in it, one without bodies of its own is listed for them, a bare top component is not", () => {
    const nested = bomDocument([
      { id: "root", name: "Maschine", bodies: [] },
      { id: "h2", name: "Lager", parent: "h1", bodies: [body("b2", "Ring", { material: "x1" })] },
      { id: "h1", name: "Rahmen", bodies: [] },
      { id: "h3", name: "Haube", bodies: [body("b3", "Blech", { material: "x1" })] },
      { id: "h4", name: "Leer", bodies: [] },
    ]);
    const bom = buildBom(nested, modelOf({ b2: 1000, b3: 2000 }));
    expect(bom.groups.map((g) => [g.component, g.level, g.rows.length, g.nested, g.totals.quantity])).toEqual([
      ["Rahmen", 0, 0, true, 1],
      ["Lager", 1, 1, false, 1],
      ["Haube", 0, 1, false, 1],
    ]);
    expect(bom.groups[0]?.totals.mass).toBeCloseTo(7.85, 10);
    expect(bom.totals.mass).toBeCloseTo(3 * 7.85, 10);
    expect(bom.rows.map((r) => [r.nr, r.body, r.path.join("/")])).toEqual([
      [1, "Ring", "Maschine/Rahmen/Lager"],
      [2, "Blech", "Maschine/Haube"],
    ]);
  });

  it("gives volume in cm3, density, material and mass per row; the quantity is 1", () => {
    const [first] = buildBom(doc, model).rows;
    expect(first).toMatchObject({ quantity: 1, material: "Stahl", materialId: "x1", density: 7.85 });
    expect(first?.volume).toBeCloseTo(10, 12);
    expect(first?.mass).toBeCloseTo(78.5, 10);
  });

  it("gives a body with a material and no volume no mass (not 0), and says it has none", () => {
    for (const volume of [0, Number.NaN, -1]) {
      const bom = buildBom(doc, modelOf({ b1: volume, b2: 5000, b3: 200, b4: 2000 }));
      const row = bom.rows[0];
      expect(row).toMatchObject({ materialId: "x1", density: 7.85, mass: null, grams: null });
      expect(bom.totals).toMatchObject({ withoutVolume: 1, withoutMaterial: 1, mass: null, grams: null });
    }
    // A volume that is no number has no volume cell; 0 is a volume.
    expect(buildBom(doc, modelOf({ b1: Number.NaN })).rows[0]?.volume).toBeNull();
    expect(buildBom(doc, modelOf({ b1: 0 })).rows[0]?.volume).toBe(0);
  });

  it("gives the sum of a component whose bodies all have a material and a volume as a number, and the others none", () => {
    const [housing, electronics] = buildBom(doc, modelOf({ b1: 10000, b2: 5000, b3: 200, b4: 0 })).groups;
    // The housing is the sum of everything in it: the electronics with the body without a volume too.
    expect(housing?.totals).toMatchObject({ mass: null, withoutMaterial: 1, withoutVolume: 1 });
    expect(electronics?.totals).toMatchObject({ mass: null, withoutMaterial: 0, withoutVolume: 1 });
    const whole = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A", { material: "x1" }), body("b2", "B", { material: "x2" })] }]);
    const totals = buildBom(whole, modelOf({ b1: 10000, b2: 5000 })).totals;
    expect(totals.mass).toBeCloseTo(78.5 + 6.2, 10);
    expect(totals.grams).toBeCloseTo(78.5 + 6.2, 10);
    expect(totals).toMatchObject({ withoutMaterial: 0, withoutVolume: 0 });
  });

  it("looks the material of a body up by id: the first of an id wins, whatever the size of the list", () => {
    const first = { ...bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A", { material: "x2" })] }]), materials: [{ id: "x2", name: "PLA", density: 1.24, source: "custom" as const }, { id: "x2", name: "Doppelt", density: 9, source: "custom" as const }] };
    expect(buildBom(first, modelOf({ b1: 1000 })).rows[0]).toMatchObject({ material: "PLA", density: 1.24 });
    const many = Array.from({ length: 3000 }, (_, i) => ({ id: `m${i}`, name: `Material ${i}`, density: 1 + (i % 7), source: "custom" as const }));
    const bodies = Array.from({ length: 3000 }, (_, i) => body(`b${i}`, `Körper ${i}`, { material: `m${i}` }));
    const big = { ...bomDocument([{ id: "root", name: "Teil", bodies }]), materials: many };
    const bom = buildBom(big, modelOf(Object.fromEntries(bodies.map((b) => [b.id, 1000]))));
    expect(bom.rows[2999]).toMatchObject({ material: "Material 2999", density: 1 + (2999 % 7) });
    expect(bom.totals.withoutMaterial).toBe(0);
  });

  it("marks a hidden body but keeps it in the list and in the sums", () => {
    const bom = buildBom(doc, model);
    expect(bom.rows.find((r) => r.bodyId === "b2")?.hidden).toBe(true);
    expect(bom.rows.find((r) => r.bodyId === "b1")?.hidden).toBe(false);
    expect(bom.rows.find((r) => r.bodyId === "b2")?.mass).toBeCloseTo(6.2, 10);
  });

  it("gives a body without a material no density and no mass, and the sum is no number (it is not a total without it)", () => {
    const bom = buildBom(doc, model);
    const screw = bom.rows.find((r) => r.bodyId === "b3");
    expect(screw).toMatchObject({ material: null, materialId: null, density: null, mass: null });
    expect(screw?.volume).toBeCloseTo(0.2, 12);
    expect(bom.totals.withoutMaterial).toBe(1);
    expect(bom.totals.mass).toBeNull();
    expect(bom.totals.grams).toBeNull();
    expect(bom.totals.quantity).toBe(4);
    expect(bom.totals.rows).toBe(4);
  });

  it("sums per component", () => {
    const [housing, electronics] = buildBom(doc, model).groups;
    expect(housing?.totals.mass).toBeNull();
    expect(housing?.totals.withoutMaterial).toBe(1);
    expect(electronics?.totals.mass).toBeCloseTo(2.48, 10);
    expect(electronics?.totals.withoutMaterial).toBe(0);
  });

  it("treats a material id the document does not have like no material", () => {
    const dangling = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "A", { material: "x99" })] }]);
    const bom = buildBom(dangling, modelOf({ b1: 1000 }));
    expect(bom.rows[0]).toMatchObject({ material: null, mass: null });
  });

  it("leaves out a body the model does not hold (used up by a step, or not built) and a body of a preview", () => {
    const bom = buildBom(doc, modelOf({ b1: 10000, b2: 5000, b4: 2000 }, ["b2"]));
    expect(bom.rows.map((r) => r.bodyId)).toEqual(["b1", "b4"]);
    // numbers close the gap: the list is numbered as shown
    expect(bom.rows.map((r) => r.nr)).toEqual([1, 2]);
  });

  it("leaves out a component without a row", () => {
    const bom = buildBom(doc, modelOf({ b4: 2000 }));
    expect(bom.groups.map((g) => g.component)).toEqual(["Elektronik"]);
  });

  it("does not merge equal bodies: same material and same volume stay two rows", () => {
    const twins = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "Würfel", { material: "x1" }), body("b2", "Würfel", { material: "x1" })] }]);
    const bom = buildBom(twins, modelOf({ b1: 1000, b2: 1000 }));
    expect(bom.rows).toHaveLength(2);
    expect(bom.totals.quantity).toBe(2);
    expect(bom.totals.mass).toBeCloseTo(15.7, 10);
  });

  it("gives the mass in the document's unit", () => {
    const kg = buildBom(bomDocument(doc.components, "kg"), model);
    expect(kg.unit).toBe("kg");
    expect(kg.rows[0]?.mass).toBeCloseTo(0.0785, 12);
    const lb = buildBom(bomDocument(doc.components, "lb"), model);
    expect(lb.unit).toBe("lb");
    expect(lb.rows[0]?.mass).toBeCloseTo(78.5 / 453.59237, 12);
    expect(buildBom(doc, model).unit).toBe("g");
  });

  it("is empty for a document without bodies", () => {
    const bom = buildBom(bomDocument([{ id: "root", name: "Teil", bodies: [] }]), modelOf({}));
    expect(bom.rows).toEqual([]);
    expect(bom.groups).toEqual([]);
    // Nothing was weighed: the sum is no 0.
    expect(bom.totals).toEqual({ rows: 0, quantity: 0, grams: null, mass: null, withoutMaterial: 0, withoutVolume: 0 });
  });

  it("makes no virtual part: a row exists only for a body of the document", () => {
    const bom = buildBom(doc, modelOf({ b1: 10000, ghost: 99999 }));
    expect(bom.rows.map((r) => r.bodyId)).toEqual(["b1"]);
  });
});

describe("sorting", () => {
  const doc = bomDocument([
    { id: "root", name: "Teil", bodies: [body("b1", "Zeta", { material: "x1" }), body("b2", "Äpfel"), body("b3", "alpha", { material: "x2" }), body("b4", "Körper 10", { material: "x2" }), body("b5", "Körper 9")] },
  ]);
  const rows = buildBom(doc, modelOf({ b1: 3000, b2: 1000, b3: 2000, b4: 500, b5: 700 })).rows;
  const ids = (list: ReturnType<typeof sortBomRows>): string[] => list.map((r) => r.bodyId);

  it("starts in the order of the document", () => {
    expect(isDocumentOrder(BOM_DEFAULT_SORT)).toBe(true);
    expect(isDocumentOrder({ column: "nr", direction: -1 })).toBe(false);
    expect(ids(sortBomRows(rows, BOM_DEFAULT_SORT, "de"))).toEqual(["b1", "b2", "b3", "b4", "b5"]);
  });

  it("sorts text by the rules of the language, digits by value", () => {
    expect(ids(sortBomRows(rows, { column: "body", direction: 1 }, "de"))).toEqual(["b3", "b2", "b5", "b4", "b1"]);
    expect(ids(sortBomRows(rows, { column: "body", direction: -1 }, "de"))).toEqual(["b1", "b4", "b5", "b2", "b3"]);
  });

  it("sorts numbers by value and puts a missing value first when ascending, last when descending", () => {
    expect(ids(sortBomRows(rows, { column: "mass", direction: 1 }, "de"))).toEqual(["b2", "b5", "b4", "b3", "b1"]);
    expect(ids(sortBomRows(rows, { column: "mass", direction: -1 }, "de"))).toEqual(["b1", "b3", "b4", "b2", "b5"]);
  });

  it("sorts by volume and keeps the document order of equal rows", () => {
    expect(ids(sortBomRows(rows, { column: "volume", direction: 1 }, "de"))).toEqual(["b4", "b5", "b2", "b3", "b1"]);
    expect(ids(sortBomRows(rows, { column: "quantity", direction: -1 }, "de"))).toEqual(["b1", "b2", "b3", "b4", "b5"]);
  });

  it("does not change the rows it was given", () => {
    const before = ids(rows);
    sortBomRows(rows, { column: "volume", direction: -1 }, "de");
    expect(ids(rows)).toEqual(before);
  });
});
