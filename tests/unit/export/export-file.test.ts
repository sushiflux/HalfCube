// The pure parts of the export: the separator and byte order tools for CSV text and the building of an export file (which bodies, the separator, the byte order
// mark, the size check, the suggested file name).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { CSV_SEPARATORS, defaultSeparator, encodeText, SEPARATOR_CHAR, withBom } from "../../../app/src/export/csv-text.ts";
import { buildExportFile, existingBodyIds, onlyBodies, sanitizeFileName, suggestedFileName } from "../../../app/src/export/export-file.ts";
import type { BomCsvFunction } from "../../../app/src/export/export-file.ts";
import { bomCsv, quoteField, separatorOf } from "../../../app/src/materials/bom-csv.ts";
import type { ModelView } from "../../../app/src/model/editors.ts";
import { body, bomDocument, modelOf } from "../materials/bom-fixture.ts";

/** True when the text holds no lone surrogate (String.isWellFormed, which the configured TypeScript library does not know yet). */
function isWellFormed(text: string): boolean {
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}

const BOM = "﻿";

describe("separators", () => {
  it("German starts with the semicolon, English with the comma", () => {
    expect(defaultSeparator("de")).toBe("semicolon");
    expect(defaultSeparator("en")).toBe("comma");
    expect(CSV_SEPARATORS).toEqual(["semicolon", "comma", "tab"]);
  });

  it("maps each separator to its character", () => {
    expect(CSV_SEPARATORS.map((name) => SEPARATOR_CHAR[name])).toEqual([";", ",", "\t"]);
  });

  it("sets or removes the byte order mark, whatever the text had", () => {
    expect(withBom("a", true)).toBe(`${BOM}a`);
    expect(withBom(`${BOM}a`, true)).toBe(`${BOM}a`);
    expect(withBom(`${BOM}a`, false)).toBe("a");
    expect(withBom("a", false)).toBe("a");
    expect([...encodeText(withBom("ä", true))]).toEqual([0xef, 0xbb, 0xbf, 0xc3, 0xa4]);
  });
});

function document(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Sensorgehäuse", documentId: "doc" });
  return {
    ...base,
    components: [
      { id: "root", name: "Sensorgehäuse", bodies: [{ id: "b1", name: "Deckel", createdBy: "f1", visible: true }, { id: "b2", name: "Boden", createdBy: "f2", visible: false }, { id: "b3", name: "Verbraucht", createdBy: "f3", visible: true }] },
      { id: "c2", name: "Antrieb", bodies: [{ id: "b4", name: "Welle", createdBy: "f4", visible: true }] },
    ],
  };
}

const view = (ids: string[]): ModelView => ({ bodies: ids.map((id) => ({ id, preview: false })) }) as unknown as ModelView;
const model = view(["b1", "b2", "b4"]);

/** A stand-in for the bill of materials: a header and one row per body of the document it is given, with the separator it is asked for (that of the language otherwise). */
const fakeBom: BomCsvFunction = (doc, _model, lang, options) => {
  const separator = options?.separator ?? separatorOf(lang);
  const line = (fields: string[]) => fields.map((f) => quoteField(f, separator)).join(separator);
  const rows = doc.components.flatMap((c) => c.bodies.map((b) => line([c.name, b.name, lang === "de" ? "1,5" : "1.5"])));
  return [line(["Komponente", "Körper", "Masse [g]"]), ...rows].join("\r\n") + "\r\n";
};

