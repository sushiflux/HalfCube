// The twist and scale fields of the sweep dialog as the texts the user sees, and how they become the values of a step. Pure functions, no React.
//
// A twist is an angle in degrees (the sign is the direction, right-hand rule along the path), a scale a plain number greater than 0 (the size
// at the end of the path relative to its start). A text the program wrote itself (the start value, an existing step's value) is remembered with
// the value it stands for, and while the field still holds exactly that text the value is meant, not the rounded number (the same rule as the
// angle fields of the revolve dialog). A twist of 0 and a scale of 1 mean "none" and are stored as absent unless they come from a formula.
import { angleNumberText } from "../../document/display.ts";
import { parseScalarInput, parseValueInput, type NameScope } from "../../document/expression-input.ts";
import { MAX_ANGLE_DEG, type QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity, Scalar, SweepFeature } from "../../document/types.ts";

/** The most a sweep turns the profile about the path: ten full turns, which is also the most any angle field reads (the twin of the engine's check). */
export const SWEEP_MAX_TWIST = MAX_ANGLE_DEG;

export type SweepFieldKey = "twist" | "scale";

export interface SweepForm {
  /** What each field shows. */
  texts: Record<SweepFieldKey, string>;
  /** The text the program wrote into a field and the value it stands for; absent once the user changed the field. */
  written: { twist?: { text: string; value: number; expression?: string }; scale?: { text: string; value: number; expression?: string } };
}

/** How the form reads numbers: the document's decimals, the language, and the names a formula may use. */
export interface ReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in this field may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: SweepFieldKey) => NameScope | undefined;
}

type Fmt = Pick<ReadContext, "settings" | "decimalComma">;

/** A plain number as a field shows it (no unit): at most six decimals, the decimal separator of the language, no trailing zeros. */
export function scaleNumberText(value: number, decimalComma: boolean): string {
  const text = String(Number(value.toFixed(6)));
  return decimalComma ? text.replace(".", ",") : text;
}

function putTwist(form: SweepForm, q: Quantity, ctx: Fmt): void {
  const text = q.expression ?? angleNumberText(q.value, ctx.settings, ctx.decimalComma);
  form.texts.twist = text;
  form.written.twist = { text, value: q.value, ...(q.expression !== undefined ? { expression: q.expression } : {}) };
}

function putScale(form: SweepForm, s: Scalar, ctx: Fmt): void {
  const text = s.expression ?? scaleNumberText(s.value, ctx.decimalComma);
  form.texts.scale = text;
  form.written.scale = { text, value: s.value, ...(s.expression !== undefined ? { expression: s.expression } : {}) };
}

/** The form of a new step: no twist, the size kept. */
export function defaultForm(ctx: Fmt): SweepForm {
  const form: SweepForm = { texts: { twist: "", scale: "" }, written: {} };
  putTwist(form, { value: 0, unit: "deg" }, ctx);
  putScale(form, { value: 1 }, ctx);
  return form;
}

/** The form of an existing step: its twist and scale, a formula as the text it was typed as, absent values as "none". */
export function formOfFeature(feature: SweepFeature, ctx: Fmt): SweepForm {
  const form = defaultForm(ctx);
  if (feature.twist) putTwist(form, feature.twist, ctx);
  if (feature.scale) putScale(form, feature.scale, ctx);
  return form;
}

/** A field that does not read: which one, and why. */
export interface FieldError {
  key: SweepFieldKey;
  parse: Extract<QuantityParse, { ok: false }>;
}

export type FormRead = { ok: true; twist: Quantity | null; scale: Scalar | null } | { ok: false; errors: FieldError[] };

function readTwist(form: SweepForm, ctx: ReadContext): QuantityParse {
  const text = form.texts.twist;
  const mine = form.written.twist;
  // The program's own text keeps its exact value (and formula).
  if (mine && mine.text === text) return { ok: true, value: { value: mine.value, unit: "deg", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.("twist");
  // Over ten turns the angle reader itself says tooLarge.
  return parseValueInput(text, { kind: "angle", sign: "any", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

function readScale(form: SweepForm, ctx: ReadContext): { ok: true; value: Scalar } | Extract<QuantityParse, { ok: false }> {
  const text = form.texts.scale;
  const mine = form.written.scale;
  if (mine && mine.text === text) return { ok: true, value: { value: mine.value, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  const scope = ctx.scope?.("scale");
  return parseScalarInput(text, { sign: "positive", decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
}

/**
 * The values of the form, or every field that does not read. A twist of 0 and a scale of 1 read as "none" (null), as long as no formula stands
 * behind them. With `useTwist` off (the profile keeps its direction, so it cannot turn about the path) the twist field is not read at all.
 */
export function readForm(form: SweepForm, ctx: ReadContext, useTwist = true): FormRead {
  const errors: FieldError[] = [];
  let twist: Quantity | null = null;
  if (useTwist) {
    const t = readTwist(form, ctx);
    if (!t.ok) errors.push({ key: "twist", parse: t });
    else if (t.value.value !== 0 || t.value.expression !== undefined) twist = t.value;
  }
  let scale: Scalar | null = null;
  const s = readScale(form, ctx);
  if (!s.ok) errors.push({ key: "scale", parse: s });
  else if (s.value.value !== 1 || s.value.expression !== undefined) scale = s.value;
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, twist, scale };
}
