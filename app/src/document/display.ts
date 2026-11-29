// Numbers of lengths and angles as the user reads them: in the document unit, with the document's decimals. Stored values are
// always mm and degrees; only what is shown (labels, the text of fields) goes through here. The text of an input field is
// never parsed back unless the user changed it (see SketchSession), so a rounded display cannot change a value.
import type { DocumentSettings, LengthUnit } from "./types.ts";
import { angleDecimalsOf, lengthDecimalsOf, lengthUnitInfo, lengthUnitOf, mmToUnit } from "./units.ts";

const withSeparator = (n: number, decimals: number, decimalComma: boolean): string => {
  const text = Number(n.toFixed(decimals)).toString();
  return decimalComma ? text.replace(".", ",") : text;
};

/** The symbol behind a number: "mm", "cm", "m", "in", "ft". */
export const unitLabelOf = (settings?: Pick<DocumentSettings, "lengthUnit">): string => lengthUnitInfo(lengthUnitOf(settings)).label;

/** A length in mm as the number of the document unit, with at most the document's decimals ("1,575" for 40 mm in inch). No unit. */
export function lengthNumberText(mm: number, settings: DocumentSettings, decimalComma: boolean): string {
  return withSeparator(mmToUnit(mm, lengthUnitOf(settings)), lengthDecimalsOf(settings), decimalComma);
}

/** An angle in degrees with at most the document's angle decimals. No degree sign. */
export function angleNumberText(deg: number, settings: DocumentSettings, decimalComma: boolean): string {
  return withSeparator(deg, angleDecimalsOf(settings), decimalComma);
}

/** How many decimals a value that follows the pointer gets in each unit: about a hundredth of a millimetre, so the digits do not jitter. */
const LIVE_DECIMALS: Record<LengthUnit, number> = { mm: 2, cm: 3, m: 5, in: 3, ft: 4 };

/**
 * A length that follows the pointer: the unit's live decimals, capped at the document's decimals but never below two (with 0 or 1
 * document decimals the figure still moves smoothly while the pointer moves, so it shows more than the document does), no "-0".
 */
export function liveLengthText(mm: number, settings: DocumentSettings, decimalComma: boolean): string {
  const unit = lengthUnitOf(settings);
  return withSeparator(mmToUnit(mm, unit), Math.min(LIVE_DECIMALS[unit], Math.max(lengthDecimalsOf(settings), 2)), decimalComma);
}
