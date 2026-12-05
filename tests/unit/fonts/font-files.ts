// Registers the two shipped fonts from their files on disk (the program loads them through their asset URLs, fonts/load.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerFont, type TextFont } from "../../../app/src/fonts/outline.ts";

const folder = join(import.meta.dirname, "../../../app/src/assets/fonts");

export const FONT_FILES: Readonly<Record<TextFont, string>> = { Geist: "Geist-Variable.woff2", "Geist Mono": "GeistMono-Variable.woff2" };

export function registerShippedFonts(): void {
  for (const [name, file] of Object.entries(FONT_FILES)) registerFont(name as TextFont, new Uint8Array(readFileSync(join(folder, file))));
}
