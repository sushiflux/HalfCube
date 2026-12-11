// Mass from volume and material: what a body weighs, what several bodies of different materials weigh and how they turn about their common centre,
// and how those numbers are written in grams, kilograms or pounds. Pure functions on plain numbers and the document, tested in Node.
//
// What comes in: the volume of a body in mm^3 (the engine measures it, exactly) and the density of its material in g/cm^3 (the document's copy of the
// library value). What the engine sends per body for the centre of mass and the inertia is at density 1 (model/mass-combine.ts says how); nothing is
// computed again here, the parts are only weighted with their densities and put together by the same function the centre-of-mass analysis uses.
//
//   mass          m = volume[mm^3] * density[g/cm^3] * 1e-3             grams (1 cm^3 = 1000 mm^3)
//   inertia       I[g*mm^2] = I(density 1)[mm^5] * density[g/cm^3] * 1e-3, about the centre, axes along X, Y, Z
//   several parts the sum of the masses, the centre weighted by mass, the inertia by the parallel axis theorem (combineMass)
//
// A body without a material has no mass: nothing here ever guesses a density. A sum is a number only when every body in it has one.
import { combineMass, isWeighable, type MassPart, type MassTotal } from "../model/mass-combine.ts";
import type { InertiaTensor, Vec3 } from "../engine/generated/protocol.ts";
import { findMaterial } from "../document/materials.ts";
import { allBodies } from "../document/body-transparency.ts";
import { massUnitOf, type MassUnit } from "../document/settings.ts";
import { lengthDecimalsOf } from "../document/units.ts";
import type { Body, DocumentSettings, HalfCubeDocument } from "../document/types.ts";

/** One pound in grams (the international pound, an exact definition). */
export const GRAMS_PER_POUND = 453.59237;
/** One inch in millimetres (exact). */
export const MM_PER_INCH = 25.4;

/** What a number that cannot be given reads as: no material, no volume. */
export const NO_MASS = "–";

// ------------------------------------------------------------------------------------------------ units

/** A mass in grams as a number of the unit. */
export function fromGrams(grams: number, unit: MassUnit): number {
  switch (unit) {
    case "g":
      return grams;
    case "kg":
      return grams / 1000;
    case "lb":
      return grams / GRAMS_PER_POUND;
  }
}

/** A mass in the unit as grams. */
export function toGrams(value: number, unit: MassUnit): number {
  switch (unit) {
    case "g":
      return value;
    case "kg":
      return value * 1000;
    case "lb":
      return value * GRAMS_PER_POUND;
  }
}

/** The unit a moment of inertia is shown in beside a mass unit: g*mm^2, kg*m^2, lb*in^2. */
export const INERTIA_UNIT_LABEL: Record<MassUnit, string> = { g: "g·mm²", kg: "kg·m²", lb: "lb·in²" };

/** A moment of inertia in g*mm^2 as a number of the unit's inertia unit. */
export function inertiaFromGramMm2(value: number, unit: MassUnit): number {
  switch (unit) {
    case "g":
      return value;
    case "kg":
      // 1 g = 1e-3 kg, 1 mm^2 = 1e-6 m^2.
      return value * 1e-9;
    case "lb":
      return value / GRAMS_PER_POUND / MM_PER_INCH ** 2;
  }
}

/** The six entries of a tensor in g*mm^2 as numbers of the unit's inertia unit. */
export function inertiaTensorIn(tensor: InertiaTensor, unit: MassUnit): InertiaTensor {
  return {
    xx: inertiaFromGramMm2(tensor.xx, unit),
    yy: inertiaFromGramMm2(tensor.yy, unit),
    zz: inertiaFromGramMm2(tensor.zz, unit),
    xy: inertiaFromGramMm2(tensor.xy, unit),
    xz: inertiaFromGramMm2(tensor.xz, unit),
    yz: inertiaFromGramMm2(tensor.yz, unit),
  };
}

// ------------------------------------------------------------------------------------------------ one body

/** True for a volume a mass can be made of: a finite number above 0 (a mesh that is not closed has none). */
export const hasVolume = (volumeMm3: number): boolean => Number.isFinite(volumeMm3) && volumeMm3 > 0;

/** The mass in grams of a volume in mm^3 of a material with this density in g/cm^3; null when either is no number above 0. */
export function massInGrams(volumeMm3: number, densityGcm3: number | undefined): number | null {
  if (!hasVolume(volumeMm3) || densityGcm3 === undefined || !Number.isFinite(densityGcm3) || densityGcm3 <= 0) return null;
  return volumeMm3 * densityGcm3 * 1e-3;
}

/** The material of a body, as the document lists it (undefined: the body has none, or names one the document no longer has). */
export function materialOfBody(doc: Pick<HalfCubeDocument, "materials">, body: Pick<Body, "material">) {
  return body.material === undefined ? undefined : findMaterial(doc, body.material);
}

