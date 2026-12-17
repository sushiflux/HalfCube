// The typed fields of the pattern dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// Two counts (whole numbers without a unit), two distances (a length in rows and along a path, an angle around an axis) and the progression of
// rows and of the circular layout ("start and end apart"): the size at the start and at the end in percent, in rows the distance at
// the end, around an axis the distance from the axis at the start and at the end. Every field takes a formula over the names of the document as
// well, and keeps it: a count bound to a parameter stays bound when the step is edited. A text the program wrote itself (the start value, an
// existing step's value or formula) is remembered with the value it stands for, and while the field still holds exactly that text the value is
// meant, not the rounded number (the rule of the other dialogs).
//
// The distance at the end follows the first distance until the user types into it (a pattern without a progression stores none); the radii
// may stay empty: an empty start is the original's own distance from the axis, an empty end the start's.
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import type { CountRange } from "../../document/expressions.ts";
import { isPlainValueText, parseScalarInput, parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { PATTERN_MAX_COPIES, PATTERN_MIN_SIZE } from "../../document/kinds/pattern.ts";
import { parseCount, type CountParse, type CountRule, type QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity, Scalar } from "../../document/types.ts";
import type { PatternDistribution, PatternLayout } from "./pattern-feature.ts";

/** A count of places along one direction: the source's place and at least one copy, at most as many as a pattern makes in total. */
export const PATTERN_COUNT_RULE: CountRule = { min: 2, max: PATTERN_MAX_COPIES, word: "places" };

/** What a formula may give for a count: also 1 (one column, or no copy at all), so a step whose count follows a parameter holds at every value. */
export const PATTERN_FORMULA_COUNT: CountRange = { min: 1, max: PATTERN_MAX_COPIES };

/** The size a field starts with and that a step without a progression has: the source's own (100 %). */
export const PATTERN_FULL_SIZE = 100;

export type CountKey = "count1" | "count2";
export type SpacingKey = "spacing1" | "spacing2";
export type SizeKey = "sizeStart" | "sizeEnd";
export type RadiusKey = "radiusStart" | "radiusEnd";
/** The fields that hold a length or an angle. */
export type QuantityKey = SpacingKey | "spacingEnd" | RadiusKey;
export type FieldKey = CountKey | SizeKey | QuantityKey;

export const FIELD_KEYS: readonly FieldKey[] = ["count1", "count2", "spacing1", "spacing2", "sizeStart", "sizeEnd", "spacingEnd", "radiusStart", "radiusEnd"];

export interface PatternForm {
  texts: Record<FieldKey, string>;
  /** The distance text the program wrote and the value it stands for (mm, or degrees for an angle); absent once the user changed the field. */
  written: Partial<Record<QuantityKey, { text: string; value: number; unit: "mm" | "deg"; expression?: string }>>;
  /** The same for the counts and the sizes: the text the program wrote and the number (with its formula) it stands for. */
  counts: Partial<Record<CountKey | SizeKey, { text: string; value: number; expression?: string }>>;
  /** The distance at the end still follows the first distance (the user has not typed into it): the step stores none. */
  endFollows: boolean;
  /**
   * The radius at the start still shows the distance the engine measured for the source (the user has not typed into it, and the step has
   * none of its own): the field is shown filled, but its text stays empty, so the step stores none and the document does not change.
   */
  radiusFollows: boolean;
}

export interface ReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in a field may use; absent: plain numbers only. */
  scope?: (field: FieldKey) => NameScope | undefined;
}

/** The unit of the first distance: an angle around an axis, a length otherwise. Every other distance is a length. */
export const spacingUnit = (layout: PatternLayout, key: QuantityKey): "mm" | "deg" => (key === "spacing1" && layout === "circular" ? "deg" : "mm");

/** The layouts with a progression: rows and around an axis (not along a path). */
export const hasProgression = (layout: PatternLayout): boolean => layout === "rectangular" || layout === "circular";

