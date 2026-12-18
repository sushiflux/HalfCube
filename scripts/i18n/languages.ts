// What the checks of all languages share: the list of languages, the characters of the program's font and the verdict on one language.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { create } from "fontkit";
import { branding } from "../../app/src/branding.ts";
import { isContentLanguage, isLanguage, languages, localeOf, type Language } from "../../app/src/i18n/registry.ts";
import { readComplete, readDataFiles } from "./files.ts";
import { readGlossary } from "./glossary-file.ts";
import { checkTexts, type Finding, type RuleContext } from "./rules.ts";
import { repoRoot, translationsDir, type SourceTexts } from "./source.ts";

export const translatedLanguages: readonly Language[] = languages.filter((id) => !isContentLanguage(id));

/** The characters of the font the window is written in (app/src/assets/fonts). */
export function fontCharacters(): ReadonlySet<number> {
  const font = create(readFileSync(join(repoRoot, "app", "src", "assets", "fonts", "Geist-Variable.woff2")));
  return new Set((font as unknown as { characterSet: number[] }).characterSet);
}

export function contextOf(language: Language, source: SourceTexts, glyphs: ReadonlySet<number>): RuleContext {
  return { source, locale: localeOf(language), glyphs, productName: branding.name, glossary: readGlossary(language) };
}

export interface Verdict {
  language: Language;
  /** The translators call it finished (language.json). */
  complete: boolean;
  findings: Finding[];
  /** Finished and without an error: the program offers it. */
  ready: boolean;
}

export function verdictOf(language: Language, source: SourceTexts, glyphs: ReadonlySet<number>, only?: ReadonlySet<string>): Verdict {
  const { complete, problem } = readComplete(language);
  const findings: Finding[] = problem === undefined ? [] : [{ level: "error", kind: "file", file: "language.json", key: "", message: problem }];
  findings.push(...checkTexts(readDataFiles(language), contextOf(language, source, glyphs), only));
  return { language, complete, findings, ready: complete && !findings.some((f) => f.level === "error") };
}

const offeredFile = join(translationsDir, "offered.generated.json");

/** The list the program and the setup read: German, English and every translation that is finished and passes the check. */
export const offeredText = (verdicts: readonly Verdict[]): string => {
  const ready = new Set(verdicts.filter((v) => v.ready).map((v) => v.language));
  return `${JSON.stringify(languages.filter((id) => isContentLanguage(id) || ready.has(id))).replaceAll(",", ", ")}\n`;
};
export const readOffered = (): string => readFileSync(offeredFile, "utf8");
export const writeOffered = (text: string): void => writeFileSync(offeredFile, text);

/** The language an argument names; an unknown one ends the script with what there is. */
export function languageArg(id: string | undefined): Language {
  if (isLanguage(id) && !isContentLanguage(id)) return id;
  throw new Error(`"${id ?? ""}" is no translated language. There are: ${translatedLanguages.join(", ")} (translations/languages.json).`);
}
