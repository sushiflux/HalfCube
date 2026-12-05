// The values of the extrude dialog and how they become the parameters of the model layer. Pure functions, no React.
//
// The field shows the distance as a plain number in the document unit (the unit is drawn behind it) and is always positive; the
// opposite direction is its own switch. Stored in the document, the sign carries the direction for "one side" (positive = along
// the sketch normal). "Symmetric" is the total thickness and has no direction, so it is stored positive; the switch keeps
// its value while symmetric is chosen, so going back to one side restores the direction the user had.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { parseQuantity, type QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import type { ExtrudeExtent, ExtrudeParams } from "../../model/index.ts";
import { extrasOfParams, type ExtraForm } from "./extrude-extras.ts";

/**
 * Whether the sign of the stored distance is the direction: one side along the normal or against it, and "toObject" (only the sign counts
 * there). A symmetric thickness and the first length of two sides are stored positive.
 */
export const hasDirection = (extent: ExtrudeExtent): boolean => extent === "oneSide" || extent === "toObject";

export interface ExtrudeForm {
  /** What the user typed or what the last value is shown as ("12,5", "6", or "4 cm" while typing). */
  text: string;
  /** Extrude against the sketch normal (one side only). */
  reversed: boolean;
  extent: ExtrudeExtent;
  /** The fields beyond the distance (taper, second side, offset); absent: all empty. */
  extras?: ExtraForm;
}

/**
 * The text of the field for a distance in mm: with the document settings the number of the document unit with the document decimals;
 * without them up to 6 decimals of mm. No trailing zeros, the decimal comma in German.
 */
export function distanceText(mm: number, decimalComma: boolean, settings?: DocumentSettings): string {
  if (settings) return lengthNumberText(Math.abs(mm), settings, decimalComma);
  const text = Number(Math.abs(mm).toFixed(6)).toString();
  return decimalComma ? text.replace(".", ",") : text;
}

/** A text the program wrote from a value, and that value: while the field still holds exactly this text, the value is meant, not the rounded number. */
export interface DistanceBaseline {
  text: string;
  /** The positive distance in mm. */
  mm: number;
}

/** A formula stored for a reversed distance is the typed one with its sign turned: "-(d1 / 2)" is typed as "d1 / 2". */
const TURNED = /^-\((.*)\)$/s;

/** Whether every closing bracket of the text has its opening one and none is left open: "-(a) + (b)" is no turned formula, "-(a + b)" is. */
function balanced(text: string): boolean {
  let depth = 0;
  for (const c of text) {
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** The text of the field for a stored distance: the formula it was typed as, or the number in the document unit. */
function fieldTextOfDistance(distance: ExtrudeParams["distance"], reversed: boolean, decimalComma: boolean, settings?: DocumentSettings): string {
  const formula = distance.expression;
  if (formula === undefined) return distanceText(distance.value, decimalComma, settings);
  if (!reversed) return formula;
  const turned = TURNED.exec(formula.trim());
  const inner = turned?.[1];
  return inner !== undefined && balanced(inner) ? inner : `-(${formula})`;
}

export function formFromParams(
  params: Pick<ExtrudeParams, "extent" | "distance"> & Partial<Pick<ExtrudeParams, "taper" | "distance2" | "taper2" | "startOffset">>,
  decimalComma: boolean,
  settings?: DocumentSettings,
): ExtrudeForm {
  const reversed = hasDirection(params.extent) && params.distance.value < 0;
  const extras = extrasOfParams(params, { decimalComma, settings });
  return { text: fieldTextOfDistance(params.distance, reversed, decimalComma, settings), reversed, extent: params.extent, ...(Object.keys(extras.texts).length > 0 ? { extras } : {}) };
}

/**
 * The typed text as a length; zero and negative values are not valid (the direction has its own switch). Zero has its own error
 * ("zero"): the dialog says why in its own words, and the arrow of the view stands at the profile. A negative value is "notPositive". A length without a unit means the document unit. Text the
 * program wrote itself (the baseline) is not read again: showing 40 mm as 1.575 in must not turn it into 40.005 mm.
 */
export function checkDistance(text: string, settings?: DocumentSettings, baseline?: DistanceBaseline, names?: DistanceNames): QuantityParse {
  if (baseline && text === baseline.text) return baseline.mm === 0 ? { ok: false, error: "zero", text } : { ok: true, value: { value: baseline.mm, unit: "mm" } };
  // With the names of the document the text may be a formula ("d0 / 2"); the result then carries it as its `expression`.
  const parsed = names
    ? parseValueInput(text, { kind: "length", sign: "any", ...(settings ? { settings } : {}), ...(names.scope ? { scope: names.scope } : {}), decimalComma: names.decimalComma })
    : parseQuantity(text, "length", { sign: "any", ...(settings ? { settings } : {}) });
  if (!parsed.ok) return parsed;
  if (parsed.value.value === 0) return { ok: false, error: "zero", text };
  if (parsed.value.value < 0) return { ok: false, error: "notPositive", text };
  return parsed;
}

/** What a formula in the distance field may use: the names of the document, and how the language writes numbers in the messages. */
export interface DistanceNames {
  scope?: NameScope | undefined;
  decimalComma: boolean;
}

/** True when the field holds a zero length: the arrow stands at the profile (it is no error of the arrow), but no step can be made from it. */
export const isZeroDistance = (parse: QuantityParse): boolean => !parse.ok && parse.error === "zero";

/** The distance for the model layer: the typed value with the sign the direction needs. */
export function signedDistance(form: Pick<ExtrudeForm, "reversed" | "extent">, mm: Quantity): Quantity {
  const negative = hasDirection(form.extent) && form.reversed;
  const value = negative ? -mm.value : mm.value;
  // A formula is stored with the direction in it, so it still gives the signed distance when a name it uses changes.
  if (mm.expression === undefined) return { value, unit: "mm" };
  return { value, unit: "mm", expression: negative ? `-(${mm.expression})` : mm.expression };
}

/** What the viewport's handle reports (a signed distance along the normal) as form changes. */
export function formFromHandle(form: ExtrudeForm, signed: number, decimalComma: boolean, settings?: DocumentSettings): ExtrudeForm {
  const magnitude = Math.abs(signed);
  // In "symmetric" the handle changes the total thickness only; its sign is meaningless there.
  const reversed = hasDirection(form.extent) ? signed < 0 : form.reversed;
  return { ...form, text: distanceText(magnitude, decimalComma, settings), reversed };
}
