// The sheet of the stored models: views, dimensions, title block, the ways of dimensioning, third angle, and that the same input gives the same scene.
import { describe, expect, it } from "vitest";
import { renewSheet } from "../../../app/src/drawing/auto.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { dimensionText, sheetNumber } from "../../../app/src/drawing/text.ts";
import { textMeasure } from "../../../app/src/drawing/pdf/font.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import type { DrawingSheet } from "../../../app/src/document/types.ts";
import type { SheetInput, SheetScene } from "../../../app/src/drawing/types.ts";
import { drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { FONTS, counter, storedSheet, textsOf, words, worktopAsShown, inputFor } from "./sheet-helpers.ts";
import { clashes, outsideFrame } from "./scene-geometry.ts";
import { arcFlags } from "./scene-svg.ts";

/** Each dimension as "view side row text", the way a person would read them off the sheet. */
function rows(sheet: DrawingSheet, scene: SheetScene): string[] {
  return sheet.dimensions
    .map((d) => {
      const view = sheet.views.find((v) => v.id === d.view)!.kind;
      const place = d.place.kind === "row" ? `${d.place.side} ${d.place.row}` : d.place.kind;
      return `${view} ${place} ${scene.dimensions.get(d.id)!.text}`;
    })
    .sort();
}

const worktop = (way: "base" | "chain" | "table" = "base") => {
  const { sheet, input } = storedSheet("worktop", way, worktopAsShown);
  return { sheet, input, scene: buildScene(input) };
};

describe("the worktop", () => {
  const { sheet, input, scene } = worktop();

  it("is on A3 across at 1:10, the front view above the view from above and the view from the left beside it", () => {
    expect([sheet.paper, sheet.landscape, scene.width, scene.height]).toEqual(["A3", true, 420, 297]);
    expect(scene.scale).toEqual({ paper: 1, model: 10 });
    const box = (kind: string) => scene.views.get(sheet.views.find((v) => v.kind === kind)!.id)!;
    expect([box("top").width, box("top").height, box("front").height, box("left").width]).toEqual([246, 60, expect.closeTo(3.8, 6), 60]);
    expect(box("front").y + box("front").height).toBeLessThan(box("top").y);
    expect(box("front").x).toBeCloseTo(box("top").x, 6);
    expect(box("left").x).toBeGreaterThan(box("front").x + box("front").width);
    expect(box("left").y).toBeCloseTo(box("front").y, 6);
    for (const name of ["Vorderansicht", "Draufsicht", "Ansicht von links"]) expect(textsOf(scene)).toContain(name);
  });

  it("has every dimension from the common edge in its row", () => {
    expect(rows(sheet, scene)).toEqual(
      [
        "top below 0 200", "top below 1 1400", "top below 2 2460", "top above 0 840", "top above 0 560", "top left 0 60", "top left 0 480", "top left 1 600",
        "top right 0 55", "top right 0 490", "top leader 4× R10", "top leader 4× R5", "left right 0 38",
      ].sort(),
    );
    expect(scene.warnings).toEqual([]);
    expect(scene.pending).toBe(false);
    expect([...scene.dimensions.values()].every((d) => d.state === "ok")).toBe(true);
  });

  it("fills the title block, the legend, the edges and the grain", () => {
    const texts = textsOf(scene);
    for (const value of [
      "Arbeitsplatte", "Spanplatte, Schichtstoff Eiche hell, 38 mm", "vorn und links bekantet, sonst roh", "± 1 mm", "M. Muster", "27.12.2026", "1:10", "in mm", "A3 quer", "1 / 1",
      "Ausschnitte gehen ganz durch.", "Sichtkante", "Laufrichtung des Dekors",
    ])
      expect(texts).toContain(value);
    expect([...scene.fields.keys()].sort()).toEqual(["date", "edges", "format", "material", "name", "scale", "sheet", "title", "tolerance", "units"]);
  });

  it("draws the round corners as quarter circles, hidden edges only in the front view and the marks of the seen edges outside", () => {
    const top = sheet.views.find((v) => v.kind === "top")!.id;
    const front = sheet.views.find((v) => v.kind === "front")!.id;
    const corners = scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "line" && m.owner.view === top ? m.curves.filter((c) => c.kind === "arc") : []));
    expect(corners).toHaveLength(8);
    for (const c of corners) expect(arcFlags(c.center, c.start, c.end, !!c.clockwise).degrees).toBeCloseTo(90, 4);
    expect(corners.map((c) => c.radius).sort((a, b) => a - b)).toEqual([0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1]);
    // Inside a cut-out: the corner bulges away from the middle of its opening.
    for (const c of corners) expect(Math.hypot(c.start.x - c.center.x, c.start.y - c.center.y)).toBeCloseTo(c.radius, 6);
    const dashed = scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "line" && m.dash ? [m.owner.view] : []));
    expect(new Set(dashed)).toEqual(new Set([front]));
    const sight = scene.marks.filter((m) => m.kind === "stroke" && m.owner.kind === "view" && m.dash);
    expect(sight).toHaveLength(2);
    const outline = scene.views.get(top)!;
    const lines = sight.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [c.start] : [])) : []));
    expect(lines.some((p) => Math.abs(p.y - (outline.y + outline.height + 1.2)) < 1e-6)).toBe(true);
    expect(lines.some((p) => Math.abs(p.x - (outline.x - 1.2)) < 1e-6)).toBe(true);
  });

  it("lies cleanly inside the frame, and the strip under it stays free for the check line", () => {
    const crossings: string[] = [];
    expect(clashes(scene, crossings)).toEqual([]);
    expect(crossings).toEqual([]);
    expect(outsideFrame(scene)).toEqual([]);
  });

  it("is measured with the fonts of the PDF and goes through the PDF writer whole", () => {
    const real = buildScene({ ...input, measure: textMeasure(FONTS) });
    expect(real).toEqual(scene);
    const pdf = writeSheetPdf({ scene: real, title: "Arbeitsplatte", fonts: FONTS, picture: () => undefined });
    expect(pdf.missingSigns).toEqual([]);
    expect(pdf.bytes.length).toBeGreaterThan(2000);
  });

  it("gives the same scene for the same input, with no long tails of numbers in its texts", () => {
    expect(buildScene(worktop().input)).toEqual(scene);
    for (const value of textsOf(scene)) expect(value).not.toMatch(/\d[.,]\d{5,}|e[-+]\d|NaN|Infinity|undefined/);
  });

  it("dimensions as a chain with the last link in brackets", () => {
    const chain = worktop("chain");
    const texts = [...chain.scene.dimensions.values()].map((d) => d.text).sort();
    expect(texts).toEqual(["(500)", "(55)", "(60)", "200", "2460", "360", "38", "4× R10", "4× R5", "480", "490", "55", "560", "60", "600", "840"].sort());
    expect(clashes(chain.scene)).toEqual([]);
  });

  it("dimensions as a numbered table with the outer sizes", () => {
    const table = worktop("table");
    expect([...table.scene.dimensions.values()].map((d) => d.text).sort()).toEqual(["2460", "38", "600"]);
    const cells = table.scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "table" && /^[12]$/.test(m.owner.id) ? [`${m.owner.id} ${m.text}`] : []));
    expect(cells).toEqual(expect.arrayContaining(["1 840 × 480", "1 200", "1 60", "1 R10", "2 560 × 490", "2 1400", "2 55", "2 R5"]));
    expect(table.scene.warnings).toEqual([]);
    expect(clashes(table.scene)).toEqual([]);
  });

  it("follows the third angle method: the view from above on top, the view from the left on the left", () => {
    const third = buildScene({ ...input, projection: "third" });
    const box = (kind: string) => third.views.get(sheet.views.find((v) => v.kind === kind)!.id)!;
    expect(box("top").y + box("top").height).toBeLessThan(box("front").y);
    expect(box("left").x + box("left").width).toBeLessThan(box("front").x);
    expect([...third.dimensions.values()].map((d) => d.text)).toEqual([...scene.dimensions.values()].map((d) => d.text));
    const circle = (s: SheetScene) => s.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "title" && m.owner.id === "projection" ? m.curves.flatMap((c) => (c.kind === "circle" ? [c.center.x] : [])) : []))[0]!;
    expect(circle(third)).toBeLessThan(circle(scene));
  });

  it("writes numbers the way the document's units and language do", () => {
    expect(sheetNumber(25.4, { lengthUnit: "in" }, false)).toBe("1");
    expect(sheetNumber(12.5, { lengthUnit: "mm" }, false)).toBe("12.5");
    const english: SheetInput = { ...input, format: { settings: { lengthUnit: "cm" }, decimalComma: false }, words: { ...words, number: (mm) => sheetNumber(mm, { lengthUnit: "cm" }, false) } };
    expect([...buildScene(english).dimensions.values()].map((d) => d.text)).toContain("246");
  });
});

