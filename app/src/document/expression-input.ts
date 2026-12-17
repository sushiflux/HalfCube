// What a value field does with the text the user typed: a plain number with a unit ("10", "10 mm", "1,5 cm", "30°") or a formula
// ("10 mm + 2 * d1", "Breite / 2", "sin(30°) * 5 mm"). The answer is the stored quantity, or the reason the text cannot be one.
//
// A plain number is read by quantity.ts exactly as before and is stored WITHOUT `expression`, so documents, mesh keys and files that
// never used a formula stay as they were. Only a real formula keeps its text next to the value it gave. The text is stored with the
// document unit written in wherever a number without a unit met a length ("d0 + 5" in a millimetre document is kept as "d0 + 5 mm"),
// so a stored formula does not change its meaning when the document unit is changed later.
//
// Names: the names a formula may use come from a NameScope (the parameters and the dimensions of the document, see
// expression-bindings.ts). Without a scope every name is unknown. A scope may also say that a name would close a loop with the value
// being edited; that is refused here already, so a loop is found while typing, not when the value is stored.
import {
  canonicalExpression,
  evaluateExpression,
  makeExpressionError,
  pinBareLengths,
  type CountRange,
  type EvaluateOptions,
  type EvaluateResult,
  type ExpressionError,
  type ScopeValue,
  type ValueKind,
} from "./expressions.ts";
import { parseQuantity, type QuantityParse } from "./quantity.ts";
import type { DocumentSettings, Quantity, Scalar } from "./types.ts";
import { lengthUnitOf } from "./units.ts";

/** The names a formula may use and what they stand for. */
export interface NameScope {
  /** What a name stands for; the argument is nameKey(name). Unknown names: undefined. */
  resolve(key: string): ScopeValue | undefined;
  /** Whether using this name would make the value being edited depend on itself (it is that value, or it uses it). */
  closesLoop?(key: string): boolean;
  /** What the value being edited is called in the message about a loop ("d3", "Breite"). */
  editedLabel?: string;
}

export interface ValueInputOptions {
  /** What the field holds. */
  kind: ValueKind;
  /** The document settings: their length unit is what a number without a unit means. Absent: mm. */
  settings?: Pick<DocumentSettings, "lengthUnit">;
  /** "positive": > 0, "nonZero": any sign but not 0. Default any. */
  sign?: "positive" | "nonZero" | "any";
  /** The names of the document. Absent: a formula may not use names. */
  scope?: NameScope;
  /** The messages name limits with a decimal comma. */
  decimalComma?: boolean;
}

/**
 * A run of digits and separators, an optional exponent and an optional unit word or sign right behind it, and nothing else: the shape
 * quantity.ts reads. A malformed run ("1.2.3") has this shape too, so it keeps the message of a number that cannot be read.
 */
