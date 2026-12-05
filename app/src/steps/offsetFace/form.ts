// The distance of the offset face dialog as the text the user sees, and how it becomes the quantity of the step. Pure functions, no React.
//
// The field shows a length as a plain number in the document unit (the unit is drawn behind it); a negative number moves the faces into the material.
// A text the program wrote itself (the start value, an existing step's value) is remembered with the value it stands for, and while the field still
// holds exactly that text the value is meant, not the rounded number (38.1 mm shown as 1.5 in must not become 38.0999 mm when confirmed again).
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, OffsetFaceFeature, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";

export interface OffsetFaceForm {
  /** What the distance field shows. */
  text: string;
  /** The text the program wrote into the field and the value (mm) it stands for; absent once the user changed the field. */
  written: { text: string; mm: number; expression?: string } | null;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads the number: the document's unit and decimals, the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in the field may use (the document's, the field's own slot as the one being edited); absent: plain numbers only. */
  scope?: () => NameScope | undefined;
}

function put(mm: number, ctx: FormContext, expression?: string): OffsetFaceForm {
  const text = expression ?? lengthNumberText(mm, ctx.settings, ctx.decimalComma);
  return { text, written: { text, mm, ...(expression !== undefined ? { expression } : {}) } };
}

/** The form of a new step: the distance 10 mm out of the material (E106). */
export function defaultForm(ctx: FormContext): OffsetFaceForm {
  return put(FEATURE_START_LENGTH_MM, ctx);
}

/** The form of an existing step: its distance, a formula as the text it was typed as. */
export function formOfFeature(feature: OffsetFaceFeature, ctx: FormContext): OffsetFaceForm {
  return put(feature.distance.value, ctx, feature.distance.expression);
}

/** The field does not read: the parse says why (a 0 is "zero": it moves nothing, so it makes no step). */
export type FieldError = { kind: "parse"; parse: Extract<QuantityParse, { ok: false }> };

export type FormRead = { ok: true; distance: Quantity } | { ok: false; error: FieldError };

/** The distance of the form, or why it does not read. */
export function readForm(form: OffsetFaceForm, ctx: ReadContext): FormRead {
  // The program's own text keeps its exact value (and formula).
  if (form.written && form.written.text === form.text) {
    const { mm, expression } = form.written;
    return { ok: true, distance: { value: mm, unit: "mm", ...(expression !== undefined ? { expression } : {}) } };
  }
  const scope = ctx.scope?.();
  const parsed = parseValueInput(form.text, { kind: "length", sign: "nonZero", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  if (!parsed.ok) return { ok: false, error: { kind: "parse", parse: parsed } };
  return { ok: true, distance: parsed.value };
}
