// The PDF of a sheet (app/src/drawing/pdf): true size, lines as exact vectors, text that can be searched in a part of the shipped font, the same bytes for the same
// input, nothing in the file but the sheet, and no value of a scene that can break out of the structure of the file.
import * as fontkit from "fontkit";
import { describe, expect, it } from "vitest";
import { Taken, textBoxOf } from "../../../../app/src/drawing/clear.ts";
import type { FlatCurve, SplineCurve } from "../../../../app/src/drawing/curves.ts";
import { layoutSheetText, sheetFont, textMeasure } from "../../../../app/src/drawing/pdf/font.ts";
import { bezierPieces, splineCubics } from "../../../../app/src/drawing/pdf/spline.ts";
import { PdfError, checkMark, writePdf, writeSheetPdf } from "../../../../app/src/drawing/pdf/write.ts";
import type { SceneMark } from "../../../../app/src/drawing/types.ts";
import { zoneMarks } from "../../../../app/src/drawing/zones.ts";
import { readObjects, readPages, type PageContent, type Painted, type Point } from "./read.ts";
import { discLogo, emptyScene, fontBytes, fonts, line, pdfInput, stroke, text, worktopScene } from "./scene.ts";

const measure = textMeasure(fonts);
const MM_PER_POINT = 25.4 / 72;
const plain = { checkMark: false } as const;
const owner = { kind: "frame" } as const;
const onePage = (bytes: Uint8Array): PageContent => readPages(bytes)[0]!;
const drawn = (curves: FlatCurve[]): Painted => onePage(writeSheetPdf(pdfInput(emptyScene([stroke(curves)])), plain).bytes).painted[0]!;
const latin1 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("latin1");

/** Many points along the painted segments. */
function along(painted: Painted, steps = 64): Point[] {
  return painted.segments.flatMap(({ from, controls, to }) =>
    Array.from({ length: steps + 1 }, (_, i): Point => {
      const t = i / steps;
      const s = 1 - t;
      if (controls.length === 0) return [from[0] * s + to[0] * t, from[1] * s + to[1] * t];
      const at = (k: 0 | 1): number => s * s * s * from[k] + 3 * s * s * t * controls[0]![k] + 3 * s * t * t * controls[1]![k] + t * t * t * to[k];
      return [at(0), at(1)];
    }),
  );
}

const worstFromCircle = (points: Point[], cx: number, cy: number, r: number): number => Math.max(...points.map(([x, y]) => Math.abs(Math.hypot(x - cx, y - cy) - r)));

