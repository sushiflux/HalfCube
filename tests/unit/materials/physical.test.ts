// Mass from volume and material: the formula, the three units, putting bodies of different materials together (parallel axis theorem, checked against
// numbers worked out by hand), the mass of a body without a material (none), and how a mass is written.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import {
  GRAMS_PER_POUND,
  bodyMassGrams,
  densityOfBody,
  fromGrams,
  inertiaFromGramMm2,
  inertiaTensorIn,
  massCell,
  massInGrams,
  massNumber,
  volumeNumber,
  massText,
  physicalTotal,
  summarizeMass,
  toGrams,
} from "../../../app/src/materials/physical.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const material = (id: string, density: number): PhysicalMaterial => ({ id, name: `Stoff ${id}`, density, source: "custom" });

function documentWith(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-physical" });
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [body("b1", { material: "x1" }), body("b2", { material: "x2" }), body("b3")] }],
    materials: [material("x1", 7.85), material("x2", 1.24)],
  };
}

const settings = (massUnit?: "g" | "kg" | "lb", lengthDecimals = 2) => ({ ...(massUnit ? { massUnit } : {}), lengthDecimals });

describe("mass of a volume", () => {
  it("is volume times density, with 1 cm³ = 1000 mm³", () => {
    // 10 mm cube = 1 cm³ of steel (7.85 g/cm³) = 7.85 g.
    expect(massInGrams(1000, 7.85)).toBeCloseTo(7.85, 12);
    // 1 m³ of water is a tonne: 1e9 mm³ at 1 g/cm³ = 1e6 g.
    expect(massInGrams(1e9, 1)).toBeCloseTo(1e6, 6);
  });

  it("is nothing without a density or a volume, never a guessed number", () => {
    expect(massInGrams(1000, undefined)).toBeNull();
    expect(massInGrams(1000, 0)).toBeNull();
    expect(massInGrams(0, 7.85)).toBeNull();
    expect(massInGrams(Number.NaN, 7.85)).toBeNull();
    expect(massInGrams(-5, 7.85)).toBeNull();
  });

  it("is the mass of a body of the document by its material; a body without one has none", () => {
    const doc = documentWith();
    expect(bodyMassGrams(doc, "b1", 1000)).toBeCloseTo(7.85, 12);
    expect(bodyMassGrams(doc, "b3", 1000)).toBeNull();
    expect(bodyMassGrams(doc, "gone", 1000)).toBeNull();
    expect(densityOfBody(doc, doc.components[0]!.bodies[1]!)).toBe(1.24);
    // A material the document no longer has is no material.
    expect(densityOfBody(doc, body("b9", { material: "x99" }))).toBeUndefined();
  });
});

describe("units", () => {
  it("converts grams, kilograms and pounds (1 lb = 453.59237 g)", () => {
    expect(fromGrams(2500, "g")).toBe(2500);
    expect(fromGrams(2500, "kg")).toBe(2.5);
    expect(fromGrams(GRAMS_PER_POUND, "lb")).toBeCloseTo(1, 14);
    expect(toGrams(2.5, "kg")).toBe(2500);
    expect(toGrams(2, "lb")).toBeCloseTo(907.18474, 9);
    for (const unit of ["g", "kg", "lb"] as const) expect(toGrams(fromGrams(123.456, unit), unit)).toBeCloseTo(123.456, 12);
  });

  it("converts a moment of inertia from g*mm² to the unit that goes with the mass unit", () => {
    expect(inertiaFromGramMm2(1e9, "g")).toBe(1e9);
    // 1e9 g*mm² = 1e6 kg * 1e-6 m² ... = 1 kg*m².
    expect(inertiaFromGramMm2(1e9, "kg")).toBeCloseTo(1, 14);
    // 1 lb*in² = 453.59237 g * 645.16 mm².
    expect(inertiaFromGramMm2(GRAMS_PER_POUND * 645.16, "lb")).toBeCloseTo(1, 12);
    const t = inertiaTensorIn({ xx: 1e9, yy: 2e9, zz: 3e9, xy: -1e9, xz: 0, yz: 5e8 }, "kg");
    expect(t.yy).toBeCloseTo(2, 14);
    expect(t.xy).toBeCloseTo(-1, 14);
    expect(t.yz).toBeCloseTo(0.5, 14);
  });
});

