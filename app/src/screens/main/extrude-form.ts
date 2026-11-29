// The values of the extrude dialog and how they become the parameters of the model layer. Pure functions, no React.
//
// The field shows the distance as a plain number in the document unit (the unit is drawn behind it) and is always positive; the
// opposite direction is its own switch. Stored in the document, the sign carries the direction for "one side" (positive = along
// the sketch normal). "Symmetric" is the total thickness and has no direction, so it is stored positive; the switch keeps
// its value while symmetric is chosen, so going back to one side restores the direction the user had.
import { lengthNumberText } from "../../document/display.ts";
import { parseQuantity, type QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import type { ExtrudeExtent, ExtrudeParams } from "../../model/index.ts";

export interface ExtrudeForm {
  /** What the user typed or what the last value is shown as ("12,5", "6", or "4 cm" while typing). */
  text: string;
  /** Extrude against the sketch normal (one side only). */
  reversed: boolean;
  extent: ExtrudeExtent;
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

export function formFromParams(params: Pick<ExtrudeParams, "extent" | "distance">, decimalComma: boolean, settings?: DocumentSettings): ExtrudeForm {
  return {
    text: distanceText(params.distance.value, decimalComma, settings),
    reversed: params.extent === "oneSide" && params.distance.value < 0,
    extent: params.extent,
  };
}

/**
 * The typed text as a length; zero and negative values are not valid (the direction has its own switch). Zero has its own error
 * ("zero"): the dialog says why in its own words, and the arrow of the view stands at the profile. A negative value is "notPositive". A length without a unit means the document unit. Text the
 * program wrote itself (the baseline) is not read again: showing 40 mm as 1.575 in must not turn it into 40.005 mm.
 */
export function checkDistance(text: string, settings?: DocumentSettings, baseline?: DistanceBaseline): QuantityParse {
  if (baseline && text === baseline.text) return baseline.mm === 0 ? { ok: false, error: "zero", text } : { ok: true, value: { value: baseline.mm, unit: "mm" } };
  const parsed = parseQuantity(text, "length", { sign: "any", ...(settings ? { settings } : {}) });
  if (!parsed.ok) return parsed;
  if (parsed.value.value === 0) return { ok: false, error: "zero", text };
  if (parsed.value.value < 0) return { ok: false, error: "notPositive", text };
  return parsed;
}

/** True when the field holds a zero length: the arrow stands at the profile (it is no error of the arrow), but no step can be made from it. */
export const isZeroDistance = (parse: QuantityParse): boolean => !parse.ok && parse.error === "zero";

/**
 * Whether the distance field of the dialog may take the keyboard now: not while a text field outside the dialog (a rename in the tree, a
 * field of the settings) has it. A checkbox, a button or the 3D view holding the focus is free to give it up.
 */
export const mayTakeKeyboard = (focus: { inTextField: boolean; insideDialog: boolean }): boolean => !focus.inTextField || focus.insideDialog;

/** The distance for the model layer: the typed value with the sign the direction needs. */
export function signedDistance(form: Pick<ExtrudeForm, "reversed" | "extent">, mm: Quantity): Quantity {
  const negative = form.extent === "oneSide" && form.reversed;
  return { value: negative ? -mm.value : mm.value, unit: "mm" };
}

/** What the viewport's handle reports (a signed distance along the normal) as form changes. */
export function formFromHandle(form: ExtrudeForm, signed: number, decimalComma: boolean, settings?: DocumentSettings): ExtrudeForm {
  const magnitude = Math.abs(signed);
  // In "symmetric" the handle changes the total thickness only; its sign is meaningless there.
  const reversed = form.extent === "oneSide" ? signed < 0 : form.reversed;
  return { ...form, text: distanceText(magnitude, decimalComma, settings), reversed };
}
