// The parameter table as a CSV file (parameters/parameter-csv.ts): what is written (the user parameters only, name, unit, expression, comment, favourite, in the
// language of the interface, with a byte order mark, protected against formulas), and what is read back (also a file in the shape Fusion writes, a file in
// Windows' code page, a file with the columns in another order or some missing).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterComment, setParameterFavorite } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { decodeCsvBytes, favoriteOf, parametersCsvBytes, parametersToCsv, readParametersCsv, unitKindOf } from "../../../app/src/parameters/parameter-csv.ts";

function document() {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc" }));
  const breite = addParameter(store, "Breite", "40 mm");
  addParameter(store, "Höhe", "2 * Breite + 3,5 mm");
  addParameter(store, "Neigung", "15°", "angle");
  if (breite.ok) {
    setParameterComment(store, breite.parameter.id, "Außenmaß; mit \"Rand\"");
    setParameterFavorite(store, breite.parameter.id, true);
  }
  return store.getSnapshot();
}

describe("parametersToCsv", () => {
  it("writes the head line and one row per user parameter in the German interface: semicolon, German words, byte order mark first", () => {
    const text = parametersToCsv(document(), { language: "de" });
    expect(text.startsWith("﻿")).toBe(true);
    expect(text.split("\r\n")).toEqual([
      "﻿Name;Einheit;Ausdruck;Kommentar;Favorit",
      'Breite;mm;40 mm;"Außenmaß; mit ""Rand""";ja',
      "Höhe;mm;2 * Breite + 3,5 mm;;nein",
      "Neigung;°;15°;;nein",
      "",
    ]);
  });

  it("writes English words and a comma in the English interface, and quotes the expression that has a comma", () => {
    const lines = parametersToCsv(document(), { language: "en" }).split("\r\n");
    expect(lines[0]).toBe("﻿Name,Unit,Expression,Comment,Favorite");
    expect(lines[1]).toBe('Breite,mm,40 mm,"Außenmaß; mit ""Rand""",yes');
    expect(lines[2]).toBe('Höhe,mm,"2 * Breite + 3,5 mm",,no');
  });

  it("writes without the byte order mark and with another separator when asked, and the bytes are UTF-8", () => {
    const text = parametersToCsv(document(), { language: "de", separator: "comma", bom: false });
    expect(text.startsWith("Name,Einheit")).toBe(true);
    const bytes = parametersCsvBytes(document(), { language: "de" });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("Außenmaß");
  });

  it("writes the plain value of a parameter that has no expression text, in the unit of the document", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    addParameter(store, "L", "1 in");
    const bare = { ...store.getSnapshot(), parameters: store.getSnapshot().parameters.map(({ expression: _e, ...p }) => p) };
    changeDocumentSettings(store, { lengthUnit: "in" });
    expect(parametersToCsv(bare, { language: "en" }).split("\r\n")[1]).toBe("L,mm,25.4 mm,,no");
  });

  it("protects a name and a comment that a spreadsheet would read as a formula, and reads them back as they were", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    const p = addParameter(store, "Breite", "-40 mm");
    if (p.ok) setParameterComment(store, p.parameter.id, "=HYPERLINK(\"http://example.org\")");
    const text = parametersToCsv(store.getSnapshot(), { language: "en" });
    expect(text).toContain("\"'=HYPERLINK(");
    expect(text).toContain(",'-40 mm,");
    const read = readParametersCsv(text);
    expect(read.ok && read.records[0]).toMatchObject({ name: "Breite", expression: "-40 mm", comment: '=HYPERLINK("http://example.org")' });
  });
});

