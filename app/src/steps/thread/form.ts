// The values of the thread dialog as the texts the user sees, and how they become the values of a step. Pure functions, no React.
//
// The size is typed as its name ("M10", "10", "M1,6") and looked up in the table of the standard (standards.ts); the pitch, the nominal diameter
// and the tolerance class follow from it. A length shows as a plain number in the document unit (the unit is drawn behind it). A text the program
// wrote itself (the start value, an existing step's value) is remembered with the value it stands for, and while the field still holds exactly
// that text the value is meant, not the rounded number. For the size the same rule keeps an existing step's own values (a size of another table,
// a pitch the table does not have) as long as its text is unchanged.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity, ThreadFeature } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { DEFAULT_STANDARD, sizeByText, sizeText, standardOf, THREAD_STANDARDS } from "./standards.ts";

/** The number fields of the dialog. */
export type ThreadLengthField = "length" | "offset";
/** Every field that is typed. */
export type ThreadField = "size" | ThreadLengthField;

/** The size a step stores: the standard's name, the size's name, its pitch and nominal diameter. */
export interface ChosenSize {
  standard: string;
  name: string;
  pitch: Quantity;
  diameter?: Quantity;
}

export interface ThreadForm {
  /** What each field shows. */
  texts: Record<ThreadField, string>;
  /** The text the program wrote into a length field and the value (mm) it stands for; absent once the user changed the field. */
  written: Partial<Record<ThreadLengthField, { text: string; mm: number; expression?: string }>>;
  /** The text the program wrote into the size field and the size it stands for (an existing step's own values). */
  writtenSize?: { text: string; size: ChosenSize };
  /** Over the whole face; off: a length from an offset at one end. */
  full: boolean;
  /** The thread starts at the other end of the face. */
  reversed: boolean;
  /** The groove is cut into the body (a modelled thread); off: cosmetic. */
  modelled: boolean;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads numbers: the document's unit and decimals, the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in this field may use; absent: plain numbers only. */
  scope?: (field: ThreadLengthField) => NameScope | undefined;
}

function put(form: ThreadForm, key: ThreadLengthField, mm: number, ctx: FormContext, expression?: string): void {
  const text = expression ?? lengthNumberText(mm, ctx.settings, ctx.decimalComma);
  form.texts[key] = text;
  form.written[key] = { text, mm, ...(expression !== undefined ? { expression } : {}) };
}

/** The size of the default standard by its table name, as the step stores it. */
export function chosenOf(name: string, standard = DEFAULT_STANDARD): ChosenSize | undefined {
  const table = THREAD_STANDARDS[standard];
  const size = table.sizes.find((s) => s.name === name);
  return size ? { standard: table.id, name: size.name, pitch: { value: size.pitch, unit: "mm" }, diameter: { value: size.diameter, unit: "mm" } } : undefined;
}

/** Writes a size into the form (the text and the values it stands for). */
export function putSize(form: ThreadForm, size: ChosenSize, ctx: FormContext): ThreadForm {
  const text = sizeText(size, ctx.decimalComma);
  return { ...form, texts: { ...form.texts, size: text }, writtenSize: { text, size } };
}

/**
 * The form of a new step: no size yet (the command suggests one when the face is chosen), over the whole face, and 10 mm length (E106) and an
 * offset of 0 ready for when "whole face" is switched off.
 */
export function defaultForm(ctx: FormContext): ThreadForm {
  const form: ThreadForm = { texts: { size: "", length: "", offset: "" }, written: {}, full: true, reversed: false, modelled: false };
  put(form, "length", FEATURE_START_LENGTH_MM, ctx);
  put(form, "offset", 0, ctx);
  return form;
}

/** The form of an existing step: its size, length and offset (a formula as the text it was typed as). */
export function formOfFeature(feature: ThreadFeature, ctx: FormContext): ThreadForm {
  let form = defaultForm(ctx);
  form = putSize(form, { standard: feature.standard, name: feature.size, pitch: feature.pitch, ...(feature.diameter ? { diameter: feature.diameter } : {}) }, ctx);
  form.modelled = feature.modelled;
  if (!feature.full) {
    form.full = false;
    form.reversed = feature.reversed === true;
    if (feature.length) put(form, "length", feature.length.value, ctx, feature.length.expression);
    if (feature.offset) put(form, "offset", feature.offset.value, ctx, feature.offset.expression);
  }
  return form;
}

/** A field that does not read, and why: a length that does not parse, a size the standard does not have, a negative offset. */
export type FieldError =
  | { key: ThreadLengthField; parse: Extract<QuantityParse, { ok: false }> }
  | { key: "size"; reason: "empty" | "unknown" }
  | { key: "offset"; reason: "negative" };

export type FormRead = { ok: true; size: ChosenSize; length?: Quantity; offset?: Quantity } | { ok: false; errors: FieldError[] };

/** The size the size field names: the program's own text keeps the step's values, any other text is looked up in the default standard. */
export function readSize(form: ThreadForm): ChosenSize | { reason: "empty" | "unknown" } {
  const text = form.texts.size;
  if (form.writtenSize && form.writtenSize.text === text) return form.writtenSize.size;
  if (text.trim() === "") return { reason: "empty" };
  const standard = standardOf(DEFAULT_STANDARD)!;
  const size = sizeByText(standard, text);
  return size ? chosenOf(size.name, standard.id)! : { reason: "unknown" };
}

function readLength(form: ThreadForm, key: ThreadLengthField, ctx: ReadContext): QuantityParse {
  const text = form.texts[key];
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula).
  if (mine && mine.text === text) return { ok: true, value: { value: mine.mm, unit: "mm", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.(key);
  return parseValueInput(text, { kind: "length", sign: key === "length" ? "positive" : "any", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** From this many turns the dialog says that a modelled thread makes every rebuild slower. */
export const SLOW_TURNS = 30;

/**
 * The turns of a thread (length / pitch): `length` of a thread that does not cover the whole face, otherwise the face's length as the view tells
 * it; null while neither is known.
 */
export function turnsOf(pitch: number, length: number | null, faceLength: number | null): number | null {
  const l = length ?? faceLength;
  return l === null || !(pitch > 0) ? null : l / pitch;
}

/** The values of the form, or every field that does not read. Length and offset are read only while the thread does not cover the whole face. */
export function readForm(form: ThreadForm, ctx: ReadContext): FormRead {
  const errors: FieldError[] = [];
  const size = readSize(form);
  if ("reason" in size) errors.push({ key: "size", reason: size.reason });
  let length: Quantity | undefined;
  let offset: Quantity | undefined;
  if (!form.full) {
    const l = readLength(form, "length", ctx);
    if (l.ok) length = l.value;
    else errors.push({ key: "length", parse: l });
    const o = readLength(form, "offset", ctx);
    if (!o.ok) errors.push({ key: "offset", parse: o });
    else if (o.value.value < 0) errors.push({ key: "offset", reason: "negative" });
    else offset = o.value;
  }
  if (errors.length > 0 || "reason" in size) return { ok: false, errors };
  return { ok: true, size, ...(length ? { length } : {}), ...(offset ? { offset } : {}) };
}