describe("several bodies", () => {
  const unit = () => ({ xx: (1000 * 200) / 12, yy: (1000 * 200) / 12, zz: (1000 * 200) / 12, xy: 0, xz: 0, yz: 0 }) as const;

  it("puts a steel cube and a PLA cube together: mass, centre and inertia by the parallel axis theorem", () => {
    // Two cubes of 10 mm, centres 20 mm apart along X: steel (7.85 g/cm³) at x = 0, PLA (1.24 g/cm³) at x = 20.
    const doc = documentWith();
    const measures = [
      { bodyId: "b1", volume: 1000, centre: { x: 0, y: 0, z: 0 }, inertia: unit() },
      { bodyId: "b2", volume: 1000, centre: { x: 20, y: 0, z: 0 }, inertia: unit() },
    ];
    const { total, skipped } = physicalTotal(doc, measures);
    expect(skipped).toEqual([]);
    const m1 = 7.85;
    const m2 = 1.24;
    expect(total!.grams).toBeCloseTo(m1 + m2, 12);
    // Centre of mass: weighted by mass.
    expect(total!.centre.x).toBeCloseTo((m2 * 20) / (m1 + m2), 12);
    expect(total!.centre.y).toBe(0);
    // About the common centre: the cubes' own inertia (density times the unit value) plus mass times the squared distance of each centre.
    const cx = (m2 * 20) / (m1 + m2);
    const own = ((1000 * 200) / 12) * 1e-3;
    const expectedIyy = m1 * own + m2 * own + m1 * cx ** 2 + m2 * (20 - cx) ** 2;
    expect(total!.inertia.yy).toBeCloseTo(expectedIyy, 9);
    expect(total!.inertia.zz).toBeCloseTo(expectedIyy, 9);
    // About the axis along X the distance is zero: only the cubes' own inertia.
    expect(total!.inertia.xx).toBeCloseTo((m1 + m2) * own, 9);
    // The numbers of a hand calculation with the cubes of 10 mm: 579.84 g*mm².
    expect(total!.inertia.yy).toBeCloseTo(579.8388338834, 6);
    expect(total!.inertia.xy).toBeCloseTo(0, 12);
  });

  it("scales the inertia with the density: twice the density is twice the inertia, the centre stays", () => {
    const base = documentWith();
    const heavy: HalfCubeDocument = { ...base, materials: [material("x1", 2), material("x2", 4)] };
    const light: HalfCubeDocument = { ...base, materials: [material("x1", 1), material("x2", 2)] };
    const measures = [
      { bodyId: "b1", volume: 1000, centre: { x: 0, y: 0, z: 0 }, inertia: unit() },
      { bodyId: "b2", volume: 1000, centre: { x: 20, y: 5, z: 0 }, inertia: unit() },
    ];
    const a = physicalTotal(heavy, measures).total!;
    const b = physicalTotal(light, measures).total!;
    expect(a.grams).toBeCloseTo(2 * b.grams, 12);
    expect(a.centre.x).toBeCloseTo(b.centre.x, 12);
    expect(a.inertia.zz).toBeCloseTo(2 * b.inertia.zz, 9);
    // The product of inertia keeps the sign of the tensor (xy = -integral of x*y) after the parallel axis term.
    expect(a.inertia.xy).toBeCloseTo(2 * b.inertia.xy, 9);
    expect(b.inertia.xy).toBeLessThan(0);
  });

  it("leaves out a body without material or without a centre, and says which", () => {
    const doc = documentWith();
    const { total, skipped } = physicalTotal(doc, [
      { bodyId: "b1", volume: 1000, centre: { x: 0, y: 0, z: 0 }, inertia: unit() },
      { bodyId: "b3", volume: 1000, centre: { x: 5, y: 0, z: 0 }, inertia: unit() },
      { bodyId: "b2", volume: 1000 },
    ]);
    expect(skipped).toEqual(["b3", "b2"]);
    expect(total!.grams).toBeCloseTo(7.85, 12);
    expect(physicalTotal(doc, []).total).toBeNull();
  });

  it("sums the mass only when every body has a material and a volume", () => {
    const doc = documentWith();
    const all = summarizeMass(doc, [
      { bodyId: "b1", volume: 1000 },
      { bodyId: "b2", volume: 2000 },
    ]);
    expect(all.grams).toBeCloseTo(7.85 + 2.48, 12);
    expect(all.weighed).toBe(2);
    const partly = summarizeMass(doc, [
      { bodyId: "b1", volume: 1000 },
      { bodyId: "b3", volume: 1000 },
    ]);
    expect(partly.grams).toBeNull();
    expect(partly.withoutMaterial).toEqual(["b3"]);
    expect(partly.weighed).toBe(1);
    const noVolume = summarizeMass(doc, [{ bodyId: "b1", volume: 0 }]);
    expect(noVolume.grams).toBeNull();
    expect(noVolume.withoutVolume).toEqual(["b1"]);
    expect(summarizeMass(doc, []).grams).toBeNull();
  });
});