describe("which bodies there are", () => {
  it("are the document's bodies the model has, in document order; a preview body is not one", () => {
    expect(existingBodyIds(document(), model)).toEqual(["b1", "b2", "b4"]);
    expect(existingBodyIds(document(), { bodies: [{ id: "b1", preview: true }, { id: "b4", preview: false }] } as unknown as ModelView)).toEqual(["b4"]);
    expect(existingBodyIds(document(), view([]))).toEqual([]);
  });

  it("onlyBodies keeps the chosen bodies and drops a component that has none left, in itself and below", () => {
    const only = onlyBodies(document(), new Set(["b4", "b2"]));
    expect(only.components.map((c) => [c.id, c.bodies.map((b) => b.id)])).toEqual([
      ["root", ["b2"]],
      ["c2", ["b4"]],
    ]);
    expect(onlyBodies(document(), new Set(["b4"])).components.map((c) => c.id)).toEqual(["root", "c2"]);
    expect(onlyBodies(document(), new Set(["b1"])).components.map((c) => c.id)).toEqual(["root"]);
  });
});

describe("the file name", () => {
  it("is the part's name, the kind and the extension, without anything a file name cannot hold", () => {
    expect(suggestedFileName(document(), "Stueckliste", ".csv")).toBe("Sensorgehäuse-Stueckliste.csv");
    expect(sanitizeFileName('Teil: A/B* "x"?')).toBe("Teil_ A_B_ _x__");
    expect(sanitizeFileName("  Name. . ")).toBe("Name");
    expect(sanitizeFileName("")).toBe("export");
    expect(sanitizeFileName("???")).toBe("export");
    expect(sanitizeFileName("a".repeat(300))).toHaveLength(100);
    // At most 100 characters, cut between characters: an emoji (two UTF-16 units) on the cut stays whole or goes, never half.
    const emoji = sanitizeFileName(`${"a".repeat(99)}😀bcd`);
    expect(isWellFormed(emoji)).toBe(true);
    expect(emoji).toBe(`${"a".repeat(99)}😀`);
    expect(Array.from(sanitizeFileName("😀".repeat(300)))).toHaveLength(100);
    expect(isWellFormed(sanitizeFileName("😀".repeat(300)))).toBe(true);
    expect(sanitizeFileName("..\\..\\evil")).toBe(".._.._evil");
    expect(suggestedFileName({ components: [] }, "BOM", ".csv")).toBe("export-BOM.csv");
  });
});

