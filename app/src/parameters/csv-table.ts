// Plain CSV text to rows of cells and back, for the parameter table (parameter-csv.ts). Pure, so it runs in the unit tests.
//
// Reading is tolerant about what spreadsheet programs write: a byte order mark, any of the separators ";" "," and tab (found from the head line, or named by an
// Excel line "sep=;"), line ends CR LF, LF or CR, quoted cells with doubled quotes and line breaks inside, and empty lines (skipped). It refuses a quote that is never
// closed and a file with more rows than the limit. Writing follows RFC 4180 (CR LF, a cell with the separator, a quote or a line break is quoted), and protects every
// text cell against being read as a formula by a spreadsheet (OWASP "CSV injection"): see guardCell and unguardCell, which are exact inverses.
import { CSV_BOM, guardFormula, quoteField, type CsvSeparatorChar } from "../materials/bom-csv.ts";

export type { CsvSeparatorChar };

/** The separators a file is read with, in the order that decides a tie: the semicolon first (German spreadsheets), then comma and tab. */
export const CSV_SEPARATOR_CHARS: readonly CsvSeparatorChar[] = [";", ",", "\t"];

/** The most rows (head line included) a file may have: a parameter table of a hobby part is a few dozen rows, 1000 is far beyond any real one. */
export const MAX_CSV_ROWS = 1001;

export type CsvParseError =
  /** A quote was opened and the file ends before it is closed; line is where the quote opened. */
  | { code: "unclosedQuote"; line: number }
  /** More rows than MAX_CSV_ROWS. */
  | { code: "tooManyRows"; max: number };

export type CsvParse =
  | { ok: true; separator: CsvSeparatorChar; /** The cells of every row that is not empty, with the line of the file each starts on (1-based). */ rows: { line: number; cells: string[] }[] }
  | { ok: false; error: CsvParseError };

/** The separator of a file: named by an Excel "sep=" first line, else the one that occurs most often outside quotes in the first non-empty line (a tie goes to the order of CSV_SEPARATOR_CHARS). */
export function detectSeparator(text: string): { separator: CsvSeparatorChar; hasSepLine: boolean } {
  const bare = text.startsWith(CSV_BOM) ? text.slice(1) : text;
  const sep = /^sep=(.)[ \t]*(\r\n|\n|\r|$)/i.exec(bare);
  if (sep) {
    const named = sep[1] as string;
    if (named === ";" || named === "," || named === "\t") return { separator: named, hasSepLine: true };
  }
  let head = "";
  let quoted = false;
  for (const ch of bare) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && (ch === "\n" || ch === "\r")) {
      if (head.trim() === "") {
        head = "";
        continue;
      }
      break;
    }
    head += ch;
  }
  // Count outside quotes only.
  const counts = new Map<string, number>(CSV_SEPARATOR_CHARS.map((c) => [c, 0]));
  quoted = false;
  for (const ch of head) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best: CsvSeparatorChar = ";";
  let bestCount = 0;
  for (const c of CSV_SEPARATOR_CHARS) {
    const n = counts.get(c) ?? 0;
    if (n > bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return { separator: best, hasSepLine: false };
}

/** Reads CSV text into rows of cells. Rows without any text are left out; the line numbers are those of the file. */
export function parseCsv(text: string, maxRows: number = MAX_CSV_ROWS): CsvParse {
  const body = text.startsWith(CSV_BOM) ? text.slice(1) : text;
  const { separator, hasSepLine } = detectSeparator(body);
  let i = 0;
  let line = 1;
  if (hasSepLine) {
    // Skip the "sep=" line itself.
    while (i < body.length && body[i] !== "\n" && body[i] !== "\r") i++;
    if (body[i] === "\r" && body[i + 1] === "\n") i++;
    i++;
    line++;
  }
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let rowLine = line;
  const endRow = (): CsvParseError | null => {
    cells.push(cell);
    cell = "";
    if (cells.some((c) => c !== "")) {
      if (rows.length >= maxRows) return { code: "tooManyRows", max: maxRows };
      rows.push({ line: rowLine, cells });
    }
    cells = [];
    return null;
  };
  while (i < body.length) {
    const ch = body[i] as string;
    if (ch === '"' && cell === "") {
      // A quoted cell: read to the closing quote; "" is a quote inside.
      const opened = line;
      i++;
      let closed = false;
      while (i < body.length) {
        const c = body[i] as string;
        if (c === '"') {
          if (body[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        if (c === "\n") line++;
        else if (c === "\r" && body[i + 1] !== "\n") line++;
        cell += c;
        i++;
      }
      if (!closed) return { ok: false, error: { code: "unclosedQuote", line: opened } };
      continue;
    }
    if (ch === separator) {
      cells.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      i++;
      const error = endRow();
      if (error) return { ok: false, error };
      line++;
      rowLine = line;
      continue;
    }
    cell += ch;
    i++;
  }
  if (cell !== "" || cells.length > 0) {
    const error = endRow();
    if (error) return { ok: false, error };
  }
  return { ok: true, separator, rows };
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Protection against formulas

const needsGuard = (text: string): boolean => guardFormula(text) !== text;
const apostrophes = /^'+/;

/**
 * The text of a cell as it is written: with a leading apostrophe when a spreadsheet program would read it as a formula (it starts with = + - @, a tab or a carriage
 * return, also behind blanks), and also when it starts with apostrophes followed by such a text, so unguardCell can tell a guard from a text of the user.
 */
export function guardCell(text: string): string {
  return needsGuard(text) || (text.startsWith("'") && needsGuard(text.replace(apostrophes, ""))) ? `'${text}` : text;
}

/** The exact inverse of guardCell: takes off the one apostrophe a guard put in front, and leaves every other text as it is. */
export function unguardCell(cell: string): string {
  if (!cell.startsWith("'")) return cell;
  const rest = cell.slice(1);
  return needsGuard(rest) || (rest.startsWith("'") && needsGuard(rest.replace(apostrophes, ""))) ? rest : cell;
}

/** The CSV text of rows of cells: the cells are text and are guarded (a number needs no guard), quoted where they need it, lines end with CR LF, one byte order mark in front when asked. */
export function serializeCsv(rows: readonly (readonly string[])[], separator: CsvSeparatorChar, options: { bom: boolean }): string {
  const lines = rows.map((row) => row.map((cell) => quoteField(guardCell(cell), separator)).join(separator));
  return `${options.bom ? CSV_BOM : ""}${lines.join("\r\n")}\r\n`;
}