/** Rows spaced from place to place have a distance at the end; a total spreads the places evenly. */
export const hasSpacingEnd = (layout: PatternLayout, distribution: PatternDistribution): boolean => layout === "rectangular" && distribution === "spacing";

function numberText(q: Quantity, ctx: Pick<ReadContext, "settings" | "decimalComma">): string {
  return q.unit === "deg" ? angleNumberText(q.value, ctx.settings, ctx.decimalComma) : lengthNumberText(q.value, ctx.settings, ctx.decimalComma);
}

/** The distance at the end shows the first distance's text while it follows it. */
function linked(form: PatternForm): PatternForm {
  if (!form.endFollows) return form;
  const { spacingEnd: _old, ...written } = form.written;
  const first = form.written.spacing1;
  return {
    ...form,
    texts: { ...form.texts, spacingEnd: form.texts.spacing1 },
    written: first && first.text === form.texts.spacing1 ? { ...written, spacingEnd: first } : written,
  };
}

/** Writes a distance into its field and remembers it (null: an empty field). */
export function putSpacing(form: PatternForm, key: QuantityKey, q: Quantity | null, ctx: Pick<ReadContext, "settings" | "decimalComma">): PatternForm {
  if (q === null) {
    const { [key]: _gone, ...written } = form.written;
    return linked({ ...form, texts: { ...form.texts, [key]: "" }, written });
  }
  const text = q.expression ?? numberText(q, ctx);
  return linked({
    ...form,
    texts: { ...form.texts, [key]: text },
    written: { ...form.written, [key]: { text, value: q.value, unit: q.unit === "deg" ? "deg" : "mm", ...(q.expression !== undefined ? { expression: q.expression } : {}) } },
  });
}

/** Writes a count or a size into its field (its formula when it has one) and remembers it. */
export function putCount(form: PatternForm, key: CountKey | SizeKey, s: Scalar): PatternForm {
  const text = s.expression ?? String(s.value);
  return { ...form, texts: { ...form.texts, [key]: text }, counts: { ...form.counts, [key]: { text, value: s.value, ...(s.expression !== undefined ? { expression: s.expression } : {}) } } };
}

/** The user typed into a field: the distance at the end stops following once it is typed into, and follows the first one while it does. */
export function typed(form: PatternForm, key: FieldKey, text: string): PatternForm {
  const next: PatternForm = { ...form, texts: { ...form.texts, [key]: text }, ...(key === "spacingEnd" ? { endFollows: false } : {}), ...(key === "radiusStart" ? { radiusFollows: false } : {}) };
  return key === "spacing1" ? linked(next) : next;
}

/** The values a form is made from: a new step's start values, or an existing step's. */
export interface FormValues {
  count1: Scalar;
  count2: Scalar;
  spacing1: Quantity;
  spacing2: Quantity;
  sizeStart: Scalar;
  sizeEnd: Scalar;
  /** Null: it follows spacing1. */
  spacingEnd: Quantity | null;
  radiusStart: Quantity | null;
  radiusEnd: Quantity | null;
}

/** A form with every field empty (the idle command). */
export function emptyForm(): PatternForm {
  return { texts: Object.fromEntries(FIELD_KEYS.map((k) => [k, ""])) as Record<FieldKey, string>, written: {}, counts: {}, endFollows: true, radiusFollows: true };
}

/** The form for these values. */
export function formOf(values: FormValues, ctx: Pick<ReadContext, "settings" | "decimalComma">): PatternForm {
  let form: PatternForm = { ...emptyForm(), endFollows: values.spacingEnd === null, radiusFollows: values.radiusStart === null };
  form = putCount(putCount(form, "count1", values.count1), "count2", values.count2);
  form = putCount(putCount(form, "sizeStart", values.sizeStart), "sizeEnd", values.sizeEnd);
  form = putSpacing(putSpacing(form, "spacing1", values.spacing1, ctx), "spacing2", values.spacing2, ctx);
  if (values.spacingEnd) form = putSpacing(form, "spacingEnd", values.spacingEnd, ctx);
  return putSpacing(putSpacing(form, "radiusStart", values.radiusStart, ctx), "radiusEnd", values.radiusEnd, ctx);
}

