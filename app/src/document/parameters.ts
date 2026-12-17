// Named parameters of a document: add, rename, set the value, remove. A value is a plain number with a unit ("40 mm", "1.5 in"), a number
// without a unit for a parameter of the kind "scalar" (a count: "2"), or a formula ("Breite / 2 + 3 mm", "2 * d1"): the text the user typed stays in Parameter.expression, the value it gives in
// Parameter.value. Other values may use a parameter by its name in their own formulas; when a parameter changes, everything that
// follows it is calculated again in the same commit (expression-bindings.ts), so a change is exactly one undo step. A rename also
// changes the formulas that use the name; a parameter that formulas use cannot be removed. The functions return a result instead of
// throwing for what a user can type wrong; the UI translates the codes. No UI here.
import { documentScope, parameterSlotId, removalRefusal, renameInFormulas, settleExpressions, type BindingRefusal } from "./expression-bindings.ts";
import { MAX_PARAMETER_COMMENT_CHARS } from "../engine/generated/protocol.ts";
import { expressionNameError, type ExpressionError, type ValueKind } from "./expressions.ts";
import { parseScalarInput, parseValueInput } from "./expression-input.ts";
import { parameterKind } from "./parameter-names.ts";
import { parseQuantity, type QuantityErrorCode } from "./quantity.ts";
import { documentRefusal } from "./value-refusal.ts";
import type { DocumentStore } from "./store.ts";
import type { HalfCubeDocument, Parameter } from "./types.ts";
import { lengthUnitInfo, lengthUnitOf, LENGTH_UNITS } from "./units.ts";

export const MAX_PARAMETER_NAME_LENGTH = 64;

export type ParameterNameError =
  | "empty" // nothing typed
  | "notIdentifier" // not a letter or underscore followed by letters, digits and underscores
  | "tooLong"
  | "duplicate" // another parameter has the name, ignoring case
  | "reservedDimension" // d1, D12 ...: the automatic names of dimensions
  | "reservedUnit" // mm, in, deg ...: would be ambiguous in a formula ("2 in")
  | "reservedFunction" // sin, max, round ...: the functions of formulas
  | "reservedWord" // if, and, or, not: the words of conditions; a saved parameter may keep such a name
  | "reservedConstant"; // pi

export type ParameterResult =
  | { ok: true; parameter: Parameter }
  | { ok: false; field: "name"; error: ParameterNameError; name: string }
  /** expression: the formula error when error is "expression" (or a limit reached through a formula). */
  | { ok: false; field: "value"; error: QuantityErrorCode; text: string; unit?: string; expression?: ExpressionError }
  /** The new value would make a formula of another value fail or give a value that is not allowed, or leave the document invalid; nothing was changed. */
  | { ok: false; field: "value"; error: "refused"; text: string; refusal: BindingRefusal }
  | { ok: false; field: "id"; error: "notFound"; id: string };

export type RemoveResult = { ok: true } | { ok: false; field: "id"; error: "notFound"; id: string } | { ok: false; field: "id"; error: "inUse"; id: string; refusal: BindingRefusal };

// Letters (also German umlauts) are allowed, but no spaces or operators, so a name can stand in a formula.
const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;
/** The pattern of the automatic dimension names (parameter-names.ts); the whole pattern is reserved, taken or not. */
const DIMENSION_NAME = /^d\d+$/i;
const UNIT_WORDS: ReadonlySet<string> = new Set([...LENGTH_UNITS.map((u) => u.label), "deg", "rad"]);

/** Names are compared ignoring case and Unicode composition ("Länge" and "LÄNGE" clash). */
const key = (name: string): string => name.normalize("NFC").toLowerCase();

/** What is wrong with a name, or null when it can be used. exceptId: the parameter being renamed (it may keep its own name). */
export function parameterNameError(doc: HalfCubeDocument, name: string, exceptId?: string): ParameterNameError | null {
  if (name === "") return "empty";
  if (name.length > MAX_PARAMETER_NAME_LENGTH) return "tooLong";
  if (!IDENTIFIER.test(name)) return "notIdentifier";
  if (DIMENSION_NAME.test(name)) return "reservedDimension";
  if (UNIT_WORDS.has(key(name))) return "reservedUnit";
  const reserved = expressionNameError(name);
  if (reserved === "reservedFunction" || reserved === "reservedConstant") return reserved;
  const k = key(name);
  // A document from before conditions existed may have a parameter called "if": it keeps the name (and formulas still find it, see
  // expressions.ts), but no new one gets it.
  if (reserved === "reservedWord" && !doc.parameters.some((p) => p.id === exceptId && key(p.name) === k)) return reserved;
  if (doc.parameters.some((p) => p.id !== exceptId && key(p.name) === k)) return "duplicate";
  return null;
}

