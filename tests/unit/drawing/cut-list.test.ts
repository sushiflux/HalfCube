// The sheet of the parts list: the table on an upright A4, further pages for a long list, long names, and that nothing lies on the title block or is cut without a sign.
import { describe, expect, it } from "vitest";
import type { DrawingPartSize, DrawingSheet } from "../../../app/src/document/types.ts";
import { cutList, listPageCount, type CutListInput, type ListWords } from "../../../app/src/drawing/cut-list.ts";
import { roomOf } from "../../../app/src/drawing/layout.ts";
import type { ListRow } from "../../../app/src/drawing/parts.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { wrapText } from "../../../app/src/drawing/text.ts";
import type { SceneMark, SceneText, SheetScene } from "../../../app/src/drawing/types.ts";
import { textBox } from "./scene-geometry.ts";
import { FONTS, measure, textsOf, words } from "./sheet-helpers.ts";

export const listWords: ListWords = {
  heading: (title) => `Zuschnittliste ${title}`,
  columns: { number: "Nr.", part: "Teil", count: "Anz.", material: "Material", length: "Länge", width: "Breite", thickness: "Dicke", done: "fertig" },
  footnote: "Länge × Breite × Dicke in mm, je Teil das Fertigmaß.",
  noScale: "ohne",
  fresh: "neu",
  noSize: "– = Maß nicht bestimmbar.",
  unchecked: "? = nicht geprüft, der Körper ist nicht gebaut.",
  empty: "Keine Teile.",
};

const sheet: DrawingSheet = { id: "z2", paper: "A4", landscape: false, views: [], dimensions: [], title: {}, notes: [], list: true };
const board = (length: number, width: number, thickness: number): DrawingPartSize => ({ kind: "board", length, width, thickness });
const row = (number: number, extra: Partial<ListRow> = {}): ListRow => ({ key: `z${100 + number}`, part: `z${100 + number}`, number, state: "ok", name: `Teil ${number}`, material: "Buche massiv", count: 1, size: board(800, 500, 22), bodies: [`b${number}`], ...extra });

const input = (rows: readonly ListRow[], extra: Partial<CutListInput> = {}): CutListInput => ({
  sheet,
  rows,
  projection: "first",
  defaults: { title: "Beistelltisch", material: "Buche massiv" },
  words,
  list: listWords,
  measure,
  firstPage: 2,
  ...extra,
});

const paperMarks = (scene: SheetScene): SceneMark[] => scene.marks.filter((m) => !m.screenOnly);
const rowTexts = (scene: SheetScene): SceneText[] => scene.marks.filter((m): m is SceneText => m.kind === "text" && m.owner.kind === "table");

/** Nothing of the table or its words leaves the frame or reaches the title block. */
function inPlace(scene: SheetScene): void {
  const room = roomOf("A4", false, 0, 0);
  for (const mark of scene.marks) {
    if (mark.owner.kind !== "table") continue;
    const boxes = mark.kind === "text" ? [textBox(mark)] : mark.kind === "stroke" ? mark.curves.flatMap((c) => (c.kind === "line" ? [{ x: Math.min(c.start.x, c.end.x), y: Math.min(c.start.y, c.end.y), width: Math.abs(c.end.x - c.start.x), height: Math.abs(c.end.y - c.start.y) }] : [])) : [];
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(room.frame.x - 1e-6);
      expect(b.x + b.width).toBeLessThanOrEqual(room.frame.x + room.frame.width + 1e-6);
      expect(b.y + b.height).toBeLessThanOrEqual(room.title.y + 1e-6);
    }
  }
}

