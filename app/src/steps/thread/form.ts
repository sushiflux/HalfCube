// The values of the thread dialog as the texts the user sees, and how they become the values of a step. Pure functions, no React.
//
// The size is named ("M10", "10", "M1,6") and looked up in the table of the standard (standards.ts); the nominal diameter and the tolerance class
// follow from it. The pitch is one of the tables for the size (the coarse one unless a fine one is chosen) or one of the user's own, a number field
// like the lengths, formulas included. A length shows as a plain number in the document unit (the unit is drawn behind it). A text the program
// wrote itself (the start value, an existing step's value) is remembered with the value it stands for, and while the field still holds exactly
// that text the value is meant, not the rounded number. For the size the same rule keeps an existing step's own values (a size of another table)
// as long as its text is unchanged; a stored pitch the tables do not have opens as the user's own pitch.
import { lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity, ThreadFeature } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { maxPitch, samePitch } from "../common/metric-pitches.ts";
import { DEFAULT_STANDARD, isTablePitch, sizeByText, sizeText, standardOf, THREAD_STANDARDS, type ThreadSize } from "./standards.ts";

/** The number fields of the dialog. "pitch" is the pitch of the user's own. */
export type ThreadLengthField = "length" | "offset" | "pitch";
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
  /** The pitch chosen from the tables (mm); null: the coarse pitch of the size. Not read while `customPitch` is on. */
  tablePitch: number | null;
  /** The pitch is the user's own: what the field "pitch" says. */
  customPitch: boolean;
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

/** The table's row of a size, when its standard is one of the tables and has it. */
export function tableSize(size: Pick<ChosenSize, "standard" | "name">): ThreadSize | undefined {
  return standardOf(size.standard)?.sizes.find((s) => s.name === size.name);
}

/** The size of the default standard by its table name with its coarse pitch, as the step stores it. */
export function chosenOf(name: string, standard = DEFAULT_STANDARD): ChosenSize | undefined {
  const table = THREAD_STANDARDS[standard];
  const size = table.sizes.find((s) => s.name === name);
  return size ? { standard: table.id, name: size.name, pitch: { value: size.pitch, unit: "mm" }, diameter: { value: size.diameter, unit: "mm" } } : undefined;
}

/** Writes a size with its pitch into the form (the text and the values it stands for). A pitch that is a formula or not in the tables becomes the user's own. */
export function putSize(form: ThreadForm, size: ChosenSize, ctx: FormContext): ThreadForm {
  const text = sizeText(size, ctx.decimalComma);
  const next: ThreadForm = { ...form, texts: { ...form.texts, size: text }, written: { ...form.written }, writtenSize: { text, size }, tablePitch: null, customPitch: false };
  const row = tableSize(size);
  if (row && size.pitch.expression === undefined && isTablePitch(row, size.pitch.value)) {
    next.tablePitch = size.pitch.value;
    return next;
  }
  next.customPitch = true;
  put(next, "pitch", size.pitch.value, ctx, size.pitch.expression);
  return next;
}

/**
 * Another size chosen or typed: it starts with its coarse pitch. A pitch of the user's own stays, unless it only came with a size of no table (it
 * belongs to that size).
 */
export function withSizeText(form: ThreadForm, text: string): ThreadForm {
  if (text === form.texts.size) return form;
  const foreign = form.writtenSize?.text === form.texts.size && tableSize(form.writtenSize.size) === undefined;
  return { ...form, texts: { ...form.texts, size: text }, tablePitch: null, customPitch: form.customPitch && !foreign };
}

/** The pitch chosen from the list: one of the tables (mm), or the user's own, which starts with the pitch the form has now. */
export function withPitch(form: ThreadForm, choice: number | "custom", ctx: FormContext): ThreadForm {
  if (choice !== "custom") return { ...form, tablePitch: choice, customPitch: false };
  if (form.customPitch) return form;
  const next: ThreadForm = { ...form, texts: { ...form.texts }, written: { ...form.written }, customPitch: true };
  const size = readSize(form);
  const now = form.tablePitch ?? ("reason" in size ? undefined : size.pitch.value);
  if (now !== undefined) put(next, "pitch", now, ctx);
  return next;
}

/**
 * The form of a new step: no size yet (the command suggests one when the face is chosen), over the whole face, and 10 mm length and an
 * offset of 0 ready for when "whole face" is switched off.
 */
export function defaultForm(ctx: FormContext): ThreadForm {
  const form: ThreadForm = { texts: { size: "", length: "", offset: "", pitch: "" }, written: {}, tablePitch: null, customPitch: false, full: true, reversed: false, modelled: false };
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
  | { key: "offset"; reason: "negative" }
  /** No core would be left; `max` is the largest pitch of the size, mm. */
  | { key: "pitch"; reason: "tooLarge"; max: number };

export type FormRead = { ok: true; size: ChosenSize; length?: Quantity; offset?: Quantity } | { ok: false; errors: FieldError[] };

/**
 * The size the size field names: the program's own text keeps the step's values, any other text is looked up in the default standard and comes
 * with its coarse pitch. Which pitch the form says is readPitch.
 */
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
  return parseValueInput(text, { kind: "length", sign: key === "offset" ? "any" : "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/** The pitch the form says for this size, or why it does not read. A stored pitch stays as it is while its text is unchanged, whatever its size. */
export function readPitch(form: ThreadForm, size: ChosenSize, ctx: ReadContext): { ok: true; value: Quantity } | { ok: false; error: FieldError } {
  if (!form.customPitch) {
    if (form.tablePitch !== null) return { ok: true, value: { value: form.tablePitch, unit: "mm" } };
    const coarse = tableSize(size)?.pitch;
    return { ok: true, value: coarse !== undefined ? { value: coarse, unit: "mm" } : size.pitch };
  }
  const read = readLength(form, "pitch", ctx);
  if (!read.ok) return { ok: false, error: { key: "pitch", parse: read } };
  const max = size.diameter ? maxPitch(size.diameter.value) : undefined;
  const stored = form.writtenSize !== undefined && samePitch(form.writtenSize.size.pitch.value, read.value.value) && form.writtenSize.text === form.texts.size;
  if (max !== undefined && read.value.value > max && !stored) return { ok: false, error: { key: "pitch", reason: "tooLarge", max } };
  return { ok: true, value: read.value };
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
  const base = readSize(form);
  let size: ChosenSize | undefined;
  if ("reason" in base) errors.push({ key: "size", reason: base.reason });
  else {
    const pitch = readPitch(form, base, ctx);
    if (pitch.ok) size = { ...base, pitch: pitch.value };
    else errors.push(pitch.error);
  }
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
  if (errors.length > 0 || !size) return { ok: false, errors };
  return { ok: true, size, ...(length ? { length } : {}), ...(offset ? { offset } : {}) };
}
