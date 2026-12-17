// The room under the fields of a function dialog, for the kinds: every text a kind can show in its message line, so the longest of them never
// pushes a row below (FeatureDialog's `messageReserve`). The kinds list their own hints and refusals; what every number field can say about a
// text it cannot read, and the names that fill a placeholder, are the same everywhere and live here. Pure: text in, text out.
import { EXPRESSION_ERROR_CODES, expressionErrorText, makeExpressionError, MAX_EXPRESSION_DEPTH, MAX_EXPRESSION_LENGTH, type ExpressionArgs, type ExpressionErrorCode } from "../../document/expressions.ts";
import { typedUnitLists, type QuantityErrorCode, type QuantityKind } from "../../document/quantity.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { quantityErrorText } from "../../model/index.ts";
import { failureReserveOf } from "../../ui/feature-dialog/failure.ts";

/** A body name and the names of the steps that use it, as long as a real one: they fill the "{body}" and "{steps}" of the refusals. */
export const SAMPLE_BODY = "Körper12";
export const SAMPLE_STEPS = "Extrusion12, Skizze13";

/** The refusal "this body is used by other steps" with a name of a realistic length. */
export function inUseText(t: Translate, key: MessageKey): string {
  return t(key, { body: SAMPLE_BODY, steps: SAMPLE_STEPS });
}

/** A message with a "{name}" in it (a field that must be larger than 0), once per field name: the longest name makes the longest text. */
export function namedTexts(t: Translate, key: MessageKey, names: readonly string[], extra: Readonly<Record<string, string | number>> = {}): string[] {
  return names.map((name) => t(key, { ...extra, name }));
}

/** What a number field says about a text it cannot read, for every reason a typed value can fail (the formula errors are not counted). */
const QUANTITY_ERRORS: readonly QuantityErrorCode[] = ["empty", "notANumber", "unknownUnit", "wrongUnit", "notPositive", "zero", "angleTooLarge", "tooLarge"];

/**
 * The texts of the unreadable number for a length or an angle, as quantityErrorText says them, and the formula errors a typed formula can end
 * in (they come while the user types, so they are reserved too).
 */
export function quantityReserve(t: Translate, kinds: readonly QuantityKind[], decimalComma: boolean): string[] {
  return [
    ...kinds.flatMap((kind) => QUANTITY_ERRORS.map((error) => quantityErrorText(t, { ok: false, error, text: "12,5 xy", unit: "xy", limitUnit: "mm", max: 360 }, kind, decimalComma))),
    ...expressionReserve(t),
  ];
}

/** A parameter or dimension name as long as a real one, and the longest way to name a dimension ("Länge, Winkel oder Zahl"). */
const SAMPLE_NAME = "Wandstärke_innen";
const SAMPLE_DIMENSION = "lengthAngleOrScalar";