describe("readParametersCsv", () => {
  it("reads back what it wrote, in both languages and with every separator", () => {
    for (const language of ["de", "en"] as const) {
      for (const separator of ["semicolon", "comma", "tab"] as const) {
        const read = readParametersCsv(parametersToCsv(document(), { language, separator }));
        expect(read.ok).toBe(true);
        if (!read.ok) continue;
        expect(read.columns).toEqual(["name", "unit", "expression", "comment", "favorite"]);
        expect(read.records.map((r) => [r.name, r.unit, r.expression, r.comment, favoriteOf(r.favorite ?? "x")])).toEqual([
          ["Breite", "mm", "40 mm", 'Außenmaß; mit "Rand"', true],
          ["Höhe", "mm", "2 * Breite + 3,5 mm", "", false],
          ["Neigung", "°", "15°", "", false],
        ]);
      }
    }
  });

  it("finds the columns by their head words in any order, German or English, and takes Fusion's Value column as the expression when there is none", () => {
    const fusion = readParametersCsv("Name,Unit,Expression,Value,Comments,Favorite\r\nd1,mm,10 mm,10,Breite,True\r\n");
    expect(fusion.ok && fusion.records).toEqual([{ line: 2, name: "d1", unit: "mm", expression: "10 mm", comment: "Breite", favorite: "True" }]);
    const mixed = readParametersCsv("Kommentar;Wert;Name\nx;5 mm;A\n");
    expect(mixed.ok && mixed.records[0]).toMatchObject({ name: "A", expression: "5 mm", comment: "x", unit: null, favorite: null });
    expect(mixed.ok && mixed.columns).toEqual(["name", "expression", "comment"]);
  });

  it("refuses a file without the name or the expression column, and an empty one, and says what it found", () => {
    expect(readParametersCsv("")).toEqual({ ok: false, error: { code: "empty" } });
    expect(readParametersCsv("Foo;Bar\n1;2")).toEqual({ ok: false, error: { code: "noColumn", missing: "name", found: ["Foo", "Bar"] } });
    expect(readParametersCsv("Name;Foo\nA;2")).toEqual({ ok: false, error: { code: "noColumn", missing: "expression", found: ["Name", "Foo"] } });
    expect(readParametersCsv('Name;Ausdruck\nA;"offen')).toEqual({ ok: false, error: { code: "unclosedQuote", line: 2 } });
  });

  it("keeps a missing column as null (nothing to change) and an empty cell as empty text", () => {
    const read = readParametersCsv("Name;Ausdruck;Kommentar\nA;1 mm;\nB;2 mm\n");
    expect(read.ok && read.records.map((r) => r.comment)).toEqual(["", ""]);
    const none = readParametersCsv("Name;Ausdruck\nA;1 mm\n");
    expect(none.ok && none.records[0]?.comment).toBeNull();
  });
});

describe("decodeCsvBytes", () => {
  it("reads UTF-8, and Windows' code page when the bytes are no UTF-8 (Excel's plain CSV)", () => {
    expect(decodeCsvBytes(new TextEncoder().encode("Höhe °"))).toBe("Höhe °");
    // "Höhe °" in windows-1252: ö = F6, ° = B0.
    expect(decodeCsvBytes(new Uint8Array([0x48, 0xf6, 0x68, 0x65, 0x20, 0xb0]))).toBe("Höhe °");
  });
});

describe("the small readers", () => {
  it("favoriteOf: yes and no in both languages, empty is no, anything else is neither", () => {
    for (const yes of ["ja", "Ja", " yes ", "1", "TRUE", "x"]) expect(favoriteOf(yes)).toBe(true);
    for (const no of ["", "nein", "No", "0", "false"]) expect(favoriteOf(no)).toBe(false);
    expect(favoriteOf("vielleicht")).toBeNull();
  });

  it("unitKindOf: the units of length, degrees, empty, and nothing else", () => {
    expect(unitKindOf("")).toBe("none");
    expect(unitKindOf(" MM ")).toEqual({ kind: "length", label: "mm" });
    expect(unitKindOf('"')).toEqual({ kind: "length", label: "in" });
    expect(unitKindOf("°")).toEqual({ kind: "angle", label: "°" });
    expect(unitKindOf("Grad")).toEqual({ kind: "angle", label: "°" });
    expect(unitKindOf("Zahl")).toEqual({ kind: "scalar", label: "" });
    expect(unitKindOf("number")).toEqual({ kind: "scalar", label: "" });
    expect(unitKindOf("kg")).toBeNull();
  });
});
