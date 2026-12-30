// A large sheet as small pages (app/src/drawing/tiles.ts): the pages cover it without a gap, lines are cut at the edge and nothing of them is lost or moved, marks of
// neighbouring pages meet, every page has a line of 100 mm, and pages without anything are left out.
import { describe, expect, it } from "vitest";
import type { FlatCurve } from "../../../app/src/drawing/curves.ts";
import { textMeasure } from "../../../app/src/drawing/pdf/font.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { writeSheetSvg } from "../../../app/src/drawing/svg/write.ts";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
import { planTiles, TILE_CHECK_MM, TILE_MARGIN_MM, TILE_OVERLAP_MM, TILE_PAPERS, tileArea, tileName, tileSheet, type TiledSheet, type TilePaper } from "../../../app/src/drawing/tiles.ts";
import type { SceneMark, SceneRaster, SceneStroke, SheetScene } from "../../../app/src/drawing/types.ts";
import { readPages, type Segment } from "./pdf/read.ts";
import { emptyScene, fonts, line, pdfInput, stroke, text } from "./pdf/scene.ts";
import { sheetShapes } from "../../../app/src/drawing/svg/shapes.ts";
import { segmentsOf } from "./svg/read.ts";

const measure = textMeasure(fonts);

type Point = readonly [number, number];

function sample(segments: readonly Segment[], steps = 40): Point[] {
  return segments.flatMap(({ from, controls, to }) =>
    Array.from({ length: steps + 1 }, (_, i): Point => {
      const t = i / steps;
      const s = 1 - t;
      if (controls.length === 0) return [from[0] * s + to[0] * t, from[1] * s + to[1] * t];
      const at = (k: 0 | 1): number => s * s * s * from[k] + 3 * s * s * t * controls[0]![k] + 3 * s * t * t * controls[1]![k] + t * t * t * to[k];
      return [at(0), at(1)];
    }),
  );
}

const pathOf = (curves: readonly FlatCurve[]): Segment[] => sheetShapes(pdfInput(emptyScene([stroke([...curves], 0.5)], 5000, 5000)), { checkMark: false }).shapes.flatMap((s) => (s.kind === "stroke" ? segmentsOf(s.d) : []));

/** Distance of a point to a chain of segments, taken as many short straight pieces. */
function distanceTo(points: readonly Point[][], p: Point): number {
  let best = Infinity;
  for (const chain of points) {
    for (let i = 1; i < chain.length; i++) {
      const [ax, ay] = chain[i - 1]!;
      const [bx, by] = chain[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const square = dx * dx + dy * dy;
      const t = square === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / square));
      best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
    }
  }
  return best;
}

/** The strokes of the sheet on each page, put back to their places on the sheet. The furniture of a page is thinner than any line used here. */
function backOnSheet(tiled: TiledSheet): { name: string; curves: FlatCurve[]; chains: Point[][]; area: ReturnType<typeof tileArea> }[] {
  return tiled.pages.map((page, i) => {
    const name = tiled.names[i]!;
    const row = name.charCodeAt(0) - 65;
    const column = Number(name.slice(1)) - 1;
    const area = tileArea(tiled.plan, column, row);
    const curves = page.marks.filter((m): m is SceneStroke => m.kind === "stroke" && m.width === 0.5).flatMap((m) => [...m.curves]);
    const chains = pathOf(curves).map((segment) => sample([segment]).map(([x, y]): Point => [x + area.x - TILE_MARGIN_MM, y + area.y - TILE_MARGIN_MM]));
    return { name, curves, chains, area };
  });
}

/** What is wrong with a plan; empty: its pages cover the sheet, share 10 mm and none is one too many. */
function faults(width: number, height: number, paper: TilePaper): string[] {
  const plan = planTiles(width, height, paper);
  const [long, short] = TILE_PAPERS[paper];
  const first = tileArea(plan, 0, 0);
  const last = tileArea(plan, plan.columns - 1, plan.rows - 1);
  const shares = (a: number, b: number): boolean => Math.abs(a - b - TILE_OVERLAP_MM) < 1e-9;
  const enough = (count: number, part: number, sheet: number): boolean => count === 1 || (count - 1) * (part - TILE_OVERLAP_MM) + TILE_OVERLAP_MM < sheet;
  const wrong: [string, boolean][] = [
    ["page size", plan.pageWidth !== (plan.landscape ? long : short) || plan.pageHeight !== (plan.landscape ? short : long)],
    ["left or top open", first.x > 1e-9 || first.y > 1e-9],
    ["right or bottom open", last.x + last.width < width - 1e-9 || last.y + last.height < height - 1e-9],
    ["columns share", plan.columns > 1 && !shares(first.x + first.width, tileArea(plan, 1, 0).x)],
    ["rows share", plan.rows > 1 && !shares(first.y + first.height, tileArea(plan, 0, 1).y)],
    ["one column or row too many", !enough(plan.columns, plan.width, width) || !enough(plan.rows, plan.height, height)],
  ];
  return wrong.filter(([, is]) => is).map(([what]) => `${what} (${width} x ${height}, ${paper})`);
}

