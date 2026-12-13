// The CSV text layer of the parameter table (parameters/csv-table.ts): reading what spreadsheet programs write (byte order mark, the three separators, quoted
// cells with line breaks, any line end, empty rows, an Excel "sep=" line), the refusals (an unclosed quote, too many rows), the protection against formulas in
// both directions, and the round trip of whatever a user can type.
import { describe, expect, it } from "vitest";
import { detectSeparator, guardCell, parseCsv, serializeCsv, unguardCell } from "../../../app/src/parameters/csv-table.ts";

const cells = (text: string) => {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(`parse failed: ${r.error.code}`);
  return r.rows.map((row) => row.cells);
};

describe("parseCsv", () => {
  it("reads rows and cells with the separator found from the head line: semicolon, comma, tab", () => {
    expect(cells("a;b;c\r\n1;2;3\r\n")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
    expect(cells("a,b,c\n1,2,3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
    expect(cells("a\tb\tc\n1\t2\t3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
  });

  it("takes the separator that occurs most in the head line outside quotes, and the semicolon when there is none", () => {
    expect(detectSeparator("Name;Ausdruck,x;Kommentar").separator).toBe(";");
    expect(detectSeparator('"a;b;c;d",e,f').separator).toBe(",");
    expect(detectSeparator("single").separator).toBe(";");
    expect(detectSeparator("\r\n\r\nName,Wert").separator).toBe(",");
  });

  it("strips a byte order mark and reads an Excel sep= line without counting it as a row", () => {
    const r = parseCsv("﻿sep=,\r\nName;x,y\r\n1;2,3\r\n");
    expect(r.ok && r.separator).toBe(",");
    expect(r.ok && r.rows.map((x) => x.cells)).toEqual([["Name;x", "y"], ["1;2", "3"]]);
    expect(r.ok && r.rows[0]?.line).toBe(2);
    expect(cells("﻿Name;Wert\n1;2")).toEqual([["Name", "Wert"], ["1", "2"]]);
  });

  it("reads quoted cells: the separator, a doubled quote and a line break inside, and counts the lines of the file", () => {
    const r = parseCsv('Name;Kommentar\r\nA;"x; y ""z"""\r\nB;"zwei\r\nZeilen"\r\nC;ende\r\n');
    expect(r.ok && r.rows.map((x) => x.cells)).toEqual([["Name", "Kommentar"], ["A", 'x; y "z"'], ["B", "zwei\r\nZeilen"], ["C", "ende"]]);
    expect(r.ok && r.rows.map((x) => x.line)).toEqual([1, 2, 3, 5]);
  });

  it("accepts CR LF, LF and CR as line ends, and leaves out rows without any text", () => {
    expect(cells("a;b\r1;2\r\n\r\n;;\n3;4\n\n")).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
  });

  it("refuses a quote that is never closed, and names the line where it opened", () => {
    expect(parseCsv('a;b\r\nc;"offen\r\nd;e')).toEqual({ ok: false, error: { code: "unclosedQuote", line: 2 } });
  });

  it("refuses a file with more rows than the limit", () => {
    const many = Array.from({ length: 6 }, (_, i) => `r${i};x`).join("\n");
    expect(parseCsv(many, 5)).toEqual({ ok: false, error: { code: "tooManyRows", max: 5 } });
    expect(parseCsv(many, 6).ok).toBe(true);
  });
});

describe("the guard against formulas", () => {
  const dangerous = ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "  =1", "=cmd|' /C calc'!A0", "-2 mm"];

  it("puts an apostrophe in front of a cell a spreadsheet would read as a formula, and leaves other text alone", () => {
    for (const text of dangerous) expect(guardCell(text)).toBe(`'${text}`);
    for (const text of ["Breite", "", "2 * Breite", "a=b", "x-y", "'ok", "''", "’", "40 mm"]) expect(guardCell(text)).toBe(text);
  });

  it("is undone exactly, also for a text that starts with apostrophes in front of a formula sign", () => {
    for (const text of [...dangerous, "'=x", "''=x", "'+1", "'-", "'a", "'", "''x", "Breite", "", "'  =1"]) expect(unguardCell(guardCell(text))).toBe(text);
  });

  it("reads a cell written by another program as it is: an apostrophe in front of text that is no formula stays", () => {
    expect(unguardCell("'Hallo")).toBe("'Hallo");
    expect(unguardCell("'=1+1")).toBe("=1+1");
  });
});

describe("serializeCsv", () => {
  it("writes CR LF line ends, quotes what holds the separator, a quote or a line break, and puts the byte order mark in front on request", () => {
    expect(serializeCsv([["a", "b;c"], ['"x"', "y\nz"]], ";", { bom: false })).toBe('a;"b;c"\r\n"""x""";"y\nz"\r\n');
    expect(serializeCsv([["a", "b,c"]], ",", { bom: true })).toBe('﻿a,"b,c"\r\n');
    // A comma in a semicolon file needs no quotes.
    expect(serializeCsv([["a,b", "c"]], ";", { bom: false })).toBe("a,b;c\r\n");
  });

  it("guards the cells: a formula in a name or a comment is written with an apostrophe", () => {
    expect(serializeCsv([["=HYPERLINK(\"http://x\")", "+1"]], ";", { bom: false })).toBe("\"'=HYPERLINK(\"\"http://x\"\")\";'+1\r\n");
  });

  it("round-trips every kind of text a user can type, with each separator", () => {
    const texts = ["", "Breite", "a;b", "a,b", "a\tb", 'say "hi"', "line1\nline2", "line1\r\nline2", "=1+1", "'=x", "  =x", "-5 mm", "ü ö ä ß °", "a b", "'", '"', ";", "x".repeat(2000)];
    for (const separator of [";", ",", "\t"] as const) {
      const rows = texts.map((text, i) => [`n${i}`, text, texts[(i + 3) % texts.length] as string]);
      const head = ["Name", "Ausdruck", "Kommentar"];
      const written = serializeCsv([head, ...rows], separator, { bom: true });
      const back = parseCsv(written);
      expect(back.ok).toBe(true);
      if (!back.ok) continue;
      expect(back.separator).toBe(separator);
      expect(back.rows.map((r) => r.cells.map(unguardCell))).toEqual([head, ...rows]);
    }
  });
});
