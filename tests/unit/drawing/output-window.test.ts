// The decisions of the output window: what the paper and the picture sizes allow, the names of the files and the lines an outline preview shows.
import { describe, expect, it } from "vitest";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import {
  canTile,
  fitsOn,
  hasShading,
  outlineStrokes,
  outputFileName,
  pagesOf,
  pictureCount,
  pngPicks,
  shadeOf,
  tileCountAtMost,
  usableDpi,
  usableLayout,
  type OutputSheet,
} from "../../../app/src/screens/main/drawing/output/output-model.ts";
import { checkMark } from "../../../app/src/drawing/pdf/write.ts";
import { planReduction, reduceSheet } from "../../../app/src/drawing/reduce.ts";
import { printPages } from "../../../app/src/screens/main/drawing/output/output-write.ts";

const scene = (width: number, height: number, marks: unknown[] = []): SheetScene =>
  ({ width, height, scale: { paper: 1, model: 1 }, marks, views: new Map(), dimensions: new Map(), fields: new Map(), warnings: [], pending: false }) as unknown as SheetScene;

const sheet = (number: number, ...scenes: SheetScene[]): OutputSheet => ({ sheet: { id: `s${number}` } as never, number, input: { measure: () => 10 } as never, scenes });

describe("the pages of an output", () => {
  it("are the pages of the sheets in their order, each with its place", () => {
    const pages = pagesOf([sheet(1, scene(297, 210)), sheet(2, scene(420, 297), scene(420, 297))]);
    expect(pages.map((p) => [p.number, p.part, p.parts])).toEqual([[1, 1, 1], [2, 1, 2], [2, 2, 2]]);
  });
});

describe("the filled views of an output", () => {
  const raster = { kind: "raster", owner: { kind: "view", id: "z1" }, key: "k", columns: 1, rows: 1, x: 0, y: 0, width: 1, height: 1 };
  const picture = { key: "k", columns: 1, rows: 1, rgb: new Uint8Array(3) };

  it("are found in the sheets that hold them", () => {
    const pages = pagesOf([sheet(1, scene(297, 210)), { ...sheet(2, scene(297, 210, [raster])), shades: new Map([["k", picture]]) }]);
    expect([shadeOf(pages)("k"), shadeOf(pages)("other"), shadeOf(pages.slice(0, 1))("k")]).toEqual([picture, undefined, undefined]);
    expect([hasShading(pages), hasShading(pages.slice(0, 1))]).toEqual([true, false]);
  });
});

describe("large sheets on small paper", () => {
  it("shares out only what does not fit on the paper, lying either way", () => {
    expect([fitsOn(scene(297, 210), "A4"), fitsOn(scene(210, 297), "A4"), fitsOn(scene(298, 210), "A4"), fitsOn(scene(297, 211), "A4")]).toEqual([true, true, false, false]);
    expect([fitsOn(scene(279.4, 215.9), "Letter"), fitsOn(scene(297, 210), "Letter")]).toEqual([true, false]);
    expect(canTile(pagesOf([sheet(1, scene(297, 210))]), "A4")).toBe(false);
    expect(canTile(pagesOf([sheet(1, scene(297, 210)), sheet(2, scene(420, 297))]), "A4")).toBe(true);
    expect(tileCountAtMost(pagesOf([sheet(1, scene(297, 210)), sheet(2, scene(420, 297))]), "A4")).toBeGreaterThan(2);
  });

  it("keeps a sheet as it is on its own paper and tiles the large one", () => {
    const line = { kind: "stroke", owner: { kind: "frame" }, width: 0.5, curves: [{ kind: "line", start: { x: 10, y: 10 }, end: { x: 400, y: 280 } }] };
    const pages = pagesOf([sheet(1, scene(297, 210)), sheet(2, scene(420, 297, [line]))]);
    const note = () => "";
    expect(printPages(pages, { way: "real", paper: "A4" }, note)).toEqual(pages.map((p) => p.scene));
    const [small, ...tiled] = printPages(pages, { way: "tiled", paper: "A4" }, note);
    // The page in true size keeps its line to check the print with, the tiles have their own.
    expect(small!.noCheckLine).toBeUndefined();
    expect(checkMark(small!)).not.toEqual([]);
    expect(tiled.length).toBeGreaterThan(1);
    for (const page of tiled) expect([Math.max(page.width, page.height), checkMark(page)]).toEqual([297, []]);
  });

  it("falls back to a paper something is larger than, else to each sheet on its own", () => {
    const a4 = pagesOf([sheet(1, scene(297, 210))]), letter = pagesOf([sheet(1, scene(200, 100))]);
    expect(usableLayout(a4, { way: "reduced", paper: "A4" })).toEqual({ way: "reduced", paper: "Letter" });
    expect(usableLayout(letter, { way: "tiled", paper: "A4" })).toEqual({ way: "real", paper: "A4" });
  });
});