describe("the bracket and the small table", () => {
  it.each(["base", "chain", "table"] as const)("gives a clean bracket sheet, %s", (way) => {
    const { sheet, input } = storedSheet("bracket", way);
    const scene = buildScene(input);
    const texts = [...scene.dimensions.values()].map((d) => d.text);
    // The counterbores do not go through, so every diameter says how deep it is.
    for (const value of ["60", "40", "50", "R10", "R4", "⌀8,5 durch"]) expect(texts).toContain(value);
    // With the table the holes seen from above are listed there instead of dimensioned.
    expect(["2× ⌀6,6 durch", "2× ⌀11 × 3,4 tief"].filter((value) => texts.includes(value))).toHaveLength(way === "table" ? 0 : 2);
    expect(sheet.views.map((v) => v.kind)).toEqual(["top", "front", "left"]);
    // Its four chamfers get no dimension, and the sheet says so on the screen only.
    expect(scene.warnings).toEqual([{ kind: "unexplained", faces: 4 }]);
    const hint = scene.marks.find((m) => m.kind === "text" && m.text === words.unexplained);
    expect(hint?.screenOnly).toBe(true);
    expect(clashes(scene)).toEqual([]);
    expect(outsideFrame(scene)).toEqual([]);
  });

  it("gives an assembly its outer sizes", () => {
    const { input } = storedSheet("small-table");
    const scene = buildScene(input);
    expect([...scene.dimensions.values()].map((d) => d.text)).toEqual(expect.arrayContaining(["600", "400"]));
    expect(scene.dimensions.size).toBe(3);
    expect(scene.warnings).toEqual([]);
    expect(clashes(scene)).toEqual([]);
  });

  it("makes the automatic dimensions again for another way and keeps the user's own", () => {
    const { sheet } = storedSheet("worktop");
    const stored = drawingAnswers("worktop");
    const facts = stored.answers.facts!;
    const own = { ...sheet.dimensions[0]!, id: "own", automatic: undefined, place: { kind: "line", side: "left", offset: 31 } } as const;
    const { automatic: _, ...mine } = own;
    const edited: DrawingSheet = { ...sheet, dimensions: [mine, ...sheet.dimensions.slice(1)] };
    const id = counter();
    const renewed = renewSheet(edited, { way: "chain", bodies: stored.bodies, low: facts.min, high: facts.max, facts, newId: () => `n${id()}` });
    expect(renewed.dimensions[0]).toEqual(mine);
    expect(renewed.dimensions.filter((d) => d.automatic).length).toBeGreaterThan(10);
    expect(renewed.dimensions.some((d) => d.bracket)).toBe(true);
    expect(renewed.views).toBe(edited.views);
  });
});

