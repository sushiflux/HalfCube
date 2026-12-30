// Paper sizes, the place of the title block on each of them, the fields along the frame and the way a scale is written and typed.
import { describe, expect, it } from "vitest";
import type { DrawingSheet } from "../../../app/src/document/types.ts";
import { DOCUMENT_SCHEMA } from "../../../app/src/document/generated/document-schema.ts";
import { roomOf } from "../../../app/src/drawing/layout.ts";
import { NARROW_TITLE_BLOCK, TITLE_BLOCK, frameOf, paperFits, paperName, paperSize, titleBlockOf } from "../../../app/src/drawing/paper.ts";
import { parseScale, scaleText } from "../../../app/src/drawing/scale-text.ts";
import type { SceneStroke, SceneText } from "../../../app/src/drawing/types.ts";
import { letterName, zoneGrid, zoneMarks, zonesByDefault } from "../../../app/src/drawing/zones.ts";

type Paper = DrawingSheet["paper"];

/** Short and long side in mm. */
const SIZES: Readonly<Record<Exclude<Paper, "custom">, readonly [number, number]>> = {
  A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210],
  ansiA: [215.9, 279.4], ansiB: [279.4, 431.8], ansiC: [431.8, 558.8], ansiD: [558.8, 863.6], ansiE: [863.6, 1117.6], legal: [215.9, 355.6],
  archA: [228.6, 304.8], archB: [304.8, 457.2], archC: [457.2, 609.6], archD: [609.6, 914.4], archE: [914.4, 1219.2], archE1: [762, 1066.8],
};
const PAPERS = Object.keys(SIZES) as Exclude<Paper, "custom">[];
const EVERY = PAPERS.flatMap((paper) => [true, false].map((landscape) => [paper, landscape] as const));

describe("the paper", () => {
  it("knows every size a sheet can name", () => {
    const fields = JSON.stringify(DOCUMENT_SCHEMA);
    for (const paper of PAPERS) expect(fields).toContain(`"${paper}"`);
  });

  it.each(PAPERS)("has the size of %s in both directions", (paper) => {
    const [short, long] = SIZES[paper];
    expect(paperSize(paper, true).width).toBeCloseTo(long, 9);
    expect(paperSize(paper, true).height).toBeCloseTo(short, 9);
    expect(paperSize(paper, false).width).toBeCloseTo(short, 9);
    expect(paperSize(paper, false).height).toBeCloseTo(long, 9);
  });

  it.each(EVERY)("keeps the frame of %s (landscape %s) 20 mm from the left and 10 mm from the other edges", (paper, landscape) => {
    const { width, height } = paperSize(paper, landscape), frame = frameOf(paper, landscape);
    expect(frame.x).toBe(20);
    expect(frame.y).toBe(10);
    expect(width - (frame.x + frame.width)).toBeCloseTo(10, 9);
    expect(height - (frame.y + frame.height)).toBeCloseTo(10, 9);
  });

  it("takes a size of its own as it lies", () => {
    expect(paperSize("custom", true, { width: 500, height: 300 })).toEqual({ width: 500, height: 300 });
    expect(frameOf("custom", true, { width: 500, height: 300 })).toEqual({ x: 20, y: 10, width: 470, height: 280 });
  });

  it("names the paper", () => {
    const name = (paper: Paper) => paperName({ paper, landscape: true }, true);
    expect([name("A3"), name("ansiA"), name("ansiB"), name("ansiE"), name("legal"), name("archE1")]).toEqual(["A3", "Letter", "Tabloid", "ANSI E", "Legal", "Arch E1"]);
    expect(paperName({ paper: "custom", landscape: true, size: { width: 500.25, height: 300 } }, true)).toBe("500,3 × 300 mm");
    expect(paperName({ paper: "custom", landscape: true, size: { width: 500.5, height: 300 } }, false)).toBe("500.5 × 300 mm");
  });
});

