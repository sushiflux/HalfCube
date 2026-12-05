// The numbers of one fillet set in the dialog as the texts the user sees, and how they become the values of the step. Pure functions, no React.
//
// A radius shows as a plain number in the document unit (the unit is drawn behind it); the place of a support point as a percentage of the chain's
// length (the step stores 0 to 1). A text the program wrote itself (a start value, an existing step's value) is remembered with the value it stands
// for, and while the field still holds exactly that text the value is meant, not the rounded number: showing 38.1 mm as 1.5 in must not turn it into
// 38.0999 mm when the step is confirmed again.
//
// A set holds the texts of every mode (the radius, the end radius, the points), and the mode decides which of them the step stores; the others keep
// their texts, so switching the mode back and forth loses nothing the user typed.
//
// The rules (the twin of document/kinds/fillet.ts and of the engine's check): every radius at least MIN_FILLET_RADIUS_MM; a point lies from 0 % (the
// start of the chain) to 100 % (its end), each after the one before.
import { lengthNumberText } from "../../document/display.ts";
import { parseScalarInput, parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, FilletSet, FilletVariableRadius, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { MIN_FILLET_RADIUS_MM, PERCENT_PER_UNIT, type RadiusMode } from "./spec.ts";

export interface FieldForm {
  /** What the field shows. */
  text: string;
  /** The text the program wrote into the field and the value it stands for (mm, or 0 to 1 for a place); absent once the user changed the field. */
  written: { text: string; value: number; expression?: string } | null;
}

/** One support point: its place along the chain (a percentage in the field) and its radius. */
export interface PointForm {
  at: FieldForm;
  radius: FieldForm;
}

/** The fields of a set. */
export interface SetForm {
  /** The radius (constant), the radius at the start (linear), the radius at both ends unless a point is given there (points). */
  radius: FieldForm;
  /** The radius at the end of the chain (linear). */
  end: FieldForm;
  points: readonly PointForm[];
}

/** A field of a set: the radius, the end radius, or a part of a support point (k counts from 0). */
export type FieldKey = "radius" | "end" | `point${number}.at` | `point${number}.radius`;

export const pointKey = (k: number, part: "at" | "radius"): FieldKey => `point${k}.${part}`;

/** The point and the part of a point field; null for the radius and the end radius. */
export function pointOfKey(key: FieldKey): { k: number; part: "at" | "radius" } | null {
  const m = /^point(\d+)\.(at|radius)$/.exec(key);
  return m ? { k: Number(m[1]), part: m[2] as "at" | "radius" } : null;
}

/** The path of a field's quantity inside the step (the key of its formula slot, expression-bindings.ts fieldSlotId); null for a place (a plain number). */
export function fieldPath(set: number, key: FieldKey): readonly string[] | null {
  if (key === "radius") return ["sets", String(set), "radius"];
  if (key === "end") return ["sets", String(set), "variable", "end"];
  const point = pointOfKey(key);
  return point && point.part === "radius" ? ["sets", String(set), "variable", "points", String(point.k), "radius"] : null;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads the numbers: the document's unit and decimals, the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in a radius may use (the document's, the field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (key: FieldKey) => NameScope | undefined;
}

function putLength(value: number, ctx: FormContext, expression?: string): FieldForm {
  const text = expression ?? lengthNumberText(value, ctx.settings, ctx.decimalComma);
  return { text, written: { text, value, ...(expression !== undefined ? { expression } : {}) } };
}

/** A place (0 to 1) as the percentage the field shows, with at most four decimals (a tenth of a micrometre on a chain of a metre). */
export function percentText(at: number, decimalComma: boolean): string {
  const text = String(Number((at * PERCENT_PER_UNIT).toFixed(4)));
  return decimalComma ? text.replace(".", ",") : text;
}

function putAt(at: number, ctx: FormContext): FieldForm {
  const text = percentText(at, ctx.decimalComma);
  return { text, written: { text, value: at } };
}

const lengthForm = (q: Quantity, ctx: FormContext): FieldForm => putLength(q.value, ctx, q.expression);

/** The form of a new point at a place, with the radius given (the set's radius: a new point changes nothing until the user types). */
export function pointForm(at: number, radius: FieldForm, ctx: FormContext): PointForm {
  return { at: putAt(at, ctx), radius: radius.written && radius.written.text === radius.text ? radius : { text: radius.text, written: null } };
}

/** The form of a new set: every radius 10 mm (E106), one support point in the middle. */
export function defaultSetForm(ctx: FormContext): SetForm {
  const radius = putLength(FEATURE_START_LENGTH_MM, ctx);
  return { radius, end: putLength(FEATURE_START_LENGTH_MM, ctx), points: [pointForm(0.5, radius, ctx)] };
}

/** The form of a stored set: its values; what its mode does not store starts at the start values (the end radius, a point in the middle). */
export function setFormOf(set: FilletSet, ctx: FormContext): SetForm {
  const start = defaultSetForm(ctx);
  const radius = lengthForm(set.radius, ctx);
  const v = set.variable;
  return {
    radius,
    end: v?.kind === "linear" ? lengthForm(v.end, ctx) : start.end,
    points: v?.kind === "points" ? v.points.map((p) => ({ at: putAt(p.at, ctx), radius: lengthForm(p.radius, ctx) })) : [pointForm(0.5, radius, ctx)],
  };
}

/** The place for a point added at the end: halfway between the last point and the end of the chain (or the middle, for the first). */
export function nextPointAt(form: SetForm, read: (f: FieldForm) => number | null): number {
  const last = form.points.length > 0 ? read(form.points[form.points.length - 1]!.at) : null;
  if (last === null || !Number.isFinite(last)) return 0.5;
  return Math.min(1, (last + 1) / 2);
}

/** Why a field does not read: the parse says why, or the value is outside what the engine takes. */
export type FieldError =
  | { kind: "parse"; parse: Extract<QuantityParse, { ok: false }> }
  /** A radius below MIN_FILLET_RADIUS_MM. */
  | { kind: "tooSmall" }
  /** A place outside 0 % to 100 %. */
  | { kind: "atRange" }
  /** A place that is not after the place of the point before. */
  | { kind: "atOrder" };

type Read<T> = { ok: true; value: T } | { ok: false; error: FieldError };

/** A radius: the program's own text keeps its exact value, a typed text is parsed (a number with a unit, or a formula). */
export function readRadius(form: FieldForm, ctx: FormContext & { scope?: NameScope | undefined }): Read<Quantity> {
  let q: Quantity;
  if (form.written && form.written.text === form.text) {
    const { value, expression } = form.written;
    q = { value, unit: "mm", ...(expression !== undefined ? { expression } : {}) };
  } else {
    const parsed = parseValueInput(form.text, { kind: "length", sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(ctx.scope ? { scope: ctx.scope } : {}) });
    if (!parsed.ok) return { ok: false, error: { kind: "parse", parse: parsed } };
    q = parsed.value;
  }
  return q.value >= MIN_FILLET_RADIUS_MM ? { ok: true, value: q } : { ok: false, error: { kind: "tooSmall" } };
}

/** A place (0 to 1) from its percentage: the program's own text keeps its exact value. */
export function readAt(form: FieldForm, ctx: FormContext): Read<number> {
  let at: number;
  if (form.written && form.written.text === form.text) {
    at = form.written.value;
  } else {
    const parsed = parseScalarInput(form.text, { sign: "any", settings: ctx.settings, decimalComma: ctx.decimalComma });
    if (!parsed.ok) return { ok: false, error: { kind: "parse", parse: parsed } };
    at = parsed.value.value / PERCENT_PER_UNIT;
  }
  return Number.isFinite(at) && at >= 0 && at <= 1 ? { ok: true, value: at } : { ok: false, error: { kind: "atRange" } };
}

/** What a set reads to: its radius and the variable radius of its mode, and the error of each field that does not read. */
export interface SetRead {
  radius?: Quantity;
  variable?: FilletVariableRadius;
  errors: Partial<Record<FieldKey, FieldError>>;
}

/** The fields a mode uses, in the order the dialog shows them. */
export function fieldsOfMode(mode: RadiusMode, form: SetForm): FieldKey[] {
  if (mode === "constant") return ["radius"];
  if (mode === "linear") return ["radius", "end"];
  return ["radius", ...form.points.flatMap((_, k) => [pointKey(k, "at"), pointKey(k, "radius")])];
}

/** The fields of a set read for its mode; a field of another mode is not read (it may hold anything). */
export function readSetForm(form: SetForm, mode: RadiusMode, ctx: ReadContext): SetRead {
  const out: SetRead = { errors: {} };
  const scopeOf = (key: FieldKey) => ({ settings: ctx.settings, decimalComma: ctx.decimalComma, scope: ctx.scope?.(key) });
  const radius = readRadius(form.radius, scopeOf("radius"));
  if (radius.ok) out.radius = radius.value;
  else out.errors.radius = radius.error;
  if (mode === "linear") {
    const end = readRadius(form.end, scopeOf("end"));
    if (end.ok && radius.ok) out.variable = { kind: "linear", end: end.value };
    if (!end.ok) out.errors.end = end.error;
  }
  if (mode === "points") {
    const points: { at: number; radius: Quantity }[] = [];
    let before: number | null = null;
    form.points.forEach((p, k) => {
      const at = readAt(p.at, ctx);
      const r = readRadius(p.radius, scopeOf(pointKey(k, "radius")));
      if (!at.ok) out.errors[pointKey(k, "at")] = at.error;
      else if (before !== null && !(at.value > before)) out.errors[pointKey(k, "at")] = { kind: "atOrder" };
      if (!r.ok) out.errors[pointKey(k, "radius")] = r.error;
      if (at.ok) before = at.value;
      if (at.ok && r.ok) points.push({ at: at.value, radius: r.value });
    });
    if (Object.keys(out.errors).length === 0 && points.length > 0) out.variable = { kind: "points", points };
  }
  return out;
}

/**
 * The set with its start and end swapped: a linear radius exchanges its two radii, the support points are mirrored (a place p becomes 100 % − p, in
 * reversed order) and the radius at the ends stays. Texts that do not read are swapped as they are.
 */
export function reversedForm(form: SetForm, mode: RadiusMode, ctx: FormContext): SetForm {
  if (mode === "linear") return { ...form, radius: form.end, end: form.radius };
  if (mode !== "points") return form;
  const points = [...form.points].reverse().map((p) => {
    const at = readAt(p.at, ctx);
    return { at: at.ok ? putAt(1 - at.value, ctx) : p.at, radius: p.radius };
  });
  return { ...form, points };
}