describe("PDF: size and lines", () => {
  it("has the exact size of the paper, for every format and both ways round", () => {
    for (const [width, height] of [
      [297, 210],
      [420, 297],
      [594, 420],
      [841, 1189],
    ] as const) {
      const { media } = onePage(writeSheetPdf(pdfInput(emptyScene([], width, height))).bytes);
      expect(media.slice(0, 2)).toEqual([0, 0]);
      expect(media[2]! * MM_PER_POINT).toBeCloseTo(width, 4);
      expect(media[3]! * MM_PER_POINT).toBeCloseTo(height, 4);
    }
  });

  it("measures 100 mm as 100 mm, through the transform of the page", () => {
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([stroke([line(30, 40, 130, 40)], 0.5)])), plain).bytes);
    const [, a, d, f] = /^([\d.]+) 0 0 (-[\d.]+) 0 ([\d.]+) cm/.exec(page.content)!;
    const [{ from, to }] = page.painted[0]!.segments as [Painted["segments"][number]];
    expect((to[0] - from[0]) * Number(a) * MM_PER_POINT).toBeCloseTo(100, 6);
    // y of the scene counts from the upper edge.
    expect((Number(f) + Number(d) * from[1]) * MM_PER_POINT).toBeCloseTo(297 - 40, 4);
    expect(page.painted[0]).toMatchObject({ op: "S", width: 0.5, dash: [] });
  });

  it("keeps widths and dash patterns, joins the curves of a stroke and closes a loop", () => {
    const loop = [line(10, 10, 20, 10), line(20, 10, 20, 20), line(20, 20, 10, 10)];
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([stroke(loop, 0.7), stroke([line(0, 0, 5, 0)], 0.25, [2.4, 1.2]), stroke([line(0, 1, 5, 1)], 0.25)])), plain).bytes);
    // Round ends as long as the line is solid, flat ones for dashes.
    expect(page.content.match(/\d J/g)).toEqual(["1 J", "0 J", "1 J"]);
    expect(page.painted.map((p) => [p.width, p.dash, p.segments.length])).toEqual([
      [0.7, [], 3],
      [0.25, [2.4, 1.2], 1],
      [0.25, [], 1],
    ]);
    // One path: one "m", closed with "h".
    expect(page.content.slice(page.content.indexOf("0.7 w"), page.content.indexOf("S"))).toMatch(/^0\.7 w\n10 10 m\n20 10 l\n20 20 l\n10 10 l\nh\n$/);
  });

  it("draws a point as a round dot and an arrowhead as a filled shape", () => {
    const fill = { kind: "fill", owner, points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 3 }] } as const;
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([stroke([{ kind: "point", at: { x: 7, y: 8 } }], 0.5), fill])), plain).bytes);
    expect(page.content).toContain("q 1 J [] 0 d\n7 8 m 7 8 l S\nQ");
    expect(page.painted.at(-1)).toMatchObject({ op: "f" });
  });

  it("leaves out what is only for the screen", () => {
    const hint = { ...text("nur hier", 10, 10), screenOnly: true as const };
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([hint, { ...stroke([line(0, 0, 1, 1)]), screenOnly: true }])), plain).bytes);
    expect(page.painted).toEqual([]);
    expect(page.runs).toEqual([]);
  });

  it("adds the line of 50 mm at the lower edge", () => {
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([]))).bytes);
    const long = page.painted.flatMap((p) => p.segments).find((s) => s.from[1] === s.to[1])!;
    expect(long.to[0] - long.from[0]).toBe(50);
    expect(long.from[1]).toBe(292);
    expect(page.runs.map((r) => r.text)).toEqual(["50 mm"]);
  });

  it("and stands it upright beside the frame where the numbers of the fields are, touching none of them", () => {
    const fields = zoneMarks("A3", true), marks = checkMark(emptyScene(fields)), taken = new Taken(measure, [...fields, ...marks.filter((m) => m.kind !== "text")]);
    const [, along] = marks as [SceneMark, Extract<SceneMark, { kind: "stroke" }>], { start, end } = along.curves[0] as Extract<FlatCurve, { kind: "line" }>;
    expect([start.x - end.x, start.y - end.y]).toEqual([0, 50]);
    const words = textBoxOf(marks.find((m) => m.kind === "text")!, measure);
    expect(taken.isFree(words)).toBe(true);
    expect(words.x).toBeGreaterThan(5);
    // A sheet that is too low for it upright has none, as one that is too narrow has none lying.
    expect(checkMark({ ...emptyScene(fields), height: 90, marks: fields.map((m) => (m.kind === "text" ? { ...m, at: { ...m.at, y: 88 } } : m)) })).toEqual([]);
    expect(checkMark({ ...emptyScene([]), width: 90 })).toEqual([]);
  });
});