/** The placeholders of every formula error, filled with values as long as real ones. A code that is not here has no placeholder. */
const EXPRESSION_ARGS: Readonly<Partial<Record<ExpressionErrorCode, () => ExpressionArgs>>> = {
  tooLong: () => ({ max: MAX_EXPRESSION_LENGTH }),
  tooDeep: () => ({ max: MAX_EXPRESSION_DEPTH }),
  badCharacter: () => ({ char: "§" }),
  badNumber: () => ({ text: "1.2.3e+" }),
  unknownUnit: () => ({ unit: "xyz", lengthUnits: typedUnitLists().lengths, angleUnits: typedUnitLists().angles }),
  unexpectedUnit: () => ({ unit: "mm" }),
  unexpectedToken: () => ({ token: "*" }),
  unknownName: () => ({ name: SAMPLE_NAME }),
  unknownFunction: () => ({ name: SAMPLE_NAME }),
  functionNeedsParen: () => ({ name: "sqrt" }),
  argumentCount: () => ({ name: "sqrt", found: 3 }),
  argumentCountMin: () => ({ name: "min", found: 1 }),
  tooManyArguments: () => ({ name: "max", max: 32 }),
  dimensionMismatch: () => ({ left: SAMPLE_DIMENSION, op: "+", right: SAMPLE_DIMENSION }),
  argumentKinds: () => ({ name: "max", left: SAMPLE_DIMENSION, right: SAMPLE_DIMENSION }),
  functionArgumentKind: () => ({ name: "asin", expected: SAMPLE_DIMENSION, found: SAMPLE_DIMENSION }),
  sqrtDimension: () => ({ found: SAMPLE_DIMENSION }),
  exponentNotScalar: () => ({ found: SAMPLE_DIMENSION }),
  dimensionTooHigh: () => ({ max: 4 }),
  domain: () => ({ name: "asin" }),
  resultKind: () => ({ expected: SAMPLE_DIMENSION, found: SAMPLE_DIMENSION }),
  tooLarge: () => ({ maxLength: "500000 mm", maxAngle: "3600°" }),
  ifParts: () => ({ found: 2 }),
  wordNeedsValues: () => ({ name: "and" }),
  foreignWord: () => ({ word: "not", typed: "nicht" }),
  elseWord: () => ({ typed: "sonst" }),
  branchKinds: () => ({ left: SAMPLE_DIMENSION, right: SAMPLE_DIMENSION }),
  conditionNeeded: () => ({ part: SAMPLE_NAME }),
  truthNotNumber: () => ({ part: SAMPLE_NAME }),
  truthResult: () => ({ expected: SAMPLE_DIMENSION }),
  countNotWhole: () => ({ value: "12,345" }),
  countTooSmall: () => ({ value: 0, min: 1 }),
  countTooLarge: () => ({ value: 12345, max: 1000 }),
  outOfRange: () => ({ min: "0°", max: "180°" }),
  cycle: () => ({ cycle: `Skizze12 · d3 → Extrusion12 · ${SAMPLE_NAME} → Skizze12 · d3` }),
  dependencyFailed: () => ({ name: SAMPLE_NAME }),
};

/** Errors that only a change elsewhere can cause: they stand in the message of that change, never under a field. */
const ONLY_AFTER_A_CHANGE: ReadonlySet<ExpressionErrorCode> = new Set(["countLimit", "countInUse"]);

/**
 * Every error a formula in a value field can show (expression.error.*), in the active language: they appear while the user types, so the room
 * under the fields is as tall as the longest of them. quantityReserve counts them already; the kinds that take their number errors in other words
 * call this directly.
 */
export function expressionReserve(t: Translate): string[] {
  return EXPRESSION_ERROR_CODES.filter((code) => !ONLY_AFTER_A_CHANGE.has(code)).map((code) => expressionErrorText(makeExpressionError(code, 0, 0, EXPRESSION_ARGS[code]?.() ?? {}), (key, params) => t(key, params)));
}

/** The step kinds whose dialogs name their failure with `<kind>.previewFailedTitle`, `commitFailedTitle`, `engineTitle` and `invalidTitle`. */
export type FailureKind = "coil" | "emboss" | "extrude" | "hole" | "loft" | "mirror" | "pattern" | "pipe" | "primitive" | "revolve" | "sweep" | "thicken" | "thread" | "wall";

/**
 * The room under a dialog for the folded notice of a failure of this kind, in the active language: each headline the kind can show with the code
 * that goes with it (FeatureDialogPanel `failureReserve`). The code prefix is the kind's own: HC-HOLE, HC-PRIMITIVE, HC-WALL ...
 */
export function failureReserve(t: Translate, kind: FailureKind): { headline: string; code: string }[] {
  return failureReserveOf(`HC-${kind.toUpperCase()}`, {
    problem: [t(`steps.${kind}.previewFailedTitle`), t(`steps.${kind}.commitFailedTitle`)],
    engine: t(`steps.${kind}.engineTitle`),
    invalid: t(`steps.${kind}.invalidTitle`),
  });
}
