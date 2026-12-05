// The depth of the emboss dialog as the text the user sees, and how it becomes the quantity of the step. Pure functions, no React.
//
// The field shows a length as a plain number in the document unit (the unit is drawn behind it). A text the program wrote itself (the start value,
// an existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is meant, not
// the rounded number: showing 38.1 mm as 1.5 in must not turn it into 38.0999 mm when the step is confirmed again.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, EmbossFeature, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";

export interface EmbossForm {
  /** What the depth field shows. */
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

function put(mm: number, ctx: FormContext, expression?: string): EmbossForm {
  const text = expression ?? lengthNumberText(mm, ctx.settings, ctx.decimalComma);
  return { text, written: { text, mm, ...(expression !== undefined ? { expression } : {}) } };
}

/** The form of a new step: the depth 10 mm (E106). */
export function defaultForm(ctx: FormContext): EmbossForm {
  return put(FEATURE_START_LENGTH_MM, ctx);
}

/** The form of an existing step: its depth, a formula as the text it was typed as. */
export function formOfFeature(feature: EmbossFeature, ctx: FormContext): EmbossForm {
  return put(feature.depth.value, ctx, feature.depth.expression);
}

export type FormRead = { ok: true; depth: Quantity } | { ok: false; error: Extract<QuantityParse, { ok: false }> };

/** The depth of the form, or why it does not read (it must be a length greater than 0). */
export function readForm(form: EmbossForm, ctx: ReadContext): FormRead {
  // The program's own text keeps its exact value (and formula).
  if (form.written && form.written.text === form.text) {
    const { mm, expression } = form.written;
    return { ok: true, depth: { value: mm, unit: "mm", ...(expression !== undefined ? { expression } : {}) } };
  }
  const scope = ctx.scope?.();
  const parsed = parseValueInput(form.text, { kind: "length", sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  return parsed.ok ? { ok: true, depth: parsed.value } : { ok: false, error: parsed };
}
