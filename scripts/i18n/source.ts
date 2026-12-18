// The texts a translation has to cover, read from the files on disk: the catalogue of the window (app/src/i18n/de and en), the names of the material
// library and the texts of the setup. German is the source, English goes along as the second reading and as what a missing text falls back to.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { withPieces, type Pieces } from "../../app/src/i18n/merge.ts";
import type { ContentLanguage } from "../../app/src/i18n/registry.ts";
import type { CoreMessages } from "../../app/src/i18n/types.ts";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const translationsDir = join(repoRoot, "translations");

export interface SourceText {
  de: string;
  en: string;
}

/** Every text by its full key ("steps.extrude.title", "library.materials.pla", "setup.install.windowTitle"), in the order of the German files. */
export type SourceTexts = ReadonlyMap<string, SourceText>;

/** The areas whose groups have a file of their own (steps/extrude.json); every other area is one file (sketch.json). */
const SPLIT_AREAS: ReadonlySet<string> = new Set(["main", "steps"]);

/** The data file of a language a key belongs in, relative to translations/<id>/. Only the key decides, so two people never meet in one file by accident. */
export function fileOfKey(key: string): string {
  const [area = "", group = "", ...rest] = key.split(".");
  if (!SPLIT_AREAS.has(area)) return `${area}.json`;
  // A text that stands directly in a split area has no group.
  return rest.length === 0 ? `${area}/general.json` : `${area}/${group}.json`;
}

type Tree = { [key: string]: string | Tree };

/** All texts of a tree by their dotted key. */
export function flatten(node: unknown, prefix: string, into: Map<string, string>): Map<string, string> {
  if (typeof node === "string") into.set(prefix, node);
  else if (typeof node === "object" && node !== null) for (const [key, value] of Object.entries(node)) flatten(value, prefix === "" ? key : `${prefix}.${key}`, into);
  return into;
}

async function folder(dir: string): Promise<Record<string, unknown>> {
  const found: Record<string, unknown> = {};
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".ts")).sort()) {
    const file = join(dir, name);
    found[relative(repoRoot, file).replaceAll("\\", "/")] = ((await import(pathToFileURL(file).href)) as { default: unknown }).default;
  }
  return found;
}

async function catalogue(language: ContentLanguage): Promise<unknown> {
  const dir = join(repoRoot, "app", "src", "i18n");
  const core = (await import(pathToFileURL(join(dir, `${language}.ts`)).href)) as Record<ContentLanguage, CoreMessages>;
  const pieces: Pieces = {
    steps: await folder(join(dir, language)),
    sketch: await folder(join(dir, language, "sketch")),
    main: await folder(join(dir, language, "main")),
    commands: await folder(join(dir, language, "commands")),
    problem: await folder(join(dir, language, "problem")),
  };
  return withPieces(core[language], pieces);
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

async function textsOf(language: ContentLanguage): Promise<Map<string, string>> {
  const out = flatten(await catalogue(language), "", new Map());
  flatten(library(language), "library", out);
  return flatten(json(join(repoRoot, "installer", "setup", "Localization", `${language}.json`)), "setup", out);
}

export async function readSource(): Promise<SourceTexts> {
  const [de, en] = await Promise.all([textsOf("de"), textsOf("en")]);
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