const PLAIN_SHAPE = /^[+\-−]?[\d.,]*\d[\d.,]*(?:[eE][+-]?\d+)?\s*[\p{L}°"']*$/u;

const LONE_WORD = /^[\p{L}_][\p{L}\p{N}_]*$/u;

/** Whether the text has the shape of a plain value ("10", "1,5 cm", "30°"), as opposed to a formula. Says nothing about whether it is valid. */
export const isPlainValueText = (text: string): boolean => PLAIN_SHAPE.test(text.trim());

function evaluateOptions(expected: ValueKind, sign: "positive" | "nonZero" | "any", options: Omit<ValueInputOptions, "kind">): EvaluateOptions {
  const scope = options.scope;
  return {
    expected,
    sign,
    ...(options.settings ? { settings: options.settings } : {}),
    ...(scope ? { resolve: (key: string) => scope.resolve(key) } : {}),
    ...(options.decimalComma !== undefined ? { decimalComma: options.decimalComma } : {}),
  };
}

/** Evaluates a typed text and gives it in its stored spelling (canonicalExpression). An error names its place in the text as typed. */
function evaluateTyped(text: string, options: EvaluateOptions): { result: EvaluateResult; text: string } {
  const result = evaluateExpression(text, options);
  const stored = result.ok ? canonicalExpression(text) : text;
  return stored === text ? { result, text } : { result: evaluateExpression(stored, options), text: stored };
}

const failure = (error: ExpressionError, text: string): Extract<QuantityParse, { ok: false }> => ({ ok: false, error: "expression", text, expression: error });

/**
 * Reads a typed text as a quantity. kind "scalar" is not read here (see parseScalarInput); length and angle give `{ value, unit }`
 * and, for a formula, `expression`.
 */
export function parseValueInput(text: string, options: Omit<ValueInputOptions, "kind"> & { kind: "length" | "angle" }): QuantityParse {
  const { kind } = options;
  const sign = options.sign ?? "any";
  const unit = kind === "length" ? ("mm" as const) : ("deg" as const);
  if (text.trim() === "") return { ok: false, error: "empty", text };
  if (PLAIN_SHAPE.test(text.trim())) {
    return parseQuantity(text, kind, { sign, ...(options.settings ? { settings: options.settings } : {}) });
  }
  const { result: r, text: spelled } = evaluateTyped(text, evaluateOptions(kind, sign, options));
  if (!r.ok) {
    // One word that is no name of the document is most likely a mistyped number ("abc", "ten"), not a formula: it gets the message of a
    // number that cannot be read, as it always did.
    if (r.error.code === "unknownName" && LONE_WORD.test(text.trim())) return parseQuantity(text, kind, { sign, ...(options.settings ? { settings: options.settings } : {}) });
    return fromExpressionError(r.error, text, options);
  }
  const loop = loopIn(r.references, options.scope);
  if (loop) return failure(loop, text);
  const stored = pinBareLengths(spelled, r.pins, lengthUnitOf(options.settings)).trim();
  return { ok: true, value: { value: r.value, unit, expression: stored } };
}

/** A plain number or a formula for a field that holds a count or a ratio (no unit). count: the number must be whole and in this range. */
export function parseScalarInput(text: string, options: Omit<ValueInputOptions, "kind"> & { count?: CountRange }): { ok: true; value: Scalar } | Extract<QuantityParse, { ok: false }> {
  if (text.trim() === "") return { ok: false, error: "empty", text };
  const { result: r, text: spelled } = evaluateTyped(text, { ...evaluateOptions("scalar", options.sign ?? "any", options), ...(options.count ? { count: options.count } : {}) });
  if (!r.ok) return fromExpressionError(r.error, text, options);
  const loop = loopIn(r.references, options.scope);
  if (loop) return failure(loop, text);
  // A number alone ("3", "1,5") is a fixed value, a formula keeps its text.
  if (/^[+\-−]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(text.trim())) return { ok: true, value: { value: r.value } };
  return { ok: true, value: { value: r.value, expression: pinBareLengths(spelled, r.pins, lengthUnitOf(options.settings)).trim() } };
}

/** The formula error in the terms of the plain-number errors where the texts of those already say it ("zero", "tooLarge" ...). */
function fromExpressionError(error: ExpressionError, text: string, options: Pick<ValueInputOptions, "settings">): Extract<QuantityParse, { ok: false }> {
  if (error.code === "empty") return { ok: false, error: "empty", text };
  if (error.code === "notPositive") return { ok: false, error: "notPositive", text };
  if (error.code === "zero") return { ok: false, error: "zero", text };
  if (error.code === "tooLarge") return { ok: false, error: "tooLarge", text, limitUnit: lengthUnitOf(options.settings), expression: error };
  return failure(error, text);
}

function loopIn(references: readonly { name: string; key: string; position: number; length: number }[], scope: NameScope | undefined): ExpressionError | null {
  if (!scope?.closesLoop) return null;
  for (const ref of references) {
    if (!scope.closesLoop(ref.key)) continue;
    const self = scope.editedLabel ?? "?";
    return makeExpressionError("cycle", ref.position, ref.length, { cycle: `${self} → ${ref.name} → ${self}` });
  }
  return null;
}

/**
 * The text a field starts with for a stored value: the formula when there is one, else the number as the document shows it. number: the
 * text of the plain value (lengthNumberText or angleNumberText), made by the caller because it depends on the document settings.
 */
export const fieldTextOf = (q: Pick<Quantity, "expression">, number: string): string => q.expression ?? number;
