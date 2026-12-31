// Checks the German and English text files against each other and writes the type of the text catalogue from the German ones.
//
//   node scripts/i18n/catalogue.ts             checks and writes app/src/i18n/messages.generated.ts
//   node scripts/i18n/catalogue.ts --check     checks only, and says whether the type file is current
//   --dir <folder>                             the folder with de/, en/ and notes.json (default: translations)
//   --out <file>                               the type file
//
// German is the source: its keys are the keys of the program. Exit code 1: something below does not fit; nothing is written then.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { branding } from "../../app/src/branding.ts";
import { duplicateKeys, NOTES_FILE, readDataFiles } from "./files.ts";
import { fileOfKey, repoRoot, translationsDir } from "./places.ts";

const LANGUAGES = ["de", "en"] as const;
type ContentLanguage = (typeof LANGUAGES)[number];

const WRITE_COMMAND = "npm run texts";
/** Texts that are empty on purpose: the English sentence around the heart has nothing after it. */
const EMPTY_ON_PURPOSE: Readonly<Record<ContentLanguage, ReadonlySet<string>>> = { de: new Set(), en: new Set(["credit.after"]) };
/** A web address may carry the product name. */
const WEB_ADDRESS = /https?:\/\/\S+|\b[\w-]+\.(?:com|org|de)\/[\w/-]+/g;
/** The setup is a program of its own; its texts are checked here and are no part of the window's catalogue. */
const NOT_IN_THE_WINDOW = "setup.";

export const defaultTypeFile = join(repoRoot, "app", "src", "i18n", "messages.generated.ts");

/** A path as the messages name it: from the repository root when it lies inside. */
function shown(path: string): string {
  const inside = relative(repoRoot, path);
  return (inside.startsWith("..") || isAbsolute(inside) ? path : inside).replaceAll("\\", "/");
}

interface Entry {
  file: string;
  value: unknown;
}

interface LanguageTexts {
  /** Every entry by its full key, in the order of the files. */
  entries: Map<string, Entry>;
  /** False when a folder or a file could not be read, so comparing the keys would only bury that under thousands of follow-ups. */
  readable: boolean;
}

/** Property names with a dot: the flat key would read like a path, but the program would not find the text there. */
function dottedNames(node: unknown, path: string, into: string[]): void {
  if (typeof node !== "object" || node === null) return;
  for (const [name, value] of Object.entries(node)) {
    const at = path === "" ? name : `${path}.${name}`;
    if (name.includes(".")) into.push(at);
    dottedNames(value, at, into);
  }
}

function readLanguage(dir: string, language: ContentLanguage, problems: string[]): LanguageTexts {
  const folder = join(dir, language);
  const out: LanguageTexts = { entries: new Map(), readable: true };
  const files = readDataFiles(language, folder);
  if (files.length === 0) {
    problems.push(`${shown(folder)} ${existsSync(folder) ? "holds no text file" : "does not exist"}.`);
    out.readable = false;
    return out;
  }
  for (const file of files) {
    const path = join(folder, file.name);
    const label = shown(path);
    for (const problem of file.problems) problems.push(`${label} ${problem}`);
    // A key twice leaves the file readable; anything else means its texts are not there.
    if (file.problems.some((p) => !p.startsWith("has the key"))) {
      out.readable = false;
      continue;
    }
    const source = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
    source.split("\n").forEach((line, index) => {
      if (line.includes("\u00ad")) problems.push(`${label}, line ${index + 1}, has an invisible soft hyphen; write it as \\u00ad.`);
    });
    const raw = JSON.parse(source) as Record<string, unknown>;
    if (Object.hasOwn(raw, "$same")) problems.push(`${label} has "$same", which only a translation has; every entry here is a text.`);
    const dotted: string[] = [];
    dottedNames(raw, "", dotted);
    for (const key of dotted) problems.push(`${label} has a dot in the name ${key}; every part of a key is a group of its own.`);
    for (const [key, value] of file.texts) {
      const other = out.entries.get(key);
      if (other) problems.push(`${label} has ${key}, which ${shown(join(folder, other.file))} has too.`);
      if (fileOfKey(key) !== file.name) problems.push(`${label} has ${key}, which belongs in ${shown(join(folder, fileOfKey(key)))}.`);
      out.entries.set(key, { file: file.name, value });
    }
  }
  for (const [key, { file }] of out.entries) {
    const parts = key.split(".");
    for (let i = 1; i < parts.length; i++) {
      const start = parts.slice(0, i).join(".");
      if (out.entries.has(start)) problems.push(`${shown(join(folder, file))} has ${key}, but ${start} is a text already; a key is a text or a group, not both.`);
    }
  }
  return out;
}

const placeholders = (text: string): string => {
  const names = [...new Set([...text.matchAll(/\{(\w+)\}/g)].flatMap((m) => m[1] ?? []))].filter((name) => name !== "product").sort();
  return names.length === 0 ? "none" : names.map((name) => `{${name}}`).join(", ");
};

function checkValues(dir: string, language: ContentLanguage, texts: LanguageTexts, productName: string, problems: string[]): void {
  // The name as it is shown, also inside a longer word, and its lowercase form as a word of its own.
  const lowercase = new RegExp(`(?<![\\w-])${productName.toLowerCase()}(?![\\w-])`);
  for (const [key, { file, value }] of texts.entries) {
    const label = shown(join(dir, language, file));
    if (typeof value !== "string") problems.push(`${label}: ${key} is no text.`);
    else if (value.trim() === "") {
      if (!EMPTY_ON_PURPOSE[language].has(key)) problems.push(`${label}: ${key} is empty.`);
    } else if (value.replace(WEB_ADDRESS, "").includes(productName) || lowercase.test(value.replace(WEB_ADDRESS, ""))) {
      problems.push(`${label}: ${key} writes the product name; it has to be {product}.`);
    }
  }
}

