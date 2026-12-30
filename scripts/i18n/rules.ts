// The rules a translated text is checked by. An error keeps the language out of the program; a hint is something a person should look at, because a
// rule cannot know whether it is meant.
import { integerCategories, isPluralNode, PLURAL_CATEGORIES, PLURAL_KEY } from "../../app/src/i18n/plural.ts";
import { SAME_KEY, type DataFile } from "./files.ts";
import { fileOfKey, type SourceText, type SourceTexts } from "./source.ts";

export type Kind = "file" | "missing" | "superfluous" | "shape" | "placeholder" | "plural" | "untranslated" | "kept" | "characters" | "spaces" | "length" | "ending" | "glossary";

export interface Finding {
  level: "error" | "hint";
  kind: Kind;
  file: string;
  key: string;
  message: string;
}

export interface RuleContext {
  source: SourceTexts;
  locale: string;
  /** The characters of the program's font; a letter outside of it would be drawn in another font. */
  glyphs: ReadonlySet<number>;
  productName: string;
  /** The agreed word of a term by the key it is taken from (docs/uebersetzung/glossar.<id>.md). */
  glossary?: ReadonlyMap<string, string>;
}

const names = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].flatMap((m) => m[1] ?? []))].sort();
const inBraces = (list: readonly string[]): string => list.map((n) => `{${n}}`).join(", ");

/** Keys whose text is a sign that follows from the language and is no matter of choice. */
const DECIMAL_SIGN: ReadonlySet<string> = new Set(["expression.decimalSign", "setup.common.decimalSign"]);

/** The placeholders that carry how many there are of something. */
const COUNT_NAMES: ReadonlySet<string> = new Set(["count", "n"]);

/**
 * The placeholder a text counts with, when the sentence bends with the number: the German source has a text of its own for exactly one beside it
 * ("stepsOne" beside "steps", "failedOne" beside "failedMany"). Undefined for every other text.
 */
export function countedBy(key: string, source: SourceTexts): string | undefined {
  const counter = names(source.get(key)?.de ?? "").find((n) => COUNT_NAMES.has(n));
  if (counter === undefined || key.endsWith("One")) return undefined;
  const stem = key.replace(/(Many|More|Some)$/, "");
  return source.has(`${stem}One`) || source.has(`${key}One`) ? counter : undefined;
}

/** Parts of a text no language changes: error codes, words of the formula language with their bracket, file endings, web addresses and the heart the setup draws. */
function keptParts({ de, en }: SourceText): string[] {
  const found = (text: string): string[] => text.match(/\bHC-[A-Z]+-\d+\b|\b[a-z][a-z0-9]*\((?=[^)\s])|(?<![\w.])\.[a-z][a-z0-9]{2,5}\b|https?:\/\/\S+|\b[\w-]+\.(?:com|org|de)\/[\w/-]+|♥/g) ?? [];
  const english = new Set(found(en));
  return [...new Set(found(de))].filter((part) => english.has(part));
}

/** How long a text may get against the German one before somebody should look at its place on the screen; short words grow the most. */
export function lengthLimit(germanLength: number): number {
  if (germanLength <= 10) return germanLength + 8;
  if (germanLength <= 25) return Math.round(germanLength * 1.6);
  return Math.round(germanLength * 1.45);
}

const letters = (text: string): string => text.replace(/\{\w+\}/g, "");
const hasWord = (text: string): boolean => /\p{L}{4,}/u.test(letters(text));

interface Text {
  source: SourceText;
  text: string;
  /** Placeholders this form may leave out: the number, in a form that stands for exactly one number. */
  optional?: string;
}