/** A bare number as typed: sign, digits with a "." or "," separator, optional exponent. */
const BARE_NUMBER = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * The text kept as the parameter's expression. A length typed without a unit meant the document unit at that moment; the
 * unit is written into the text, so the expression keeps its meaning when the document unit changes later ("40" typed in
 * a millimetre document stays "40 mm", it does not turn into 40 in). A unit the user typed is kept exactly as typed.
 * Angles are always degrees without a unit, so they need nothing added. A formula is kept as parseValueInput stored it (with the
 * unit written in wherever it was assumed).
 */
function expressionOf(text: string, kind: ValueKind, settings: HalfCubeDocument["settings"]): string {
  const trimmed = text.trim();
  if (kind === "length" && BARE_NUMBER.test(trimmed)) return `${trimmed} ${lengthUnitInfo(lengthUnitOf(settings)).label}`;
  return trimmed;
}

type Read = { ok: true; value: Parameter["value"]; expression: string } | Extract<ParameterResult, { field: "value" }>;

/** Reads the typed text for a parameter: a plain value or a formula over the names of the document (not the one being edited). */
function readValue(doc: HalfCubeDocument, text: string, kind: ValueKind, editing?: string): Read {
  const options = { settings: doc.settings, scope: documentScope(doc, editing), sign: "any" as const };
  const parsed = kind === "scalar" ? parseScalarInput(text, options) : parseValueInput(text, { ...options, kind });
  if (!parsed.ok) {
    return {
      ok: false,
      field: "value",
      error: parsed.error,
      text,
      ...(parsed.unit !== undefined ? { unit: parsed.unit } : {}),
      ...(parsed.expression !== undefined ? { expression: parsed.expression } : {}),
    };
  }
  // The value of a parameter carries no formula of its own: the text is Parameter.expression.
  const value: Parameter["value"] = { value: parsed.value.value, unit: kind === "scalar" ? "number" : kind === "angle" ? "deg" : "mm" };
  return { ok: true, value, expression: parsed.value.expression ?? expressionOf(text, kind, doc.settings) };
}

/**
 * The kind a new parameter gets when nobody says: an angle when the text names an angle unit, a plain number when the text is a formula that can
 * only be one ("Width / Cube") or a condition that chooses between numbers without a unit ("if(Width >= 200 mm; 2; 1)": most likely a count),
 * else a length. Any other number without a unit stays a length in the document unit, as it always was.
 */