/** The density of a body's material in g/cm^3; undefined for a body without material. */
export const densityOfBody = (doc: Pick<HalfCubeDocument, "materials">, body: Pick<Body, "material">): number | undefined => materialOfBody(doc, body)?.density;

/** The mass in grams of a body of the document with this volume; null without a material, or without a volume. */
export function bodyMassGrams(doc: Pick<HalfCubeDocument, "materials" | "components">, bodyId: string, volumeMm3: number): number | null {
  const body = allBodies(doc).find((b) => b.id === bodyId);
  return body ? massInGrams(volumeMm3, densityOfBody(doc, body)) : null;
}

// ------------------------------------------------------------------------------------------------ several bodies

/** What the engine knows of one body: its volume and, when it sent them, its centre of volume and inertia at density 1. */
export interface BodyMeasure {
  readonly bodyId: string;
  /** mm^3. */
  readonly volume: number;
  /** Centre of volume, model coordinates, mm. */
  readonly centre?: Vec3;
  /** About `centre`, axes along X, Y, Z, density 1 (mm^5), the signs of model/mass-combine.ts. */
  readonly inertia?: InertiaTensor;
}

/** The mass of the bodies put together. */
export interface MassSummary {
  /** Grams: the sum, or null when no body can be weighed or any of them has no material (a sum with a hole in it would be a wrong number). */
  readonly grams: number | null;
  /** The bodies that could not be weighed for want of a material (ids, in the order given). */
  readonly withoutMaterial: readonly string[];
  /** The bodies that could not be weighed for want of a volume (ids). */
  readonly withoutVolume: readonly string[];
  /** The bodies that went into the sum. */
  readonly weighed: number;
}

/** The mass of the bodies put together; every number is the product of a body's volume and the density of its own material. */
export function summarizeMass(doc: Pick<HalfCubeDocument, "materials" | "components">, measures: readonly BodyMeasure[]): MassSummary {
  const byId = new Map(allBodies(doc).map((b) => [b.id, b]));
  const withoutMaterial: string[] = [];
  const withoutVolume: string[] = [];
  let grams = 0;
  let weighed = 0;
  for (const m of measures) {
    const body = byId.get(m.bodyId);
    const density = body ? densityOfBody(doc, body) : undefined;
    if (density === undefined) {
      withoutMaterial.push(m.bodyId);
      continue;
    }
    const g = massInGrams(m.volume, density);
    if (g === null) {
      withoutVolume.push(m.bodyId);
      continue;
    }
    grams += g;
    weighed += 1;
  }
  const complete = measures.length > 0 && withoutMaterial.length === 0 && withoutVolume.length === 0;
  return { grams: complete ? grams : null, withoutMaterial, withoutVolume, weighed };
}

/** The parts put together with real densities: mass in g, centre in mm, inertia about the centre in g*mm^2; null when nothing can be weighed. */
export interface PhysicalTotal {
  readonly grams: number;
  readonly centre: Vec3;
  readonly inertia: InertiaTensor;
}

/**
 * The bodies weighed with their own materials and put together (parallel axis theorem). A body counts only with a material, a volume, a centre and an
 * inertia; the others are named in `skipped`. null when no body counts.
 */
export function physicalTotal(
  doc: Pick<HalfCubeDocument, "materials" | "components">,
  measures: readonly BodyMeasure[],
): { total: PhysicalTotal | null; skipped: readonly string[] } {
  const byId = new Map(allBodies(doc).map((b) => [b.id, b]));
  const parts: MassPart[] = [];
  const skipped: string[] = [];
  for (const m of measures) {
    const body = byId.get(m.bodyId);
    const density = body ? densityOfBody(doc, body) : undefined;
    // The density of a part is in g per mm^3, so the weight of a part is its mass in grams and its inertia comes out in g*mm^2.
    const part: MassPart | null = density !== undefined && m.centre && m.inertia ? { volume: m.volume, centre: m.centre, inertia: m.inertia, density: density * 1e-3 } : null;
    if (part && isWeighable(part)) parts.push(part);
    else skipped.push(m.bodyId);
  }
  const combined: MassTotal | null = combineMass(parts);
  return { total: combined ? { grams: combined.weight, centre: combined.centre, inertia: combined.inertia } : null, skipped };
}

// ------------------------------------------------------------------------------------------------ writing a mass

/** How a mass is written: the document's unit and decimals and the language's decimal sign. */
export interface MassFormat {
  readonly settings: Pick<DocumentSettings, "massUnit" | "lengthDecimals">;
  readonly decimalComma: boolean;
}

/** The fewest significant digits a mass keeps, so a small part never reads as 0 (0.0012 kg). */
const SIGNIFICANT = 3;
const MOST_DECIMALS = 8;

