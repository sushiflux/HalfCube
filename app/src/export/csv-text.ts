// Small text tools for CSV exports: the separators the export dialog offers, the UTF-8 byte order mark and the bytes. Pure, so it runs in the unit
// tests. The separator itself is written by the source of the table (materials/bom-csv.ts), which quotes the fields it has to.
import { usesDecimalComma, type Language } from "../i18n/registry.ts";
import type { CsvSeparatorChar } from "../materials/bom-csv.ts";

export type CsvSeparator = "semicolon" | "comma" | "tab";

export const CSV_SEPARATORS: readonly CsvSeparator[] = ["semicolon", "comma", "tab"];

export const SEPARATOR_CHAR: Readonly<Record<CsvSeparator, CsvSeparatorChar>> = { semicolon: ";", comma: ",", tab: "\t" };

/** The separator a language starts with: a spreadsheet of a language with a decimal comma splits at the semicolon, an English one at the comma. */
export function defaultSeparator(language: Language): CsvSeparator {
  return usesDecimalComma(language) ? "semicolon" : "comma";
}

const BOM = "﻿";

/** The text with a UTF-8 byte order mark (so a spreadsheet reads the umlauts) or without one, whatever it had before. */
export function withBom(text: string, on: boolean): string {
  const bare = text.startsWith(BOM) ? text.slice(1) : text;
  return on ? BOM + bare : bare;
}

/** The bytes of a text as the export writes them: UTF-8. */
export const encodeText = (text: string): Uint8Array => new TextEncoder().encode(text);