function textFindings({ source, text, optional }: Text, context: RuleContext, report: (level: Finding["level"], kind: Kind, message: string) => void): void {
  if (text.trim() === "") {
    if (source.de.trim() !== "" && source.en.trim() !== "") report("error", "missing", "is empty.");
    return;
  }
  const wanted = names(source.de);
  const has = names(text);
  const lacking = wanted.filter((n) => !has.includes(n) && n !== optional);
  const unknown = has.filter((n) => !wanted.includes(n));
  if (lacking.length > 0) report("error", "placeholder", `lacks ${inBraces(lacking)}.`);
  if (unknown.length > 0) report("error", "placeholder", `has ${inBraces(unknown)}, which the source does not have.`);
  if (/[{}]/.test(text.replace(/\{\w+\}/g, ""))) report("error", "placeholder", "has a brace that belongs to no placeholder.");
  // A web address that stays as it is may carry the name; everywhere else it comes from the placeholder.
  const ownWords = keptParts(source).reduce((rest, part) => rest.replaceAll(part, ""), text);
  if (ownWords.includes(context.productName)) report("error", "placeholder", `writes the product name; it has to be {product}.`);

  for (const part of keptParts(source)) if (!text.includes(part)) report("error", "kept", `lacks "${part}", which stays as it is in every language.`);

  const known = new Set(source.de + source.en);
  const strange = [...new Set(letters(text))].filter((c) => !known.has(c) && !/\s/.test(c) && !context.glyphs.has(c.codePointAt(0)!));
  if (strange.length > 0) report("error", "characters", `has characters the program's font does not have: ${strange.map((c) => `${c} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")})`).join(", ")}.`);

  const edge = (t: string): string => `${/^\s/.test(t)}${/\s$/.test(t)}`;
  if (edge(text) !== edge(source.de)) report("error", "spaces", "does not start and end with a space like the source.");
  if (/ {2,}/.test(text) && !/ {2,}/.test(source.de)) report("error", "spaces", "has two spaces in a row.");

  // An ordinary space there lets a line break tear the sign from its word.
  if (context.locale.startsWith("fr") && / [:;?!»]|« /.test(text)) report("error", "spaces", "needs a no-break space (U+00A0) before : ; ? ! and inside « ».");

  const end = (t: string): string => /(…|\.\.\.|[.:?!])$/.exec(t.trim())?.[1]?.replace("...", "…") ?? "";
  if (end(text) !== end(source.de) && end(text) !== end(source.en)) report("hint", "ending", `ends with "${end(text) || "no sign"}", the source with "${end(source.de) || "no sign"}".`);

  const length = letters(text).length;
  const german = letters(source.de).length;
  if (length > lengthLimit(german) && length > lengthLimit(letters(source.en).length)) report("hint", "length", `is ${length} characters long, the German text ${german}.`);
  else if (german >= 40 && length < german * 0.45) report("hint", "length", `is only ${length} characters long, the German text ${german}. Is something missing?`);
}

/** The forms of a plural text; every one is checked like a text of its own. */
function pluralFindings(key: string, source: SourceText, node: Record<string, unknown>, context: RuleContext, report: (level: Finding["level"], kind: Kind, message: string) => void): void {
  if (key.startsWith("setup.")) return report("error", "plural", "has plural forms; the setup cannot use them. Word the text so it fits every number.");
  const counter = node[PLURAL_KEY];
  if (typeof counter !== "string" || !names(source.de).includes(counter)) report("error", "plural", `"${PLURAL_KEY}" has to name a placeholder of the source (${inBraces(names(source.de)) || "it has none"}), without braces.`);
  const needed = [...new Set<string>([...integerCategories(context.locale), "other"])];
  const possible: readonly string[] = new Intl.PluralRules(context.locale).resolvedOptions().pluralCategories;
  const forms = Object.keys(node).filter((name) => name !== PLURAL_KEY);
  const lacking = needed.filter((name) => !forms.includes(name));
  const unknown = forms.filter((name) => !possible.includes(name));
  if (lacking.length > 0) report("error", "plural", `lacks the form${lacking.length > 1 ? "s" : ""} ${lacking.join(", ")}; the language needs ${needed.join(", ")}.`);
  if (unknown.length > 0) report("error", "plural", `has ${unknown.join(", ")}, which is no plural form of the language${unknown.some((n) => (PLURAL_CATEGORIES as readonly string[]).includes(n)) ? "" : " and no plural category at all"}.`);
  const rules = new Intl.PluralRules(context.locale);
  for (const name of forms) {
    const text = node[name];
    if (typeof text !== "string" || text.trim() === "") {
      report("error", "plural", `the form ${name} is no text.`);
      continue;
    }
    // "one" of Italian stands for 1 only, so "Un passo" needs no number; "one" of Russian also stands for 21.
    let covers = 0;
    for (let n = 0; n < 1000 && covers < 2; n++) if (rules.select(n) === name) covers++;
    textFindings({ source, text, ...(covers === 1 && typeof counter === "string" ? { optional: counter } : {}) }, context, (level, kind, message) => report(level, kind, `the form ${name} ${message}`));
  }
}

/** Everything that is wrong with the data files of a language, and what a person should look at. `only`: the files to look at (all when absent). */
export function checkTexts(files: readonly DataFile[], context: RuleContext, only?: ReadonlySet<string>): Finding[] {
  const out: Finding[] = [];
  const { source } = context;
  const expected = new Set([...source.keys()].map(fileOfKey));
  const seen = new Set<string>();
  const decimal = new Intl.NumberFormat(context.locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".";
  const bends = integerCategories(context.locale).length > 2;

  for (const file of files) {
    if (only && !only.has(file.name)) continue;
    const add = (level: Finding["level"], kind: Kind, key: string, message: string): number => out.push({ level, kind, file: file.name, key, message });
    for (const problem of file.problems) add("error", "file", "", problem);
    if (!expected.has(file.name)) add("error", "file", "", "is no file of a translation; the names follow the keys (steps/extrude.json holds steps.extrude.*).");
    for (const key of file.same) {
      const text = file.texts.get(key);
      if (text === undefined) add("error", "file", key, `stands in "${SAME_KEY}" but not in the file.`);
      else if (text !== source.get(key)?.en && text !== source.get(key)?.de) add("error", "file", key, `stands in "${SAME_KEY}" but is neither the English nor the German text.`);
    }
    for (const [key, value] of file.texts) {
      const report = (level: Finding["level"], kind: Kind, message: string): number => add(level, kind, key, message);
      const texts = source.get(key);
      if (!texts) {
        report("error", "superfluous", "is no key of the source.");
        continue;
      }
      if (fileOfKey(key) !== file.name) report("error", "file", `belongs in ${fileOfKey(key)}.`);
      if (seen.has(key)) report("error", "file", "stands in two files.");
      seen.add(key);
      if (DECIMAL_SIGN.has(key)) {
        if (value !== decimal) report("error", "kept", `has to be "${decimal}", the decimal sign of the language.`);
        continue;
      }
      if (isPluralNode(value)) {
        pluralFindings(key, texts, value, context, report);
        continue;
      }
      if (typeof value !== "string") {
        report("error", "shape", "is neither a text nor a set of plural forms.");
        continue;
      }
      textFindings({ source: texts, text: value }, context, report);
      const counter = countedBy(key, source);
      if (bends && counter !== undefined && !key.startsWith("setup.")) report("error", "plural", `needs plural forms by {${counter}}: the language has more than one of them for numbers above one.`);
      else if (bends && names(value).includes("count") && !key.endsWith("One") && !key.startsWith("setup.")) report("hint", "plural", "has a {count} and no plural forms. Does it read right with 1, 2 and 5?");
      if (texts.de !== texts.en && hasWord(value) && !file.same.includes(key)) {
        if (value === texts.en) report("error", "untranslated", `is the English text. If it reads the same in the language, put the key into "${SAME_KEY}".`);
        else if (value === texts.de) report("error", "untranslated", `is the German text. If it reads the same in the language, put the key into "${SAME_KEY}"; never take a worse word to get past this.`);
      }
      const term = context.glossary?.get(key);
      if (term !== undefined && term !== value) report("hint", "glossary", `is "${value}", the glossary says "${term}".`);
    }
  }
  for (const key of source.keys()) {
    const file = fileOfKey(key);
    if (!seen.has(key) && (!only || only.has(file))) out.push({ level: "error", kind: "missing", file, key, message: "is not translated." });
  }
  return out;
}
