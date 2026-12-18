// The addresses of the manual files as the window asks for them. The main process serves the manual of each language under /handbuch/<language>/ of the window's own origin
// (desktop/src/manual-serve.ts), the dev server does the same; the addresses here are relative to that origin, so they work in both.
import { contentLanguage, type Language } from "../i18n/registry.ts";
import { helpPattern } from "../screens/main/url-state.ts";

/** The folder of the manual for a language: the English manual for every language but German. */
export const manualBase = (language: Language): string => `/handbuch/${contentLanguage(language)}`;

/**
 * The address of the manual page to put in the frame: in the embedded look (?embed=1), in the colour mode of the program, at a section when `anchor` is a
 * section id (anything else is left out, never passed on).
 */
export function manualFrameAddress({ language, anchor, theme }: { language: Language; anchor?: string; theme: "light" | "dark" }): string {
  const hash = anchor !== undefined && anchor.length <= 200 && helpPattern.test(anchor) ? `#${anchor}` : "";
  return `${manualBase(language)}/index.html?embed=1&theme=${theme}${hash}`;
}

/** The address of the list of the clips of a language (the names of the clip files without ".webm"); the program makes it from the manual folder and it is always there, empty without clips. */
export const clipIndexAddress = (language: Language): string => `${manualBase(language)}/clips/index.json`;

/** The address of the clip file of a tool (a file name like "line", see tool-help.ts), in the manual of a language. */
export const clipAddress = (language: Language, file: string): string => `${manualBase(language)}/clips/${file}.webm`;
