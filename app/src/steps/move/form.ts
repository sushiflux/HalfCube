// The number fields of the move dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// A length shows as a plain number in the document unit (the unit is drawn behind it), an angle as a plain number of degrees. A text the program wrote
// itself (the start value, an existing step's value, what the handles in the view wrote) is remembered with the value it stands for, and while the
// field still holds exactly that text the value is meant, not the rounded number: showing 38.1 mm as 1.5 in must not turn it into 38.0999 mm when the
// step is confirmed again (the rule of every other dialog).
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, MoveVector, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { MOVE_AXES, MOVE_DEFAULT_ANGLE, type MoveAxis } from "./spec.ts";

/** The four number fields: the three directions of a translation and the angle of a turn. */
export type MoveField = MoveAxis | "angle";

export interface MoveForm {
  /** What each field shows. */
  texts: Record<MoveField, string>;
  /** The text the program wrote into a field and the value (mm or degrees) it stands for; absent once the user changed the field. */
  written: Partial<Record<MoveField, { text: string; value: number; expression?: string }>>;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads its numbers: the document's unit and decimals, the language, and the names a formula in a field may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in this field may use (the document's, the field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: MoveField) => NameScope | undefined;
}

function put(form: MoveForm, key: MoveField, q: Quantity, ctx: FormContext): void {
  const text = q.expression ?? (key === "angle" ? angleNumberText(q.value, ctx.settings, ctx.decimalComma) : lengthNumberText(q.value, ctx.settings, ctx.decimalComma));
  form.texts[key] = text;
  form.written[key] = { text, value: q.value, ...(q.expression !== undefined ? { expression: q.expression } : {}) };
}

const mm = (value: number): Quantity => ({ value, unit: "mm" });

/** The form of a new step: 10 mm along X (E106: the start length of every function, selected so typing replaces it), 0 along Y and Z, a quarter turn. */
export function defaultForm(ctx: FormContext): MoveForm {
  const form: MoveForm = { texts: { x: "", y: "", z: "", angle: "" }, written: {} };
  put(form, "x", mm(FEATURE_START_LENGTH_MM), ctx);
  put(form, "y", mm(0), ctx);
  put(form, "z", mm(0), ctx);
  put(form, "angle", { value: MOVE_DEFAULT_ANGLE, unit: "deg" }, ctx);
  return form;
}

/**
 * The form of an existing step: its vector or its angle, a formula as the text it was typed as; the fields the step has no value for keep the start
 * values, so switching the kind in the dialog shows something sensible.
 */
export function formOfTransform(transform: { kind: string; vector?: MoveVector; angle?: Quantity }, ctx: FormContext): MoveForm {
  const form = defaultForm(ctx);
  if (transform.kind === "translate" && transform.vector) {
    for (const axis of MOVE_AXES) put(form, axis, transform.vector[axis], ctx);
  } else if (transform.kind === "rotate" && transform.angle) {
    put(form, "angle", transform.angle, ctx);
  }
  return form;
}

/** A form with these numbers written into it by the program (the handles in the view, a command): each value as the text the document unit shows. */
export function withNumbers(form: MoveForm, numbers: Partial<Record<MoveField, number>>, ctx: FormContext): MoveForm {
  const next: MoveForm = { texts: { ...form.texts }, written: { ...form.written } };
  for (const key of [...MOVE_AXES, "angle"] as const) {
    const value = numbers[key];
    if (value === undefined) continue;
    put(next, key, { value, unit: key === "angle" ? "deg" : "mm" }, ctx);
  }
  return next;
}

/** A field that does not read: which one, and why (a parse failure, or a translation of 0 in every direction). */
export interface FieldError {
  key: MoveField;
  parse: Extract<QuantityParse, { ok: false }> | null;
  /** The three lengths read, but all are 0: no motion at all. Reported on the first field; the dialog marks all three. */
  zeroVector?: true;
}

export type VectorRead = { ok: true; vector: MoveVector } | { ok: false; errors: FieldError[] };
export type AngleRead = { ok: true; angle: Quantity } | { ok: false; errors: FieldError[] };

function readOne(form: MoveForm, key: MoveField, ctx: ReadContext): QuantityParse {
  const text = form.texts[key];
  const mine = form.written[key];
  const unit = key === "angle" ? "deg" : "mm";
  // The program's own text keeps its exact value (and formula) when the rule still holds for it.
  if (mine && mine.text === text && !(key === "angle" && mine.value === 0)) {
    return { ok: true, value: { value: mine.value, unit, ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  }
  const scope = ctx.scope?.(key);
  return parseValueInput(text, {
    kind: key === "angle" ? "angle" : "length",
    // A length may be 0 or negative (it is a direction); a turn by 0 is no motion.
    sign: key === "angle" ? "nonZero" : "any",
    settings: ctx.settings,
    decimalComma: ctx.decimalComma,
    ...(scope ? { scope } : {}),
  });
}

/** The vector of the three length fields, or every field that does not read; a vector of 0 in all three directions moves nothing and is refused. */
export function readVector(form: MoveForm, ctx: ReadContext): VectorRead {
  const errors: FieldError[] = [];
  const read: Partial<Record<MoveAxis, Quantity>> = {};
  for (const axis of MOVE_AXES) {
    const r = readOne(form, axis, ctx);
    if (r.ok) read[axis] = r.value;
    else errors.push({ key: axis, parse: r });
  }
  const { x, y, z } = read;
  if (errors.length > 0 || !x || !y || !z) return { ok: false, errors };
  if (x.value === 0 && y.value === 0 && z.value === 0) return { ok: false, errors: [{ key: "x", parse: null, zeroVector: true }] };
  return { ok: true, vector: { x, y, z } };
}

/** The angle field, or why it does not read (a turn by 0 moves nothing). */
export function readAngle(form: MoveForm, ctx: ReadContext): AngleRead {
  const r = readOne(form, "angle", ctx);
  return r.ok ? { ok: true, angle: r.value } : { ok: false, errors: [{ key: "angle", parse: r }] };
}
