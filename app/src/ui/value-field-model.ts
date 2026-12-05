// What a value field makes of its text when it knows the names of the document: live, on every keystroke. Pure, so the field, the
// dialog frame around it and the tests read the text the same way.
import { parseScalarInput, parseValueInput, type NameScope } from "../document/expression-input.ts";
import { formatQuantity, type QuantityParse } from "../document/quantity.ts";
import type { ValueKind } from "../document/expressions.ts";
import type { DocumentSettings } from "../document/types.ts";

/** The names and rules a value field reads its text with. Without it a field is a plain number field, as it always was. */
export interface ValueNames {
  /** What the field holds. */
  kind: ValueKind;
  /** The names of the document a formula may use (documentScope). Absent: no names. */
  scope?: NameScope | undefined;
  /** The document settings: the unit a number without a unit means and the decimals of the quiet value. */
  settings?: DocumentSettings | undefined;
  /** "positive": > 0, "nonZero": any sign but not 0. Default any. */
  sign?: "positive" | "nonZero" | "any" | undefined;
  /** German decimal comma in the quiet value. */
  decimalComma?: boolean | undefined;
}

export type FieldRead =
  /** Nothing typed: the field stays calm. */
  | { state: "empty" }
  /** formula: the text is a formula (not a plain number); result: its value as the document shows it ("24 mm", "30°", "3"). */
  | { state: "ok"; formula: boolean; result: string }
  | { state: "error"; error: Extract<QuantityParse, { ok: false }> };

/** Reads the text of a field. Never throws. */
export function readFieldText(text: string, names: ValueNames): FieldRead {
  if (text.trim() === "") return { state: "empty" };
  const options = {
    ...(names.settings ? { settings: names.settings } : {}),
    ...(names.scope ? { scope: names.scope } : {}),
    ...(names.sign ? { sign: names.sign } : {}),
    ...(names.decimalComma !== undefined ? { decimalComma: names.decimalComma } : {}),
  };
  if (names.kind === "scalar") {
    const r = parseScalarInput(text, options);
    if (!r.ok) return { state: "error", error: r };
    return { state: "ok", formula: r.value.expression !== undefined, result: String(Number(r.value.value.toPrecision(12))).replace(".", names.decimalComma ? "," : ".") };
  }
  const r = parseValueInput(text, { kind: names.kind, ...options });
  if (!r.ok) return { state: "error", error: r };
  const formula = r.value.expression !== undefined;
  return { state: "ok", formula, result: formula ? formatQuantity(r.value, names.decimalComma ?? false, names.settings) : "" };
}
