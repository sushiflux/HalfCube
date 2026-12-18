// The parameter table as a CSV file: the user parameters written as name, unit, expression, comment and favourite, and a file of that shape (or of the
// shape other CAD programs write: Name, Unit, Expression, Value, Comments, Favorite) read back into records for the import (parameter-import.ts).
//
// Only the user parameters are written. The values of the model (dimensions of sketches, fields of steps) belong to their steps: they have no name, comment or
// favourite mark, their ids change when a step is deleted or rebuilt, and reading them into another part would rewrite its sketch dimensions without anyone
// asking. A file of named parameters can be carried to any part; a file of model values could not.
//
// The head line is written in German (Name;Einheit;Ausdruck;Kommentar;Favorit) or English and read in both whatever the language is, so a file travels between
// the two. Every other interface language writes the English words: the file is for exchange, and a word from a translation would be one the program cannot
// read back in another language. The separator is the one of the language (";" with a decimal comma, "," with a point) and is found again from the head line.
import { angleNumberText, lengthNumberText, unitLabelOf } from "../document/display.ts";
import type { ValueKind } from "../document/expressions.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { LENGTH_UNITS } from "../document/units.ts";
import { contentLanguage, usesDecimalComma, type ContentLanguage, type Language } from "../i18n/registry.ts";
import { defaultSeparator, encodeText, SEPARATOR_CHAR, type CsvSeparator } from "../export/csv-text.ts";
import { parseCsv, serializeCsv, unguardCell, type CsvParseError, type CsvSeparatorChar } from "./csv-table.ts";

/** The columns of the file, in the order they are written. */
export const PARAMETER_COLUMNS = ["name", "unit", "expression", "comment", "favorite"] as const;
export type ParameterColumn = (typeof PARAMETER_COLUMNS)[number];

const HEADS: Readonly<Record<ContentLanguage, Readonly<Record<ParameterColumn, string>>>> = {
  de: { name: "Name", unit: "Einheit", expression: "Ausdruck", comment: "Kommentar", favorite: "Favorit" },
  en: { name: "Name", unit: "Unit", expression: "Expression", comment: "Comment", favorite: "Favorite" },
};

/** The words for the favourite mark in a written file. */
const YES_NO: Readonly<Record<ContentLanguage, readonly [string, string]>> = { de: ["ja", "nein"], en: ["yes", "no"] };

/** The word of the unit column for a plain number: an empty cell says nothing about the kind (other programs leave it empty for lengths too). */
const NUMBER_WORD: Readonly<Record<ContentLanguage, string>> = { de: "Zahl", en: "number" };

/** What a head cell may say for each column, lower case: German and English, and the words Fusion writes. "value" is only the fallback for a missing expression column. */
const SYNONYMS: Readonly<Record<ParameterColumn | "value", readonly string[]>> = {
  name: ["name", "parametername", "parameter"],
  unit: ["unit", "units", "einheit", "einheiten"],
  expression: ["expression", "ausdruck", "formel", "formula", "equation", "gleichung"],
  comment: ["comment", "comments", "kommentar", "kommentare", "note", "notes", "notiz", "notizen"],
  favorite: ["favorite", "favourite", "favorites", "favourites", "favorit", "favoriten"],
  value: ["value", "wert"],
};

/** The words that mean yes or no in the favourite column, lower case. */
const YES: ReadonlySet<string> = new Set(["1", "true", "yes", "y", "ja", "j", "x", "wahr", "✓", "★"]);
const NO: ReadonlySet<string> = new Set(["", "0", "false", "no", "n", "nein", "falsch"]);

/** The bytes a spreadsheet written in Windows' own code page (Excel's plain "CSV") uses for what is not ASCII; UTF-8 is tried first. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252", { ignoreBOM: true }).decode(bytes);
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Writing

export interface ParameterCsvOptions {
  language: Language;
  /** Absent: the separator of the language. */
  separator?: CsvSeparator | undefined;
  /** A UTF-8 byte order mark at the start (default true), so a spreadsheet reads the umlauts. */
  bom?: boolean | undefined;
}

/** The text of the expression column of a parameter: the formula or the plain value as the document shows it ("40 mm", "15°"). */
function expressionText(doc: HalfCubeDocument, index: number, decimalComma: boolean): string {
  const p = doc.parameters[index];
  if (!p) return "";
  if (p.expression !== undefined) return p.expression;
  if (p.value.unit === "number") return decimalComma ? String(p.value.value).replace(".", ",") : String(p.value.value);
  return p.value.unit === "deg" ? `${angleNumberText(p.value.value, doc.settings, decimalComma)}°` : `${lengthNumberText(p.value.value, doc.settings, decimalComma)} ${unitLabelOf(doc.settings)}`;
}

