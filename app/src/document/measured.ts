// Numbers that were measured or computed and that the user only reads: lengths, areas, volumes, moments of inertia and angles of the checking tools. One form
// for all of them, so the same volume reads the same wherever it stands, and one form for the clipboard. (What is typed or drawn goes through display.ts.)
//
// Shown: the unit of the document with the document's decimals, but never so few digits that something real reads as 0 or as one rough digit (a cube of 2 mm is
// 0.0004882 in³), and no more than eight digits where they would only be decimals of a large number. What is smaller than the accuracy of the computation is 0.
// No groups of thousands (as everywhere in the program), a true minus sign, and the form 1.5e-9 only for what would be a long row of digits.
//
// Copied: ten digits whatever the display shows, an ordinary hyphen as minus sign and the decimal sign of the language, so a spreadsheet reads a number.
import { unitLabelOf } from "./display.ts";
import type { DocumentSettings } from "./types.ts";
import { angleDecimalsOf, lengthDecimalsOf, lengthUnitInfo, lengthUnitOf } from "./units.ts";

/** What a number is. The stored values are in mm, mm², mm³, mm⁵ (a moment of inertia at density 1) and degrees; "direction" is a component of a unit vector. */
export type MeasuredKind = "length" | "area" | "volume" | "moment" | "angle" | "direction";

export interface MeasuredFormat {
  readonly settings: DocumentSettings;
  readonly decimalComma: boolean;
}

/** The power of the length unit, the sign of it, the fewest digits a number keeps, and what is noise (in the stored unit). */
const KINDS: Record<MeasuredKind, { power: number; suffix: string; digits: number; noise: number }> = {
  length: { power: 1, suffix: "", digits: 3, noise: 1e-6 },
  area: { power: 2, suffix: "²", digits: 4, noise: 1e-12 },
  volume: { power: 3, suffix: "³", digits: 4, noise: 1e-18 },
  moment: { power: 5, suffix: "⁵", digits: 4, noise: 1e-30 },
  angle: { power: 0, suffix: "°", digits: 3, noise: 1e-6 },
  direction: { power: 0, suffix: "", digits: 3, noise: 1e-6 },
};

/** The most digits that are shown; the digits before the decimal sign are always all there. */
const MOST_DIGITS = 8;
const COPIED_DIGITS = 10;
/** From here on up, and below the other, the form 1.5e-9. */
const LARGE = 1e12;
const SMALL = 1e-6;

/** What a number that cannot be given reads as. */
export const NO_NUMBER = "–";

/** A number in the unit of the document without the noise of the computation; null when it is no number. `noise` (stored unit) replaces the one of its kind. */
function inUnit(kind: MeasuredKind, stored: number, { settings }: MeasuredFormat, noise: number): number | null {
  if (!Number.isFinite(stored)) return null;
  if (Math.abs(stored) <= Math.max(noise, KINDS[kind].noise)) return 0;
  return stored / lengthUnitInfo(lengthUnitOf(settings)).mmPerUnit ** KINDS[kind].power;
}

/** The plain digits of a number that is rounded to `decimals`, without zeros at the end; never an exponent. */
const fixed = (value: number, decimals: number): string => {
  const text = value.toFixed(Math.min(100, Math.max(0, decimals)));
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
};

const exponential = (value: number, digits: number): string => {
  const [mantissa, exponent] = value.toExponential(digits - 1).split("e");
  return `${Number(mantissa)}e${Number(exponent)}`;
};

const ofLanguage = (text: string, { decimalComma }: MeasuredFormat): string => (decimalComma ? text.replace(".", ",") : text);

/**
 * The number as it is shown, without its unit. `noise` (in the stored unit) is the size below which this number is only the error of its computation, for a
 * number that belongs to larger ones (a product of inertia beside the moments).
 */
export function measuredNumber(kind: MeasuredKind, stored: number, format: MeasuredFormat, noise = 0): string {
  const value = inUnit(kind, stored, format, noise);
  if (value === null) return NO_NUMBER;
  if (value === 0) return "0";
  const size = Math.abs(value);
  const { digits } = KINDS[kind];
  let text: string;
  if (size >= LARGE || size < SMALL) text = exponential(size, size < SMALL ? digits : MOST_DIGITS);
  else {
    // The place of the first digit: 0 for 1 to 9.99, -1 for 0.1 to 0.99.
    const first = Math.floor(Math.log10(size));
    const wanted = KINDS[kind].power === 0 ? angleDecimalsOf(format.settings) : lengthDecimalsOf(format.settings);
    // The document's decimals count as they are for a number of 1 and more; a smaller one keeps its first digits.
    const least = first < 0 ? digits - 1 - first : 0;
    text = fixed(size, Math.min(Math.max(wanted, least), Math.max(least, MOST_DIGITS - 1 - first)));
  }
  return ofLanguage(value < 0 ? `−${text}` : text, format);
}

/** The number for the clipboard, without its unit. */
export function measuredCell(kind: MeasuredKind, stored: number, format: MeasuredFormat, noise = 0): string {
  const value = inUnit(kind, stored, format, noise);
  if (value === null) return "";
  if (value === 0) return "0";
  const size = Math.abs(value);
  const text = size >= 1e15 || size < SMALL ? exponential(value, COPIED_DIGITS) : fixed(Number(value.toPrecision(COPIED_DIGITS)), COPIED_DIGITS - 1 - Math.floor(Math.log10(size)));
  return ofLanguage(text, format);
}

/** The unit behind the number: "mm", "mm²", "mm³", "mm⁵", "°"; a direction has none. */
export const measuredUnit = (kind: MeasuredKind, settings: DocumentSettings): string => (KINDS[kind].power === 0 ? KINDS[kind].suffix : `${unitLabelOf(settings)}${KINDS[kind].suffix}`);

/** The number with its unit: "12.5 mm²", "45°". */
export const measuredText = (kind: MeasuredKind, stored: number, format: MeasuredFormat): string => `${measuredNumber(kind, stored, format)}${KINDS[kind].power === 0 ? "" : " "}${measuredUnit(kind, format.settings)}`;
