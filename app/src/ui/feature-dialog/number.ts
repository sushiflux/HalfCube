// What a number field of the dialog frame reads its text with, and the words for what is wrong with it. Pure, so the frame, the step's
// command and the tests read a text the same way.
import type { ValueKind } from "../../document/expressions.ts";
import { readFieldText, type FieldRead, type ValueNames } from "../value-field-model.ts";
import type { NumberFieldSpec } from "./types.ts";

/** The kind of value a field type holds: a length, an angle, or a plain number (a count, a ratio). */
export const valueKindOf = (type: NumberFieldSpec["type"]): ValueKind => (type === "length" ? "length" : type === "angle" ? "angle" : "scalar");

/** The names and rules of a field for the value field, or undefined for a plain number field. */
export function fieldNames(spec: Pick<NumberFieldSpec, "type" | "names">): ValueNames | undefined {
  return spec.names ? { ...spec.names, kind: valueKindOf(spec.type) } : undefined;
}

/**
 * What is wrong with the text of a field, in words, or null while it reads fine (or is empty: an untouched field stays calm). `describe` turns
 * the parse error into the sentence (the model's quantityErrorText with the language), so the message goes to the dialog's two lines.
 */
export function fieldProblem(spec: Pick<NumberFieldSpec, "type" | "names" | "value">, describe: (error: Extract<FieldRead, { state: "error" }>["error"]) => string): string | null {
  const names = fieldNames(spec);
  if (!names) return null;
  const read = readFieldText(spec.value, names);
  return read.state === "error" ? describe(read.error) : null;
}