describe("writing a mass", () => {
  it("writes the document's unit with the decimals of the lengths, the decimal sign of the language and the unit", () => {
    const de = { settings: settings("g"), decimalComma: true };
    const en = { settings: settings("g"), decimalComma: false };
    expect(massText(12.345, de)).toBe("12,35 g");
    expect(massText(12.345, en)).toBe("12.35 g");
    expect(massText(1500, { settings: settings("kg"), decimalComma: true })).toBe("1,5 kg");
    expect(massText(GRAMS_PER_POUND * 2, { settings: settings("lb"), decimalComma: false })).toBe("2 lb");
  });

  it("keeps at least three significant digits so a small mass never reads as 0", () => {
    expect(massNumber(1.2345, { settings: settings("kg", 2), decimalComma: false })).toBe("0.00123");
    expect(massNumber(0, { settings: settings("g"), decimalComma: false })).toBe("0");
  });

  it("writes a volume like a mass: the length decimals, three significant digits at least, no zeros at the end, the sign of the language", () => {
    const de = { settings: settings("g", 3), decimalComma: true };
    const en = { settings: settings("g", 3), decimalComma: false };
    expect(volumeNumber(10, de)).toBe("10");
    expect(volumeNumber(12.3456, de)).toBe("12,346");
    expect(volumeNumber(12.3456, en)).toBe("12.346");
    // A very small body is not 0 cm³: three significant digits are kept beyond the length decimals.
    expect(volumeNumber(0.0001234, en)).toBe("0.000123");
    expect(volumeNumber(0.0001234, { settings: settings("g", 2), decimalComma: true })).toBe("0,000123");
    expect(volumeNumber(0, en)).toBe("0");
    expect(volumeNumber(null, en)).toBe("–");
    expect(volumeNumber(Number.NaN, en)).toBe("–");
  });

  it("writes a dash for no mass, empty for the clipboard", () => {
    const f = { settings: settings("g"), decimalComma: true };
    expect(massText(null, f)).toBe("–");
    expect(massNumber(Number.NaN, f)).toBe("–");
    expect(massCell(null, f)).toBe("");
  });

  it("copies ten digits with the sign of the language", () => {
    expect(massCell(12.3456789012345, { settings: settings("g"), decimalComma: true })).toBe("12,3456789");
    expect(massCell(12.3456789012345, { settings: settings("g"), decimalComma: false })).toBe("12.3456789");
  });
});
