// Reads values the user types (dimension input, extrude distance) and stores them the way the document does:
// lengths in mm, angles in degrees. "40", "40 mm", "4 cm", "1.5 in", "5\"", "2 ft", "2'", "30°", "30 deg" and German
// decimal commas ("12,5") are accepted. A length without a unit means the document unit (ParseOptions.settings), mm
// when none is given. Formulas ("2*3 mm", "d0 + 5 mm") are not read here: expression-input.ts reads them, and hands the plain
// numbers to this file. The error codes are translated by the UI (i18n keys model.quantity.*).
import type { ExpressionError } from "./expressions.ts";
import { MAX_MODEL_EXTENT_MM } from "./model-limits.ts";
import type { DocumentSettings, LengthUnit, Quantity } from "./types.ts";
import { LENGTH_UNITS, angleDecimalsOf, lengthDecimalsOf, lengthUnitInfo, lengthUnitOf, lengthUnitOfSuffix, mmToUnit, unitToMm } from "./units.ts";

export type QuantityKind = "length" | "angle";

export type QuantityErrorCode =
  | "empty" // nothing typed
  | "notANumber" // no number at the start, or a malformed one ("1.2.3", "1,2.5")
  | "unknownUnit" // a unit HalfCube does not know ("40 yd")
  | "wrongUnit" // a known unit of the other kind ("30 mm" for an angle)
  | "notPositive" // zero or negative where only positive values make sense (lengths of lines, diameters)
  | "zero" // zero where only the sign is free (extrude distance)
  | "angleTooLarge" // an angle above the limit of the tool it is typed in (QuantityParse.max, degrees): the total angle of a circular pattern is at most 360
  | "tooLarge" // beyond the model limit (lengths: MAX_MODEL_EXTENT_MM, 500 m) or ten turns (angles)
  | "expression"; // a formula that cannot be read or calculated: QuantityParse.expression says why (expression-input.ts only)

export type QuantityParse =
  | { ok: true; value: Quantity }
  /** unit: the unit that was typed (unknownUnit, wrongUnit). limitUnit: tooLarge only, the document unit the message names the limit in. max: angleTooLarge only, the limit in degrees. */
  | { ok: false; error: QuantityErrorCode; text: string; unit?: string; limitUnit?: LengthUnit; max?: number; expression?: ExpressionError };

export interface ParseOptions {
  /** "positive": > 0 (lengths, diameters). "nonZero": any sign but not 0 (extrude distance). Default: any value. */
  sign?: "positive" | "nonZero" | "any";
  /** The document settings: their lengthUnit is what a length without a unit means. Absent: mm. */
  settings?: Pick<DocumentSettings, "lengthUnit">;
}

/** The angle units the parsers read and their factors to degrees: the one table of quantity.ts and of the expressions (expressions.ts), and what their "unknown unit" texts list. */
export const ANGLE_UNITS: ReadonlyMap<string, number> = new Map<string, number>([
  ["°", 1],
  ["deg", 1],
  ["rad", 180 / Math.PI],
]);

/**
 * The units the parser reads, as the text of an error shows them: "mm, cm, m, in ("), ft (\x27)" and "°, deg, rad". Built from the same
 * tables the parser uses, so the message stays true when a unit is added.
 */
export function typedUnitLists(): { lengths: string; angles: string } {
  return {
    lengths: LENGTH_UNITS.map((u) => (u.aliases[0] ? `${u.label} (${u.aliases[0]})` : u.label)).join(", "),
    angles: [...ANGLE_UNITS.keys()].join(", "),
  };
}

/** Largest absolute length (mm) and angle (deg) accepted: the model limit of the protocol (500 m) and ten turns. */
const MAX_LENGTH_MM = MAX_MODEL_EXTENT_MM;
export const MAX_ANGLE_DEG = 3600;

const NUMBER = /^([+-]?)(\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE]([+-]?\d+))?/;

/**
 * Parses a typed value. Without a unit the document unit is meant (options.settings; mm when absent; degrees for
 * angles). The result is rounded to 12 significant digits so that "4 cm" is exactly 40 and "1.5 in" exactly 38.1.
 */
