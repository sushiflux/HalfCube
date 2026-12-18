// Checks the translations against the German source.
//
//   npm run check:translations                                  every language: a table, and what is wrong with the finished ones
//   npm run check:translations -- --lang it                     everything that is wrong with one language
//   npm run check:translations -- --lang it --area steps/hole   one data file of it (repeatable; "sketch", "main/keys")
//   npm run check:translations -- --lang it --hints             the hints too: length, sentence end, glossary
//   npm run check:translations -- --write                       writes translations/offered.generated.json, the list of languages to choose from
//
// Exit code 1: a finished language has an error, the list is out of date, or (with --lang) the language or area has an error.
import { languageArg, fontCharacters, offeredText, readOffered, translatedLanguages, verdictOf, writeOffered } from "./languages.ts";
import type { Finding, Kind } from "./rules.ts";
import { filesOfSource, readSource, wordsOf } from "./source.ts";

const args = process.argv.slice(2);
const valuesOf = (name: string): string[] => args.flatMap((a, i) => (a === name ? [args[i + 1] ?? ""] : []));
const withHints = args.includes("--hints");
/** A language that has barely begun lacks thousands of texts; they are counted, not listed. */
const LISTED = 60;

const COLUMNS: readonly (readonly [string, (f: Finding) => boolean])[] = [
  ["missing", (f) => f.kind === "missing"],
  ["superfluous", (f) => f.kind === "superfluous"],
  ["placeholder", (f) => f.kind === "placeholder"],
  ["plural", (f) => f.kind === "plural" && f.level === "error"],
  ["untranslated", (f) => f.kind === "untranslated"],
  ["other", (f) => f.level === "error" && !(["missing", "superfluous", "placeholder", "plural", "untranslated"] satisfies Kind[] as Kind[]).includes(f.kind)],
  ["length", (f) => f.kind === "length"],
  ["hints", (f) => f.level === "hint"],
];

function list(findings: readonly Finding[]): void {
  const missing = findings.filter((f) => f.kind === "missing");
  for (const f of findings.filter((x) => x.kind !== "missing" || missing.length <= LISTED)) {
    if (f.level === "hint" && !withHints) continue;
    console.log(`  ${f.level === "hint" ? "hint " : "ERROR"} ${f.file}${f.key === "" ? "" : `  ${f.key}`}: ${f.message}`);
  }
  if (missing.length > LISTED) {
    const byFile = new Map<string, number>();
    for (const f of missing) byFile.set(f.file, (byFile.get(f.file) ?? 0) + 1);
    console.log(`  ERROR ${missing.length} texts are not translated: ${[...byFile].map(([file, n]) => `${file} ${n}`).join(", ")}`);
  }
  const hints = findings.filter((f) => f.level === "hint").length;
  if (hints > 0 && !withHints) console.log(`  ${hints} hints (--hints lists them)`);
}

async function run(): Promise<number> {
  const source = await readSource();
  const files = filesOfSource(source);
  const asked = valuesOf("--lang").map(languageArg);
  const areas = valuesOf("--area").map((a) => `${a.replace(/\.json$/, "")}.json`);
  for (const area of areas) if (!files.has(area)) throw new Error(`There is no area "${area}". There are: ${[...files.keys()].join(", ")}`);
  if (areas.length > 0 && asked.length === 0) throw new Error("--area goes with --lang.");
  const glyphs = fontCharacters();
  const verdicts = (asked.length > 0 ? asked : translatedLanguages).map((id) => verdictOf(id, source, glyphs, areas.length > 0 ? new Set(areas) : undefined));

  const words = [...source.values()].reduce((sum, t) => sum + wordsOf(t.de), 0);
  console.log(`Source: ${source.size} texts, ${words} German words, ${files.size} files per language.\n`);
  console.log(["language", "finished", "offered", ...COLUMNS.map(([name]) => name)].map((c) => c.padEnd(14)).join(""));
  for (const v of verdicts) {
    const cells = [v.language, v.complete ? "yes" : "no", areas.length > 0 ? "-" : v.ready ? "yes" : "no", ...COLUMNS.map(([, is]) => String(v.findings.filter(is).length))];
    console.log(cells.map((c) => c.padEnd(14)).join(""));
  }

  let failed = false;
  for (const v of verdicts) {
    const errors = v.findings.some((f) => f.level === "error");
    if (asked.length === 0 && !v.complete) continue;
    if (errors) failed = true;
    if (v.findings.length > 0) console.log(`\n${v.language}:`);
    list(v.findings);
  }
  if (asked.length === 0) {
    const next = offeredText(verdicts);
    if (args.includes("--write")) {
      writeOffered(next);
      console.log(`\nLanguages to choose from: ${next.trim()}`);
    } else if (readOffered() !== next) {
      console.error('\ntranslations/offered.generated.json is out of date; run "npm run check:translations -- --write".');
      failed = true;
    }
  }
  return failed ? 1 : 0;
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
