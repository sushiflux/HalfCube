// The factor fields of the scale dialog as the texts the user sees, and how they become the factors of a step. Pure functions, no React.
//
// A factor is a plain number greater than 0 (no unit), or a formula with the names of the document. A text the program wrote itself (the start
// value, an existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is meant,
// not the rounded number (the same rule as the fields of the sweep and the thicken dialog). The form holds four texts, the uniform factor and one per
// axis, so a switch between the two modes never loses what was typed; only the fields of the mode in use are read.
import { parseScalarInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { Scalar, ScaleFeature } from "../../document/types.ts";
import type { FactorChoice } from "./feature.ts";
import { DEFAULT_SCALE_FACTOR, MIN_SCALE_FACTOR, SCALE_AXES, type ScaleMode } from "./spec.ts";

export type FieldKey = "factor" | (typeof SCALE_AXES)[number];

/** The path of a field's value in the step, for the name of its formula slot (expression-bindings fieldSlotId). */
export const fieldPath = (key: FieldKey): string[] => (key === "factor" ? ["factor"] : ["factors", key]);

/** Every field, the uniform factor first. */
export const FIELD_KEYS: readonly FieldKey[] = ["factor", ...SCALE_AXES];

type Written = { text: string; value: number; expression?: string };

export interface ScaleForm {
  /** What each field shows. */
  texts: Record<FieldKey, string>;
  /** The text the program wrote into a field and the value it stands for; absent once the user changed the field. */
  written: Partial<Record<FieldKey, Written>>;
}

export interface FormContext {
  decimalComma: boolean;
}

/** How the form reads numbers: the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in this field may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (key: FieldKey) => NameScope | undefined;
}

/** A plain number as a field shows it (no unit): at most six decimals, the decimal separator of the language, no trailing zeros. */
export function factorText(value: number, decimalComma: boolean): string {
  const text = String(Number(value.toFixed(6)));
  return decimalComma ? text.replace(".", ",") : text;
}

function put(form: ScaleForm, key: FieldKey, s: Scalar, ctx: FormContext): void {
  const text = s.expression ?? factorText(s.value, ctx.decimalComma);
  form.texts[key] = text;
  form.written[key] = { text, value: s.value, ...(s.expression !== undefined ? { expression: s.expression } : {}) };
}

/** The form of a new step: every field at the start factor (the 10 mm start length does not apply, a factor is no length; see DEFAULT_SCALE_FACTOR). */
export function defaultForm(ctx: FormContext): ScaleForm {
  const form: ScaleForm = { texts: { factor: "", x: "", y: "", z: "" }, written: {} };
  for (const key of FIELD_KEYS) put(form, key, { value: DEFAULT_SCALE_FACTOR }, ctx);
  return form;
}

/** The form of an existing step: its factors, a formula as the text it was typed as. The fields of the other mode start at the same factor. */
export function formOfFeature(feature: ScaleFeature, ctx: FormContext): ScaleForm {
  const form = defaultForm(ctx);
  if (feature.factor) for (const key of FIELD_KEYS) put(form, key, feature.factor, ctx);
  if (feature.factors) {
    for (const axis of SCALE_AXES) put(form, axis, feature.factors[axis], ctx);
    const { x, y, z } = feature.factors;
    // One factor for all axes starts at the common value when there is one.
    if (x.value === y.value && y.value === z.value && x.expression === undefined && y.expression === undefined && z.expression === undefined) put(form, "factor", x, ctx);
  }
  return form;
}

/** The mode of an existing step. */
export const modeOfFeature = (feature: ScaleFeature): ScaleMode => (feature.factors ? "axes" : "uniform");

/** A field that does not read: which one, and why. */
export type FieldError = { key: FieldKey } & ({ kind: "parse"; parse: Extract<QuantityParse, { ok: false }> } | { kind: "tooSmall" });

export type FormRead = { ok: true; factors: FactorChoice } | { ok: false; errors: FieldError[] };

type OneRead = { ok: true; value: Scalar } | { ok: false; error: FieldError };

function readOne(form: ScaleForm, key: FieldKey, ctx: ReadContext): OneRead {
  const text = form.texts[key];
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula).
  let value: Scalar;
  if (mine && mine.text === text) {
    value = { value: mine.value, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) };
  } else {
    const scope = ctx.scope?.(key);
    const parsed = parseScalarInput(text, { sign: "positive", decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
    if (!parsed.ok) return { ok: false, error: { key, kind: "parse", parse: parsed } };
    value = parsed.value;
  }
  // Below the smallest factor the engine takes counts as 0 (the same rule as its check).
  if (!(value.value >= MIN_SCALE_FACTOR)) return { ok: false, error: { key, kind: "tooSmall" } };
  return { ok: true, value };
}

/** The factors of the form for this mode, or every field of the mode that does not read. */
export function readForm(form: ScaleForm, mode: ScaleMode, ctx: ReadContext): FormRead {
  if (mode === "uniform") {
    const one = readOne(form, "factor", ctx);
    return one.ok ? { ok: true, factors: { mode: "uniform", factor: one.value } } : { ok: false, errors: [one.error] };
  }
  const reads = SCALE_AXES.map((axis) => readOne(form, axis, ctx));
  const errors = reads.flatMap((r) => (r.ok ? [] : [r.error]));
  if (errors.length > 0) return { ok: false, errors };
  const [x, y, z] = reads.map((r) => (r as { ok: true; value: Scalar }).value) as [Scalar, Scalar, Scalar];
  return { ok: true, factors: { mode: "axes", x, y, z } };
}

/** The form after a switch to per-axis scaling: the axis fields that still hold the start factor take over what the uniform field says now. */
export function formForAxes(form: ScaleForm): ScaleForm {
  const next: ScaleForm = { texts: { ...form.texts }, written: { ...form.written } };
  const from = form.texts.factor;
  const mine = form.written.factor;
  for (const axis of SCALE_AXES) {
    const own = form.written[axis];
    // An axis field the user has not touched (it still shows what the program wrote) follows the uniform field.
    if (own && own.text === form.texts[axis]) {
      next.texts[axis] = from;
      if (mine && mine.text === from) next.written[axis] = { ...mine };
      else delete next.written[axis];
    }
  }
  return next;
}