/** The plain digits of a number rounded to `decimals`, without zeros at the end. */
function fixed(value: number, decimals: number): string {
  const text = value.toFixed(Math.min(100, Math.max(0, decimals)));
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/**
 * A size written like the mass: its decimals follow the length decimals, never fewer than three significant digits (so a small value is not 0), no zeros at
 * the end, the language's decimal sign, a true minus sign. The one rule of the mass and of the volume.
 */
function sizedNumber(value: number, settings: Pick<DocumentSettings, "lengthDecimals">, decimalComma: boolean): string {
  if (value === 0) return "0";
  const size = Math.abs(value);
  const first = Math.floor(Math.log10(size));
  const decimals = Math.min(MOST_DECIMALS, Math.max(lengthDecimalsOf(settings), SIGNIFICANT - 1 - first));
  const text = fixed(size, decimals);
  const signed = value < 0 ? `−${text}` : text;
  return decimalComma ? signed.replace(".", ",") : signed;
}

/** The number of a mass without its unit, in the document's unit: its decimals follow the length decimals, never fewer than three significant digits. */
export function massNumber(grams: number | null, format: MassFormat): string {
  if (grams === null || !Number.isFinite(grams)) return NO_MASS;
  return sizedNumber(fromGrams(grams, massUnitOf(format.settings)), format.settings, format.decimalComma);
}

/** The number of a volume in cm^3 without its unit, written like a mass: the document's length decimals, at least three significant digits (0.0012, not 0). */
export function volumeNumber(cubicCentimetres: number | null, format: Pick<MassFormat, "decimalComma"> & { readonly settings: Pick<DocumentSettings, "lengthDecimals"> }): string {
  if (cubicCentimetres === null || !Number.isFinite(cubicCentimetres)) return NO_MASS;
  return sizedNumber(cubicCentimetres, format.settings, format.decimalComma);
}

/** The fewest significant digits a moment of inertia keeps, and from where up or down it is written in the form 1.5e-9. */
const INERTIA_DIGITS = 4;
const INERTIA_LARGE = 1e12;
const INERTIA_SMALL = 1e-6;

/**
 * A moment of inertia that is already in the inertia unit of the mass unit (g·mm², kg·m², lb·in²: INERTIA_UNIT_LABEL) as a number: four significant digits
 * at least whatever the size (a small part in kg·m² is not 0), the form 1.5e-9 only where it would be a long row of zeros. `noise` (the same unit) is the size
 * below which a number is only the rounding error of the sums it came from, a product of inertia beside the moments. "–" for none.
 */
export function inertiaNumber(value: number, decimalComma: boolean, noise = 0): string {
  if (!Number.isFinite(value)) return NO_MASS;
  const size = Math.abs(value);
  if (size <= noise || size === 0) return "0";
  let text: string;
  if (size >= INERTIA_LARGE || size < INERTIA_SMALL) {
    const [mantissa, exponent] = size.toExponential(INERTIA_DIGITS - 1).split("e");
    text = `${Number(mantissa)}e${Number(exponent)}`;
  } else {
    text = fixed(size, Math.max(0, INERTIA_DIGITS - 1 - Math.floor(Math.log10(size))));
  }
  const signed = value < 0 ? `−${text}` : text;
  return decimalComma ? signed.replace(".", ",") : signed;
}

/** The same for the clipboard: ten digits whatever the display shows, an ordinary minus sign, the language's decimal sign; empty for none. */
export function inertiaCell(value: number, decimalComma: boolean, noise = 0): string {
  if (!Number.isFinite(value)) return "";
  const size = Math.abs(value);
  if (size <= noise || size === 0) return "0";
  const text = size >= 1e15 || size < INERTIA_SMALL ? value.toExponential(9).replace(/\.?0+e/, "e").replace("e+", "e") : fixed(Number(value.toPrecision(10)), 9 - Math.floor(Math.log10(size)));
  return decimalComma ? text.replace(".", ",") : text;
}

/** The unit behind a mass number: "g", "kg" or "lb". */
export const massUnitLabel = (settings: Pick<DocumentSettings, "massUnit">): string => massUnitOf(settings);

/** A mass with its unit ("12,5 g"); "–" alone for none. */
export function massText(grams: number | null, format: MassFormat): string {
  return grams === null || !Number.isFinite(grams) ? NO_MASS : `${massNumber(grams, format)} ${massUnitLabel(format.settings)}`;
}

/** The mass for the clipboard: ten digits whatever the display shows, the language's decimal sign; empty for none. */
export function massCell(grams: number | null, format: MassFormat): string {
  if (grams === null || !Number.isFinite(grams)) return "";
  const value = fromGrams(grams, massUnitOf(format.settings));
  if (value === 0) return "0";
  const text = fixed(Number(value.toPrecision(10)), 9 - Math.floor(Math.log10(Math.abs(value))));
  return format.decimalComma ? text.replace(".", ",") : text;
}
