// The example parts of the demo. They are kept as readable documents with German names (examples/*.json) and become ordinary project files in German or
// English when one is opened (the English words: examples.en.json). A chunk of its own, loaded with the first example.
import { currentVersion } from "../version.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { packPlain } from "../files/plain-pack.ts";
import english from "./examples.en.json" with { type: "json" };
import bracket from "./examples/bracket.json" with { type: "json" };
import housing from "./examples/housing.json" with { type: "json" };
import shelf from "./examples/shelf.json" with { type: "json" };
import type { ExampleId } from "./files.ts";
import type { DemoLanguage } from "./texts.ts";

const DOCUMENTS: Readonly<Record<ExampleId, unknown>> = { bracket, housing, shelf };

/** Names that formulas use too: replaced as whole words in names and formulas. */
const PARAMETERS: Readonly<Record<string, string>> = english.parameters;

/** Names and comments that are replaced as a whole. */
const TEXTS: Readonly<Record<string, string>> = english.texts;

const PARAMETER_WORD = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${Object.keys(PARAMETERS).join("|")})(?![\\p{L}\\p{N}_])`, "gu");
const inFormula = (text: string): string => text.replace(PARAMETER_WORD, (word) => PARAMETERS[word] ?? word);

function toEnglish(key: string, text: string): string {
  if (/expression/i.test(key)) return inFormula(text);
  if (key !== "name" && key !== "comment") return text;
  const whole = TEXTS[text] ?? PARAMETERS[text];
  if (whole === undefined) throw new Error(`app/src/demo/examples.en.json: no English text for "${text}".`);
  return whole;
}

const translated = (value: unknown, key = ""): unknown => {
  if (typeof value === "string") return toEnglish(key, value);
  if (Array.isArray(value)) return value.map((v) => translated(v));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translated(v, k)]));
  return value;
};

export const exampleDocument = (id: ExampleId, language: DemoLanguage): HalfCubeDocument =>
  (language === "de" ? DOCUMENTS[id] : translated(DOCUMENTS[id])) as HalfCubeDocument;

/** The example as the bytes of a project file, so it takes the same way into the program as every file. */
export async function examplePacked(id: ExampleId, language: DemoLanguage): Promise<Uint8Array> {
  const bytes = await packPlain(exampleDocument(id, language), currentVersion().id);
  if (!bytes) throw new Error(`The example "${id}" is too large to be packed.`);
  return bytes;
}
