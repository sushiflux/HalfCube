// The values of a primitive dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// A field shows a length as a plain number in the document unit (the unit is drawn behind it). A text the program wrote itself (the start
// value, an existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value
// is meant, not the rounded number: showing 38.1 mm as 1.5 in must not turn it into 38.0999 mm when the step is confirmed again.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { type QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import type { PrimitiveFeature } from "./spec.ts";
import { MIN_PRIMITIVE_SIZE_MM, type PrimitiveSpec, type SizeField } from "./spec.ts";

/** The keys of the number fields of a dialog: the centre and the sizes of the kind. */
export type FieldKey = "centerX" | "centerY" | SizeField;

export interface PrimitiveForm {
  /** What each field shows. */
  texts: Partial<Record<FieldKey, string>>;
  /** The text the program wrote into a field and the value (mm) it stands for; absent once the user changed the field. */
  written: Partial<Record<FieldKey, { text: string; mm: number; expression?: string }>>;
  /** Box only: the height is the total thickness, half on each side of the plane. */
  symmetric: boolean;
}

/** How the form reads numbers: the document's unit and decimals, the language, and the names a formula in a size may use. */
export interface ReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in this size may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: SizeField) => NameScope | undefined;
}

const centreKeys = ["centerX", "centerY"] as const;

function written(mm: number, ctx: Pick<ReadContext, "settings" | "decimalComma">, expression?: string): { text: string; entry: PrimitiveForm["written"][FieldKey] } {
  const text = expression ?? lengthNumberText(mm, ctx.settings, ctx.decimalComma);
  return { text, entry: { text, mm, ...(expression !== undefined ? { expression } : {}) } };
}

function put(form: PrimitiveForm, key: FieldKey, mm: number, ctx: Pick<ReadContext, "settings" | "decimalComma">, expression?: string): void {
  const w = written(mm, ctx, expression);
  form.texts[key] = w.text;
  form.written[key] = w.entry;
}

/** The form of a new step: the centre at the origin of the plane, every size 10 mm (a height 10 mm up). */
export function defaultForm(spec: PrimitiveSpec, ctx: Pick<ReadContext, "settings" | "decimalComma">): PrimitiveForm {
  const form: PrimitiveForm = { texts: {}, written: {}, symmetric: false };
  for (const key of centreKeys) put(form, key, 0, ctx);
  for (const size of spec.sizes) put(form, size.field, FEATURE_START_LENGTH_MM, ctx);
  return form;
}

/** The form of an existing step: its centre and sizes, a formula as the text it was typed as. A symmetric box shows its total thickness unsigned. */
export function formOfFeature(spec: PrimitiveSpec, feature: PrimitiveFeature, ctx: Pick<ReadContext, "settings" | "decimalComma">): PrimitiveForm {
  const form: PrimitiveForm = { texts: {}, written: {}, symmetric: feature.type === "box" && feature.symmetric === true };
  put(form, "centerX", feature.center.x, ctx);
  put(form, "centerY", feature.center.y, ctx);
  for (const size of spec.sizes) {
    const q = (feature as unknown as Record<SizeField, Quantity>)[size.field];
    const mm = form.symmetric && size.field === "height" ? Math.abs(q.value) : q.value;
    put(form, size.field, mm, ctx, form.symmetric && size.field === "height" ? undefined : q.expression);
  }
  return form;
}

/** A field that does not read: which one, and why. */
export interface FieldError {
  key: FieldKey;
  parse: Extract<QuantityParse, { ok: false }>;
}

export type FormRead =
  | { ok: true; centerX: number; centerY: number; sizes: Partial<Record<SizeField, Quantity>> }
  | { ok: false; errors: FieldError[] };

function readOne(form: PrimitiveForm, key: FieldKey, sign: "positive" | "nonZero" | "any", ctx: ReadContext, scope: NameScope | undefined): QuantityParse {
  const text = form.texts[key] ?? "";
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula).
  if (mine && mine.text === text) return { ok: true, value: { value: mine.mm, unit: "mm", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const parsed = parseValueInput(text, { kind: "length", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  if (!parsed.ok) return parsed;
  // Below what the kernel can tell from 0 counts as 0 (centres may be tiny; only sizes are held to it, by their sign rule).
  if (sign !== "any" && Math.abs(parsed.value.value) < MIN_PRIMITIVE_SIZE_MM) return { ok: false, error: sign === "positive" ? "notPositive" : "zero", text };
  return parsed;
}

/**
 * The numbers of the form, or every field that does not read. The centre takes plain numbers (no formulas: it is stored as plain millimetres);
 * a size takes a formula with the names of the document. A symmetric box's height is the total thickness, stored positive.
 */
export function readForm(spec: PrimitiveSpec, form: PrimitiveForm, ctx: ReadContext): FormRead {
  const errors: FieldError[] = [];
  const reads: Partial<Record<FieldKey, Quantity>> = {};
  for (const key of centreKeys) {
    const r = readOne(form, key, "any", ctx, undefined);
    if (r.ok) reads[key] = r.value;
    else errors.push({ key, parse: r });
  }
  const sizes: Partial<Record<SizeField, Quantity>> = {};
  for (const size of spec.sizes) {
    const symmetricHeight = spec.symmetric && form.symmetric && size.field === "height";
    // A symmetric thickness has no direction: it must be above 0.
    const r = readOne(form, size.field, symmetricHeight ? "positive" : size.sign, ctx, ctx.scope?.(size.field));
    if (r.ok) sizes[size.field] = r.value;
    else errors.push({ key: size.field, parse: r });
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, centerX: reads.centerX!.value, centerY: reads.centerY!.value, sizes };
}

/** A torus whose tube is as wide as its ring (or wider) has no hole and no solid: the twin of the engine's and the document's check. */
export function tubeTooWide(sizes: Partial<Record<SizeField, Quantity>>): boolean {
  const major = sizes.majorDiameter;
  const minor = sizes.minorDiameter;
  return major !== undefined && minor !== undefined && !(minor.value < major.value);
}
