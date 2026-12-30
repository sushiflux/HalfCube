// What the tab of a sheet says, also after the body it showed is gone.
import { describe, expect, it } from "vitest";
import type { Drawing, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { partName, sheetTitle, sizeText } from "../../../app/src/screens/main/drawing/sheets/sheet-title.ts";
import { format } from "../drawing/sheet-helpers.ts";

const { t } = makeState("de");
const doc = { components: [{ id: "h1", name: "Seite", bodies: [{ id: "b1", name: "Brett" }] }] } as unknown as HalfCubeDocument;
const drawing = { name: "Schrank", parts: [{ id: "p1", number: 1, bodies: ["b1"] }, { id: "p2", number: 2, bodies: ["gone"] }] } as unknown as Drawing;
const sheet = (values: Partial<DrawingSheet>): DrawingSheet => ({ id: "s1", ...values }) as DrawingSheet;

describe("sheet titles", () => {
  it("says the own name, the list, the part or the drawing", () => {
    expect(sheetTitle(t, doc, drawing, sheet({ name: "Übersicht" }))).toBe("Übersicht");
    expect(sheetTitle(t, doc, drawing, sheet({ list: true }))).toBe("Zuschnittliste");
    expect(sheetTitle(t, doc, drawing, sheet({ target: { kind: "body", body: "b1" } }))).toBe("Brett");
    expect(sheetTitle(t, doc, drawing, sheet({ target: { kind: "component", component: "h1" } }))).toBe("Seite");
    expect(sheetTitle(t, doc, drawing, sheet({}))).toBe("Schrank");
  });

  it("calls a part whose body is gone by its number", () => {
    expect(partName(t, doc, drawing.parts![1]!)).toBe("Nummer 2");
    expect(sheetTitle(t, doc, drawing, sheet({ target: { kind: "body", body: "gone" } }))).toBe("Nummer 2");
  });

  it("writes cut sizes of a board and of a round part", () => {
    expect(sizeText({ kind: "box", length: 800, width: 500, thickness: 22 } as never, format)).toBe("800 × 500 × 22 mm");
    expect(sizeText({ kind: "round", length: 30, diameter: 8 } as never, format)).toBe("30 × Ø 8 mm");
    expect(sizeText({ kind: "box", length: 800, width: 500, thickness: 22 } as never, { settings: { lengthUnit: "cm" }, decimalComma: true })).toBe("80 × 50 × 2,2 cm");
  });
});