export function inferParameterKind(doc: HalfCubeDocument, text: string): ValueKind {
  if (parseQuantity(text, "length").ok) return "length";
  if (parseQuantity(text, "angle").ok) return "angle";
  if (!readValue(doc, text, "scalar").ok) return "length";
  return /(?<![\p{L}\p{N}_])if\s*\(/iu.test(text) || !readValue(doc, text, "length").ok ? "scalar" : "length";
}

/**
 * Adds a parameter. text is what the user typed for the value; a number without a unit means the document unit. kind
 * decides whether it is a length (mm), an angle (deg) or a plain number (scalar); default length. The name is trimmed.
 */
export function addParameter(store: DocumentStore, nameInput: string, text: string, kind: ValueKind = "length"): ParameterResult {
  const doc = store.getSnapshot();
  const name = nameInput.trim();
  const nameError = parameterNameError(doc, name);
  if (nameError) return { ok: false, field: "name", error: nameError, name };
  const read = readValue(doc, text, kind);
  if (!read.ok) return read;
  const parameter: Parameter = { id: store.newId("q"), name, value: read.value, expression: read.expression };
  store.commit((d) => ({ ...d, parameters: [...d.parameters, parameter] }));
  return { ok: true, parameter };
}

/**
 * Renames a parameter. Renaming to the same name (also in another case) is allowed; renaming to the same text is no change. The
 * formulas that use the name are changed with it, in the same undo step.
 */
export function renameParameter(store: DocumentStore, id: string, nameInput: string): ParameterResult {
  const doc = store.getSnapshot();
  const current = doc.parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const name = nameInput.trim();
  const nameError = parameterNameError(doc, name, id);
  if (nameError) return { ok: false, field: "name", error: nameError, name };
  if (name === current.name) return { ok: true, parameter: current };
  const parameter: Parameter = { ...current, name };
  store.commit((d) => {
    const renamed = renameInFormulas(d, current.name, name);
    return { ...renamed, parameters: renamed.parameters.map((p) => (p.id === id ? parameter : p)) };
  });
  return { ok: true, parameter };
}

/** Sets the value from typed text (a number or a formula). The parameter keeps its kind (a length stays a length, an angle an angle, a number a number). */
export function setParameterValue(store: DocumentStore, id: string, text: string): ParameterResult {
  const doc = store.getSnapshot();
  const current = doc.parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const read = readValue(doc, text, parameterKind(current), parameterSlotId(id));
  if (!read.ok) return read;
  // The same value and the same text is no change: nothing is committed and no undo step is made (as the parameter dialog does it).
  if (read.value.value === current.value.value && read.value.unit === current.value.unit && read.expression === current.expression) return { ok: true, parameter: current };
  const parameter: Parameter = { ...current, value: read.value, expression: read.expression };
  const next: HalfCubeDocument = { ...doc, parameters: doc.parameters.map((p) => (p.id === id ? parameter : p)) };
  // Everything that follows the parameter is calculated in the same commit; when one of them cannot follow, nothing changes.
  const settled = settleExpressions(next, (kind) => store.newId(kind));
  if (!settled.ok) return { ok: false, field: "value", error: "refused", text, refusal: { kind: "invalid", problems: settled.problems } };
  // What the formulas give must also be a valid document (a pattern count of 1, a count that leaves no copy): refused here with a reason, so
  // the store never sees it (its check would throw).
  const refusal = documentRefusal(doc, settled.doc);
  if (refusal) return { ok: false, field: "value", error: "refused", text, refusal };
  store.commit(settled.doc);
  return { ok: true, parameter };
}

/** Removes a parameter, unless a formula uses it (then nothing changes and the result says which values use it). */
export function removeParameter(store: DocumentStore, id: string): RemoveResult {
  const doc = store.getSnapshot();
  const current = doc.parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const refusal = removalRefusal(doc, [parameterSlotId(id)]);
  if (refusal) return { ok: false, field: "id", error: "inUse", id, refusal };
  store.commit((d) => ({ ...d, parameters: d.parameters.filter((p) => p.id !== id) }));
  return { ok: true };
}

// ---- the note and the favourite mark of a parameter (the parameter dialog); neither is ever part of a formula

export type ParameterNoteResult =
  | { ok: true; parameter: Parameter }
  /** chars: how many characters the note has (code points, as the engine counts them); max: the most allowed. */
  | { ok: false; field: "comment"; error: "tooLong"; chars: number; max: number }
  | { ok: false; field: "id"; error: "notFound"; id: string };

/** How many characters a note has: Unicode code points, so an emoji counts once (the engine counts the same way). */
export const commentLength = (text: string): number => Array.from(text).length;

/**
 * Sets the note of a parameter. The text is kept as typed; a note of only white space is removed (the document never stores ""). A note
 * of more than MAX_PARAMETER_COMMENT_CHARS characters is refused and nothing changes. The same text is no change and no undo step.
 */
export function setParameterComment(store: DocumentStore, id: string, text: string): ParameterNoteResult {
  const current = store.getSnapshot().parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const chars = commentLength(text);
  if (chars > MAX_PARAMETER_COMMENT_CHARS) return { ok: false, field: "comment", error: "tooLong", chars, max: MAX_PARAMETER_COMMENT_CHARS };
  const next = text.trim() === "" ? undefined : text;
  if (next === current.comment) return { ok: true, parameter: current };
  const { comment: _old, ...rest } = current;
  const parameter: Parameter = next === undefined ? rest : { ...rest, comment: next };
  store.commit((d) => ({ ...d, parameters: d.parameters.map((p) => (p.id === id ? parameter : p)) }));
  return { ok: true, parameter };
}

/** Marks a parameter as a favourite or takes the mark away (the document stores `favorite: true` or nothing). */
export function setParameterFavorite(store: DocumentStore, id: string, favorite: boolean): ParameterNoteResult {
  const current = store.getSnapshot().parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  if ((current.favorite === true) === favorite) return { ok: true, parameter: current };
  const { favorite: _old, ...rest } = current;
  const parameter: Parameter = favorite ? { ...rest, favorite: true } : rest;
  store.commit((d) => ({ ...d, parameters: d.parameters.map((p) => (p.id === id ? parameter : p)) }));
  return { ok: true, parameter };
}
