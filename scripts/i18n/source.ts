// The texts a translation has to cover, read from the files on disk: the catalogue of the window (translations/de and en), the names of the material
// library. The texts of the setup are a file of the catalogue (setup.json) like any other. German is the source, English goes along as the second reading and as what a missing text falls back to.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ContentLanguage } from "../../app/src/i18n/registry.ts";
import { readDataFiles } from "./files.ts";
import { fileOfKey, repoRoot } from "./places.ts";

export { fileOfKey, repoRoot, translationsDir } from "./places.ts";

export interface SourceText {
  de: string;
  en: string;
}

/** Every text by its full key ("steps.extrude.title", "library.materials.pla", "setup.install.windowTitle"), in the order of the German files. */
export type SourceTexts = ReadonlyMap<string, SourceText>;

type Tree = { [key: string]: string | Tree };

/** All texts of a tree by their dotted key. */
export function flatten(node: unknown, prefix: string, into: Map<string, string>): Map<string, string> {
  if (typeof node === "string") into.set(prefix, node);
  else if (typeof node === "object" && node !== null) for (const [key, value] of Object.entries(node)) flatten(value, prefix === "" ? key : `${prefix}.${key}`, into);
  return into;
}

/** The texts of the data files (the window's and the setup's), in the order of the files and of the keys in them. */
function catalogue(language: ContentLanguage): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of readDataFiles(language)) {
    const name = `translations/${language}/${file.name}`;
    if (file.problems.length > 0) throw new Error(`${name} ${file.problems[0]}`);
    for (const [key, text] of file.texts) {
      if (typeof text !== "string") throw new Error(`${name}: ${key} is no text.`);
      out.set(key, text);
    }
  }
  return out;
}

const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

interface LibraryFile {
  materials: { key: string; name: SourceText }[];
  appearances: { key: string; name: SourceText }[];
}

function library(language: ContentLanguage): Tree {
  const file = json(join(repoRoot, "app", "src", "materials", "library.json")) as LibraryFile;
  const names = (entries: LibraryFile["materials"]): Tree => Object.fromEntries(entries.map((e) => [e.key, e.name[language]]));
  return { materials: names(file.materials), appearances: names(file.appearances) };
}

function textsOf(language: ContentLanguage): Map<string, string> {
  const out = catalogue(language);
  return flatten(library(language), "library", out);
}

export function readSource(): SourceTexts {
  const [de, en] = [textsOf("de"), textsOf("en")];
  const out = new Map<string, SourceText>();
  for (const [key, text] of de) {
    const english = en.get(key);
    if (english === undefined) throw new Error(`"${key}" has no English text.`);
    out.set(key, { de: text, en: english });
  }
  return out;
}

/** The files a complete translation has, with the keys of each in source order. */
export function filesOfSource(source: SourceTexts): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const key of source.keys()) {
    const file = fileOfKey(key);
    const keys = out.get(file);
    if (keys) keys.push(key);
    else out.set(file, [key]);
  }
  return out;
}

export const wordsOf = (text: string): number => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