describe("PDF: curves within 0.001 mm", () => {
  const c = { x: 500, y: 400 };

  it("circles from tiny to as large as a large sheet", () => {
    for (const radius of [0.05, 2, 35, 100, 400]) expect(worstFromCircle(along(drawn([{ kind: "circle", center: c, radius }])), c.x, c.y, radius)).toBeLessThan(0.001);
  });

  it("arcs run the way the eye sees it, the long way too", () => {
    const right = { x: c.x + 100, y: c.y };
    const top = { x: c.x, y: c.y - 100 };
    const short = along(drawn([{ kind: "arc", center: c, radius: 100, start: right, end: top }]));
    const long = along(drawn([{ kind: "arc", center: c, radius: 100, start: right, end: top, clockwise: true }]));
    for (const points of [short, long]) {
      expect(worstFromCircle(points, c.x, c.y, 100)).toBeLessThan(0.001);
      expect(points[0]).toEqual([right.x, right.y]);
      expect(points.at(-1)![0]).toBeCloseTo(top.x, 4);
      expect(points.at(-1)![1]).toBeCloseTo(top.y, 4);
    }
    // Counter-clockwise from the right to the top stays in the upper right quarter; clockwise goes the other three.
    expect(Math.min(...short.map((p) => p[0]))).toBeCloseTo(c.x, 3);
    expect(Math.max(...short.map((p) => p[1]))).toBeCloseTo(c.y, 3);
    expect(Math.max(...long.map((p) => p[1]))).toBeCloseTo(c.y + 100, 3);
    expect(Math.min(...long.map((p) => p[0]))).toBeCloseTo(c.x - 100, 3);
  });

  it("draws nothing round for an arc without length", () => {
    const at = { x: c.x + 10, y: c.y };
    expect(drawn([{ kind: "arc", center: c, radius: 10, start: at, end: at }]).segments).toEqual([{ from: [at.x, at.y], controls: [], to: [at.x, at.y] }]);
  });

  it("ellipses and pieces of them, turned", () => {
    const major = { x: Math.cos(0.5), y: Math.sin(0.5) };
    const [a, b] = [200, 45];
    const on = (t: number) => ({ x: c.x + a * Math.cos(t) * major.x - b * Math.sin(t) * major.y, y: c.y + a * Math.cos(t) * major.y + b * Math.sin(t) * major.x });
    const off = ([x, y]: Point): number => {
      const u = (x - c.x) * major.x + (y - c.y) * major.y;
      const v = -(x - c.x) * major.y + (y - c.y) * major.x;
      // Distance to the ellipse to first order.
      return Math.abs((u / a) ** 2 + (v / b) ** 2 - 1) / Math.hypot((2 * u) / a ** 2, (2 * v) / b ** 2);
    };
    const whole = along(drawn([{ kind: "ellipse", center: c, major, longRadius: a, shortRadius: b }]));
    const part = along(drawn([{ kind: "ellipseArc", center: c, major, longRadius: a, shortRadius: b, start: on(0.3), end: on(2), clockwise: true }]));
    expect(Math.max(...whole.map(off), ...part.map(off))).toBeLessThan(0.001);
    expect(part.at(-1)![0]).toBeCloseTo(on(2).x, 3);
    expect(part.at(-1)![1]).toBeCloseTo(on(2).y, 3);
  });

  const spline = (more: Partial<SplineCurve> & Pick<SplineCurve, "degree" | "poles" | "knots" | "multiplicities">): SplineCurve => ({
    kind: "spline",
    periodic: false,
    weights: more.poles.map(() => 1),
    ...more,
  });

  it("a rational spline: the circle of nine poles", () => {
    const r = 120;
    const s = Math.SQRT1_2;
    const square: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0]];
    const circle = spline({
      degree: 2,
      poles: square.map(([x, y]) => ({ x: c.x + r * x, y: c.y + r * y })),
      weights: square.map((_, i) => (i % 2 ? s : 1)),
      knots: [0, 1, 2, 3, 4],
      multiplicities: [3, 2, 2, 2, 3],
    });
    expect(worstFromCircle(along(drawn([circle])), c.x, c.y, r)).toBeLessThan(0.001);
  });

  it("polynomial splines up to degree 3 are exact, higher ones within the tolerance", () => {
    const poles = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: 20 * i, y: i % 2 ? 60 : 10 + i }));
    const cubic = spline({ degree: 3, poles, knots: [0, 1, 2, 3, 4], multiplicities: [4, 1, 1, 1, 4] });
    // Each span as one cubic.
    expect(splineCubics(cubic)).toHaveLength(4);
    const quintic = spline({ degree: 5, poles, knots: [0, 1, 2], multiplicities: [6, 1, 6] });
    const evaluate = (t: number): Point => {
      const pieces = bezierPieces(quintic);
      const k = Math.min(pieces.length - 1, Math.floor(t * pieces.length));
      const u = t * pieces.length - k;
      const p = pieces[k]!;
      const binomial = [1, 5, 10, 10, 5, 1];
      return [0, 1].map((axis) => p.reduce((sum, q, i) => sum + binomial[i]! * u ** i * (1 - u) ** (5 - i) * q[axis]!, 0)) as unknown as Point;
    };
    const written = along(drawn([quintic]), 2000);
    for (let i = 0; i <= 200; i++) {
      const [x, y] = evaluate(i / 200);
      expect(Math.min(...written.map(([u, v]) => Math.hypot(u - x, v - y)))).toBeLessThan(0.06); // sampled: half the spacing of the written points
    }
  });

  it("a periodic spline closes on itself and starts where the kernel starts it", () => {
    const poles = [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 50 },
      { x: 10, y: 50 },
    ];
    const periodic = spline({ degree: 2, periodic: true, poles, knots: [0, 1, 2, 3, 4], multiplicities: [1, 1, 1, 1, 1] });
    const pieces = splineCubics(periodic);
    expect(pieces).toHaveLength(4);
    // A uniform quadratic runs from the middle of the first leg of its poles to the middle of each next one.
    expect(pieces.map((p) => [p[0], p[1]])).toEqual([[30, 10], [50, 30], [30, 50], [10, 30]]);
    expect([pieces[3]![6], pieces[3]![7]]).toEqual([30, 10]);
    expect(drawn([periodic]).segments).toHaveLength(4);
  });
});

