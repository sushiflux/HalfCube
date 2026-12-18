// The languages of the program. translations/languages.json is the list (the setup reads the same file): the id, the language's own name and the
// locale for numbers and dates. German and English are typed code in this folder; every other language is a folder of data files under
// translations/<id>/, which anybody can edit without touching code.
//
// A language is known when it is in the list, and offered when it is in translations/offered.generated.json: its files say they are complete and
// "npm run check:translations" found nothing wrong (the script writes the list). Only an offered language appears in the settings and in the
// setup or is chosen at the first start, so nobody meets a half-translated program.
import languagesFile from "../../../translations/languages.json" with { type: "json" };
import offeredFile from "../../../translations/offered.generated.json" with { type: "json" };

/** A language the program knows, by its id ("de", "it"). */
export type Language = keyof typeof languagesFile;

/** The languages written in code: German is the source of every text, English stands in for whatever another language lacks. */
export type ContentLanguage = "de" | "en";

export interface LanguageInfo {
  /** The language's own name, shown wherever a language is chosen. */
  name: string;
  /** BCP 47 tag for numbers, dates and sorting. */
  locale: string;
}

export const languageInfo: Readonly<Record<Language, LanguageInfo>> = languagesFile;

/** Every known language, in the order they are listed. */
export const languages: readonly Language[] = Object.keys(languagesFile) as Language[];

export const isLanguage = (value: unknown): value is Language => typeof value === "string" && Object.hasOwn(languagesFile, value);

/** The languages a user can choose. */
export const offeredLanguages: readonly Language[] = languages.filter((id) => (offeredFile as readonly string[]).includes(id));

export const isContentLanguage = (language: Language): language is ContentLanguage => language === "de" || language === "en";

/**
 * The language of what exists in German and English only: the manual with its clips, the changelogs, the feature overview, the notes on bundled
 * components and the head line of an exported parameter table. Every other language gets the English one.
 */
export const contentLanguage = (language: Language): ContentLanguage => (language === "de" ? "de" : "en");

export const localeOf = (language: Language): string => languageInfo[language].locale;

const decimalComma = new Map<Language, boolean>();

/** Whether the language writes 1,5 and not 1.5. Fields read both signs in every language; this is only about how a number is written. */
export function usesDecimalComma(language: Language): boolean {
  let comma = decimalComma.get(language);
  if (comma === undefined) {
    comma = new Intl.NumberFormat(localeOf(language)).formatToParts(1.5).some((p) => p.type === "decimal" && p.value === ",");
    decimalComma.set(language, comma);
  }
  return comma;
}