/** The CSV text of the user parameters in document order, with the head line. */
export function parametersToCsv(doc: HalfCubeDocument, options: ParameterCsvOptions): string {
  const { language } = options;
  const words = contentLanguage(language);
  const head = HEADS[words];
  const [yes, no] = YES_NO[words];
  const decimalComma = usesDecimalComma(language);
  const separator: CsvSeparatorChar = SEPARATOR_CHAR[options.separator ?? defaultSeparator(language)];
  const rows: string[][] = [PARAMETER_COLUMNS.map((c) => head[c])];
  doc.parameters.forEach((p, index) => {
    rows.push([p.name, p.value.unit === "deg" ? "°" : p.value.unit === "number" ? NUMBER_WORD[words] : unitLabelOf(doc.settings), expressionText(doc, index, decimalComma), p.comment ?? "", p.favorite === true ? yes : no]);
  });
  return serializeCsv(rows, separator, { bom: options.bom ?? true });
}

/** The bytes of the file. */
export const parametersCsvBytes = (doc: HalfCubeDocument, options: ParameterCsvOptions): Uint8Array => encodeText(parametersToCsv(doc, options));

// ---------------------------------------------------------------------------------------------------------------------------------------
// Reading

/** One row of the file, as text. A column the file does not have gives null (nothing to change); a column that is there gives its text (possibly empty). */
export interface ParameterRecord {
  /** The line of the file the row starts on (1-based), for the messages. */
  line: number;
  name: string;
  unit: string | null;
  expression: string | null;
  comment: string | null;
  /** The favourite cell as written; null: no such column. */
  favorite: string | null;
}

export type ParameterCsvError =
  | CsvParseError
  /** The file has no rows. */
  | { code: "empty" }
  /** The head line names no column called name, or none for the expression (nor a value column). */
  | { code: "noColumn"; missing: "name" | "expression"; found: string[] };

export type ParameterCsvRead = { ok: true; separator: CsvSeparatorChar; records: ParameterRecord[]; columns: ParameterColumn[] } | { ok: false; error: ParameterCsvError };

const headKey = (cell: string): string => cell.normalize("NFC").trim().toLowerCase().replace(/[\s_-]+/g, "");

/** Reads the file: finds the columns from the head line, takes the guards off the text cells. Every row is a record; whether it is good is for the import to say. */
export function readParametersCsv(text: string): ParameterCsvRead {
  const parsed = parseCsv(text);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const [head, ...rest] = parsed.rows;
  if (!head) return { ok: false, error: { code: "empty" } };
  const at: Partial<Record<ParameterColumn | "value", number>> = {};
  head.cells.forEach((cell, index) => {
    const key = headKey(cell);
    for (const [column, words] of Object.entries(SYNONYMS) as [ParameterColumn | "value", readonly string[]][]) {
      if (at[column] === undefined && words.includes(key)) at[column] = index;
    }
  });
  const expressionAt = at.expression ?? at.value;
  if (at.name === undefined) return { ok: false, error: { code: "noColumn", missing: "name", found: head.cells.map((c) => c.trim()).filter((c) => c !== "") } };
  if (expressionAt === undefined) return { ok: false, error: { code: "noColumn", missing: "expression", found: head.cells.map((c) => c.trim()).filter((c) => c !== "") } };
  const cellOf = (cells: string[], index: number | undefined): string | null => (index === undefined ? null : unguardCell(cells[index] ?? ""));
  const records: ParameterRecord[] = rest.map((row) => ({
    line: row.line,
    name: cellOf(row.cells, at.name) ?? "",
    unit: cellOf(row.cells, at.unit),
    expression: cellOf(row.cells, expressionAt),
    comment: cellOf(row.cells, at.comment),
    favorite: cellOf(row.cells, at.favorite),
  }));
  const columns = PARAMETER_COLUMNS.filter((c) => (c === "expression" ? expressionAt !== undefined : at[c] !== undefined));
  return { ok: true, separator: parsed.separator, records, columns };
}

/** The meaning of the text of a favourite cell: true, false, or null for a text that means neither. */
export function favoriteOf(text: string): boolean | null {
  const key = text.trim().toLowerCase();
  if (YES.has(key)) return true;
  if (NO.has(key)) return false;
  return null;
}

/** The unit a cell names: "length" for a unit of length, "angle" for degrees, "scalar" for the word number, "none" for an empty cell, null for anything else. */
export function unitKindOf(text: string): { kind: ValueKind; label: string } | "none" | null {
  const unit = text.trim();
  if (unit === "") return "none";
  if (unit === "°" || /^(deg|degree|degrees|grad)$/i.test(unit)) return { kind: "angle", label: "°" };
  if (Object.values(NUMBER_WORD).some((word) => word.toLowerCase() === unit.toLowerCase())) return { kind: "scalar", label: "" };
  const length = LENGTH_UNITS.find((u) => u.label === unit.toLowerCase() || u.aliases.includes(unit));
  return length ? { kind: "length", label: length.label } : null;
}
