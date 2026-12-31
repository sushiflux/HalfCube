// The data files of a translation on disk: translations/<id>/<area>.json, each holding its texts under their full path, and language.json, which says
// whether the translation is finished.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isPluralNode } from "../../app/src/i18n/plural.ts";
import { fileOfKey, translationsDir } from "./places.ts";
import type { SourceTexts } from "./source.ts";

/** Key of a data file that lists the texts which read like the English or the German ones on purpose ("Expression", "Masse"). */
export const SAME_KEY = "$same";

/** A translated text: one text, or the plural forms of one ("$plural" names the number). */
export type Translation = string | Record<string, unknown>;

export interface DataFile {
  /** Relative to translations/<id>/, with forward slashes. */
  name: string;
  /** Every text by its full key. Something that is neither a text nor plural forms stands here as it is, for the check to name. */
  texts: Map<string, unknown>;
  same: string[];
  /** Why the file could not be used as a whole, or a key that stands in it twice. */
  problems: string[];
}

/** Keys that stand twice in one object of a JSON text: JSON.parse silently keeps the last, so a text somebody wrote would be lost. */
export function duplicateKeys(text: string): string[] {
  const out: string[] = [];
  const open: { keys: Set<string> | null; path: string[]; last: string }[] = [];
  const token = /"(?:[^"\\]|\\.)*"|[{}[\]:,]/g;
  let previous = "";
  let pending = "";
  for (const [part] of text.matchAll(token)) {
    const top = open.at(-1);
    if (part === "{" || part === "[") open.push({ keys: part === "{" ? new Set() : null, path: top ? [...top.path, top.last] : [], last: "" });
    else if (part === "}" || part === "]") open.pop();
    else if (part === ":" && top?.keys) {
      const key = JSON.parse(pending) as string;
      if (top.keys.has(key)) out.push([...top.path, key].filter((p) => p !== "").join("."));
      top.keys.add(key);
      top.last = key;
    } else if (part.startsWith('"') && (previous === "{" || previous === ",")) pending = part;
    previous = part;
  }
  return out;
}

function collect(node: unknown, prefix: string, into: Map<string, unknown>): void {
  if (typeof node !== "object" || node === null || Array.isArray(node) || isPluralNode(node)) into.set(prefix, node);
  else for (const [key, value] of Object.entries(node)) collect(value, prefix === "" ? key : `${prefix}.${key}`, into);
}

export function parseDataFile(name: string, text: string): DataFile {
  const file: DataFile = { name, texts: new Map(), same: [], problems: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    file.problems.push(`is no valid JSON: ${(error as Error).message}`);
    return file;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    file.problems.push("has to hold an object of texts.");
    return file;
  }
  for (const key of duplicateKeys(text)) file.problems.push(`has the key "${key}" twice.`);
  const { [SAME_KEY]: same, ...texts } = raw as Record<string, unknown>;
  if (Array.isArray(same) && same.every((k) => typeof k === "string")) file.same = same;
  else if (same !== undefined) file.problems.push(`"${SAME_KEY}" has to be a list of keys.`);
  if (Object.keys(texts).length > 0) collect(texts, "", file.texts);
  return file;
}

const folderOf = (language: string): string => join(translationsDir, language);

/** Every data file of a language except language.json. */
export function readDataFiles(language: string, dir: string = folderOf(language)): DataFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".json") && name !== "language.json")
    .sort()
    .map((name) => parseDataFile(name, readFileSync(join(dir, name), "utf8")));
}

/** What language.json says: whether the translators call the translation finished. */
export function readComplete(language: string): { complete: boolean; problem?: string } {
  const file = join(folderOf(language), "language.json");
  if (!existsSync(file)) return { complete: false, problem: "language.json is missing." };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    if (typeof raw["complete"] === "boolean" && Object.keys(raw).length === 1) return { complete: raw["complete"] };
  } catch {
    // Said below: the file has exactly one form.
  }
  return { complete: false, problem: 'language.json has to be { "complete": true } or { "complete": false }.' };
}

/** What a translator has to know about a text or a whole group and cannot see from the words: translations/notes.json, a key to its note. */
export type Notes = Readonly<Record<string, string>>;
export const NOTES_FILE = "notes.json";

export function readNotes(dir: string = translationsDir): Notes {
  const file = join(dir, NOTES_FILE);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Notes) : {};
}

/** The notes that hold for a text: those of the groups around it, the widest first, and its own. */
export function noteOf(key: string, notes: Notes): string | undefined {
  const parts = key.split(".");
  const found = parts.flatMap((_, i) => {
    const at = parts.slice(0, i + 1).join(".");
    return Object.hasOwn(notes, at) ? [notes[at]] : [];
  });
  return found.length > 0 ? found.join(" ") : undefined;
}

/** The text of a data file: the texts under their full path, in the order of the German source, and the list of those meant to read like the source. */
export function formatDataFile(texts: ReadonlyMap<string, unknown>, same: readonly string[], source: SourceTexts): string {
  const order = new Map([...source.keys()].map((key, i) => [key, i]));
  const rank = (key: string): number => order.get(key) ?? Number.MAX_SAFE_INTEGER;
  const root: Record<string, unknown> = {};
  for (const key of [...texts.keys()].sort((a, b) => rank(a) - rank(b))) {
    const parts = key.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>;
    node[parts.at(-1)!] = texts.get(key);
  }
  const listed = [...new Set(same)].filter((key) => texts.has(key)).sort((a, b) => rank(a) - rank(b));
  const json = JSON.stringify(listed.length > 0 ? { [SAME_KEY]: listed, ...root } : root, null, 2);
  // A soft hyphen is invisible in an editor, so it stays written out; JSON.stringify leaves it as the character itself.
  return `${json.replaceAll("\u00AD", "\\u00ad")}\n`;
}

/** Puts translated texts into the files they belong in, next to what is there. Returns the files written. */
export function putTexts(language: string, texts: ReadonlyMap<string, Translation>, same: readonly string[], source: SourceTexts): string[] {
  const byFile = new Map<string, string[]>();
  for (const key of texts.keys()) byFile.set(fileOfKey(key), [...(byFile.get(fileOfKey(key)) ?? []), key]);
  for (const [name, keys] of byFile) {
    const path = join(folderOf(language), name);
    const now = existsSync(path) ? parseDataFile(name, readFileSync(path, "utf8")) : undefined;
    if (now && now.problems.length > 0) throw new Error(`translations/${language}/${name} ${now.problems[0]} Nothing was written.`);
    const merged = new Map(now?.texts);
    for (const key of keys) merged.set(key, texts.get(key));
    // A text that was written anew is the same as English only when it is said again.
    const kept = (now?.same ?? []).filter((key) => !texts.has(key));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, formatDataFile(merged, [...kept, ...same.filter((key) => keys.includes(key))], source));
  }
  return [...byFile.keys()].sort();
}
