// Where the text files lie: translations/<id>/<area>.json, and which of them a key belongs in.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const translationsDir = join(repoRoot, "translations");

/** The areas whose groups have a file of their own (steps/extrude.json); every other area is one file (sketch.json). */
const SPLIT_AREAS: ReadonlySet<string> = new Set(["main", "steps"]);

/** The data file of a language a key belongs in, relative to translations/<id>/. Only the key decides, so two people never meet in one file by accident. */
export function fileOfKey(key: string): string {
  const [area = "", group = "", ...rest] = key.split(".");
  if (!SPLIT_AREAS.has(area)) return `${area}.json`;
  // A text that stands directly in a split area has no group.
  return rest.length === 0 ? `${area}/general.json` : `${area}/${group}.json`;
}
