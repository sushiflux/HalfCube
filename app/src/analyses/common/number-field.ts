// A number typed in the properties of an analysis entry: read on every keystroke, held to the limits of its setting, and shown in the unit of the document.
// The settings are plain numbers in mm or degrees (no formulas), so the field is too. Pure functions.
import { angleNumberText, lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { deg, formatQuantity, mm, parseQuantity } from "../../document/quantity.ts";
import type { DocumentSettings } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { quantityErrorText } from "../../model/texts.ts";

export interface NumberRule {
  /** length: mm, shown and read in the unit of the document; angle: degrees; count: a whole number. */
  readonly kind: "length" | "angle" | "count";
  readonly min: number;
  readonly max: number;
}

export interface NumberWorld {
  readonly settings: DocumentSettings;
  readonly decimalComma: boolean;
}

export type NumberRead = { ok: true; value: number } | { ok: false; message: string };

/** The unit behind the field ("mm", "°"); empty for a count. */
export const numberUnit = (rule: NumberRule, settings: DocumentSettings): string => (rule.kind === "length" ? unitLabelOf(settings) : rule.kind === "angle" ? "°" : "");

/** The text of a value in the field, without its unit. */
export function numberText(rule: NumberRule, value: number, { settings, decimalComma }: NumberWorld): string {
  if (rule.kind === "length") return lengthNumberText(value, settings, decimalComma);
  return rule.kind === "angle" ? angleNumberText(value, settings, decimalComma) : String(value);
}

/** The text with its unit, as a message names a value. */
function named(rule: NumberRule, value: number, { settings, decimalComma }: NumberWorld): string {
  return rule.kind === "count" ? String(value) : formatQuantity(rule.kind === "length" ? mm(value) : deg(value), decimalComma, settings);
}

/** Reads a typed number: its value in mm, degrees or pieces, or the message that says exactly what is wrong. */
export function readNumber(t: Translate, rule: NumberRule, text: string, world: NumberWorld): NumberRead {
  let value: number;
  if (rule.kind === "count") {
    if (!/^[+-]?\d+$/.test(text.trim())) return { ok: false, message: t(text.trim() === "" ? "rules.required" : "main.analysis.notWhole") };
    value = Number(text);
  } else {
    const parsed = parseQuantity(text, rule.kind, { settings: world.settings });
    if (!parsed.ok) return { ok: false, message: quantityErrorText(t, parsed, rule.kind, world.decimalComma) };
    value = parsed.value.value;
  }
  if (value < rule.min || value > rule.max) return { ok: false, message: t("rules.outOfRange", { value: named(rule, value, world), min: named(rule, rule.min, world), max: named(rule, rule.max, world) }) };
  return { ok: true, value };
}