describe("a sheet reduced onto one page", () => {
  const measure = (text: string, height: number) => text.length * height * 0.6;
  const note = (percent: number) => `Reduced to ${percent} %.`;

  it("is whole on the page, turned like the sheet, and never larger than it is", () => {
    for (const paper of ["A4", "Letter"] as const) {
      for (const [w, h] of [[420, 297], [297, 420], [1189, 841], [841, 1189], [100, 80]] as const) {
        const plan = planReduction(w, h, paper);
        expect([plan.pageWidth > plan.pageHeight, plan.factor <= 1]).toEqual([w > h, true]);
        expect(plan.x).toBeGreaterThanOrEqual(4 - 1e-9);
        expect(plan.y).toBeGreaterThanOrEqual(4 - 1e-9);
        expect(plan.x + w * plan.factor).toBeLessThanOrEqual(plan.pageWidth - 4 + 1e-9);
        expect(plan.y + h * plan.factor).toBeLessThanOrEqual(plan.pageHeight - 11 + 1e-9);
      }
    }
    expect(planReduction(100, 80, "A4").factor).toBe(1);
  });

  it("makes every kind of mark smaller by the same amount, says so and has no line to check with", () => {
    const owner = { kind: "frame" }, at = { x: 100, y: 200 };
    const marks = [
      { kind: "stroke", owner, width: 0.5, dash: [4, 2], curves: [{ kind: "circle", center: at, radius: 50 }, { kind: "ellipse", center: at, major: { x: 1, y: 0 }, longRadius: 30, shortRadius: 10 }, { kind: "spline", degree: 1, knots: [0, 0, 1, 1], poles: [at, { x: 120, y: 200 }] }] },
      { kind: "text", owner, text: "5", at, height: 3.5, anchor: "start", bold: false },
      { kind: "image", owner, picture: {}, x: 100, y: 200, width: 40, height: 20 },
      { kind: "fill", owner, points: [at], screenOnly: true },
    ];
    const page = reduceSheet(scene(420, 297, marks), "A4", note, measure);
    const { factor: f, x, y } = planReduction(420, 297, "A4");
    const there = { x: x + 100 * f, y: y + 200 * f };
    expect(page.marks).toHaveLength(4);
    expect(page.marks[0]).toMatchObject({ width: 0.5 * f, dash: [4 * f, 2 * f], curves: [{ center: there, radius: 50 * f }, { center: there, major: { x: 1, y: 0 }, longRadius: 30 * f, shortRadius: 10 * f }, { poles: [there, { x: x + 120 * f, y: there.y }] }] });
    expect(page.marks[1]).toMatchObject({ at: there, height: 3.5 * f });
    expect(page.marks[2]).toMatchObject({ ...there, width: 40 * f, height: 20 * f });
    expect(page.marks[3]).toMatchObject({ kind: "text", text: `Reduced to ${Math.floor(f * 100)} %.` });
    expect(checkMark(page)).toEqual([]);
    expect([page.width, page.height]).toEqual([297, 210]);
  });

  it("writes long words smaller instead of over the edge, and is never said to be whole", () => {
    const page = reduceSheet(scene(210.5, 297.5), "A4", (p) => `${p} ${"x".repeat(300)}`, measure);
    const words = page.marks.at(-1) as { text: string; height: number };
    expect(measure(words.text, words.height)).toBeLessThanOrEqual(210);
    expect(Number(words.text.split(" ")[0])).toBeLessThan(100);
  });
});

describe("picture sizes", () => {
  it("say the points of every page and refuse what is too large", () => {
    const picks = pngPicks([{ scene: scene(297, 210) }, { scene: scene(1189, 841) }]);
    expect(picks[0]!.sizes[0]).toEqual({ width: 1754, height: 1240 });
    expect(picks.map((p) => p.refused)).toEqual([false, false, true]);
  });

  it("take the wanted resolution or the finest below it", () => {
    const picks = pngPicks([{ scene: scene(1189, 841) }]);
    expect([usableDpi(picks, 300), usableDpi(picks, 600)]).toEqual([300, 300]);
    expect(usableDpi(pngPicks([{ scene: scene(20_000, 20_000) }]), 300)).toBeNull();
  });
});

describe("file names", () => {
  const page = { number: 2, part: 1, parts: 1 };
  it("say the sheet only when there are several files, and the page of a sheet with several", () => {
    expect(outputFileName("Tisch", "svg", page, false, "Blatt")).toBe("Tisch.svg");
    expect(outputFileName("Tisch", "png", page, true, "Blatt")).toBe("Tisch Blatt 2.png");
    expect(outputFileName("Tisch", "dxf", { number: 3, part: 2, parts: 2 }, true, "Sheet")).toBe("Tisch Sheet 3-2.dxf");
    expect(outputFileName("a/b", "svg", page, false, "Blatt")).toBe("a_b.svg");
    const long = [2, 3].map((number) => outputFileName("x".repeat(150), "svg", { ...page, number }, true, "Blatt"));
    expect(long.map((name) => name.slice(-12))).toEqual([" Blatt 2.svg", " Blatt 3.svg"]);
  });
});

describe("what a DXF file leaves out, and the outline", () => {
  it("counts the pictures that would be missing", () => {
    expect(pictureCount([{ scene: scene(297, 210, [{ kind: "image" }, { kind: "image", screenOnly: true }, { kind: "stroke" }]) }])).toBe(1);
  });

  it("shows the sharp edges of the view, and hidden and smooth ones on request", () => {
    const mark = (view: string, width: number, dash?: number[]) => ({ kind: "stroke", owner: { kind: "line", view }, width, curves: [], ...(dash ? { dash } : {}) });
    const sheetScene = scene(297, 210, [mark("v1", 0.5), mark("v1", 0.25), mark("v1", 0.25, [2, 1]), mark("v2", 0.5)]);
    const count = (hidden: boolean, smooth: boolean) => outlineStrokes(sheetScene, "v1", { hidden, smooth }).length;
    expect([count(false, false), count(true, false), count(false, true), count(true, true)]).toEqual([1, 2, 2, 3]);
  });
});