describe("the place of the title block", () => {
  it.each(["A4", "A3", "A2"] as const)("is on %s the one the sheet is laid out with", (paper) => {
    for (const landscape of [true, false]) {
      const place = titleBlockOf(frameOf(paper, landscape), false);
      expect(place.box).toEqual(roomOf(paper, landscape, 0, 0).title);
      expect(place).toMatchObject({ narrow: false, fits: true });
    }
  });

  it.each(EVERY)("lies in the frame of %s (landscape %s), also with its additional row", (paper, landscape) => {
    const frame = frameOf(paper, landscape);
    for (const stamped of [false, true]) {
      const { box, fits, narrow } = titleBlockOf(frame, stamped);
      expect(fits).toBe(true);
      expect(narrow).toBe(paper === "A5" && !landscape);
      expect(box.x).toBeGreaterThanOrEqual(frame.x - 1e-9);
      expect(box.y).toBeGreaterThanOrEqual(frame.y);
      expect(box.x + box.width).toBeCloseTo(frame.x + frame.width, 9);
      expect(box.y + box.height).toBeCloseTo(frame.y + frame.height, 9);
      expect(box.height).toBe((narrow ? NARROW_TITLE_BLOCK : TITLE_BLOCK).height + (stamped ? 11 : 0));
    }
    expect(paperFits(paper, landscape)).toBe(true);
  });

  it("is narrow where the usual one is wider than the frame", () => {
    const of = (width: number) => titleBlockOf({ x: 20, y: 10, width, height: 200 }, false);
    expect(of(180)).toMatchObject({ narrow: false, fits: true });
    expect(of(179.9)).toMatchObject({ narrow: true, fits: true });
    expect(of(118)).toMatchObject({ narrow: true, fits: true });
    expect(of(117.9)).toMatchObject({ narrow: true, fits: false });
  });

  it("refuses a size of its own that has no room for it", () => {
    const fits = (width: number, height: number) => paperFits("custom", width >= height, { width, height });
    // The frame is 30 mm narrower and 20 mm lower than the paper.
    expect(fits(148, 300)).toBe(true);
    expect(fits(147.9, 300)).toBe(false);
    expect(fits(100, 100)).toBe(false);
    // Narrow: 77 mm of block and 20 mm above it.
    expect(fits(150, 117)).toBe(true);
    expect(fits(150, 116.9)).toBe(false);
    // Usual width: 55 mm of block.
    expect(fits(210, 95)).toBe(true);
    expect(fits(210, 94.9)).toBe(false);
  });
});

describe("the fields along the frame", () => {
  it.each([
    ["A0", 24, 16], ["A1", 16, 12], ["A2", 12, 8], ["A3", 8, 6], ["A4", 6, 4],
  ] as const)("number %s as %i by %i", (paper, long, short) => {
    const lying = zoneGrid(paper, true), upright = zoneGrid(paper, false);
    expect([lying.columns.length - 1, lying.rows.length - 1]).toEqual([long, short]);
    expect([upright.columns.length - 1, upright.rows.length - 1]).toEqual([short, long]);
  });

  it.each(EVERY)("are 50 mm from the middle of %s (landscape %s), the corner ones taking the rest", (paper, landscape) => {
    const { width, height } = paperSize(paper, landscape), grid = zoneGrid(paper, landscape);
    for (const [side, borders] of [[width, grid.columns], [height, grid.rows]] as const) {
      borders.slice(1, -1).forEach((at) => expect((at - side / 2) / 50).toBeCloseTo(Math.round((at - side / 2) / 50), 9));
      const lengths = borders.slice(1).map((at, i) => at - borders[i]!);
      expect(Math.min(...lengths)).toBeGreaterThanOrEqual(10 - 1e-9);
      // All but the two at the corners.
      expect(lengths.slice(1, -1).map((long) => Math.round(long * 1e6) / 1e6)).toEqual(lengths.slice(1, -1).map(() => 50));
    }
  });

  it.each(EVERY)("lie on the paper and outside the frame of %s (landscape %s)", (paper, landscape) => {
    const { width, height } = paperSize(paper, landscape), frame = frameOf(paper, landscape);
    const marks = zoneMarks(paper, landscape);
    const points = marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])) : m.kind === "text" ? [m.at] : []));
    for (const p of points) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(width);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(height);
      const inside = p.x > frame.x + 1e-6 && p.x < frame.x + frame.width - 1e-6 && p.y > frame.y + 1e-6 && p.y < frame.y + frame.height - 1e-6;
      expect(inside).toBe(false);
    }
    expect((marks[0] as SceneStroke).width).toBe(0.35);
  });

  it("are numbered from the left and lettered from the top, on both sides", () => {
    const words = zoneMarks("A3", true).filter((m): m is SceneText => m.kind === "text");
    const along = (value: string) => words.filter((w) => w.text === value).map((w) => w.at);
    expect(along("1")).toHaveLength(2);
    expect(along("A")).toHaveLength(2);
    expect(along("1")[0]!.x).toBeLessThan(along("8")[0]!.x);
    expect(along("A")[0]!.y).toBeLessThan(along("F")[0]!.y);
    expect(along("9")).toHaveLength(0);
    expect(along("G")).toHaveLength(0);
  });

  it.each(["A4", "A5", "ansiA"] as const)("stand on %s at the top and on the right only", (paper) => {
    for (const landscape of [true, false]) {
      const frame = frameOf(paper, landscape), { columns, rows, reduced } = zoneGrid(paper, landscape);
      expect(reduced).toBe(true);
      const words = zoneMarks(paper, landscape).filter((m): m is SceneText => m.kind === "text");
      expect(words).toHaveLength(columns.length - 1 + rows.length - 1);
      for (const w of words) expect(w.at.y < frame.y || w.at.x > frame.x + frame.width).toBe(true);
    }
  });

  it("stand on every side from legal paper on", () => {
    expect(zoneGrid("legal", true).reduced).toBe(false);
    expect(zoneGrid("A3", true).reduced).toBe(false);
    expect(zoneGrid("custom", true, { width: 297, height: 200 }).reduced).toBe(true);
    expect(zoneGrid("custom", true, { width: 297.1, height: 200 }).reduced).toBe(false);
  });

  it("go on behind Z without I and O", () => {
    expect([0, 7, 8, 12, 13, 23, 24, 25, 47, 48].map(letterName)).toEqual(["A", "H", "J", "N", "P", "Z", "AA", "AB", "AZ", "BA"]);
    expect(zoneGrid("custom", false, { width: 100, height: 2000 }).rows.length - 1).toBe(40);
  });

  it("come with new sheets from A3 on", () => {
    expect(zonesByDefault("A3", true)).toBe(true);
    expect(zonesByDefault("A3", false)).toBe(true);
    expect(zonesByDefault("A4", true)).toBe(false);
    expect(zonesByDefault("ansiB", true)).toBe(true);
    expect(zonesByDefault("custom", true, { width: 420, height: 100 })).toBe(true);
    expect(zonesByDefault("custom", true, { width: 419.9, height: 100 })).toBe(false);
  });
});

