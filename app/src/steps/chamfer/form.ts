// The numbers of one chamfer set in the dialog as the texts the user sees, and how they become the quantities of the step. Pure functions, no React.
//
// A field shows a length as a plain number in the document unit (the unit is drawn behind it) and an angle in degrees. A text the program wrote itself
// (a start value, an existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is
// meant, not the rounded number: showing 38.1 mm as 1.5 in must not turn it into 38.0999 mm when the step is confirmed again.
//
// A set holds three fields (the distance, the second distance, the angle); the kind decides which of them the step stores. The two it does not use keep
// their texts, so switching the kind back and forth loses nothing the user typed.
import { angleNumberText, lengthNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { ChamferSet, DocumentSettings, Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { CHAMFER_START_ANGLE_DEG, MAX_CHAMFER_ANGLE_DEG, MIN_CHAMFER_MM, type ChamferKind } from "./spec.ts";

export type FieldKind = "length" | "angle";

export interface FieldForm {
  /** What the field shows. */
  text: string;
  /** The text the program wrote into the field and the value it stands for (mm or degrees); absent once the user changed the field. */
  written: { text: string; value: number; expression?: string } | null;
}

/** The three fields of a set. */
export interface SetForm {
  distance: FieldForm;
  distance2: FieldForm;
  angle: FieldForm;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads the numbers: the document's unit and decimals, the language, and the names a formula may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in a field may use (the document's, the field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: keyof SetForm) => NameScope | undefined;
}

function put(value: number, kind: FieldKind, ctx: FormContext, expression?: string): FieldForm {
  const text = expression ?? (kind === "length" ? lengthNumberText(value, ctx.settings, ctx.decimalComma) : angleNumberText(value, ctx.settings, ctx.decimalComma));
  return { text, written: { text, value, ...(expression !== undefined ? { expression } : {}) } };
}

const formOfQuantity = (q: Quantity, kind: FieldKind, ctx: FormContext): FieldForm => put(q.value, kind, ctx, q.expression);

/** The form of a new set: both distances 10 mm (E106) and the angle 45 degrees. */
export function defaultSetForm(ctx: FormContext): SetForm {
  return { distance: put(FEATURE_START_LENGTH_MM, "length", ctx), distance2: put(FEATURE_START_LENGTH_MM, "length", ctx), angle: put(CHAMFER_START_ANGLE_DEG, "angle", ctx) };
}

/** The form of a stored set: its values, the start values for what its kind does not store. */
export function setFormOf(set: ChamferSet, ctx: FormContext): SetForm {
  const start = defaultSetForm(ctx);
  return {
    distance: formOfQuantity(set.distance, "length", ctx),
    distance2: set.distance2 ? formOfQuantity(set.distance2, "length", ctx) : start.distance2,
    angle: set.angle ? formOfQuantity(set.angle, "angle", ctx) : start.angle,
  };
}

/** The field does not read: the parse says why, or the value is outside what the engine chamfers (a distance below the shortest, an angle outside the open range). */
export type FieldError = { kind: "parse"; parse: Extract<QuantityParse, { ok: false }> } | { kind: "tooShort" } | { kind: "angleRange" };

export type FieldRead = { ok: true; quantity: Quantity } | { ok: false; error: FieldError };

/** One field read: the program's own text keeps its exact value, a typed text is parsed (a number with a unit, or a formula). */
export function readField(form: FieldForm, kind: FieldKind, ctx: FormContext & { scope?: () => NameScope | undefined }): FieldRead {
  const unit = kind === "length" ? ("mm" as const) : ("deg" as const);
  if (form.written && form.written.text === form.text) {
    const { value, expression } = form.written;
    return range({ value, unit, ...(expression !== undefined ? { expression } : {}) }, kind);
  }
  const scope = ctx.scope?.();
  const parsed = parseValueInput(form.text, { kind, sign: "positive", settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  if (!parsed.ok) return { ok: false, error: { kind: "parse", parse: parsed } };
  return range(parsed.value, kind);
}

/** The engine's limits: a distance of at least the shortest, an angle greater than 0 and less than 90 degrees (the same rules as document/kinds/chamfer.ts). */
function range(quantity: Quantity, kind: FieldKind): FieldRead {
  if (kind === "length" && !(quantity.value >= MIN_CHAMFER_MM)) return { ok: false, error: { kind: "tooShort" } };
  if (kind === "angle" && !(quantity.value > 0 && quantity.value < MAX_CHAMFER_ANGLE_DEG)) return { ok: false, error: { kind: "angleRange" } };
  return { ok: true, quantity };
}

/** What a set reads to: the quantities of the fields its kind uses, and the error of each field that does not read. */
export interface SetRead {
  distance?: Quantity;
  distance2?: Quantity;
  angle?: Quantity;
  errors: Partial<Record<keyof SetForm, FieldError>>;
}

/** The fields of a set that its kind uses, in the order the dialog shows them. */
export const fieldsOfKind = (kind: ChamferKind): readonly (keyof SetForm)[] => (kind === "equal" ? ["distance"] : kind === "twoDistances" ? ["distance", "distance2"] : ["distance", "angle"]);

const KIND_OF_FIELD: Readonly<Record<keyof SetForm, FieldKind>> = { distance: "length", distance2: "length", angle: "angle" };

/** The fields of a set read for its kind; a field of another kind is not read (it may hold anything). */
export function readSetForm(form: SetForm, kind: ChamferKind, ctx: ReadContext): SetRead {
  const out: SetRead = { errors: {} };
  for (const field of fieldsOfKind(kind)) {
    const scope = ctx.scope;
    const read = readField(form[field], KIND_OF_FIELD[field], { settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope: () => scope(field) } : {}) });
    if (read.ok) out[field] = read.quantity;
    else out.errors[field] = read.error;
  }
  return out;
}