describe("buildExportFile", () => {
  const base = { format: "bom-csv" as const, doc: document(), view: model, language: "de" as const, bomCsv: fakeBom };

  it("writes the bill of materials of all bodies with a byte order mark and the semicolon of the German interface", () => {
    const result = buildExportFile(base);
    expect(result).toMatchObject({ ok: true, bodies: ["b1", "b2", "b4"] });
    if (!result.ok) return;
    expect(result.text).toBe(`${BOM}Komponente;Körper;Masse [g]\r\nSensorgehäuse;Deckel;1,5\r\nSensorgehäuse;Boden;1,5\r\nAntrieb;Welle;1,5\r\n`);
    expect([...result.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(result.bytes.subarray(3))).toContain("Körper");
  });

  it("hands the source only the chosen bodies", () => {
    const result = buildExportFile({ ...base, bodies: ["b4"] });
    expect(result.ok && result.text).toBe(`${BOM}Komponente;Körper;Masse [g]\r\nAntrieb;Welle;1,5\r\n`);
  });

  it("changes the separator: a comma makes the decimal comma a quoted field, a tab needs no quotes", () => {
    const comma = buildExportFile({ ...base, bodies: ["b4"], separator: "comma" });
    expect(comma.ok && comma.text).toBe(`${BOM}Komponente,Körper,Masse [g]\r\nAntrieb,Welle,"1,5"\r\n`);
    const tab = buildExportFile({ ...base, bodies: ["b4"], separator: "tab" });
    expect(tab.ok && tab.text).toBe(`${BOM}Komponente\tKörper\tMasse [g]\r\nAntrieb\tWelle\t1,5\r\n`);
  });

  it("asks the source for the separator of the language unless one is chosen", () => {
    const asked: (string | undefined)[] = [];
    const spy: BomCsvFunction = (doc, model, lang, options) => {
      asked.push(options?.separator);
      return fakeBom(doc, model, lang, options);
    };
    buildExportFile({ ...base, bomCsv: spy });
    buildExportFile({ ...base, language: "en", bomCsv: spy });
    buildExportFile({ ...base, language: "en", bomCsv: spy, separator: "semicolon" });
    buildExportFile({ ...base, bomCsv: spy, separator: "tab" });
    expect(asked).toEqual([";", ",", ";", "\t"]);
    const english = buildExportFile({ ...base, bodies: ["b4"], language: "en" });
    expect(english.ok && english.text).toBe(`${BOM}Komponente,Körper,Masse [g]\r\nAntrieb,Welle,1.5\r\n`);
  });

  it("leaves the byte order mark out when asked, and puts it in when the source forgot it", () => {
    const without = buildExportFile({ ...base, bom: false });
    expect(without.ok && without.text.startsWith("Komponente")).toBe(true);
    const sourceWithBom = buildExportFile({ ...base, bomCsv: () => `${BOM}a;b\r\n` });
    expect(sourceWithBom.ok && sourceWithBom.text).toBe(`${BOM}a;b\r\n`);
  });

  it("refuses without bodies, with an unknown body and over the size limit", () => {
    expect(buildExportFile({ ...base, view: view([]) })).toEqual({ ok: false, reason: "no_bodies" });
    expect(buildExportFile({ ...base, bodies: [] })).toEqual({ ok: false, reason: "no_bodies" });
    expect(buildExportFile({ ...base, bodies: ["b1", "b3"] })).toEqual({ ok: false, reason: "unknown_body", id: "b3" });
    const huge = buildExportFile({ ...base, bomCsv: () => `a;b\r\n${"x;y\r\n".repeat(4 * 1024 * 1024)}` });
    expect(huge).toMatchObject({ ok: false, reason: "too_large", maxSize: 16 * 1024 * 1024 });
  });
});

describe("with the real bill of materials (materials/bom-csv.ts)", () => {
  const doc = bomDocument([{ id: "root", name: "Teil", bodies: [body("b1", "=Deckel", { material: "x1" }), body("b2", "Boden, innen")] }]);
  const real = { format: "bom-csv" as const, doc, view: modelOf({ b1: 1000, b2: 2000 }) as unknown as ModelView, language: "de" as const, bomCsv };
  const rowsOf = (text: string) => text.replace(BOM, "").split(String.fromCharCode(13, 10)).filter((l) => l !== "");

  it("lists only the chosen bodies; a name that starts like a formula keeps its guard, and the sum row is there", () => {
    const result = buildExportFile({ ...real, bodies: ["b1"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const rows = rowsOf(result.text);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain("'=Deckel");
    expect(result.text).not.toContain("Boden");
    expect(result.text.startsWith(BOM)).toBe(true);
  });

  it("changes the separator with the quoting the new separator needs: a name with a comma is plain for the semicolon and the tab and quoted for the comma", () => {
    const semicolon = buildExportFile({ ...real, bodies: ["b2"] });
    const comma = buildExportFile({ ...real, bodies: ["b2"], separator: "comma" });
    const tab = buildExportFile({ ...real, bodies: ["b2"], separator: "tab" });
    if (!semicolon.ok || !comma.ok || !tab.ok) throw new Error("the file was not built");
    expect(rowsOf(semicolon.text)[1]).toContain(";Boden, innen;");
    expect(rowsOf(comma.text)[1]).toContain('"Boden, innen"');
    expect(rowsOf(tab.text)[1]).toContain(String.fromCharCode(9) + "Boden, innen" + String.fromCharCode(9));
    // The same table in the three spellings: every record has the same number of fields once the quotes are read.
    const widths = [semicolon, comma, tab].map((r) => rowsOf(r.text)[0]!.split(r === semicolon ? ";" : r === comma ? "," : String.fromCharCode(9)).length);
    expect(new Set(widths).size).toBe(1);
  });
});
