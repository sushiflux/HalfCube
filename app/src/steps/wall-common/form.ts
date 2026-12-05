// The values of a wall dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// A field shows a length as a plain number in the document unit (the unit is drawn behind it). A text the program wrote itself (the start value, an
// existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is meant, not the
// rounded number: showing 38.1 mm as 1.5 in must not turn it into 38.0999 mm when the step is confirmed again.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import type { WallFeature } from "./spec.ts";

/** The number fields of the dialog. */
export type WallField = "thickness" | "depth";

export interface WallForm {
  /** What each field shows. */
  texts: Record<WallField, string>;
  /** The text the program wrote into a field and the value (mm) it stands for; absent once the user changed the field. */
  written: Partial<Record<WallField, { text: string; mm: number; expression?: string }>>;
  /** The depth is limited (the wall reaches that far from the curves); off: until it meets the body. */
  depthOn: boolean;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads numbers: the document's unit and decimals, the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in this field may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: WallField) => NameScope | undefined;
}

function put(form: WallForm, key: WallField, mm: number, ctx: FormContext, expression?: string): void {
  const text = expression ?? lengthNumberText(mm, ctx.settings, ctx.decimalComma);
  form.texts[key] = text;
  form.written[key] = { text, mm, ...(expression !== undefined ? { expression } : {}) };
}

/** The form of a new step: the thickness 10 mm (E106), the depth unlimited with 10 mm ready for when it is switched on. */
export function defaultForm(ctx: FormContext): WallForm {
  const form: WallForm = { texts: { thickness: "", depth: "" }, written: {}, depthOn: false };
  put(form, "thickness", FEATURE_START_LENGTH_MM, ctx);
  put(form, "depth", FEATURE_START_LENGTH_MM, ctx);
  return form;
}

/** The form of an existing step: its thickness and depth, a formula as the text it was typed as. */
export function formOfFeature(feature: WallFeature, ctx: FormContext): WallForm {
  const form = defaultForm(ctx);
  put(form, "thickness", feature.thickness.value, ctx, feature.thickness.expression);
  if (feature.depth) {
    put(form, "depth", feature.depth.value, ctx, feature.depth.expression);
    form.depthOn = true;
  }
  return form;
}

/** A field that does not read: which one, and why. */
export interface FieldError {
  key: WallField;
  parse: Extract<QuantityParse, { ok: false }>;
}

export type FormRead = { ok: true; thickness: Quantity; depth?: Quantity } | { ok: false; errors: FieldError[] };

function readOne(form: WallForm, key: WallField, ctx: ReadContext): QuantityParse {
  const text = form.texts[key];
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula).
  if (mine && mine.text === text) return { ok: true, value: { value: mine.mm, unit: "mm", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.(key);
  return parseValueInput(text, { kind: "length", sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** The numbers of the form, or every field that does not read. A depth that is switched off is not read at all. */
export function readForm(form: WallForm, ctx: ReadContext): FormRead {
  const errors: FieldError[] = [];
  const thickness = readOne(form, "thickness", ctx);
  if (!thickness.ok) errors.push({ key: "thickness", parse: thickness });
  const depth = form.depthOn ? readOne(form, "depth", ctx) : null;
  if (depth && !depth.ok) errors.push({ key: "depth", parse: depth });
  if (errors.length > 0 || !thickness.ok) return { ok: false, errors };
  return { ok: true, thickness: thickness.value, ...(depth?.ok ? { depth: depth.value } : {}) };
}