export function parseQuantity(input: string, kind: QuantityKind, options: ParseOptions = {}): QuantityParse {
  const text = input.trim();
  if (text === "") return { ok: false, error: "empty", text: input };
  const m = NUMBER.exec(text);
  if (!m) return { ok: false, error: "notANumber", text: input };
  const [whole, sign = "", digits = "", exponent] = m;
  const number = Number(`${sign}${digits.replace(",", ".")}${exponent !== undefined ? `e${exponent}` : ""}`);
  if (!Number.isFinite(number)) return { ok: false, error: "notANumber", text: input };

  const rest = text.slice(whole.length).trim().toLowerCase();
  // A second separator right after the number ("1.2.3", "1,2.5") is a malformed number, not a unit.
  if (/^[.,\d]/.test(rest)) return { ok: false, error: "notANumber", text: input };
  let value: number;
  if (kind === "length") {
    if (rest === "") {
      value = unitToMm(number, lengthUnitOf(options.settings));
    } else {
      const unit = lengthUnitOfSuffix(rest);
      if (unit === undefined) return { ok: false, error: ANGLE_UNITS.has(rest) ? "wrongUnit" : "unknownUnit", text: input, unit: rest };
      value = unitToMm(number, unit);
    }
  } else {
    const factor = rest === "" ? 1 : ANGLE_UNITS.get(rest);
    if (factor === undefined) return { ok: false, error: lengthUnitOfSuffix(rest) !== undefined ? "wrongUnit" : "unknownUnit", text: input, unit: rest };
    value = Number((number * factor).toPrecision(12));
  }
  const limit = kind === "length" ? MAX_LENGTH_MM : MAX_ANGLE_DEG;
  if (Math.abs(value) > limit) return { ok: false, error: "tooLarge", text: input, limitUnit: lengthUnitOf(options.settings) };
  const rule = options.sign ?? "any";
  if (rule === "positive" && !(value > 0)) return { ok: false, error: "notPositive", text: input };
  if (rule === "nonZero" && value === 0) return { ok: false, error: "zero", text: input };
  return { ok: true, value: { value: value === 0 ? 0 : value, unit: kind === "length" ? "mm" : "deg" } };
}

/**
 * Text for an input field and labels. With the document settings: lengths in the document unit, rounded to the
 * settings' decimals (at most; no trailing zeros), "1.5 in", "12.5 mm", "30°". Without settings (older callers): mm
 * with up to 6 decimals. Only what is shown changes, never the stored value.
 */
export function formatQuantity(q: Quantity, decimalComma = false, settings?: DocumentSettings): string {
  const isAngle = q.unit === "deg";
  const unit = lengthUnitOf(settings);
  const decimals = settings ? (isAngle ? angleDecimalsOf(settings) : lengthDecimalsOf(settings)) : 6;
  const shownValue = isAngle || !settings ? q.value : mmToUnit(q.value, unit);
  const n = Number(shownValue.toFixed(decimals)).toString();
  const shown = decimalComma ? n.replace(".", ",") : n;
  return isAngle ? `${shown}°` : `${shown} ${lengthUnitInfo(settings ? unit : "mm").label}`;
}

/**
 * A length limit (mm) as text in the given unit for a message ("500 m", "19685.039 in"): rounded down to three decimals,
 * so the text never names more than is allowed (1640.42 ft would be 500000.016 mm).
 */
export function formatLengthLimit(limitMm: number, unit: LengthUnit, decimalComma = false): string {
  const n = String(Math.floor(mmToUnit(limitMm, unit) * 1000 + 1e-9) / 1000);
  return `${decimalComma ? n.replace(".", ",") : n} ${lengthUnitInfo(unit).label}`;
}

export const mm = (value: number): Quantity => ({ value, unit: "mm" });
export const deg = (value: number): Quantity => ({ value, unit: "deg" });

// ---------------------------------------------------------------------------------------------------------------------
// Counts

/**
 * A field that holds a whole number of things (the sides of a polygon, the places of a pattern), not a length: no unit, no conversion,
 * no formula, and its own limits and error texts. word says what is counted, for the texts ("sides", "places").
 */
export interface CountRule {
  readonly min: number;
  readonly max: number;
  readonly word: "sides" | "places";
}

export type CountParse =
  /** expression: the formula that gives the count, where the field takes one (expression-input.ts reads it). */
  | { ok: true; count: number; expression?: string }
  | {
      ok: false;
      /**
       * notWhole: no whole number; tooFew, tooMany: outside min..max of the rule (value is what was typed). totalTooFew, totalTooMany: every
       * count alone is fine but the places of the pattern together are not (total names the counts and their product). valuesTooMany: the places
       * are within the limits of the rule but more than the solver takes for the sources (values: the most places, what a place copies, the limit per sketch).
       */
      error: "notWhole" | "tooFew" | "tooMany" | "totalTooFew" | "totalTooMany" | "valuesTooMany";
      text: string;
      rule: CountRule;
      /** tooFew and tooMany: the number that was typed. */
      value?: number;
      total?: { a: number; b: number; product: number };
      values?: { places: number; perPlace: number; max: number };
    };

/**
 * Reads a typed count: optional sign, digits only ("6", " 12 "; not "6.5", "1,5", "4 mm", "2*3"). A number outside the rule is not a count:
 * the failure carries the number so the message can name it. The text is not trimmed in the failure (it is what the user sees in the field).
 */
export function parseCount(input: string, rule: CountRule): CountParse {
  const text = input.trim();
  if (!/^[+-]?\d+$/.test(text)) return { ok: false, error: "notWhole", text: input, rule };
  const count = Number(text);
  if (count < rule.min) return { ok: false, error: "tooFew", text: input, rule, value: count };
  if (count > rule.max) return { ok: false, error: "tooMany", text: input, rule, value: count };
  return { ok: true, count: count === 0 ? 0 : count };
}
