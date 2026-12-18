// Plural forms of the translated languages. German and English tell one from many by two keys in the code ("stepsOne", "steps"). A language with more
// forms (Russian: 1 шаг, 2 шага, 5 шагов) writes the forms in its data file instead, in the place of any text that carries a number:
//
//   "steps": { "$plural": "count", "one": "{count} шаг", "few": "{count} шага", "many": "{count} шагов", "other": "{count} шага" }
//
// "$plural" names the placeholder that decides; the other keys are the plural categories of the language (CLDR, as Intl.PluralRules gives them).
// A text that depends on no number stays a plain text.
import type { MessageParams } from "./types.ts";

export const PLURAL_KEY = "$plural";

export type PluralText = { readonly [PLURAL_KEY]: string } & Readonly<Record<string, string>>;

export const PLURAL_CATEGORIES: readonly Intl.LDMLPluralRule[] = ["zero", "one", "two", "few", "many", "other"];

/** A group with "$plural" is a text with plural forms, not a group of texts. */
export const isPluralNode = (node: unknown): node is Record<string, unknown> => typeof node === "object" && node !== null && !Array.isArray(node) && PLURAL_KEY in node;

/** Whether the node can be used at run time: it names a placeholder and has at least the form "other", and every entry is a text. */
export function isPluralText(node: unknown): node is PluralText {
  return isPluralNode(node) && Object.values(node).every((v) => typeof v === "string" && v !== "") && "other" in node;
}

/** The plural categories a language uses for whole numbers up to 999 ("one", "few", "many" in Russian; "one", "other" in Italian), in CLDR order. */
export function integerCategories(locale: string): Intl.LDMLPluralRule[] {
  const rules = new Intl.PluralRules(locale);
  const seen = new Set<Intl.LDMLPluralRule>();
  for (let n = 0; n < 1000; n++) seen.add(rules.select(n));
  return PLURAL_CATEGORIES.filter((c) => seen.has(c));
}

/** The number a parameter stands for; a text is read back the way the language writes numbers ("1.234" in Italian is 1234). NaN when it is none. */
export function pluralNumber(value: string | number | undefined, locale: string): number {
  if (typeof value === "number") return value;
  if (value === undefined) return Number.NaN;
  const parts = new Intl.NumberFormat(locale, { useGrouping: "always" }).formatToParts(12345.6);
  const group = parts.find((p) => p.type === "group")?.value ?? "";
  const decimal = parts.find((p) => p.type === "decimal")?.value ?? ".";
  const bare = value.replace(/[\s\u00a0\u202f]/g, "").replace("−", "-");
  const plain = (group.trim() === "" ? bare : bare.replaceAll(group, "")).replace(decimal, ".");
  return plain === "" ? Number.NaN : Number(plain);
}

const rulesOf = new Map<string, Intl.PluralRules>();

/** The form of a plural text for the parameters of a message; "other" where the number is missing or the language's form is not written. */
export function pluralForm(text: PluralText, params: MessageParams | undefined, locale: string): string {
  const n = pluralNumber(params?.[text[PLURAL_KEY]], locale);
  let rules = rulesOf.get(locale);
  if (!rules) rulesOf.set(locale, (rules = new Intl.PluralRules(locale)));
  const form = Number.isNaN(n) ? undefined : text[rules.select(n)];
  return form ?? text["other"]!;
}
