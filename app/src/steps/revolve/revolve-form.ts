// The angle fields of the revolve dialog as the texts the user sees, and how they become the numbers of a step. Pure functions, no React.
//
// A field shows an angle as a plain number in degrees (the sign is drawn behind it). A text the program wrote itself (the start value, an
// existing step's value) is remembered with the value it stands for, and while the field still holds exactly that text the value is meant,
// not the rounded number (the same rule as the length fields of the other dialogs).
import { angleNumberText } from "../../document/display.ts";
import { parseValueInput, type NameScope } from "../../document/expression-input.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { DocumentSettings, Quantity, RevolveFeature } from "../../document/types.ts";
import type { RevolveExtent } from "./revolve-feature.ts";

/** The angle a new step starts with: a full turn, so the first preview is the body of revolution itself (owner's decision for 4b). */
export const REVOLVE_DEFAULT_ANGLE = 360;
/** The most a revolution turns: more would run over itself (the twin of the engine's and the document's check). */
export const REVOLVE_MAX_ANGLE = 360;

export type AngleKey = "angle" | "angle2";

export interface RevolveForm {
  extent: RevolveExtent;
  /** What each field shows. */
  texts: Partial<Record<AngleKey, string>>;
  /** The text the program wrote into a field and the value (degrees) it stands for; absent once the user changed the field. */
  written: Partial<Record<AngleKey, { text: string; deg: number; expression?: string }>>;
}

/** How the form reads numbers: the document's decimals, the language, and the names a formula in an angle may use. */
export interface ReadContext {
  settings: DocumentSettings;
  decimalComma: boolean;
  /** The names a formula in this angle may use (the document's, this field's own slot as the one being edited); absent: plain numbers only. */
  scope?: (field: AngleKey) => NameScope | undefined;
}

type Written = RevolveForm["written"][AngleKey];

function put(form: RevolveForm, key: AngleKey, q: Quantity, ctx: Pick<ReadContext, "settings" | "decimalComma">, signed: boolean): void {
  const deg = signed ? q.value : Math.abs(q.value);
  const text = q.expression !== undefined && signed ? q.expression : angleNumberText(deg, ctx.settings, ctx.decimalComma);
  form.texts[key] = text;
  form.written[key] = { text, deg, ...(q.expression !== undefined && signed ? { expression: q.expression } : {}) } satisfies Written;
}

/** The form of a new step: a full turn in one angle field, the second angle at a quarter. */
export function defaultForm(ctx: Pick<ReadContext, "settings" | "decimalComma">): RevolveForm {
  const form: RevolveForm = { extent: "angle", texts: {}, written: {} };
  put(form, "angle", { value: REVOLVE_DEFAULT_ANGLE, unit: "deg" }, ctx, true);
  put(form, "angle2", { value: 90, unit: "deg" }, ctx, true);
  return form;
}

/** The form of an existing step: its extent and angles, a formula as the text it was typed as. A symmetric angle is shown unsigned (a total). */
export function formOfFeature(feature: RevolveFeature, ctx: Pick<ReadContext, "settings" | "decimalComma">): RevolveForm {
  const form: RevolveForm = { extent: feature.extent, texts: {}, written: {} };
  put(form, "angle", feature.angle, ctx, feature.extent !== "symmetric");
  put(form, "angle2", feature.angle2 ?? { value: 90, unit: "deg" }, ctx, false);
  return form;
}

/** A field that does not read: which one, and why (a parse failure, or the two angles together over a full turn). */
export interface FieldError {
  key: AngleKey;
  parse: Extract<QuantityParse, { ok: false }> | null;
  /** The two angles of a two-sided turn are more than 360 degrees together. */
  sum?: true;
}

export type FormRead = { ok: true; angle: Quantity; angle2: Quantity | null } | { ok: false; errors: FieldError[] };

type Sign = "positive" | "nonZero";

function readOne(form: RevolveForm, key: AngleKey, sign: Sign, ctx: ReadContext): QuantityParse {
  const text = form.texts[key] ?? "";
  const mine = form.written[key];
  // The program's own text keeps its exact value (and formula) when the rule still holds for it.
  if (mine && mine.text === text && (sign === "nonZero" || mine.deg > 0)) {
    return { ok: true, value: { value: mine.deg, unit: "deg", ...(mine.expression !== undefined ? { expression: mine.expression } : {}) } };
  }
  const scope = ctx.scope?.(key);
  const parsed = parseValueInput(text, { kind: "angle", sign, settings: ctx.settings, decimalComma: ctx.decimalComma, ...(scope ? { scope } : {}) });
  if (!parsed.ok) return parsed;
  if (Math.abs(parsed.value.value) > REVOLVE_MAX_ANGLE) return { ok: false, error: "angleTooLarge", text, max: REVOLVE_MAX_ANGLE };
  return parsed;
}

/**
 * The numbers of the form, or every field that does not read. By extent: a full turn reads nothing (360 degrees); an angle takes any sign but
 * 0 (the sign is the direction); a symmetric turn takes a positive total; two sides take a signed first and a positive second angle that
 * together stay within a full turn.
 */
export function readForm(form: RevolveForm, ctx: ReadContext): FormRead {
  if (form.extent === "full") return { ok: true, angle: { value: REVOLVE_MAX_ANGLE, unit: "deg" }, angle2: null };
  const errors: FieldError[] = [];
  const first = readOne(form, "angle", form.extent === "symmetric" ? "positive" : "nonZero", ctx);
  if (!first.ok) errors.push({ key: "angle", parse: first });
  let second: QuantityParse | null = null;
  if (form.extent === "twoSides") {
    second = readOne(form, "angle2", "positive", ctx);
    if (!second.ok) errors.push({ key: "angle2", parse: second });
    else if (first.ok && Math.abs(first.value.value) + second.value.value > REVOLVE_MAX_ANGLE) errors.push({ key: "angle2", parse: null, sum: true });
  }
  if (errors.length > 0 || !first.ok) return { ok: false, errors };
  return { ok: true, angle: first.value, angle2: second && second.ok ? second.value : null };
}
