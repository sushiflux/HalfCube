// Named parameters of a document: the scaffold roadmap 2.4 builds on (formulas, parameter table). Format 1 holds only
// plain quantities: Parameter.expression is the text the user typed ("40 mm", "1.5 in") and Parameter.value what that text
// means in mm or degrees. Calculating ("2*3 mm") and referencing a parameter from a dimension are not part of this yet.
// Every change is exactly one store commit, so one undo step. The functions return a result instead of throwing for
// what a user can type wrong; the UI translates the codes. No UI here.
import { parseQuantity, type QuantityErrorCode, type QuantityKind } from "./quantity.ts";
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
  | "reservedUnit"; // mm, in, deg ...: would be ambiguous in a later formula ("2 in")

export type ParameterResult =
  | { ok: true; parameter: Parameter }
  | { ok: false; field: "name"; error: ParameterNameError; name: string }
  | { ok: false; field: "value"; error: QuantityErrorCode; text: string; unit?: string }
  | { ok: false; field: "id"; error: "notFound"; id: string };

export type RemoveResult = { ok: true } | { ok: false; field: "id"; error: "notFound"; id: string };

// Letters (also German umlauts) are allowed, but no spaces or operators, so a name can stand in a formula later.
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
  const k = key(name);
  if (doc.parameters.some((p) => p.id !== exceptId && key(p.name) === k)) return "duplicate";
  return null;
}

/** A bare number as typed: sign, digits with a "." or "," separator, optional exponent. */
const BARE_NUMBER = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * The text kept as the parameter's expression. A length typed without a unit meant the document unit at that moment; the
 * unit is written into the text, so the expression keeps its meaning when the document unit changes later ("40" typed in
 * a millimetre document stays "40 mm", it does not turn into 40 in). A unit the user typed is kept exactly as typed.
 * Angles are always degrees without a unit, so they need nothing added.
 */
function expressionOf(text: string, kind: QuantityKind, settings: HalfCubeDocument["settings"]): string {
  const trimmed = text.trim();
  if (kind === "length" && BARE_NUMBER.test(trimmed)) return `${trimmed} ${lengthUnitInfo(lengthUnitOf(settings)).label}`;
  return trimmed;
}

const kindOf = (p: Pick<Parameter, "value">): QuantityKind => (p.value.unit === "deg" ? "angle" : "length");

/**
 * Adds a parameter. text is what the user typed for the value; a number without a unit means the document unit. kind
 * decides whether it is a length (mm) or an angle (deg); default length. The name is trimmed.
 */
export function addParameter(store: DocumentStore, nameInput: string, text: string, kind: QuantityKind = "length"): ParameterResult {
  const doc = store.getSnapshot();
  const name = nameInput.trim();
  const nameError = parameterNameError(doc, name);
  if (nameError) return { ok: false, field: "name", error: nameError, name };
  const parsed = parseQuantity(text, kind, { settings: doc.settings });
  if (!parsed.ok) return { ok: false, field: "value", error: parsed.error, text, ...(parsed.unit !== undefined ? { unit: parsed.unit } : {}) };
  const parameter: Parameter = { id: store.newId("q"), name, value: parsed.value, expression: expressionOf(text, kind, doc.settings) };
  store.commit((d) => ({ ...d, parameters: [...d.parameters, parameter] }));
  return { ok: true, parameter };
}

/** Renames a parameter. Renaming to the same name (also in another case) is allowed; renaming to the same text is no change. */
export function renameParameter(store: DocumentStore, id: string, nameInput: string): ParameterResult {
  const doc = store.getSnapshot();
  const current = doc.parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const name = nameInput.trim();
  const nameError = parameterNameError(doc, name, id);
  if (nameError) return { ok: false, field: "name", error: nameError, name };
  if (name === current.name) return { ok: true, parameter: current };
  const parameter: Parameter = { ...current, name };
  store.commit((d) => ({ ...d, parameters: d.parameters.map((p) => (p.id === id ? parameter : p)) }));
  return { ok: true, parameter };
}

/** Sets the value from typed text. The parameter keeps its kind (a length stays a length, an angle an angle). */
export function setParameterValue(store: DocumentStore, id: string, text: string): ParameterResult {
  const doc = store.getSnapshot();
  const current = doc.parameters.find((p) => p.id === id);
  if (!current) return { ok: false, field: "id", error: "notFound", id };
  const kind = kindOf(current);
  const parsed = parseQuantity(text, kind, { settings: doc.settings });
  if (!parsed.ok) return { ok: false, field: "value", error: parsed.error, text, ...(parsed.unit !== undefined ? { unit: parsed.unit } : {}) };
  const parameter: Parameter = { ...current, value: parsed.value, expression: expressionOf(text, kind, doc.settings) };
  store.commit((d) => ({ ...d, parameters: d.parameters.map((p) => (p.id === id ? parameter : p)) }));
  return { ok: true, parameter };
}

/** Removes a parameter. Nothing refers to parameters yet (formulas come with roadmap 2.4); then removing must check references. */
export function removeParameter(store: DocumentStore, id: string): RemoveResult {
  if (!store.getSnapshot().parameters.some((p) => p.id === id)) return { ok: false, field: "id", error: "notFound", id };
  store.commit((d) => ({ ...d, parameters: d.parameters.filter((p) => p.id !== id) }));
  return { ok: true };
}
