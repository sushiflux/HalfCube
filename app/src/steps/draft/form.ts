// The angle fields of the draft dialog as the texts the user sees, and how they become the angles of a step. Pure functions, no React.
//
// A field shows an angle as a plain number in degrees (the sign is drawn behind it). A text the program wrote itself (the start value, an existing
// step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is meant, not the rounded
// number (the same rule as the fields of the revolve and the thicken dialog). The form holds both texts, so switching "both sides" on and off never
// loses what was typed; the second one is only read while both sides are on.
//
// The rules of an angle (the twin of the engine's check, document/kinds/draft.ts): the first angle is not 0 and within -90 to 90 degrees, both
// excluded; the second one may be 0 (that side then stays as it is) and has the same range.
import { angleNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, DraftFeature, Quantity } from "../../document/types.ts";
import { DEFAULT_DRAFT_ANGLE, DRAFT_ANGLE_LIMIT_DEG } from "./spec.ts";

export type AngleKey = "angle" | "angle2";

/** Both fields, the first one first. */
export const ANGLE_KEYS: readonly AngleKey[] = ["angle", "angle2"];

/** The path of a field's quantity inside the step (the key of its formula slot, expression-bindings.ts fieldSlotId). */
export const fieldPath = (key: AngleKey): readonly string[] => (key === "angle" ? ["angle"] : ["twoSided", "angle2"]);

type Written = { text: string; deg: number; expression?: string };

export interface DraftForm {
  /** What each field shows. */
  texts: Record<AngleKey, string>;
  /** The text the program wrote into a field and the value (degrees) it stands for; absent once the user changed the field. */
  written: Partial<Record<AngleKey, Written>>;
}

export interface FormContext {
  settings: DocumentSettings;
  decimalComma: boolean;
}

/** How the form reads the numbers: the document's decimals, the language, and the names a formula in an angle may use. */
export interface ReadContext extends FormContext {
  /** The names a formula in this field may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (key: AngleKey) => NameScope | undefined;
}

function put(form: DraftForm, key: AngleKey, q: Quantity, ctx: FormContext): void {
  const text = q.expression ?? angleNumberText(q.value, ctx.settings, ctx.decimalComma);
  form.texts[key] = text;
  form.written[key] = { text, deg: q.value, ...(q.expression !== undefined ? { expression: q.expression } : {}) };
}

/** The form of a new step: both angles at the start angle (the second one is only used with both sides). */
export function defaultForm(ctx: FormContext): DraftForm {
  const form: DraftForm = { texts: { angle: "", angle2: "" }, written: {} };
  for (const key of ANGLE_KEYS) put(form, key, { value: DEFAULT_DRAFT_ANGLE, unit: "deg" }, ctx);
  return form;
}

/** The form of an existing step: its angles, a formula as the text it was typed as. A one-sided step's second field starts at the first angle. */
export function formOfFeature(feature: DraftFeature, ctx: FormContext): DraftForm {
  const form = defaultForm(ctx);
  put(form, "angle", feature.angle, ctx);
  put(form, "angle2", feature.twoSided?.angle2 ?? feature.angle, ctx);
  return form;
}

/** A field that does not read: which one, and why (a parse failure, or an angle outside the range). */
export interface FieldError {
  key: AngleKey;
  parse: Extract<QuantityParse, { ok: false }> | null;
  /** The angle is a number but not within the range. */
  range?: true;
}

export type FormRead = { ok: true; angle: Quantity; angle2: Quantity | null } | { ok: false; errors: FieldError[] };

type OneRead = { ok: true; value: Quantity } | { ok: false; error: FieldError };

function readOne(form: DraftForm, key: AngleKey, ctx: ReadContext): OneRead {
  const text = form.texts[key];
  const mine = form.written[key];
  // The first angle is never 0; the program's own text is read again when it would break that rule (the start value never does).
  const sign = key === "angle" ? "nonZero" : "any";
  let value: Quantity;
  if (mine && mine.text === text && (sign === "any" || mine.deg !== 0)) {
    value = { value: mine.deg, unit: "deg", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) };
  } else {
    const scope = ctx.scope?.(key);
    const parsed = parseValueInput(text, { kind: "angle", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
    if (!parsed.ok) return { ok: false, error: { key, parse: parsed } };
    value = parsed.value;
  }
  if (!(Math.abs(value.value) < DRAFT_ANGLE_LIMIT_DEG)) return { ok: false, error: { key, parse: null, range: true } };
  return { ok: true, value };
}

/** The angles of the form, or every field that does not read. The second angle is read only with both sides. */
export function readForm(form: DraftForm, twoSided: boolean, ctx: ReadContext): FormRead {
  const first = readOne(form, "angle", ctx);
  const second = twoSided ? readOne(form, "angle2", ctx) : null;
  const errors = [first, second].flatMap((r) => (r && !r.ok ? [r.error] : []));
  if (errors.length > 0 || !first.ok) return { ok: false, errors };
  return { ok: true, angle: first.value, angle2: second && second.ok ? second.value : null };
}