describe("PDF: text", () => {
  const words = ["Küchenplatte, geölt", "4× R10 ±0,5 Ø 35 ⌀ 35 □ 60 90°", "Столешница: вид сверху, ёж Щука Ъ Ы", "«cœur» ¿Año? dall’alto — Maß"];

  it("is real text: every line can be read back, the drawn signs included", () => {
    const result = writeSheetPdf(pdfInput(emptyScene(words.map((w, i) => text(w, 10, 20 + 8 * i, { bold: i === 0 })))), plain);
    expect(result.missingSigns).toEqual([]);
    expect(onePage(result.bytes).runs.map((r) => [r.text, r.font])).toEqual(words.map((w, i) => [w, i === 0 ? "F2" : "F1"]));
  });

  it("is set in a small part of the shipped font, with the outlines of its weight", () => {
    const { bytes } = writeSheetPdf(pdfInput(emptyScene([text("Hällo", 10, 10), text("Hällo", 10, 20, { bold: true })])), plain);
    const files = [...readObjects(bytes).objects.values()].filter((o) => o.dictionary.includes("/Length1"));
    expect(files).toHaveLength(2);
    const [regular, bold] = files.map((f) => fontkit.create(f.stream!));
    expect(files[0]!.stream!.length).toBeLessThan(3000);
    // Glyph 1 is the H: the same letter as in the variable font at 450 and at 600.
    for (const [subset, isBold] of [[regular!, false], [bold!, true]] as const) {
      const outline = (f: { glyph: (id: number) => unknown }, id: number) => (f.glyph(id) as { path: { commands: { args: number[] }[] } }).path.commands.flatMap((x) => x.args);
      const written = subset as unknown as { getGlyph: (id: number) => unknown };
      const source = sheetFont(fontBytes, isBold);
      expect(outline({ glyph: (id) => written.getGlyph(id) }, 1)).toEqual(outline({ glyph: () => source.glyph(0x48) }, 1).map(Math.round));
    }
  });

  it("puts anchors and upright text where the scene says", () => {
    const measure = textMeasure(fonts);
    const width = measure("2460", 3.5, false);
    const page = onePage(writeSheetPdf(pdfInput(emptyScene([text("2460", 100, 50), text("2460", 100, 60, { anchor: "middle" }), text("2460", 100, 70, { anchor: "end" }), text("2460", 30, 200, { anchor: "middle", upright: true })])), plain).bytes);
    const [start, middle, end, upright] = page.runs.map((r) => r.matrix);
    expect(start!.slice(0, 4)).toEqual([1, 0, 0, -1]);
    expect(start![4]).toBe(100);
    expect(middle![4]).toBeCloseTo(100 - width / 2, 4);
    expect(end![4]).toBeCloseTo(100 - width, 4);
    expect(upright!.slice(0, 4)).toEqual([0, -1, -1, 0]);
    expect(upright![4]).toBe(30);
    expect(upright![5]).toBeCloseTo(200 + width / 2, 4);
    // Capitals of 3.5 mm: the size is the em of the font at that scale.
    expect(page.runs[0]!.size).toBeCloseTo((3.5 * 1000) / 710, 4);
  });

  it("measures what it writes, without kerning, and gives the drawn signs their room", () => {
    const measure = textMeasure(fonts);
    expect(measure("AV", 7, false)).toBeCloseTo(measure("A", 7, false) + measure("V", 7, false), 9);
    expect(measure("H", 7, true)).toBeGreaterThan(measure("H", 7, false));
    expect(measure("⌀", 10, false)).toBeCloseTo(9.6, 1);
    expect(measure("a\u0308", 3.5, false)).toBe(measure("ä", 3.5, false));
  });

  it("keeps a space the font lacks as a space", () => {
    const result = writeSheetPdf(pdfInput(emptyScene([text("1\u202f234\u2009mm", 10, 10)])), plain);
    expect(result.missingSigns).toEqual([]);
    expect(onePage(result.bytes).runs[0]!.text).toBe("1\u202f234\u2009mm");
    expect(layoutSheetText(sheetFont(fontBytes, false), "\u202f").width).toBeGreaterThan(0);
  });

  it("replaces a sign no font has by a crossed box, keeps it in the text and says so", () => {
    const result = writeSheetPdf(pdfInput(emptyScene([text("A中B😀 中", 10, 10)])), plain);
    expect(result.missingSigns).toEqual(["中", "😀"]);
    const page = onePage(result.bytes);
    expect(page.runs[0]!.text).toBe("A中B😀 中");
    expect(page.painted).toHaveLength(3);
    expect(page.painted[0]!.segments).toHaveLength(5);
  });
});