/** A field that does not read: which one, and why (a count's rule, the formula reader's failure, or a rule of the progression). */
export type FieldError =
  | { key: CountKey; count: Extract<CountParse, { ok: false }> }
  | { key: FieldKey; parse: Extract<QuantityParse, { ok: false }> }
  | { key: "spacing1"; turn: true }
  /** A size below the smallest one (PATTERN_MIN_SIZE percent). */
  | { key: SizeKey; small: number }
  /** The distance at the end runs the other way than the first one. */
  | { key: "spacingEnd"; against: true }
  /** A distance from the axis below 0. */
  | { key: RadiusKey; negative: true };

export interface FormRead {
  ok: true;
  count1: Scalar;
  count2: Scalar;
  spacing1: Quantity;
  spacing2: Quantity;
  sizeStart: Scalar;
  sizeEnd: Scalar;
  spacingEnd: Quantity | null;
  radiusStart: Quantity | null;
  radiusEnd: Quantity | null;
}

/** What reading a field without a unit needs: the document unit is what a number means that a formula compares or adds to a length. */
type CountContext = Pick<ReadContext, "decimalComma" | "scope"> & Partial<Pick<ReadContext, "settings">>;

export type CountRead = { ok: true; value: Scalar } | { ok: false; error: FieldError };

/**
 * A count field: a plain number by the count rule (whole, 2 to the limit), a formula by the formula reader, which wants a whole number of at
 * least 1 (PATTERN_FORMULA_COUNT) and says what came out when it is none. The program's own text keeps its exact count and formula.
 */
