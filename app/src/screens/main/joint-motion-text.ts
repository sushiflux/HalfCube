// The values of a connection as the bar, the grips and the row write them: an angle in degrees, a distance in the length unit of the document. Pure, tested in
// Node. The document keeps mm and degrees; what is typed is read in the unit shown and turned back.
import type { ValueKind } from "../../assembly/joint-types.ts";
import { mmToUnit, unitToMm } from "../../document/units.ts";
import type { LengthUnit } from "../../document/types.ts";

/** A number with at most `decimals` decimals, trailing zeros dropped, never "-0", with the decimal sign of the language. */
export function numberText(value: number, decimalComma: boolean, decimals = 2): string {
  const n = Number(value.toFixed(decimals)) + 0;
  const text = String(n).replace("-", "−");
  return decimalComma ? text.replace(".", ",") : text;
}

/** The number of a value in the unit it is shown in (degrees; a length in the unit of the document). */
export const shownNumber = (value: number, kind: ValueKind, unit: LengthUnit): number => (kind === "angle" ? value : mmToUnit(value, unit));

/** A shown number back in the units of the document. */
export const storedNumber = (value: number, kind: ValueKind, unit: LengthUnit): number => (kind === "angle" ? value : unitToMm(value, unit));

/** The field text of a value: the number only, the unit stands beside it. */
export const fieldText = (value: number, kind: ValueKind, unit: LengthUnit, decimalComma: boolean): string => numberText(shownNumber(value, kind, unit), decimalComma, 3);

/** A value with its unit, for sentences and tips ("75°", "120 mm"). */
export function valueText(value: number, kind: ValueKind, unit: LengthUnit, unitLabel: string, decimalComma: boolean): string {
  const n = numberText(shownNumber(value, kind, unit), decimalComma, kind === "angle" ? 1 : 2);
  return kind === "angle" ? `${n}°` : `${n} ${unitLabel}`;
}

/** A typed number (point or comma, a leading minus or the typographic one); null when the text is no number. */
export function readNumber(text: string): number | null {
  const t = text.trim().replace("−", "-").replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