describe("PDF: the file", () => {
  const logo = discLogo(80, 24);
  const picture = { checksum: "a".repeat(64), type: "png" as const, width: 80, height: 24, bytes: logo.length };
  const input = () => pdfInput(worktopScene(picture), { author: "M. Müller", picture: () => logo });

  it("is the same every time, and holds no date and nothing of the computer", () => {
    const a = writeSheetPdf(input(), { language: "de" }).bytes;
    expect(Buffer.from(writeSheetPdf(input(), { language: "de" }).bytes).equals(Buffer.from(a))).toBe(true);
    expect(writePdf(input())).toBeInstanceOf(Uint8Array);
    const { objects, trailer } = readObjects(a);
    const dictionaries = [...objects.values()].map((o) => o.dictionary).join("\n");
    expect(dictionaries + trailer).not.toMatch(/CreationDate|ModDate|\/ID|\/JavaScript|\/JS\b|\/URI|\/Annots|\/EmbeddedFile|\/OpenAction/);
    const info = objects.get(Number(/\/Info (\d+) 0 R/.exec(trailer)![1]))!.dictionary;
    const read = (hex: string): string => Buffer.from(hex, "hex").swap16().toString("utf16le").slice(1);
    expect([...info.matchAll(/\/(\w+) <([0-9a-f]+)>/g)].map(([, key, hex]) => [key, read(hex!)])).toEqual([
      ["Title", "Küchenplatte"],
      ["Author", "M. Müller"],
      ["Creator", "HalfCube"],
      ["Producer", "HalfCube"],
    ]);
    expect(dictionaries).toContain("/Type /Catalog /Pages 2 0 R /Lang (de) /ViewerPreferences << /PrintScaling /None /DisplayDocTitle true >>");
  });

  it("has several pages that share their fonts", () => {
    const { bytes } = writeSheetPdf(input(), { furtherSheets: [emptyScene([text("Blatt 2", 30, 30)], 297, 210)] });
    const pages = readPages(bytes);
    expect(pages.map((p) => Math.round(p.media[2]! * MM_PER_POINT))).toEqual([420, 297]);
    expect(pages[1]!.runs.map((r) => r.text)).toEqual(["Blatt 2", "50 mm"]);
    expect([...readObjects(bytes).objects.values()].filter((o) => o.dictionary.includes("/Length1"))).toHaveLength(2);
  });

  it("a circle too small for any number is a dot and stops nothing", () => {
    const at = { x: 20, y: 20 };
    const { painted } = onePage(writeSheetPdf(pdfInput(emptyScene([stroke([{ kind: "circle", center: at, radius: 0 }])]))).bytes);
    expect(painted).toEqual(onePage(writeSheetPdf(pdfInput(emptyScene([stroke([{ kind: "point", at }])]))).bytes).painted);
  });

  it("refuses a sheet that is still being calculated, and numbers that are none", () => {
    expect(() => writeSheetPdf(pdfInput({ ...emptyScene([]), pending: true }))).toThrow(PdfError);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 1e30]) {
      expect(() => writeSheetPdf(pdfInput(emptyScene([stroke([line(0, 0, bad, 1)])])))).toThrow(PdfError);
      expect(() => writeSheetPdf(pdfInput(emptyScene([stroke([{ kind: "circle", center: { x: 1, y: 1 }, radius: bad }])])))).toThrow(PdfError);
      expect(() => writeSheetPdf(pdfInput(emptyScene([text("x", bad, 1)])))).toThrow(PdfError);
      expect(() => writeSheetPdf(pdfInput(emptyScene([], bad, 297)))).toThrow(PdfError);
    }
    expect(() => writeSheetPdf(pdfInput(emptyScene([stroke([line(0, 0, 1, 1)], -1)])))).toThrow(PdfError);
    expect(() => writeSheetPdf(pdfInput(emptyScene([stroke([line(0, 0, 1, 1)], 0.25, [0, 0])])))).toThrow(PdfError);
  });

  it("lets no text become part of the structure of the file", () => {
    const hostile = ") >> endobj 99 0 obj << /OpenAction /JavaScript >> \\ ( %%EOF\n<feff";
    const { bytes } = writeSheetPdf(pdfInput(emptyScene([text(hostile, 10, 10)]), { title: hostile, author: hostile }), { language: "de) /OpenAction (" });
    expect(latin1(bytes)).not.toMatch(/OpenAction|JavaScript|\/Lang/);
    expect(onePage(bytes).runs[0]!.text).toBe(hostile);
  });

  it("writes 100 000 curves in a few seconds", { timeout: 30_000 }, () => {
    const curves = Array.from({ length: 100_000 }, (_, i): FlatCurve => {
      const x = 20 + (i % 390);
      const y = 10 + Math.floor(i / 390);
      return i % 10 === 0 ? { kind: "circle", center: { x, y }, radius: 0.4 } : line(x, y, x + 0.8, y + 0.8);
    });
    const started = performance.now();
    const { bytes } = writeSheetPdf(pdfInput(emptyScene(curves.map((c) => stroke([c])))));
    const took = performance.now() - started;
    expect(took).toBeLessThan(10_000);
    expect(bytes.length).toBeLessThan(8_000_000);
    console.info(`100 000 curves: ${Math.round(took)} ms, ${bytes.length} bytes`);
  });
});
