// The numeric fields of the extrude dialog beyond the distance: the taper (an angle the side walls lean), the length of the second side, the
// taper of the second side and the offset the extrusion starts at. Their texts and how they become the values of the step; pure functions,
// no React. The rules are the engine's (engine/src/features/extrude.cpp, checkExtended): a taper is between -90 and 90 degrees, both
// excluded; the second side is a length above 0 and exists with the extent "twoSides" only; an empty taper or offset is 0 (the step then
// stores nothing, so its key stays that of a plain extrusion).
//
// A text the program wrote itself (a start value, an existing step's value) is remembered with the value it stands for; while the field still
// holds exactly that text the value is meant, not the rounded number (the rule of the distance field).
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity } from "../../document/types.ts";
import type { ExtrudeExtent, ExtrudeParams } from "../../model/editors.ts";
import { EXTRUDE_START_LENGTH_MM } from "./defaults.ts";

export type ExtraKey = "taper" | "distance2" | "taper2" | "startOffset";
export const EXTRA_KEYS: readonly ExtraKey[] = ["taper", "distance2", "taper2", "startOffset"];

/** What each field is: an angle in degrees or a length. */
export const EXTRA_KIND: Readonly<Record<ExtraKey, "angle" | "length">> = { taper: "angle", distance2: "length", taper2: "angle", startOffset: "length" };

/** The taper is below this many degrees in absolute value (the twin of the engine's and the document's check). */
export const TAPER_LIMIT_DEG = 90;

/** The text a field shows and the value (in mm or degrees) it stands for while it is unchanged. */
export interface Written {
  text: string;
  value: number;
  expression?: string;
}

export interface ExtraForm {
  texts: Partial<Record<ExtraKey, string>>;
  written: Partial<Record<ExtraKey, Written>>;
}

export const emptyExtras = (): ExtraForm => ({ texts: {}, written: {} });

export interface TextContext {
  settings?: DocumentSettings | undefined;
  decimalComma: boolean;
}

function numberText(key: ExtraKey, value: number, ctx: TextContext): string {
  if (EXTRA_KIND[key] === "angle") {
    if (ctx.settings) return angleNumberText(value, ctx.settings, ctx.decimalComma);
    const text = Number(value.toFixed(6)).toString();
    return ctx.decimalComma ? text.replace(".", ",") : text;
  }
  if (ctx.settings) return lengthNumberText(value, ctx.settings, ctx.decimalComma);
  const text = Number(value.toFixed(6)).toString();
  return ctx.decimalComma ? text.replace(".", ",") : text;
}

/** Writes a value into a field the way the program does: the formula it was typed as, or the number; the field remembers what it stands for. */
export function putExtra(form: ExtraForm, key: ExtraKey, q: Quantity | null | undefined, ctx: TextContext): ExtraForm {
  if (!q || (q.value === 0 && q.expression === undefined && key !== "distance2")) {
    const { [key]: _text, ...texts } = form.texts;
    const { [key]: _written, ...written } = form.written;
    return { texts, written };
  }
  const text = q.expression ?? numberText(key, q.value, ctx);
  return {
    texts: { ...form.texts, [key]: text },
    written: { ...form.written, [key]: { text, value: q.value, ...(q.expression !== undefined ? { expression: q.expression } : {}) } },
  };
}

/** The start text of the second side's length when the extent becomes twoSides: 10 mm like every length of a function dialog (E106). */
export function startDistance2(): Quantity {
  return { value: EXTRUDE_START_LENGTH_MM, unit: "mm" };
}

/** The form of the extra fields for the values of a step. */
export function extrasOfParams(params: Pick<ExtrudeParams, "taper" | "distance2" | "taper2" | "startOffset">, ctx: TextContext): ExtraForm {
  let form = emptyExtras();
  for (const key of EXTRA_KEYS) form = putExtra(form, key, params[key], ctx);
  return form;
}

/** A field that does not read: which one, and why (a parse failure, or a taper outside the open range of -90 to 90 degrees). */
export interface ExtraError {
  key: ExtraKey;
  parse: Extract<QuantityParse, { ok: false }> | null;
  /** The angle is not between -90 and 90 degrees. */
  range?: true;
}

/** The values the step takes from the fields; null: the field is empty (absent). */
export interface ExtraValues {
  taper: Quantity | null;
  distance2: Quantity | null;
  taper2: Quantity | null;
  startOffset: Quantity | null;
}

export type ExtraRead = { ok: true; values: ExtraValues } | { ok: false; errors: ExtraError[] };

export interface ReadContext extends TextContext {
  /** The names a formula in this field may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (key: ExtraKey) => NameScope | undefined;
}

/** Which fields the extent has: the second side's length and taper belong to twoSides; a face input has none of them. */
export function extraKeysOf(extent: ExtrudeExtent, faceInput: boolean): readonly ExtraKey[] {
  if (faceInput) return [];
  return extent === "twoSides" ? EXTRA_KEYS : (["taper", "startOffset"] as const);
}

function readOne(form: ExtraForm, key: ExtraKey, ctx: ReadContext): QuantityParse | "empty" {
  const text = form.texts[key] ?? "";
  if (text.trim() === "" && key !== "distance2") return "empty";
  const mine = form.written[key];
  if (mine && mine.text === text) return { ok: true, value: { value: mine.value, unit: EXTRA_KIND[key] === "angle" ? "deg" : "mm", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.(key);
  const parsed = parseValueInput(text, {
    kind: EXTRA_KIND[key],
    sign: key === "distance2" ? "positive" : "any",
    ...(ctx.settings ? { settings: ctx.settings } : {}),
    decimalComma: ctx.decimalComma,
    ...(scope ? { scope } : {}),
  });
  return parsed;
}

/**
 * The numbers of the fields the extent has, or every field that does not read. An empty taper or offset is 0 and reads as null; the second
 * side's length cannot be empty. The fields the extent does not have read as null whatever their text (it is kept for when the extent comes back).
 */
export function readExtras(form: ExtraForm, extent: ExtrudeExtent, faceInput: boolean, ctx: ReadContext): ExtraRead {
  const keys = extraKeysOf(extent, faceInput);
  const errors: ExtraError[] = [];
  const values: ExtraValues = { taper: null, distance2: null, taper2: null, startOffset: null };
  for (const key of keys) {
    const read = readOne(form, key, ctx);
    if (read === "empty") continue;
    if (!read.ok) {
      errors.push({ key, parse: read });
      continue;
    }
    if (EXTRA_KIND[key] === "angle" && !(Math.abs(read.value.value) < TAPER_LIMIT_DEG)) {
      errors.push({ key, parse: null, range: true });
      continue;
    }
    values[key] = read.value;
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, values };
}