export function readCount(form: PatternForm, key: CountKey, ctx: CountContext = { decimalComma: false }): CountRead {
  const text = form.texts[key];
  const mine = form.counts[key];
  if (mine && mine.text === text) return { ok: true, value: { value: mine.value, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  if (isPlainValueText(text)) {
    const c = parseCount(text, PATTERN_COUNT_RULE);
    return c.ok ? { ok: true, value: { value: c.count } } : { ok: false, error: { key, count: c } };
  }
  const scope = ctx.scope?.(key);
  const r = parseScalarInput(text, { count: PATTERN_FORMULA_COUNT, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: { key, parse: r } };
}

/** A size in percent: a positive number or formula of at least PATTERN_MIN_SIZE; the program's own text keeps its number and formula. */
export function readSize(form: PatternForm, key: SizeKey, ctx: CountContext = { decimalComma: false }): CountRead {
  const text = form.texts[key];
  const mine = form.counts[key];
  if (mine && mine.text === text) return { ok: true, value: { value: mine.value, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.(key);
  const r = parseScalarInput(text, { sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  if (!r.ok) return { ok: false, error: { key, parse: r } };
  if (r.value.value < PATTERN_MIN_SIZE) return { ok: false, error: { key, small: r.value.value } };
  return { ok: true, value: r.value };
}

function readQuantity(form: PatternForm, key: QuantityKey, unit: "mm" | "deg", sign: "nonZero" | "any", ctx: ReadContext): QuantityParse {
  const text = form.texts[key];
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula) while it is still a distance of this unit.
  if (mine && mine.text === text && mine.unit === unit && (sign === "any" || mine.value !== 0)) {
    return { ok: true, value: { value: mine.value, unit, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  }
  const scope = ctx.scope?.(key);
  return parseValueInput(text, { kind: unit === "deg" ? "angle" : "length", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/**
 * The numbers of the form for a layout, or every field that does not read. Only the fields the layout uses are read (the second count and
 * distance only with a second direction, the progression only in rows and around an axis, the distance at the end only in rows spaced from
 * place to place). Around an axis the copies must stay within a full turn: spaced, (count - 1) x angle under 360°; as a total, at most 360°
 * (exactly 360° spreads them all around): the twin of the engine's and the document's check.
 */
export function readForm(form: PatternForm, layout: PatternLayout, twoRows: boolean, distribution: PatternDistribution, ctx: ReadContext): FormRead | { ok: false; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const c1 = readCount(form, "count1", ctx);
  if (!c1.ok) errors.push(c1.error);
  const s1 = readQuantity(form, "spacing1", spacingUnit(layout, "spacing1"), "nonZero", ctx);
  if (!s1.ok) errors.push({ key: "spacing1", parse: s1 });
  let c2: CountRead = { ok: true, value: { value: 2 } };
  let s2: QuantityParse = { ok: true, value: { value: 10, unit: "mm" } };
  if (layout === "rectangular" && twoRows) {
    c2 = readCount(form, "count2", ctx);
    if (!c2.ok) errors.push(c2.error);
    s2 = readQuantity(form, "spacing2", "mm", "nonZero", ctx);
    if (!s2.ok) errors.push({ key: "spacing2", parse: s2 });
  }
  if (layout === "circular" && c1.ok && s1.ok) {
    const turn = distribution === "spacing" ? (c1.value.value - 1) * Math.abs(s1.value.value) >= 360 : Math.abs(s1.value.value) > 360;
    if (turn) errors.push({ key: "spacing1", turn: true });
  }

  // The progression.
  const full: Scalar = { value: PATTERN_FULL_SIZE };
  let sizeStart = full;
  let sizeEnd = full;
  let spacingEnd: Quantity | null = null;
  let radiusStart: Quantity | null = null;
  let radiusEnd: Quantity | null = null;
  if (hasProgression(layout)) {
    for (const key of ["sizeStart", "sizeEnd"] as const) {
      const r = readSize(form, key, ctx);
      if (!r.ok) errors.push(r.error);
      else if (key === "sizeStart") sizeStart = r.value;
      else sizeEnd = r.value;
    }
  }
  if (hasSpacingEnd(layout, distribution) && !form.endFollows) {
    const r = readQuantity(form, "spacingEnd", "mm", "nonZero", ctx);
    if (!r.ok) errors.push({ key: "spacingEnd", parse: r });
    else if (s1.ok && r.value.value > 0 !== s1.value.value > 0) errors.push({ key: "spacingEnd", against: true });
    else spacingEnd = r.value;
  }
  if (layout === "circular") {
    for (const key of ["radiusStart", "radiusEnd"] as const) {
      if (form.texts[key].trim() === "") continue;
      const r = readQuantity(form, key, "mm", "any", ctx);
      if (!r.ok) errors.push({ key, parse: r });
      else if (r.value.value < 0) errors.push({ key, negative: true });
      else if (key === "radiusStart") radiusStart = r.value;
      else radiusEnd = r.value;
    }
  }

  if (errors.length > 0 || !c1.ok || !s1.ok || !c2.ok || !s2.ok) return { ok: false, errors };
  return { ok: true, count1: c1.value, count2: c2.value, spacing1: s1.value, spacing2: s2.value, sizeStart, sizeEnd, spacingEnd, radiusStart, radiusEnd };
}

/** The copies of each object the counts give (the places but the source and those left out), or null while a count does not read. */
export function formCopies(form: PatternForm, twoRows: boolean, skipped: number, ctx?: CountContext): number | null {
  const c1 = readCount(form, "count1", ctx);
  const c2: CountRead = twoRows ? readCount(form, "count2", ctx) : { ok: true, value: { value: 1 } };
  if (!c1.ok || !c2.ok) return null;
  return Math.max(0, c1.value.value * c2.value.value - 1 - skipped);
}