describe("tiles: the grid", () => {
  it("covers the sheet with pages that share 10 mm, for both papers", () => {
    const sizes = [[297, 210], [420, 297], [841, 594], [1189, 841], [594, 841], [100, 100], [2000, 2000], [281, 184]] as const;
    expect((["A4", "Letter"] as const).flatMap((paper) => sizes.flatMap(([width, height]) => faults(width, height, paper)))).toEqual([]);
    expect(planTiles(281, 184, "A4")).toMatchObject({ columns: 1, rows: 1, landscape: true });
    expect(planTiles(282, 184, "A4").columns * planTiles(282, 184, "A4").rows).toBe(2);
    expect(() => planTiles(0, 100, "A4")).toThrow(RangeError);
  });

  it("names the pages by row and column", () => {
    expect([tileName(0, 0), tileName(2, 0), tileName(0, 1), tileName(1, 26)]).toEqual(["A1", "A3", "B1", "AA2"]);
  });
});

describe("tiles: what is on them", () => {
  const curves: FlatCurve[] = [
    line(3, 5, 830, 590),
    { kind: "circle", center: { x: 420, y: 300 }, radius: 250 },
    { kind: "arc", center: { x: 300, y: 200 }, radius: 150, start: { x: 450, y: 200 }, end: { x: 300, y: 350 }, clockwise: true },
    { kind: "arc", center: { x: 500, y: 400 }, radius: 150, start: { x: 650, y: 400 }, end: { x: 500, y: 550 } },
    { kind: "ellipse", center: { x: 400, y: 300 }, major: { x: 0.8, y: 0.6 }, longRadius: 350, shortRadius: 90 },
    { kind: "ellipseArc", center: { x: 400, y: 300 }, major: { x: 0.6, y: -0.8 }, longRadius: 200, shortRadius: 120, start: { x: 520, y: 140 }, end: { x: 280, y: 460 }, clockwise: true },
    { kind: "spline", degree: 3, periodic: false, poles: [{ x: 20, y: 500 }, { x: 300, y: 0 }, { x: 500, y: 700 }, { x: 800, y: 100 }], weights: [1, 2, 0.5, 1], knots: [0, 1], multiplicities: [4, 4] },
  ];

  it("keeps every line where it is, loses nothing and cuts at the edge of the part", () => {
    for (const curve of curves) {
      const tiled = tileSheet(emptyScene([stroke([curve], 0.5)], 841, 594), "A4", measure);
      const pages = backOnSheet(tiled);
      const whole = sample(pathOf([curve]), 200);
      const wholeChain = [whole];
      // Every point of the original is on a page that shows its place.
      for (let i = 0; i < whole.length; i += 3) {
        const p = whole[i]!;
        const there = pages.filter(({ area }) => p[0] >= area.x && p[0] <= area.x + area.width && p[1] >= area.y && p[1] <= area.y + area.height);
        expect(Math.min(...there.map((page) => distanceTo(page.chains, p))), `${curve.kind} at ${p[0]}, ${p[1]}`).toBeLessThan(0.05);
      }
      // And nothing on a page lies off the original or outside its part.
      for (const { chains, area } of pages) {
        for (const chain of chains) {
          for (let i = 0; i < chain.length; i += 4) {
            const p = chain[i]!;
            expect(distanceTo(wholeChain, p), `${curve.kind} on a page`).toBeLessThan(0.05);
            expect(p[0]).toBeGreaterThan(area.x - 0.01);
            expect(p[0]).toBeLessThan(area.x + area.width + 0.01);
            expect(p[1]).toBeGreaterThan(area.y - 0.01);
            expect(p[1]).toBeLessThan(area.y + area.height + 0.01);
          }
        }
      }
    }
  });

  it("leaves out pages nothing falls on and marks that are only for the screen", () => {
    const hint = { ...text("nur hier", 800, 500), screenOnly: true as const };
    const tiled = tileSheet(emptyScene([stroke([line(20, 20, 60, 20)], 0.5), hint], 841, 594), "A4", measure);
    expect(tiled.names).toEqual(["A1"]);
    // No neighbour: no mark to glue, only the corners and the line to check with.
    expect(tiled.pages[0]!.marks.filter((m) => m.kind === "stroke")).toHaveLength(1 + 8 + 3);
    expect(tileSheet(emptyScene([], 841, 594), "A4", measure).pages).toEqual([]);
  });

  it("leaves out a page that only the white around a filled body falls on", () => {
    // Two points across: colour on the left, nothing on the right, where the second column of pages begins.
    const raster: SceneRaster = { kind: "raster", owner: { kind: "view", id: "z1" }, key: "k", columns: 2, rows: 1, x: 20, y: 20, width: 800, height: 100 };
    const scene = emptyScene([raster], 841, 594), shade = () => ({ key: "k", columns: 2, rows: 1, rgb: Uint8Array.from([90, 90, 90, 255, 255, 255]) });
    const all = tileSheet(scene, "A4", measure).names, left = tileSheet(scene, "A4", measure, shade).names;
    expect(left.length).toBeLessThan(all.length);
    expect(left).toEqual(all.slice(0, left.length));
    // Beside a line it stays, and so does one whose picture is not there.
    const line500 = stroke([line(700, 50, 800, 50)], 0.5);
    expect(tileSheet(emptyScene([raster, line500], 841, 594), "A4", measure, shade).names).toContain(all.at(-1));
    expect(tileSheet(scene, "A4", measure, () => undefined).names).toEqual(all);
  });

  it("puts a text that lies across an edge on both pages, at its place", () => {
    const plan = planTiles(841, 594, "A4");
    const seam = tileArea(plan, 1, 0).x + TILE_OVERLAP_MM / 2;
    const tiled = tileSheet(emptyScene([text("Quer über die Naht", seam, 100, { anchor: "middle" }), text("Hochkant", seam, 300, { upright: true })], 841, 594), "A4", measure);
    const places = tiled.pages.flatMap((page, i) => {
      const area = tileArea(plan, Number(tiled.names[i]!.slice(1)) - 1, tiled.names[i]!.charCodeAt(0) - 65);
      return page.marks.flatMap((m: SceneMark) => (m.kind === "text" && m.text === "Quer über die Naht" ? [[tiled.names[i], m.at.x + area.x - TILE_MARGIN_MM, m.at.y + area.y - TILE_MARGIN_MM]] : []));
    });
    expect(places.map((p) => p[0])).toEqual(["A1", "A2"]);
    for (const [, x, y] of places) expect([x, y]).toEqual([expect.closeTo(seam, 9), expect.closeTo(100, 9)]);
  });

  const grid = (): SheetScene => {
    const marks: SceneMark[] = [];
    for (let x = 10; x <= 830; x += 40) marks.push(stroke([line(x, 10, x, 584)], 0.5));
    return emptyScene(marks, 841, 594);
  };

  /** Where the crosses of a page lie on the sheet: thin strokes of 6 mm that are level. */
  const crosses = (tiled: TiledSheet, i: number): string[] => {
    const name = tiled.names[i]!;
    const area = tileArea(tiled.plan, Number(name.slice(1)) - 1, name.charCodeAt(0) - 65);
    return tiled.pages[i]!.marks.flatMap((m) => {
      if (m.kind !== "stroke" || m.curves.length !== 1) return [];
      const [c] = m.curves;
      return c?.kind === "line" && c.start.y === c.end.y && Math.abs(c.end.x - c.start.x - 6) < 1e-9 ? [`${(c.start.x + 3 + area.x - TILE_MARGIN_MM).toFixed(3)} ${(c.start.y + area.y - TILE_MARGIN_MM).toFixed(3)}`] : [];
    });
  };

  it("sets marks that lie on the same place of the sheet on both pages of a seam, outside of what the page shows", () => {
    const tiled = tileSheet(grid(), "A4", measure);
    const at = (name: string) => crosses(tiled, tiled.names.indexOf(name));
    const shared = (a: string, b: string): number => at(a).filter((p) => at(b).includes(p)).length;
    expect(shared("A1", "A2")).toBe(2);
    expect(shared("A2", "A3")).toBe(2);
    expect(shared("A1", "B1")).toBe(2);
    expect(shared("A1", "B2")).toBe(0);
    for (const page of tiled.pages) {
      for (const m of page.marks) {
        if (m.kind !== "stroke" || m.width === 0.5) continue;
        for (const c of m.curves) {
          if (c.kind !== "line") continue;
          const inside = (p: { x: number; y: number }) => p.x > TILE_MARGIN_MM && p.x < TILE_MARGIN_MM + tiled.plan.width && p.y > TILE_MARGIN_MM && p.y < TILE_MARGIN_MM + tiled.plan.height;
          expect(inside(c.start) || inside(c.end)).toBe(false);
        }
      }
    }
  });

  it("writes pages of the paper's size with a line of exactly 100 mm and their name, as PDF and as SVG", () => {
    const tiled = tileSheet(grid(), "Letter", measure);
    const [first, ...rest] = tiled.pages;
    const pages = readPages(writeSheetPdf(pdfInput(first!), { furtherSheets: rest }).bytes);
    expect(pages).toHaveLength(tiled.pages.length);
    pages.forEach((page, i) => {
      expect((page.media[2]! * 25.4) / 72).toBeCloseTo(tiled.plan.pageWidth, 3);
      const level = page.painted.flatMap((p) => p.segments).filter((s) => s.from[1] === s.to[1] && Math.abs(s.to[0] - s.from[0] - TILE_CHECK_MM) < 1e-4);
      expect(level).toHaveLength(1);
      expect(page.runs.map((r) => r.text)).toContain(`${tiled.names[i]}   ${i + 1}/${tiled.pages.length}`);
      expect(page.runs.map((r) => r.text)).not.toContain("50 mm");
    });
    checkSheetSvg(writeSheetSvg(pdfInput(first!)).bytes);
  });

  it("hands on that the sheet is still being calculated, which no writer accepts", () => {
    const tiled = tileSheet({ ...grid(), pending: true }, "A4", measure);
    expect(tiled.pages.every((p) => p.pending)).toBe(true);
  });
});
