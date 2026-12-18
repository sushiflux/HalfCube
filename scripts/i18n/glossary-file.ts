// The glossary of a language (docs/uebersetzung/glossar.<id>.md): the terms of the program in German and English, taken from the interface itself, and the
// agreed word of the language. Generated; only the last two columns are written by people and are kept.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { languageInfo, type Language } from "../../app/src/i18n/registry.ts";
import { GLOSSARY_TERMS } from "./glossary-terms.ts";
import { repoRoot, type SourceTexts } from "./source.ts";

export const glossaryPath = (language: Language): string => join(repoRoot, "docs", "uebersetzung", `glossar.${language}.md`);

interface Row {
  word: string;
  note: string;
}

const cell = (text: string): string => text.replaceAll("\u00AD", "").replaceAll("|", "\\|").trim();

/** What people wrote into a glossary, by the term's id. */
function readRows(text: string): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const line of text.split("\n")) {
    const cells = line.split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
    const id = /^`([\w.-]+)`$/.exec(cells[1] ?? "")?.[1];
    if (id !== undefined) out.set(id, { word: cells[4] ?? "", note: cells[5] ?? "" });
  }
  return out;
}

/** The agreed words by the key of the interface text they stand for; a term without a word yet is left out. */
export function readGlossary(language: Language): Map<string, string> {
  const path = glossaryPath(language);
  const rows = existsSync(path) ? readRows(readFileSync(path, "utf8")) : new Map<string, Row>();
  return new Map([...rows].filter(([, row]) => row.word !== "").map(([id, row]) => [id, row.word]));
}

export function renderGlossary(language: Language, source: SourceTexts, now: string): string {
  const rows = readRows(now);
  const { name } = languageInfo[language];
  const lines = [
    `# Glossar ${name} · Glossary ${name}`,
    "",
    `Die Fachbegriffe des Programms. Deutsch und Englisch kommen aus der Oberfläche und werden erzeugt (\`npm run translations:glossary\`); nur die Spalten „${name}“ und „Notiz“ werden von Hand ausgefüllt und bleiben erhalten. Zuerst dieses Glossar ausfüllen, dann übersetzen: Anleitung in [README.md](README.md).`,
    "",
    `The terms of the program. German and English come from the interface and are generated (\`npm run translations:glossary\`); only the columns "${name}" and "Notiz" (note) are written by hand and are kept. Fill in this glossary first, then translate: instructions in [README.md](README.md).`,
  ];
  for (const { title, keys } of GLOSSARY_TERMS) {
    lines.push("", `## ${title}`, "", `| Schlüssel · Key | Deutsch | English | ${name} | Notiz |`, "|---|---|---|---|---|");
    for (const key of keys) {
      const texts = source.get(key);
      if (!texts) throw new Error(`The glossary names "${key}", which is no text of the program (scripts/i18n/glossary-terms.ts).`);
      const row = rows.get(key);
      lines.push(`| \`${key}\` | ${cell(texts.de)} | ${cell(texts.en)} | ${cell(row?.word ?? "")} | ${cell(row?.note ?? "")} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Writes the glossary of a language again, or says whether it would change. */
export function updateGlossary(language: Language, source: SourceTexts, check: boolean): boolean {
  const path = glossaryPath(language);
  const now = existsSync(path) ? readFileSync(path, "utf8").replaceAll("\r\n", "\n") : "";
  const next = renderGlossary(language, source, now);
  if (!check && next !== now) writeFileSync(path, next);
  return next !== now;
}