describe("a scale", () => {
  it.each([
    [1, 1, "1:1"], [1, 10, "1:10"], [10, 1, "10:1"], [2, 5, "1:2,5"], [5, 2, "2,5:1"], [4, 10, "1:2,5"], [2, 3, "1:1,5"], [1000, 1, "1000:1"], [3, 7, "3:7"], [7, 3, "7:3"], [8, 9, "1:1,125"],
  ])("%i to %i is written %s", (paper, model, written) => {
    expect(scaleText({ paper, model }, true)).toBe(written);
  });

  it("is written with a point where the language has one", () => {
    expect(scaleText({ paper: 2, model: 5 }, false)).toBe("1:2.5");
  });

  it.each([
    ["1:2,5", 2, 5], ["1:2.5", 2, 5], [" 2 : 1 ", 2, 1], ["2,5:1", 5, 2], ["2:4", 1, 2], ["1:1000", 1, 1000], ["1000:1", 1000, 1], ["0,5:1", 1, 2], ["2:2000", 1, 1000], ["1:1,125", 8, 9], ["1,0000:2", 1, 2],
  ])("typed as %s is stored as %i to %i", (typed, paper, model) => {
    expect(parseScale(typed)).toEqual({ scale: { paper, model } });
  });

  it.each(["", "1", "1:", ":2", "1:2:3", "1/2", "-1:2", "1:2,", "a:b", `1:${"0".repeat(50)}1`])("refuses %j as no scale", (typed) => {
    expect(parseScale(typed)).toEqual({ problem: "form" });
  });

  it.each(["0:1", "1:0", "1:1001", "1001:1", "1:2,001", "1:0,0001"])("refuses %s, which no two whole numbers up to 1000 say", (typed) => {
    expect(parseScale(typed)).toEqual({ problem: "range" });
  });

  it("reads back what it writes", () => {
    for (const scale of [{ paper: 1, model: 20 }, { paper: 2, model: 5 }, { paper: 5, model: 2 }, { paper: 3, model: 7 }]) expect(parseScale(scaleText(scale, true))).toEqual({ scale });
  });
});
