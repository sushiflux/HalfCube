// Length units of a document: the factor to mm, the label shown after a number, and the suffixes a user may type. Stored
// lengths are always mm and angles always degrees; the document unit (DocumentSettings.lengthUnit) only decides what a
// number without a unit means and what is shown. The labels are data (unit symbols), not translated UI text.
import type { DocumentSettings, LengthUnit } from "./types.ts";

export interface LengthUnitInfo {
  readonly id: LengthUnit;
  /** Millimetres in one unit (exact: 1 in = 25.4 mm, 1 ft = 304.8 mm). */
  readonly mmPerUnit: number;
  /** The symbol shown after a number ("12.5 mm", "1.5 in"). */
  readonly label: string;
  /** Typed suffixes, lower case, besides the label. */
  readonly aliases: readonly string[];
}

/** In the order a settings list shows them. */
export const LENGTH_UNITS: readonly LengthUnitInfo[] = [
  { id: "mm", mmPerUnit: 1, label: "mm", aliases: [] },
  { id: "cm", mmPerUnit: 10, label: "cm", aliases: [] },
  { id: "m", mmPerUnit: 1000, label: "m", aliases: [] },
  // " and ' (and the typographic prime signs) are the usual short forms of inch and foot.
  { id: "in", mmPerUnit: 25.4, label: "in", aliases: ['"', "\u2033", "\u201d"] },
  { id: "ft", mmPerUnit: 304.8, label: "ft", aliases: ["'", "\u2032", "\u2019"] },
];

export const DEFAULT_LENGTH_UNIT: LengthUnit = "mm";
/** What a document without the decimals settings shows (the protocol's default of DocumentSettings). */
export const DEFAULT_LENGTH_DECIMALS = 3;
export const DEFAULT_ANGLE_DECIMALS = 3;
/** Largest number of decimals the settings allow (protocol: 0..6). */
export const MAX_DECIMALS = 6;

const BY_ID: Readonly<Record<LengthUnit, LengthUnitInfo>> = Object.fromEntries(LENGTH_UNITS.map((u) => [u.id, u])) as Record<LengthUnit, LengthUnitInfo>;
const BY_SUFFIX = new Map<string, LengthUnitInfo>(LENGTH_UNITS.flatMap((u) => [u.label, ...u.aliases].map((s) => [s, u] as const)));

export const isLengthUnit = (value: unknown): value is LengthUnit => typeof value === "string" && Object.hasOwn(BY_ID, value);

export const lengthUnitInfo = (unit: LengthUnit): LengthUnitInfo => BY_ID[unit];

/** The unit a typed suffix means ("cm", "in", '"', "'"), or undefined. Case-insensitive; the caller trims. */
export function lengthUnitOfSuffix(suffix: string): LengthUnit | undefined {
  return BY_SUFFIX.get(suffix.toLowerCase())?.id;
}

/** The unit lengths are shown in; mm when the settings are absent. */
export const lengthUnitOf = (settings?: Pick<DocumentSettings, "lengthUnit">): LengthUnit => settings?.lengthUnit ?? DEFAULT_LENGTH_UNIT;

const clampDecimals = (value: number | undefined, fallback: number): number =>
  value === undefined || !Number.isInteger(value) ? fallback : Math.min(MAX_DECIMALS, Math.max(0, value));

export const lengthDecimalsOf = (settings?: Pick<DocumentSettings, "lengthDecimals">): number => clampDecimals(settings?.lengthDecimals, DEFAULT_LENGTH_DECIMALS);
export const angleDecimalsOf = (settings?: Pick<DocumentSettings, "angleDecimals">): number => clampDecimals(settings?.angleDecimals, DEFAULT_ANGLE_DECIMALS);

/** A length in mm as a number of the given unit (unrounded apart from floating-point noise). */
export const mmToUnit = (valueMm: number, unit: LengthUnit): number => Number((valueMm / BY_ID[unit].mmPerUnit).toPrecision(12));

/** A number of the given unit as mm, rounded to 12 significant digits so "4 cm" is exactly 40 and "1.5 in" exactly 38.1. */
export const unitToMm = (value: number, unit: LengthUnit): number => Number((value * BY_ID[unit].mmPerUnit).toPrecision(12));
