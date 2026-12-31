// The work of a translator, without touching the nested data files by hand.
//
//   npm run translations:work -- --lang it --area steps/hole     writes what is still to do: _build/i18n/work/it/steps.hole.json
//   npm run translations:work -- --lang it --area steps/hole --all   the same with the texts that are translated already
//   npm run translations:apply -- --lang it <file> [<file> ...]   puts finished texts into translations/it/
//
// The work file is a list of { key, de, en, ... }; "note" is what translations/notes.json says about the text or the groups around it. The finished file
// is a plain object: { "<key>": "<text>", ... }; a text with plural forms is an object ({ "$plural": "count", "one": "...", ... }), and
// "$same": ["<key>", ...] names the texts that read like the English or German ones on purpose.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { integerCategories, PLURAL_KEY } from "../../app/src/i18n/plural.ts";
import { localeOf } from "../../app/src/i18n/registry.ts";
import { noteOf, parseDataFile, putTexts, readDataFiles, readNotes, SAME_KEY, type Translation } from "./files.ts";
import { languageArg } from "./languages.ts";
import { countedBy, lengthLimit } from "./rules.ts";
import { filesOfSource, readSource, repoRoot, wordsOf } from "./source.ts";

const [command, ...args] = process.argv.slice(2);
const FLAGS_WITH_VALUE = new Set(["--lang", "--area"]);
const valuesOf = (name: string): string[] => args.flatMap((a, i) => (a === name ? [args[i + 1] ?? ""] : []));
const rest = args.filter((a, i) => !a.startsWith("--") && !FLAGS_WITH_VALUE.has(args[i - 1] ?? ""));

function work(): void {
  const language = languageArg(valuesOf("--lang")[0]);
  const source = readSource();
  const files = filesOfSource(source);
  const notes = readNotes();
  const areas = valuesOf("--area").map((a) => `${a.replace(/\.json$/, "")}.json`);
  for (const area of areas) if (!files.has(area)) throw new Error(`There is no area "${area}". There are: ${[...files.keys()].join(", ")}`);
  const have = new Map(readDataFiles(language).flatMap((f) => [...f.texts]));
  const forms = [...new Set<string>([...integerCategories(localeOf(language)), "other"])];
  for (const [file, keys] of files) {
    if (areas.length > 0 && !areas.includes(file)) continue;
    const open = args.includes("--all") ? keys : keys.filter((key) => !have.has(key));
    if (open.length === 0) {
      console.log(`${file}: nothing to do`);
      continue;
    }
    const entries = open.map((key) => {
      const { de, en } = source.get(key)!;
      const note = noteOf(key, notes);
      const counter = key.startsWith("setup.") ? undefined : countedBy(key, source);
      return {
        key,
        de,
        en,
        ...(note !== undefined ? { note } : {}),
        ...(have.has(key) ? { now: have.get(key) } : {}),
        ...(forms.length > 2 && counter !== undefined ? { plural: { [PLURAL_KEY]: counter, forms } } : {}),
        maxLength: Math.max(lengthLimit(de.length), lengthLimit(en.length)),
      };
    });
    const path = join(repoRoot, "_build", "i18n", "work", language, file.replaceAll("/", "."));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(entries, null, 1)}\n`);
    console.log(`${relative(repoRoot, path).replaceAll("\\", "/")}: ${open.length} texts, ${open.reduce((n, key) => n + wordsOf(source.get(key)!.de), 0)} German words`);
  }
}

function apply(): void {
  const language = languageArg(valuesOf("--lang")[0]);
  if (rest.length === 0) throw new Error("Name the files with the finished texts.");
  const source = readSource();
  for (const path of rest) {
    // Read like a data file: flat keys with dots come out as the same full keys, and a key that stands twice is named.
    const file = parseDataFile(path, readFileSync(path, "utf8"));
    if (file.problems.length > 0) throw new Error(`${path} ${file.problems[0]}`);
    const unknown = [...file.texts.keys()].filter((key) => !source.has(key));
    if (unknown.length > 0) throw new Error(`${path} has keys the source does not have: ${unknown.slice(0, 10).join(", ")}${unknown.length > 10 ? ` and ${unknown.length - 10} more` : ""}. Nothing was written.`);
    const stray = file.same.filter((key) => !file.texts.has(key));
    if (stray.length > 0) throw new Error(`${path} names keys in "${SAME_KEY}" that it has no text for: ${stray.join(", ")}. Nothing was written.`);
    const written = putTexts(language, file.texts as Map<string, Translation>, file.same, source);
    console.log(`${file.texts.size} texts -> ${written.map((name) => `translations/${language}/${name}`).join(", ")}`);
  }
}

try {
  if (command === "work") work();
  else if (command === "apply") apply();
  else throw new Error('Say "work" or "apply".');
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
