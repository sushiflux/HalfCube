// The few texts only the demo has, in German and English (texts.de.json, texts.en.json). Every other language gets the English ones, like all texts that exist in
// two languages only. {product} in a text is the product name.
import { branding } from "../branding.ts";
import de from "./texts.de.json" with { type: "json" };
import enFile from "./texts.en.json" with { type: "json" };

// The annotation makes a text that is missing in English a type error.
const en: typeof de = enFile;

export type DemoTextKey = keyof typeof de;
export type DemoLanguage = "de" | "en";

export const demoLanguageOf = (tag: string): DemoLanguage => (/^de\b/i.test(tag) ? "de" : "en");

/** The language the window shows now (the app writes it on <html lang>). */
export const demoLanguage = (): DemoLanguage => demoLanguageOf(document.documentElement.lang);

export const demoText = (key: DemoTextKey, language: DemoLanguage = demoLanguage()): string => (language === "de" ? de : en)[key].replaceAll("{product}", branding.name);
