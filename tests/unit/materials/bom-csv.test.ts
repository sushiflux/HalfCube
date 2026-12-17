// The CSV text of the bill of materials: the byte order mark, separator and decimal sign per language, the units in the heads, quoting after RFC 4180,
// the protection against formulas, umlauts, the sum row, hidden bodies and bodies without a material.
import { describe, expect, it } from "vitest";
import { CSV_BOM, bomCsv, formatCsvNumber, guardFormula, quoteField, separatorOf, textCell } from "../../../app/src/materials/bom-csv.ts";
import { body, bomDocument, modelOf } from "./bom-fixture.ts";

/** The text without the byte order mark, split into lines. */
const lines = (csv: string): string[] => {
  expect(csv.startsWith(CSV_BOM)).toBe(true);
  expect(csv.endsWith("\r\n")).toBe(true);
  return csv.slice(1, -2).split("\r\n");
};

describe("the parts of a field", () => {
  it("protects a text that starts like a formula, also behind a tab or a carriage return", () => {
    expect(guardFormula("=1+1")).toBe("'=1+1");
    expect(guardFormula("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(guardFormula("-2")).toBe("'-2");
    expect(guardFormula("@cmd")).toBe("'@cmd");
    expect(guardFormula("\t=1")).toBe("'\t=1");
    expect(guardFormula("\r=1")).toBe("'\r=1");
  });

  it("leaves other text alone, also a formula sign inside the text", () => {
    expect(guardFormula("Boden")).toBe("Boden");
    expect(guardFormula("a=b")).toBe("a=b");
    expect(guardFormula("5 - 3")).toBe("5 - 3");
    expect(guardFormula("")).toBe("");
    expect(guardFormula("'=1")).toBe("'=1");
  });

  it("quotes a field with the separator, a quote or a line break, and doubles the quotes", () => {
    expect(quoteField("a;b", ";")).toBe('"a;b"');
    expect(quoteField("a,b", ",")).toBe('"a,b"');
    expect(quoteField("a,b", ";")).toBe("a,b");
    expect(quoteField('Rohr 1" breit', ";")).toBe('"Rohr 1"" breit"');
    expect(quoteField("zwei\nZeilen", ";")).toBe('"zwei\nZeilen"');
    expect(quoteField("eins\r\nzwei", ";")).toBe('"eins\r\nzwei"');
    expect(quoteField("schlicht", ";")).toBe("schlicht");
  });

  it("protects first, then quotes", () => {
    expect(textCell('=HYPERLINK("x";"y")', ";")).toBe('"\'=HYPERLINK(""x"";""y"")"');
    expect(textCell("=1+1", ";")).toBe("'=1+1");
  });

  it("writes numbers short, with the decimal sign asked for and never with an exponent", () => {
    expect(formatCsvNumber(78.5, ",")).toBe("78,5");
    expect(formatCsvNumber(78.5, ".")).toBe("78.5");
    expect(formatCsvNumber(1, ",")).toBe("1");
    expect(formatCsvNumber(0, ",")).toBe("0");
    expect(formatCsvNumber(1 / 3, ".")).toBe("0.3333333");
    expect(formatCsvNumber(0.000001234567891, ".")).toBe("0.000001234568");
    expect(formatCsvNumber(123456789.123, ".")).toBe("123456789");
    expect(formatCsvNumber(1.24, ".")).toBe("1.24");
    expect(formatCsvNumber(Number.NaN, ".")).toBe("");
  });

  it("picks the separator by language", () => {
    expect(separatorOf("de")).toBe(";");
    expect(separatorOf("en")).toBe(",");
  });
});

describe("bomCsv", () => {
  const doc = bomDocument([
    { id: "root", name: "Gehäuse", bodies: [body("b1", "Boden", { material: "x1" }), body("b2", "Deckel", { material: "x2", visible: false }), body("b3", "Schraube")] },
    { id: "c2", name: "Elektronik", bodies: [body("b4", "Platine", { material: "x2" })] },
  ]);
  const model = modelOf({ b1: 10000, b2: 5000, b3: 200, b4: 2000 });

  it("writes the German file with semicolons, decimal commas and the units in the heads", () => {
    expect(lines(bomCsv(doc, model, "de"))).toEqual([
      "Nr.;Komponente;Körper;Anzahl;Material;Dichte [g/cm³];Volumen [cm³];Masse [g];Ausgeblendet;Pfad",
      "1;Gehäuse;Boden;1;Stahl;7,85;10;78,5;;Gehäuse",
      "2;Gehäuse;Deckel;1;PLA;1,24;5;6,2;ja;Gehäuse",
      "3;Gehäuse;Schraube;1;;;0,2;;;Gehäuse",
      "4;Elektronik;Platine;1;PLA;1,24;2;2,48;;Gehäuse / Elektronik",
      // A body has no material: the sum is empty (never a total that leaves it out) and says why.
      ";;Summe;4;1 Körper ohne Material;;;;;",
    ]);
  });

  it("writes the sum as a number once every body has a material and a volume", () => {
    const complete = bomDocument(doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: b.material ?? "x1" })) })));
    const last = lines(bomCsv(complete, model, "de")).at(-1);
    // 78.5 + 6.2 + 1.57 (the former screw, steel) + 2.48
    expect(last).toBe(";;Summe;4;;;;88,75;;");
    expect(lines(bomCsv(complete, model, "en")).at(-1)).toBe(",,Total,4,,,,88.75,,");
  });

  it("leaves the sum empty and counts a body with a material but no volume, next to one without a material", () => {
    const both = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "Offen", { material: "x1" }), body("b2", "Roh"), body("b3", "Roh2"), body("b4", "Gut", { material: "x1" })] }]);
    const csv = lines(bomCsv(both, modelOf({ b1: Number.NaN, b2: 1000, b3: 1000, b4: 1000 }), "de"));
    // The open body has no volume cell and no mass; it is named in the sum row next to the two without a material.
    expect(csv[1]).toBe("1;Teil;Offen;1;Stahl;7,85;;;;Teil");
    expect(csv.at(-1)).toBe(";;Summe;4;2 Körper ohne Material · 1 Körper ohne Volumen;;;;;");
    expect(lines(bomCsv(both, modelOf({ b1: Number.NaN, b2: 1000, b3: 1000, b4: 1000 }), "en")).at(-1)).toBe(',,Total,4,2 bodies without material · 1 body without volume,,,,,');
  });

  it("writes the English file with commas and decimal points", () => {
    expect(lines(bomCsv(doc, model, "en"))).toEqual([
      "No.,Component,Body,Quantity,Material,Density [g/cm³],Volume [cm³],Mass [g],Hidden,Path",
      "1,Gehäuse,Boden,1,Stahl,7.85,10,78.5,,Gehäuse",
      "2,Gehäuse,Deckel,1,PLA,1.24,5,6.2,yes,Gehäuse",
      "3,Gehäuse,Schraube,1,,,0.2,,,Gehäuse",
      "4,Elektronik,Platine,1,PLA,1.24,2,2.48,,Gehäuse / Elektronik",
      ",,Total,4,1 body without material,,,,,",
    ]);
  });

  it("starts with the byte order mark, which UTF-8 writes as EF BB BF, and keeps umlauts and other non-ASCII text", () => {
    const csv = bomCsv(doc, model, "de");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(Array.from(new TextEncoder().encode(csv).slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const odd = bomDocument([{ id: "root", name: "Größe ÄÖÜ ß", bodies: [body("b1", "Ø 12 – 日本", { material: "x1" })] }]);
    expect(bomCsv(odd, modelOf({ b1: 1000 }), "de")).toContain("Größe ÄÖÜ ß;Ø 12 – 日本");
  });

  it("puts the mass unit of the document in the head and converts the numbers", () => {
    const kg = lines(bomCsv(bomDocument(doc.components, "kg"), model, "de"));
    expect(kg[0]).toContain("Masse [kg]");
    expect(kg[1]).toBe("1;Gehäuse;Boden;1;Stahl;7,85;10;0,0785;;Gehäuse");
    expect(lines(bomCsv(bomDocument(doc.components, "lb"), model, "en"))[0]).toContain("Mass [lb]");
  });

  it("quotes names with the separator, quotes and line breaks", () => {
    const tricky = bomDocument([
      { id: "root", name: "Teil; eins", bodies: [body("b1", 'Rohr 1" "alt"', { material: "x1" }), body("b2", "Zeile\nzwei", { material: "x1" }), body("b3", "a,b", { material: "x1" })] },
    ]);
    const csv = bomCsv(tricky, modelOf({ b1: 1000, b2: 1000, b3: 1000 }), "de");
    expect(csv).toContain('1;"Teil; eins";"Rohr 1"" ""alt""";1;Stahl;');
    expect(csv).toContain('2;"Teil; eins";"Zeile\nzwei";1;');
    expect(csv).toContain("3;\"Teil; eins\";a,b;1;");
    // the German file with a decimal comma stays readable with the separator ";", and with "," as separator the numbers are quoted
    expect(bomCsv(tricky, modelOf({ b1: 1000, b2: 1000, b3: 1000 }), "de", { separator: "," })).toContain('"7,85"');
  });

  it("separates by a tab on request: every field is plain unless it holds a tab, a quote or a line break, and the decimal sign stays that of the language", () => {
    const names = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "Boden, innen", { material: "x1" }), body("b2", "a\tb", { material: "x1" })] }]);
    const lines = bomCsv(names, modelOf({ b1: 1000, b2: 1000 }), "de", { separator: "\t" }).replace(CSV_BOM, "").split("\r\n");
    expect(lines[0]).toBe("Nr.\tKomponente\tKörper\tAnzahl\tMaterial\tDichte [g/cm³]\tVolumen [cm³]\tMasse [g]\tAusgeblendet\tPfad");
    expect(lines[1]).toBe("1\tTeil\tBoden, innen\t1\tStahl\t7,85\t1\t7,85\t\tTeil");
    expect(lines[2]).toBe('2\tTeil\t"a\tb"\t1\tStahl\t7,85\t1\t7,85\t\tTeil');
  });

  it("protects names that a spreadsheet would read as a formula (the body, the component and the material)", () => {
    const evil = {
      ...bomDocument([{ id: "root", name: "@Komponente", bodies: [body("b1", "=1+1", { material: "x1" }), body("b2", "+49 Teil", { material: "x1" }), body("b3", "-Minus", { material: "x1" }), body("b4", "\t=tab", { material: "x1" }), body("b5", "\r=cr", { material: "x9" })] }]),
      materials: [{ id: "x1", name: "=Stahl", density: 7.85, source: "custom" as const }],
    };
    const csv = bomCsv(evil, modelOf({ b1: 1000, b2: 1000, b3: 1000, b4: 1000, b5: 1000 }), "de");
    expect(csv).toContain("1;'@Komponente;'=1+1;1;'=Stahl;");
    expect(csv).toContain(";'+49 Teil;");
    expect(csv).toContain(";'-Minus;");
    expect(csv).toContain(";'\t=tab;");
    // the carriage return makes the field a quoted one, with the apostrophe in front of it
    expect(csv).toContain("\"'\r=cr\"");
    // no cell of the file starts with a formula sign (every line that is not the head starts with a number)
    for (const line of lines(csv).slice(1, -1)) expect(line).toMatch(/^\d+;/);
  });

  it("never protects a number", () => {
    const row = lines(bomCsv(doc, model, "en"))[1]!;
    expect(row).not.toContain("'");
  });

  it("leaves material, density and mass empty for a body without a material, and the sum is empty, never 0", () => {
    const only = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "Roh")] }]);
    expect(lines(bomCsv(only, modelOf({ b1: 3000 }), "de")).slice(1)).toEqual(["1;Teil;Roh;1;;;3;;;Teil", ";;Summe;1;1 Körper ohne Material;;;;;"]);
  });

  it("writes just the head and an empty sum for a document without bodies", () => {
    const none = bomDocument([{ id: "root", name: "Teil", bodies: [] }]);
    // Nothing was weighed: no 0.
    expect(lines(bomCsv(none, modelOf({}), "de")).slice(1)).toEqual([";;Summe;0;;;;;;"]);
  });
});

describe("formula protection behind blanks and in every separator variant", () => {
  const starts = ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", " =1", "   +1", " =1", "\n=1", "﻿=1", "​@x", " \t-1"];
  it.each(starts)("guards %j", (text) => {
    expect(guardFormula(text).startsWith("'")).toBe(true);
  });

  it("leaves harmless text alone", () => {
    for (const text of ["Boden", "a =1", "' =1", "x\n=1", "(=1)"]) expect(guardFormula(text)).toBe(text);
  });

  it("no data cell of a file starts with a formula sign, whatever the separator and the name", () => {
    for (const separator of [";", ",", "\t"] as const) {
      for (const text of starts) {
        const cell = textCell(text, separator);
        const unquoted = cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell;
        expect(unquoted.startsWith("'")).toBe(true);
      }
    }
  });
});