describe("the own texts beside a value", () => {
  const written = (d: Partial<Parameters<typeof dimensionText>[0]>) => dimensionText({ kind: "distance", ...d }, 55, String);

  it("stand a space apart", () => {
    expect([written({ after: "± 1" }), written({ after: "mm" }), written({ before: "ca." }), written({ before: "2×", after: "tief" })]).toEqual(["55 ± 1", "55 mm", "ca. 55", "2× 55 tief"]);
    expect(written({ after: "± 1", bracket: true })).toBe("(55 ± 1)");
  });

  it("cling to the number when they start with what belongs to it, or bring their own space", () => {
    for (const after of ["°", "%", '"', "'", "×40", ",5", ".", ")"]) expect(written({ after })).toBe(`55${after}`);
    expect([written({ after: " ± 1" }), written({ before: "ca. " }), written({ before: "(" }), written({ before: "⌀" })]).toEqual(["55 ± 1", "ca. 55", "(55", "⌀55"]);
  });

  it("are measured with their space on the sheet, the same text that goes into the file", () => {
    const { sheet, input } = worktop();
    const id = sheet.dimensions.find((d) => sheet.views.find((v) => v.id === d.view)!.kind === "left")!.id;
    const withText = (after: string) => buildScene({ ...input, sheet: { ...sheet, dimensions: sheet.dimensions.map((d) => (d.id === id ? { ...d, after } : d)) } });
    const spaced = withText("± 1");
    expect(spaced.dimensions.get(id)!.text).toBe("38 ± 1");
    expect(textsOf(spaced)).toContain("38 ± 1");
    const wide = (scene: SheetScene) => Math.max(scene.dimensions.get(id)!.box.width, scene.dimensions.get(id)!.box.height);
    expect(wide(spaced)).toBeGreaterThan(wide(withText(" ±1")));
  });
});

describe("a sheet that stands upright", () => {
  it.each(["A4", "A3"] as const)("holds everything inside its frame on %s, the title block of 180 mm included", (paper) => {
    const { sheet } = worktop();
    const stored = drawingAnswers("worktop");
    const facts = stored.answers.facts!;
    const id = counter();
    // As the command does it: the other paper, and the automatic dimensions laid out again for it.
    const turned = renewSheet({ ...sheet, paper, landscape: false, scale: undefined }, { way: "base", bodies: stored.bodies, low: facts.min, high: facts.max, facts, newId: () => `n${id()}`, before: { sheet, projection: "first" } });
    const scene = buildScene(inputFor("worktop", turned));
    expect([scene.width, scene.height]).toEqual(paper === "A4" ? [210, 297] : [297, 420]);
    expect(outsideFrame(scene)).toEqual([]);
    expect(scene.warnings.filter((w) => w.kind === "doesNotFit")).toEqual([]);
    expect(textsOf(scene)).toContain(`${paper} hoch`);
    // On A4 the title block is as wide as the frame.
    const title = scene.fields.get("title")!;
    expect(title.x).toBeGreaterThanOrEqual(20);
    expect(title.x + title.width).toBeLessThanOrEqual(scene.width - 10);
    const crossings: string[] = [];
    expect(clashes(scene, crossings)).toEqual([]);
  });
});