function compare(dir: string, german: LanguageTexts, english: LanguageTexts, problems: string[]): void {
  for (const [key, { value }] of german.entries) {
    const other = english.entries.get(key);
    if (!other) {
      problems.push(`${shown(join(dir, "en", fileOfKey(key)))} lacks ${key}.`);
      continue;
    }
    if (typeof value !== "string" || typeof other.value !== "string") continue;
    const wanted = placeholders(value);
    const has = placeholders(other.value);
    if (wanted !== has) problems.push(`${shown(join(dir, "en", other.file))}: ${key} has the placeholders ${has}, the German text ${wanted}.`);
  }
  for (const [key, { file }] of english.entries) {
    if (!german.entries.has(key)) problems.push(`${shown(join(dir, "en", file))} has ${key}, which ${shown(join(dir, "de"))} does not have.`);
  }
}

/** Notes for translators: one flat object, a key of a text or of a group to what it says about it. */
function checkNotes(dir: string, german: LanguageTexts, problems: string[]): void {
  const path = join(dir, NOTES_FILE);
  if (!existsSync(path)) return;
  const label = shown(path);
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  let notes: unknown;
  try {
    notes = JSON.parse(text);
  } catch (error) {
    problems.push(`${label} is no valid JSON: ${(error as Error).message}`);
    return;
  }
  if (typeof notes !== "object" || notes === null || Array.isArray(notes)) {
    problems.push(`${label} has to hold one object: a key to its note.`);
    return;
  }
  for (const key of duplicateKeys(text)) problems.push(`${label} has the key "${key}" twice.`);
  const known = new Set<string>();
  for (const key of german.entries.keys()) {
    const parts = key.split(".");
    for (let i = 1; i <= parts.length; i++) known.add(parts.slice(0, i).join("."));
  }
  for (const [key, note] of Object.entries(notes)) {
    if (!known.has(key)) problems.push(`${label} has a note for ${key}, which is no text and no group of ${shown(join(dir, "de"))}.`);
    if (typeof note !== "string" || note.trim() === "") problems.push(`${label}: the note for ${key} is no text.`);
  }
}

type Shape = Map<string, Shape>;

const propertyName = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

function renderShape(shape: Shape, indent: string): string {
  return [...shape]
    .map(([name, group]) => `${indent}${propertyName(name)}: ${group.size === 0 ? "string" : `{\n${renderShape(group, `${indent}  `)}${indent}}`};\n`)
    .join("");
}

/** The type of the catalogue: the keys and `string`, so it changes only when a key does. A type, not an interface, so it fits a Record. */
export function typesOf(keys: Iterable<string>): string {
  const root: Shape = new Map();
  for (const key of keys) {
    if (key.startsWith(NOT_IN_THE_WINDOW)) continue;
    let node = root;
    for (const part of key.split(".")) {
      let next = node.get(part);
      if (!next) node.set(part, (next = new Map()));
      node = next;
    }
  }
  return [
    `// Written by scripts/i18n/catalogue.ts from the German texts. Do not edit; change the texts and run "${WRITE_COMMAND}".\n`,
    "\n/** The shape of the catalogue of one language. */\n",
    `export type Messages = {\n${renderShape(root, "  ")}};\n`,
  ].join("");
}

export interface CatalogueCheck {
  /** One sentence each, naming the file and the key. */
  problems: string[];
  /** The type file for the German texts; undefined when a folder or file could not be read. */
  types: string | undefined;
  /** How many texts German has. */
  count: number;
}

export function checkCatalogue(dir: string, productName: string = branding.name): CatalogueCheck {
  const problems: string[] = [];
  const [german, english] = [readLanguage(dir, "de", problems), readLanguage(dir, "en", problems)];
  checkValues(dir, "de", german, productName, problems);
  checkValues(dir, "en", english, productName, problems);
  const readable = german.readable && english.readable;
  if (readable) compare(dir, german, english, problems);
  if (german.readable) checkNotes(dir, german, problems);
  return { problems, types: readable ? typesOf(german.entries.keys()) : undefined, count: german.entries.size };
}

function options(args: readonly string[]): { check: boolean; dir: string; out: string } {
  const out = { check: false, dir: translationsDir, out: defaultTypeFile };
  const rest = [...args];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    const value = arg === "--dir" || arg === "--out" ? rest.shift() : undefined;
    if (arg === "--check") out.check = true;
    else if (value !== undefined) out[arg === "--dir" ? "dir" : "out"] = resolve(value);
    // A misspelt "--check" must not end up writing.
    else throw new Error(`Unknown argument "${arg}". There are: --check, --dir <folder>, --out <file>.`);
  }
  return out;
}

/** Runs the script and returns its exit code. */
export function run(args: readonly string[]): number {
  const { check, dir, out } = options(args);
  const { problems, types, count } = checkCatalogue(dir);
  const current = existsSync(out) ? readFileSync(out, "utf8").replaceAll("\r\n", "\n") : undefined;
  if (check && types !== undefined && types !== current) problems.push(`${shown(out)} is out of date; run "${WRITE_COMMAND}".`);
  if (problems.length > 0 || types === undefined) {
    for (const problem of problems) console.error(problem);
    console.error(`${problems.length} problem${problems.length === 1 ? "" : "s"} in the German and English texts.`);
    return 1;
  }
  if (!check && types !== current) {
    writeFileSync(out, types);
    console.log(`Wrote ${shown(out)}.`);
  }
  console.log(`${count} texts, German and English fit together.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