describe("the sheet of the parts list", () => {
  const rows = [
    row(1, { name: "Platte" }),
    row(2, { name: "Bein", count: 4, size: board(698, 50, 50) }),
    row(3, { name: "Zarge lang", count: 2, size: board(640, 80, 19) }),
    row(4, { name: "Zarge kurz", count: 2, size: board(340, 80, 19) }),
    row(5, { name: "Ablagebrett", material: "Multiplex Birke", size: board(640, 340, 15) }),
  ];

  it("is one upright A4 page with heading, table, a box to tick for each part and the title block without a scale", () => {
    const { pages, warnings } = cutList(input(rows));
    expect(warnings).toEqual([]);
    expect(pages).toHaveLength(1);
    const { scene } = pages[0]!;
    expect([scene.width, scene.height]).toEqual([210, 297]);
    const texts = textsOf(scene);
    expect(texts).toEqual(expect.arrayContaining(["Zuschnittliste Beistelltisch", "Nr.", "Anz.", "fertig", "Platte", "Multiplex Birke", "698", "ohne", "A4 hoch", "2 / 2", "Länge × Breite × Dicke in mm, je Teil das Fertigmaß."]));
    expect(texts).not.toContain("1:1");
    const ticks = scene.marks.filter((m) => m.kind === "stroke" && m.curves.length === 4 && m.curves.every((c) => c.kind === "line" && Math.hypot(c.end.x - c.start.x, c.end.y - c.start.y) === 4));
    expect(ticks).toHaveLength(5);
    expect(pages[0]!.rows.get("z101")).toEqual({ x: 20, y: 42, width: 180, height: 10 });
    inPlace(scene);
  });

  it("writes a PDF with every sign", () => {
    const { pages } = cutList(input([row(1, { size: { kind: "round", length: 30, diameter: 8 }, name: "Dübel" })]));
    expect(textsOf(pages[0]!.scene)).toContain("⌀8");
    const pdf = writeSheetPdf({ scene: pages[0]!.scene, title: "Liste", fonts: FONTS, picture: () => undefined });
    expect(pdf.missingSigns).toEqual([]);
  });

  it("goes on to further pages, each with heading, heads and title block, and counts them", () => {
    const many = Array.from({ length: 70 }, (_, i) => row(i + 1));
    const given = input(many, { firstPage: 3, pageCount: 7 });
    const { pages } = cutList(given);
    expect(pages.length).toBe(listPageCount(given));
    expect(pages.length).toBeGreaterThan(2);
    const numbers: string[] = [];
    pages.forEach(({ scene, rows: boxes }, i) => {
      expect(textsOf(scene)).toEqual(expect.arrayContaining(["Zuschnittliste Beistelltisch", "Nr.", `${3 + i} / 7`, "Beistelltisch"]));
      numbers.push(...boxes.keys());
      inPlace(scene);
    });
    expect(numbers).toEqual(many.map((r) => r.key));
  });

  it("wraps a long name and material and cuts nothing", () => {
    const name = "Seitenwand links aussen mit Ausschnitt für die Kabeldurchführung und Bohrreihe";
    const material = "Multiplex_Birke_geölt_und_gewachst_in_der_besonders_dicken_Ausführung";
    const { pages, warnings } = cutList(input([row(1, { name, material }), row(2)]));
    expect(warnings).toEqual([]);
    const own = rowTexts(pages[0]!.scene).filter((t) => t.owner.kind === "table" && t.owner.id === "z101");
    const joined = own.map((t) => t.text).join("");
    expect(joined.replaceAll(" ", "")).toContain(name.replaceAll(" ", ""));
    expect(joined).toContain("besonders");
    expect(joined).not.toContain("…");
    expect(pages[0]!.rows.get("z101")!.height).toBeGreaterThan(10);
    // The next row begins where the tall one ends.
    const first = pages[0]!.rows.get("z101")!;
    expect(pages[0]!.rows.get("z102")!.y).toBe(first.y + first.height);
  });

  it("says with an ellipsis and a warning when a text is longer than any name may be", () => {
    const { pages, warnings } = cutList(input([row(1, { name: "Brett ".repeat(200) })]));
    expect(textsOf(pages[0]!.scene).some((t) => t.endsWith("…"))).toBe(true);
    expect(warnings).toEqual([expect.objectContaining({ kind: "nameCut", number: 1 })]);
    inPlace(pages[0]!.scene);
  });

  it("wraps a single word that is too long at any sign", () => {
    const { lines, cut } = wrapText(measure, "A".repeat(40), 4, false, 30, 8);
    expect(cut).toBe(false);
    expect(lines.join("")).toBe("A".repeat(40));
    for (const line of lines) expect(measure(line, 4, false)).toBeLessThanOrEqual(30);
  });

  it("keeps the widest name a row may have complete", () => {
    const { pages, warnings } = cutList(input([row(1, { name: "W".repeat(80) })]));
    expect(warnings).toEqual([]);
    expect(textsOf(pages[0]!.scene).filter((w) => w.startsWith("W")).join("")).toBe("W".repeat(80));
    inPlace(pages[0]!.scene);
  });

  it("makes a long number smaller and never cuts it", () => {
    const { pages } = cutList(input([row(1, { size: board(123456.789, 50, 10) })]));
    expect(textsOf(pages[0]!.scene)).toContain(words.number(123456.789));
  });

  it("shows a part that is gone on the screen only, without room for it on paper, and writes new and unchecked ones", () => {
    const lost = row(2, { state: "lost", name: "Weg" });
    const fresh: ListRow = { key: "new:b9", state: "new", name: "Neu dazu", material: "", count: 1, bodies: ["b9"] };
    const unknown = row(3, { state: "unknown", count: 2 });
    const { pages, warnings } = cutList(input([row(1), lost, unknown, fresh, row(4, { off: true, name: "Aus" })]));
    const { scene, rows: boxes } = pages[0]!;
    const printed = paperMarks(scene).flatMap((m) => (m.kind === "text" ? [m.text] : []));
    expect(printed).not.toContain("Weg");
    expect(textsOf(scene)).toContain("Weg");
    expect(textsOf(scene)).not.toContain("Aus");
    expect(printed).toEqual(expect.arrayContaining(["neu", "2?", "Neu dazu", listWords.noSize, listWords.unchecked]));
    expect(boxes.get("z103")!.y).toBe(boxes.get("z101")!.y + boxes.get("z101")!.height);
    expect(boxes.get("z102")!.y).toBeGreaterThan(boxes.get("new:b9")!.y + boxes.get("new:b9")!.height);
    expect(warnings.map((w) => w.kind)).toEqual(["partLost", "partUnknown", "partNew"]);
    inPlace(scene);
  });

  it("says that there is no part", () => {
    expect(textsOf(cutList(input([])).pages[0]!.scene)).toContain("Keine Teile.");
  });

  it("keeps notes above the title block clear of the rows", () => {
    const noted = { ...sheet, notes: ["Kanten brechen.", "Alles schleifen."] };
    const { pages } = cutList(input(Array.from({ length: 30 }, (_, i) => row(i + 1)), { sheet: noted }));
    for (const page of pages) {
      const note = page.scene.marks.find((m): m is SceneText => m.kind === "text" && m.text === "Kanten brechen.")!;
      for (const b of page.rows.values()) expect(b.y + b.height).toBeLessThan(note.at.y - note.height);
    }
  });
});
