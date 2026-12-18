// Renders the public feature overview (Markdown, German and English) from docs/funktionen/funktionen.json.
// The validation and the language-specific key names come from app/src/features/data.ts, so there is no second copy.
import { keyCaps, type FeatureCatalogue, type FeatureItem } from "../../app/src/features/data.ts";
import { branding } from "../../app/src/branding.ts";
import type { ContentLanguage as Language } from "../../app/src/i18n/registry.ts";

interface Texts {
  title: string;
  intro: string;
  other: string;
  otherFile: string;
}

const texts: Record<Language, Texts> = {
  de: {
    title: `Was ${branding.name} kann`,
    intro:
      `Der Stand der aktuellen Vorabversion: was ${branding.name} heute wirklich kann. Diese Datei wird aus ${"`funktionen.json`"} erzeugt und nicht von Hand bearbeitet.`,
    other: "English version",
    otherFile: "FEATURES.md",
  },
  en: {
    title: `What ${branding.name} can do`,
    intro:
      `The state of the current pre-release: what ${branding.name} can really do today. This file is generated from ${"`funktionen.json`"} and is not edited by hand.`,
    other: "Deutsche Fassung",
    otherFile: "FUNKTIONEN.md",
  },
};

/** The file name of the overview in a language. */
export const featuresFileName: Record<Language, string> = { de: "FUNKTIONEN.md", en: "FEATURES.md" };

function renderItem(item: FeatureItem, language: Language, depth: number): string[] {
  const indent = "  ".repeat(depth);
  let line = `${indent}- ${item.title[language]}`;
  if (item.note) line += ` – ${item.note[language]}`;
  if (item.key) line += ` (${keyCaps(item.key, language).map((cap) => `<kbd>${cap}</kbd>`).join(", ")})`;
  const lines = [line];
  for (const child of item.items ?? []) lines.push(...renderItem(child, language, depth + 1));
  return lines;
}

/** The Markdown file of one language; ends with a single newline. */
export function renderFeatures(catalogue: FeatureCatalogue, language: Language): string {
  const t = texts[language];
  const out = [`# ${t.title}`, "", `[${t.other}](${t.otherFile})`, "", t.intro, ""];
  for (const area of catalogue.areas) {
    out.push(`## ${area.title[language]}`, "", area.summary[language], "");
    for (const item of area.items) out.push(...renderItem(item, language, 0));
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
