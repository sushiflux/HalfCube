// The bill of materials as a CSV file text. A pure function of the document, the model's bodies and the interface language, so the export dialog
// only has to write what it returns.
//
// The file: UTF-8 with a byte order mark (spreadsheet programs then read umlauts right), lines end with CR LF (RFC 4180), the decimal sign follows the
// interface language, and so does the separator: ";" where the decimal sign is a comma, "," in the English interface (a tab on request). The unit stands in the head
// of the column ("Masse [g]"). A field with the separator, a quote or a line break is put in quotes with its quotes doubled (RFC 4180).
//
// Body and component names are text of the user, and a spreadsheet program reads a cell that starts with = + - @ (or with a tab or a carriage return)
// as a formula; so every text cell that starts with one of these gets a leading apostrophe, which the spreadsheet shows as plain text. Numbers are
// written by this program and never get it.
import { makeState } from "../i18n/core.ts";
import { usesDecimalComma, type Language } from "../i18n/registry.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { buildBom, sumNote, type Bom, type BomModelView } from "./bom-model.ts";

/** The byte order mark that opens the file (written as the character U+FEFF; UTF-8 turns it into EF BB BF). */
export const CSV_BOM = "﻿";
const LINE_END = "\r\n";

/** The characters a field can be separated by: semicolon, comma or tab. */
export type CsvSeparatorChar = ";" | "," | "	";

export interface BomCsvOptions {
  /** Overrides the separator of the language (";" with a decimal comma, "," with a point); a field that holds it is quoted. The decimal sign stays that of the language. */
  separator?: CsvSeparatorChar;
}

/** The separator a language uses. */
export const separatorOf = (language: Language): CsvSeparatorChar => (usesDecimalComma(language) ? ";" : ",");

/** The characters that make a spreadsheet read a cell as a formula (also behind blanks and line breaks, and the two control characters that can hide one in front of it). */
const FORMULA_START = /^[\t\r]/;
/** What a spreadsheet skips in front of a formula sign besides white space: the no-break space, the byte order mark and the zero-width space (as code points). */
const SKIPPED = new Set([0x00a0, 0xfeff, 0x200b]);
const FORMULA_SIGN = /[=+\-@]/;

/** The text with a leading apostrophe when a spreadsheet program would read it as a formula. */
export function guardFormula(text: string): string {
  if (FORMULA_START.test(text)) return `'${text}`;
  for (const ch of text) {
    if (FORMULA_SIGN.test(ch)) return `'${text}`;
    if (!/\s/.test(ch) && !SKIPPED.has(ch.codePointAt(0) ?? 0)) break;
  }
  return text;
}

/** A field in CSV form: in quotes (quotes doubled) when it holds the separator, a quote or a line break. */
export function quoteField(text: string, separator: CsvSeparatorChar): string {
  return text.includes(separator) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A text cell: protected against being read as a formula, then quoted where needed. */
export function textCell(text: string, separator: CsvSeparatorChar): string {
  return quoteField(guardFormula(text), separator);
}

/** The significant digits of a number in the file: enough for any real part, short enough to read. */
const SIGNIFICANT = 7;

/** A number with at most seven significant digits and no trailing zeros, never in exponent form; the decimal sign as given. */
export function formatCsvNumber(value: number, decimalSign: "," | "."): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const decimals = Math.min(20, Math.max(0, SIGNIFICANT - 1 - magnitude));
  const fixed = value.toFixed(decimals);
  const trimmed = fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
  return decimalSign === "," ? trimmed.replace(".", ",") : trimmed;
}

/** The CSV text (with the byte order mark) of a table; `t` gives the words of the language. */
export function bomCsvOfTable(bom: Bom, language: Language, options: BomCsvOptions = {}): string {
  const translate = makeState(language).t;
  const t = (key: MessageKey): string => translate(key);
  const separator = options.separator ?? separatorOf(language);
  const decimalSign = usesDecimalComma(language) ? "," : ".";
  const text = (value: string): string => textCell(value, separator);
  const number = (value: number | null): string => (value === null ? "" : quoteField(formatCsvNumber(value, decimalSign), separator));

  const head = [
    text(t("steps.bom.colNr")),
    text(t("steps.bom.colComponent")),
    text(t("steps.bom.colBody")),
    text(t("steps.bom.colQuantity")),
    text(t("steps.bom.colMaterial")),
    text(`${t("steps.bom.colDensity")} [g/cm³]`),
    text(`${t("steps.bom.colVolume")} [cm³]`),
    text(`${t("steps.bom.colMass")} [${bom.unit}]`),
    text(t("steps.bom.colHidden")),
    text(t("steps.bom.colPath")),
  ];
  const lines = [head.join(separator)];
  for (const row of bom.rows) {
    lines.push(
      [
        number(row.nr),
        text(row.component),
        text(row.body),
        number(row.quantity),
        row.material === null ? "" : text(row.material),
        number(row.density),
        number(row.volume),
        number(row.mass),
        row.hidden ? text(t("steps.bom.hiddenYes")) : "",
        text(row.path.join(" / ")),
      ].join(separator),
    );
  }
  // The sum row: the label stands in the body column, like in the dialog. The mass is empty (never 0, never a total that leaves bodies out) as long as
  // a body has no material or no volume, and the material column says how many.
  const missing = sumNote(bom.totals, translate);
  lines.push(["", "", text(t("steps.bom.sum")), number(bom.totals.quantity), missing === "" ? "" : text(missing), "", "", number(bom.totals.mass), "", ""].join(separator));
  return CSV_BOM + lines.join(LINE_END) + LINE_END;
}

/** The bill of materials of the document as the text of a CSV file: what the export of the bill of materials writes. */
export function bomCsv(doc: HalfCubeDocument, model: BomModelView, language: Language, options: BomCsvOptions = {}): string {
  return bomCsvOfTable(buildBom(doc, model), language, options);
}
