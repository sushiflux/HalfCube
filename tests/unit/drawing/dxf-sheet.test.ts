// A whole sheet as DXF, read back from the bare file: every line, text, hatching and dimension of the sheet is in it, on its layer and at its place; dimensions measure
// the true number; texts of the user stay texts.
import { describe, expect, it } from "vitest";
import type { DrawingCut, DrawingSheet, DrawingView } from "../../../app/src/document/types.ts";
import { pointsAlong } from "../../../app/src/drawing/clip.ts";
import type { FlatArea, FlatCurve, FlatPoint, SectionLines } from "../../../app/src/drawing/curves.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { sheetHatches } from "../../../app/src/drawing/dxf/sheet/hatch.ts";
import { writeSheetDxf, type SheetDxf, type SheetDxfOptions } from "../../../app/src/drawing/dxf/sheet/write.ts";
import { paperCurve } from "../../../app/src/drawing/lines.ts";
import { fill, lineCurve, stroke, text as word } from "../../../app/src/drawing/marks.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { dimensionWords } from "../../../app/src/drawing/tolerance.ts";
import type { DimensionWords, MeasureGeometry, SceneMark, SceneMeasure, SceneOwner, SheetInput, SheetScene } from "../../../app/src/drawing/types.ts";
import { sectionAnswer } from "../../fixtures/drawing/section-answers.ts";
import { number, numbers, point, readHatch, readSheet, said, text, texts, track, wordsOf, type Entity, type Hatch, type SheetFile } from "./dxf-sheet-reader.ts";
import { CORNER_BOX, polygon } from "./section-answers.ts";
import { storedSheet } from "./sheet-helpers.ts";

const HEIGHT = 297;
const plainScene = (marks: readonly SceneMark[], measures?: readonly SceneMeasure[]): SheetScene => ({
  width: 420, height: HEIGHT, scale: { paper: 1, model: 1 }, marks, views: new Map(), dimensions: new Map(), fields: new Map(), warnings: [], pending: false, ...(measures ? { measures } : {}),
});

function written(scene: SheetScene, options?: SheetDxfOptions): SheetDxf & { file: SheetFile } {
  const result = writeSheetDxf(scene, options);
  if (!result.ok) throw new Error(result.reason);
  return { ...result, file: readSheet(result.bytes) };
}

const kinds = (entities: readonly Entity[]): string => entities.map((e) => e.kind).join(" ");
const styleOf = (file: SheetFile, dimension: Entity): Entity => file.tables.get("DIMSTYLE")!.find((s) => text(s, 2) === text(dimension, 3))!;

function fromSegments(p: FlatPoint, points: readonly FlatPoint[]): number {
  let best = Infinity;
  points.slice(1).forEach((b, i) => {
    const a = points[i]!, dx = b.x - a.x, dy = b.y - a.y, square = dx * dx + dy * dy;
    const t = square ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  });
  return best;
}

/** The points of a curve of the sheet with y up, as the file has them. */
const upright = paperView({ minU: 0, minV: 0, maxU: 0, maxV: 0 }, 0, 0, 1);
const curvePoints = (c: FlatCurve, height: number): FlatPoint[] => pointsAlong(paperCurve(upright, c)!, 0.005).map((p) => ({ x: p.x, y: p.y + height }));
const lengthOf = (points: readonly FlatPoint[]): number => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

/** Which lines of the sheet are not in the file, or the other way round. */
function missingLines(scene: SheetScene, entities: readonly Entity[], leaveOut: (m: SceneMark) => boolean = () => false): string[] {
  const curves = scene.marks.flatMap((m) => (m.kind === "stroke" && !m.screenOnly && !leaveOut(m) ? m.curves : [])).filter((c) => c.kind !== "point").map((c) => curvePoints(c, scene.height)).filter((c) => lengthOf(c) > 0.005);
  const tracks = entities.map(track).filter((t) => t.length > 0);
  const boxed = (list: readonly FlatPoint[][]) => list.map((points) => ({ points, x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), y1: Math.max(...points.map((p) => p.y)) }));
  const away = (p: FlatPoint, list: ReturnType<typeof boxed>): number => Math.min(...list.filter((b) => p.x > b.x0 - 1 && p.x < b.x1 + 1 && p.y > b.y0 - 1 && p.y < b.y1 + 1).map((b) => fromSegments(p, b.points)), Infinity);
  const [one, other] = [boxed(curves), boxed(tracks)];
  const middle = (points: readonly FlatPoint[]): FlatPoint => ({ x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 });
  return [
    ...curves.flatMap((c) => ([...c, middle(c)].some((p) => away(p, other) > 0.03) ? [`not in the file: ${JSON.stringify(c.slice(0, 2))}`] : [])),
    ...tracks.flatMap((c) => ([...c, middle(c)].some((p) => away(p, one) > 0.06) ? [`not on the sheet: ${JSON.stringify(c.slice(0, 2))}`] : [])),
  ];
}

const saidIn = (entities: readonly Entity[]): string[] => entities.filter((e) => e.kind === "MTEXT" || e.kind === "TEXT").map((e) => said(wordsOf(e), e.kind === "MTEXT").text);
const sheetTexts = (scene: SheetScene): string[] => scene.marks.flatMap((m) => (m.kind === "text" && !m.screenOnly ? [m.text] : []));

/** What the file shows: its lines and texts, and those in the picture of each dimension in its place. */
const drawnIn = (file: SheetFile): Entity[] => file.entities.flatMap((e) => (e.kind === "DIMENSION" ? file.blocks.get(text(e, 2))!.entities : [e]));

describe.each(["worktop", "bracket", "small-table", "cabinet-corner"] as const)("the sheet of %s", (model) => {
  const { input } = storedSheet(model);
  const scene = buildScene(input);

  it.each([false, true])("has every line and every text, and nothing else (only lines: %s)", (plain) => {
    const { file, bytes } = written(scene, { plain }), entities = drawnIn(file);
    expect(missingLines(scene, entities)).toEqual([]);
    expect(saidIn(entities)).toEqual(sheetTexts(scene));
    expect(entities.filter((e) => e.kind === "SOLID")).toHaveLength(scene.marks.reduce((sum, m) => sum + (m.kind === "fill" && !m.screenOnly ? m.points.length - 2 : 0), 0));
    expect(new Set(entities.map((e) => e.kind)).has(plain ? "MTEXT" : "TEXT")).toBe(false);
    expect(writeSheetDxf(scene, { plain })).toMatchObject({ ok: true, bytes });
  });

  it("puts lines on layers by what they are", () => {
    const { file } = written(scene), entities = drawnIn(file);
    expect(file.entities.filter((e) => e.kind === "DIMENSION")).toHaveLength(scene.measures!.length);
    const onLayer = (name: string) => entities.filter((e) => text(e, 8) === name);
    const lines = (test: (m: Extract<SceneMark, { kind: "stroke" }>) => boolean) => scene.marks.reduce((sum, m) => sum + (m.kind === "stroke" && !m.screenOnly && test(m) ? m.curves.length : 0), 0);
    expect(onLayer("HIDDEN")).toHaveLength(lines((m) => m.owner.kind === "line" && !!m.dash));
    expect(onLayer("VISIBLE")).toHaveLength(lines((m) => m.owner.kind === "line" && !m.dash && m.width === 0.5));
    expect(onLayer("DIMENSIONS").filter((e) => e.kind !== "MTEXT" && e.kind !== "SOLID")).toHaveLength(lines((m) => m.owner.kind === "dimension"));
    expect(onLayer("0")).toEqual([]);
  });
});

it("says its size, its unit and its version", () => {
  const { header } = written(plainScene([])).file;
  const value = (name: string) => header.get(name)!.map((g) => g.value);
  expect([value("$ACADVER"), value("$INSUNITS"), value("$MEASUREMENT"), value("$DWGCODEPAGE")]).toEqual([["AC1015"], ["4"], ["1"], ["ANSI_1252"]]);
  expect([value("$EXTMAX").map(Number), value("$LIMMAX").map(Number)]).toEqual([[420, 297, 0], [420, 297]]);
});

it("is not written while the sheet is being calculated, nor from broken numbers", () => {
  expect(writeSheetDxf({ ...plainScene([]), pending: true })).toEqual({ ok: false, reason: "notReady" });
  expect(writeSheetDxf(plainScene([stroke({ kind: "frame" }, [lineCurve(0, 0, Number.NaN, 1)])]))).toEqual({ ok: false, reason: "badGeometry" });
  expect(writeSheetDxf(plainScene([stroke({ kind: "frame" }, [lineCurve(0, 0, 1, 1)], 0)]))).toEqual({ ok: false, reason: "badGeometry" });
});

const onView: SceneOwner = { kind: "line", view: "z1", entry: 0, name: "e1", outline: false };

describe("lines", () => {
  const curves: FlatCurve[] = [
    { kind: "arc", center: { x: 50, y: 50 }, radius: 20, start: { x: 70, y: 50 }, end: { x: 50, y: 30 } },
    { kind: "arc", center: { x: 50, y: 120 }, radius: 20, start: { x: 70, y: 120 }, end: { x: 50, y: 100 }, clockwise: true },
    { kind: "circle", center: { x: 120, y: 50 }, radius: 12.5 },
    { kind: "ellipse", center: { x: 180, y: 60 }, major: { x: 0.8, y: 0.6 }, longRadius: 30, shortRadius: 10 },
    { kind: "ellipseArc", center: { x: 180, y: 150 }, major: { x: 0, y: 1 }, longRadius: 30, shortRadius: 12, start: { x: 192, y: 150 }, end: { x: 180, y: 120 } },
    { kind: "spline", degree: 3, periodic: false, poles: [[10, 200], [40, 260], [80, 180], [100, 250], [140, 200]].map(([x, y]) => ({ x: x!, y: y! })), weights: [1, 1, 1, 1, 1], knots: [0, 0.4, 1], multiplicities: [4, 1, 4] },
    { kind: "spline", degree: 2, periodic: false, poles: [{ x: 200, y: 200 }, { x: 230, y: 200 }, { x: 230, y: 230 }], weights: [1, Math.SQRT1_2, 1], knots: [0, 1], multiplicities: [3, 3] },
    { kind: "spline", degree: 2, periodic: true, poles: [[276, 182], [296, 196], [306, 176], [324, 194], [304, 202], [294, 226]].map(([x, y]) => ({ x: x!, y: y! })), weights: [1, 2, 1, 1, 2, 1], knots: [0, 1, 2, 3, 4, 5, 6], multiplicities: [1, 1, 1, 1, 1, 1, 1] },
  ];
  it.each([[false, "ARC ARC CIRCLE ELLIPSE ELLIPSE SPLINE SPLINE SPLINE"], [true, "ARC ARC CIRCLE LWPOLYLINE LWPOLYLINE LWPOLYLINE LWPOLYLINE LWPOLYLINE"]])("of every kind lie where the sheet has them (only lines: %s)", (plain, expected) => {
    // One by one, so that none stands in for another.
    for (const curve of curves) {
      const scene = plainScene([stroke(onView, [curve], 0.5)]);
      const { file } = written(scene, { plain });
      expect([curve, missingLines(scene, file.entities)]).toEqual([curve, []]);
      expect(lengthOf(track(file.entities[0]!))).toBeCloseTo(lengthOf(curvePoints(curve, HEIGHT)), 0);
    }
    expect(kinds(written(plainScene([stroke(onView, curves, 0.5)]), { plain }).file.entities)).toBe(expected);
  });

  it("keep their dashes and widths", () => {
    const { file } = written(plainScene([
      stroke(onView, [lineCurve(0, 0, 9, 0)], 0.25, [1.6, 0.9]), stroke(onView, [lineCurve(0, 5, 9, 5)], 0.25, [1, 0.56]), stroke(onView, [lineCurve(0, 9, 9, 9)], 0.5),
      stroke({ kind: "cutLine", id: "z2", view: "z1" }, [lineCurve(0, 20, 9, 20)], 0.7), stroke({ kind: "cutLine", id: "z2", view: "z1" }, [lineCurve(0, 20, 9, 20)], 0.25, [3]),
    ]));
    const layer = (e: Entity) => file.tables.get("LAYER")!.find((l) => text(l, 2) === text(e, 8))!;
    const look = file.entities.map((e) => {
      const type = file.tables.get("LTYPE")!.find((t) => text(t, 2) === (texts(e, 6)[0] ?? text(layer(e), 6)))!;
      return [text(e, 8), numbers(type, 49), Number(texts(e, 370)[0] ?? text(layer(e), 370))];
    });
    expect(look).toEqual([["HIDDEN", [1.6, -0.9], 25], ["HIDDEN", [1, -0.56], 25], ["VISIBLE", [], 50], ["CENTER", [], 70], ["CENTER", [3, -3], 25]]);
  });

  it("put centre lines the user set on the layer of centre lines", () => {
    const { file } = written(plainScene([stroke({ kind: "centre", id: "z4" }, [lineCurve(0, 0, 20, 0)], 0.25, [6, 1, 1, 1]), stroke({ kind: "centre", id: "z4" }, [lineCurve(10, -5, 10, 5)], 0.25)]));
    expect(file.entities.map((e) => [e.kind, text(e, 8)])).toEqual([["LINE", "CENTER"], ["LINE", "CENTER"]]);
  });

  it("keep each sign of a change together in a block of its own", () => {
    const sign = (id: string, x: number): SceneMark[] => [stroke({ kind: "revisionMark", id }, [lineCurve(x, 0, x + 8, 0), lineCurve(x + 8, 0, x + 4, 7)], 0.25), word({ kind: "revisionMark", id }, "A", x + 4, 5, { height: 3.5, anchor: "middle" })];
    const { file } = written(plainScene([...sign("z7", 0), ...sign("z8", 20)]));
    expect(file.entities.map((e) => [e.kind, text(e, 8), text(e, 2)])).toEqual([["INSERT", "DIMENSIONS", "SIGN_1"], ["INSERT", "DIMENSIONS", "SIGN_2"]]);
    expect(file.blocks.get("SIGN_1")!.entities.map((e) => [e.kind, text(e, 8)])).toEqual([["LINE", "DIMENSIONS"], ["LINE", "DIMENSIONS"], ["MTEXT", "DIMENSIONS"]]);
    expect(saidIn(file.blocks.get("SIGN_2")!.entities)).toEqual(["A"]);
  });

  it("for the screen only are left out, and pictures are counted", () => {
    const picture = { kind: "image", owner: { kind: "title", id: "logo" }, picture: { checksum: "x", mediaType: "image/png" }, x: 0, y: 0, width: 5, height: 5 } as unknown as SceneMark;
    const { file, picturesLeftOut } = written(plainScene([{ ...stroke(onView, [lineCurve(0, 0, 9, 0)]), screenOnly: true }, picture]));
    expect([file.entities, picturesLeftOut]).toEqual([[], 1]);
  });
});

describe("texts", () => {
  const owner: SceneOwner = { kind: "note", id: "z7" };
  const evil = [
    "\\P\\fArial|b1;x", "{\\H9;big}", "}\r\n0\r\nEOF\r\n", "^J^I^M", "%%c %%u%%o %%d", "\\U+0041", "\\\\U+005CP", "\\M+1A4B3", "a\\u+000A", "<>", "[] <<>>", "%%%%%", "%\u2300", "\u2300%c", "\\", "a\\", "^", "50 % ^ 2 \\ {x}",
    "Größe ⌀8 × 45° – „Eiche“", "日本", "a\u0085b\u2028c\u0000d", "\\S1/2;",
  ];
  /** What may differ: control characters are spaces, and two signs that would act together stand apart. */
  const expected = (value: string): string => value.replace(/[\p{Cc}\u2028]/gu, " ").replace(/%(?=[%\u2300])/g, "% ").replace(/\u2300%/g, "\u2300 %");

  it.each([false, true])("of the user never act as commands (only lines: %s)", (plain) => {
    for (const value of evil) {
      const { file } = written(plainScene([word(owner, value, 10, 10)]), { plain });
      expect([value, file.entities.length]).toEqual([value, 1]);
      const e = file.entities[0]!, read = said(wordsOf(e), !plain);
      const wanted = plain ? expected(value) : expected(value).replaceAll("<>", "< >").replaceAll("[]", "[ ]");
      expect([value, read]).toEqual([value, { text: wanted, commands: [] }]);
    }
  });

  it("that the file cannot say become a question mark, and it is told", () => {
    const { file, missingSigns } = written(plainScene([word(owner, "Teil 🪚", 10, 10)]));
    expect([saidIn(file.entities), missingSigns]).toEqual([["Teil ?"], ["🪚"]]);
  });

  it("of any length are cut only between signs", () => {
    const long = "ä\\{".repeat(200);
    const [e] = written(plainScene([word(owner, long, 10, 10)])).file.entities;
    const chunks = [...texts(e!, 3), text(e!, 1)];
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) expect([chunk.length <= 250, said(chunk, true).commands]).toEqual([true, []]);
    expect(saidIn([e!])).toEqual([long]);
  });

  it("stand where the sheet has them", () => {
    const marks = [word(owner, "a", 30, 50), word(owner, "b", 30, 60, { anchor: "middle", bold: true }), word(owner, "c", 40, 70, { anchor: "end", upright: true, height: 5 })];
    const rich = written(plainScene(marks)).file.entities;
    expect(rich.map((e) => [point(e, 10), number(e, 40), number(e, 71), texts(e, 11), text(e, 7)])).toEqual([
      [{ x: 30, y: HEIGHT - 50 + 3.5 }, 3.5, 1, [], "Standard"], [{ x: 30, y: HEIGHT - 60 + 3.5 }, 3.5, 2, [], "BOLD"], [{ x: 35, y: HEIGHT - 70 }, 5, 3, ["0.0"], "Standard"],
    ]);
    const simple = written(plainScene(marks), { plain: true }).file.entities;
    expect(simple.map((e) => [numbers(e, 72)[0] ?? 0, texts(e, 11).length ? point(e, 11) : point(e, 10), numbers(e, 50)[0] ?? 0])).toEqual([[0, { x: 30, y: 247 }, 0], [1, { x: 30, y: 237 }, 0], [2, { x: 40, y: 227 }, 90]]);
  });
});

// ------------------------------------------------------------------------------------------------ hatching

const none = { shown: [], omitted: [], sight: [] };
const cutOf = (more: Partial<DrawingCut>): DrawingCut => ({ along: { u: 1, v: 0 }, legs: [{ at: -40 }], ...more });

/** The corner of a cabinet with one of its stored sections beside it, and what else is asked for. */
function cornerSheet(name: string, cut: DrawingCut, change: (views: DrawingView[]) => DrawingView[] = (v) => v, lines: SectionLines = sectionAnswer("cabinet-corner", name).lines): { input: SheetInput; scene: SheetScene } {
  const stored = storedSheet("cabinet-corner", "base", (s): DrawingSheet => {
    const top: DrawingView = { ...none, id: "z500", kind: "top" };
    return { ...s, paper: "A2", landscape: true, dimensions: [], scale: { paper: 1, model: 1 }, views: change([top, { ...none, id: "z501", kind: "section", from: "z500", letter: "A", cut }]) };
  });
  const input: SheetInput = { ...stored.input, answers: { ...stored.input.answers, views: new Map([...stored.input.answers.views, ["z501", lines]]) } };
  return { input, scene: buildScene(input) };
}

const isHatch = (m: SceneMark): m is Extract<SceneMark, { kind: "stroke" }> => m.kind === "stroke" && m.owner.kind === "hatch";
const insideOf = (rings: Hatch["rings"], p: FlatPoint): boolean => {
  let hits = 0;
  for (const ring of rings) ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a.y > p.y !== b.y > p.y && a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) < p.x) hits++;
  });
  return hits % 2 === 1;
};
/** The lines a program draws for a pattern, counted out step by step: how long they are together. */
function patternLength({ rings, pattern }: Hatch): number {
  const { angle, base, offset } = pattern!, d = { x: Math.cos((angle * Math.PI) / 180), y: Math.sin((angle * Math.PI) / 180) }, STEP = 0.05;
  const all = rings.flat(), reach = Math.max(...all.map((p) => Math.hypot(p.x - base.x, p.y - base.y))), spacing = Math.hypot(offset.x, offset.y);
  let sum = 0;
  for (let k = -Math.ceil(reach / spacing); k <= reach / spacing; k++)
    for (let t = -reach; t <= reach; t += STEP) if (insideOf(rings, { x: base.x + k * offset.x + t * d.x, y: base.y + k * offset.y + t * d.y })) sum += STEP;
  return sum;
}

/** Holds the hatchings of a file against the lines of the sheet. */
function sameHatching(scene: SheetScene, file: SheetFile): void {
  const areas = file.entities.filter((e) => e.kind === "HATCH").map(readHatch);
  const lines = scene.marks.filter(isHatch).flatMap((m) => m.curves).map((c) => curvePoints(c, scene.height));
  for (const [p, q] of lines as [FlatPoint, FlatPoint][]) {
    const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const own = areas.filter((a) => insideOf(a.rings, middle));
    const on = own.filter(({ solid, pattern }) => {
      if (solid || !pattern) return solid;
      const { base, offset } = pattern, square = offset.x ** 2 + offset.y ** 2;
      const k = ((middle.x - base.x) * offset.x + (middle.y - base.y) * offset.y) / square;
      return Math.abs(k - Math.round(k)) < 1e-3 && Math.abs((q.x - p.x) * offset.x + (q.y - p.y) * offset.y) < 1e-3;
    });
    expect([p, q, on.length]).toEqual([p, q, 1]);
  }
  // Together the patterns are as long as the lines beside the filled faces.
  const filled = areas.filter((a) => a.solid);
  const ruled = lines.filter(([p, q]) => !filled.some((a) => insideOf(a.rings, { x: (p!.x + q!.x) / 2, y: (p!.y + q!.y) / 2 }))).reduce((sum, l) => sum + lengthOf(l), 0);
  expect(Math.abs(areas.reduce((sum, a) => sum + (a.solid ? 0 : patternLength(a)), 0) - ruled)).toBeLessThan(0.01 * ruled + 0.5);
}

describe("hatching", () => {
  it.each([
    ["along a dowel", cutOf({}), 2],
    ["everything cut", cutOf({}), 3],
    ["stepped", cutOf({ legs: [{ at: -40, to: 60 }, { at: -100, to: 130 }, { at: -160 }] }), 4],
  ] as const)("of the section %s is areas that give the same lines", (name, cut, count) => {
    const { input, scene } = cornerSheet(name, cut);
    expect(scene.marks.filter(isHatch)).toHaveLength(count);
    const { file, hatchings } = written(scene, { hatches: sheetHatches(input, scene) });
    expect(hatchings).toEqual({ areas: count, lines: 0 });
    sameHatching(scene, file);
    expect(missingLines(scene, file.entities, isHatch)).toEqual([]);
  });

  it("of a detail and of a shortened view too", () => {
    const { input, scene } = cornerSheet("along a dowel", cutOf({}), ([top, section]) => [
      top!, { ...section!, shorten: { axis: "horizontal", low: 70, high: 60 } }, { ...none, id: "z502", kind: "detail", from: "z501", letter: "Z", circle: { u: 5, v: 10, radius: 20 }, scale: { paper: 2, model: 1 } },
    ]);
    const { file, hatchings } = written(scene, { hatches: sheetHatches(input, scene) });
    // Side and bottom in the detail; in the shortened view the bottom is there in two pieces.
    expect(hatchings).toEqual({ areas: 5, lines: 0 });
    sameHatching(scene, file);
  });

  it("is lines where only lines are wanted, where nobody knows the borders, and where they are others", () => {
    const { input, scene } = cornerSheet("along a dowel", cutOf({}));
    const hatches = sheetHatches(input, scene);
    const moved = hatches.map((h) => ({ ...h, parts: h.parts.map((p) => ({ ...p, rings: p.rings.map((r) => r.map((q) => ({ x: q.x + 1, y: q.y }))) })) }));
    for (const options of [{ plain: true, hatches }, {}, { hatches: moved }]) {
      const { file, hatchings } = written(scene, options);
      expect([hatchings, file.entities.some((e) => e.kind === "HATCH")]).toEqual([{ areas: 0, lines: 2 }, false]);
      expect(missingLines(scene, file.entities)).toEqual([]);
    }
  });

  /** A section made by hand in the place of the stored one. */
  const madeOf = (areas: readonly FlatArea[], covers: readonly FlatArea[] = []): SectionLines => ({ trust: "exact", doubts: [], leftOut: [], box: CORNER_BOX, lines: [], areas, covers });

  it("is lines where a border does not close", () => {
    const { input, scene } = cornerSheet("", cutOf({}), undefined, madeOf([{ entry: 0, border: polygon([0, 0], [100, 0], [100, 50], [0, 50]).slice(0, 3) }, { entry: 1, border: polygon([120, 0], [200, 0], [200, 50], [120, 50]) }]));
    const hatches = sheetHatches(input, scene);
    expect(hatches.map((h) => h.entry)).toEqual([1]);
    const { hatchings, file } = written(scene, { hatches });
    expect(hatchings.areas).toBe(1);
    expect(hatchings.areas + hatchings.lines).toBe(scene.marks.filter(isHatch).length);
    expect(missingLines(scene, file.entities, (m) => isHatch(m) && m.owner.kind === "hatch" && m.owner.entry === 1)).toEqual([]);
  });

  it("leaves out holes, also round ones, and what a whole body hides", () => {
    const hole: FlatCurve = { kind: "circle", center: { x: 60, y: 50 }, radius: 20 }, pin: FlatCurve = { kind: "circle", center: { x: 120, y: 50 }, radius: 15 };
    const over = polygon([150, 60], [200, 60], [200, 130], [150, 130]);
    const { input, scene } = cornerSheet("", cutOf({}), undefined, madeOf([{ entry: 0, border: [...polygon([0, 0], [180, 0], [180, 100], [0, 100]), hole] }], [{ entry: 2, border: [pin] }, { entry: 3, border: over }]));
    const { file, hatchings } = written(scene, { hatches: sheetHatches(input, scene) });
    expect(hatchings).toEqual({ areas: 1, lines: 0 });
    sameHatching(scene, file);
  });

  it("fills what is too narrow for lines, and small faces get their closer lines", () => {
    const { input, scene } = cornerSheet("", cutOf({}), undefined, madeOf([{ entry: 0, border: polygon([0, 0], [180, 0], [180, 1], [0, 1]) }, { entry: 1, border: polygon([0, 20], [2.5, 20], [2.5, 22.5], [0, 22.5]) }]));
    const { file, hatchings } = written(scene, { hatches: sheetHatches(input, scene) });
    expect(hatchings).toEqual({ areas: 2, lines: 0 });
    const [narrow, small] = file.entities.filter((e) => e.kind === "HATCH").map(readHatch);
    expect([narrow!.solid, small!.solid]).toEqual([true, false]);
    expect(Math.hypot(small!.pattern!.offset.x, small!.pattern!.offset.y)).toBeLessThan(3);
    sameHatching(scene, file);
  });
});

// ------------------------------------------------------------------------------------------------ dimensions

const format = { settings: { lengthUnit: "mm" }, decimalComma: true } as const;
const wordsFor = (d: Parameters<typeof dimensionWords>[0], value: number): DimensionWords => dimensionWords(d, value, format);

function dimension(geometry: MeasureGeometry, value: number, words: DimensionWords, more: Partial<SceneMeasure> = {}): { measure: SceneMeasure; marks: SceneMark[] } {
  const owner: SceneOwner = { kind: "dimension", id: more.dimension ?? "z9" };
  const measure: SceneMeasure = { dimension: "z9", view: "z1", geometry, value, factor: 1, words, textAt: { x: 60, y: 28 }, ...more };
  const marks = [stroke(owner, [lineCurve(10, 30, 110, 30), lineCurve(10, 40, 10, 28), lineCurve(110, 40, 110, 28)]), fill(owner, [{ x: 10, y: 30 }, { x: 12.5, y: 29.7 }, { x: 12.5, y: 30.3 }]), word(owner, words.text, 60, 29, { anchor: "middle" })];
  return { measure, marks };
}
const linear = (length: number, direction = { x: 1, y: 0 }): MeasureGeometry => ({ kind: "linear", a: { x: 10, y: 40 }, b: { x: 10 + direction.x * length, y: 40 + direction.y * length }, direction, line: { x: 50, y: 30 } });

function one(geometry: MeasureGeometry, value: number, words: DimensionWords, more: Partial<SceneMeasure> = {}, options: SheetDxfOptions = { format }) {
  const { measure, marks } = dimension(geometry, value, words, more);
  const made = written(plainScene(marks, [measure]), options);
  const e = made.file.entities[0]!;
  expect([kinds(made.file.entities), made.dimensions]).toEqual(["DIMENSION", 1]);
  return { ...made, e, style: styleOf(made.file, e), marks, measure };
}

/** The number another program works out from the points and the style, and writes for <>. */
function numberOf(e: Entity, style: Entity): string {
  const at = (code: number) => point(e, code), factor = number(style, 144), kind = number(e, 70) & 7;
  const apart = (p: FlatPoint, q: FlatPoint) => Math.hypot(p.x - q.x, p.y - q.y);
  const mark = String.fromCharCode(number(style, 278));
  const digits = (n: number, decimals: number) => n.toFixed(decimals).replace(".", mark);
  let value: number, before = "", after = "", decimals = number(style, 271);
  if (kind === 0) {
    const turn = (number(e, 50) * Math.PI) / 180;
    value = Math.abs((at(14).x - at(13).x) * Math.cos(turn) + (at(14).y - at(13).y) * Math.sin(turn)) * factor;
  } else if (kind === 3) [value, before] = [apart(at(10), at(15)) * factor, "\u2300"];
  else if (kind === 4) [value, before] = [apart(at(10), at(15)) * factor, "R"];
  else {
    const angle = (p: FlatPoint) => Math.atan2(p.y - at(15).y, p.x - at(15).x), ahead = (n: number) => ((n % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const sweep = ahead(angle(at(14)) - angle(at(13)));
    value = ((ahead(angle(at(10)) - angle(at(13))) <= sweep ? sweep : 2 * Math.PI - sweep) * 180) / Math.PI;
    [after, decimals] = ["°", number(style, 179)];
  }
  const plus = numbers(style, 47)[0] ?? 0, minus = numbers(style, 48)[0] ?? 0, fine = number(style, 272);
  if (number(style, 72)) return `${before}[${digits(value + plus, decimals)}${after}|${digits(value - minus, decimals)}${after}]`;
  const tolerance = number(style, 71) ? (plus === minus ? `±${digits(plus, fine)}${after}` : `[${digits(plus, fine)}|${digits(-minus, fine)}]`) : "";
  return `${before}${digits(value, decimals)}${after}${tolerance}`;
}

describe("dimensions", () => {
  it("carry their picture as a block of their own, with everything the sheet draws", () => {
    const { file, e, marks } = one(linear(100), 100, { text: "100" });
    const picture = file.blocks.get(text(e, 2))!;
    expect([picture.name, picture.flags]).toEqual(["*D1", 1]);
    expect(kinds(picture.entities)).toBe("LINE LINE LINE SOLID MTEXT");
    expect(missingLines(plainScene(marks), picture.entities)).toEqual([]);
    expect(new Set(picture.entities.map((p) => text(p, 8)))).toEqual(new Set(["DIMENSIONS"]));
    expect([point(e, 10), point(e, 11), point(e, 13), point(e, 14), number(e, 70)]).toEqual([{ x: 110, y: 267 }, { x: 60, y: 269 }, { x: 10, y: 257 }, { x: 110, y: 257 }, 160]);
    expect(texts(e, 100)).toEqual(["AcDbEntity", "AcDbDimension", "AcDbAlignedDimension", "AcDbRotatedDimension"]);
  });

  it("measure the true number at the scale of their view, one style for each scale", () => {
    const at = (id: string, factor: number, length: number) => dimension(linear(length * factor), length, { text: String(length) }, { dimension: id, factor });
    const all = [at("z1", 0.1, 600), at("z2", 0.1, 400), at("z3", 2, 30), at("z4", 1, 30)];
    const { file, dimensions } = written(plainScene(all.flatMap((d) => d.marks), all.map((d) => d.measure)));
    expect(dimensions).toBe(4);
    const read = file.entities.map((e) => [numberOf(e, styleOf(file, e)), number(e, 42), text(e, 1), number(styleOf(file, e), 144)]);
    expect(read).toEqual([["600", 600, "<>", 10], ["400", 400, "<>", 10], ["30", 30, "<>", 0.5], ["30", 30, "<>", 1]]);
    expect(file.tables.get("DIMSTYLE")!.map((s) => text(s, 2))).toEqual(["Standard", "SHEET_1-10", "SHEET_2-1", "SHEET_1-1"]);
  });

  it("of every kind measure what the sheet says", () => {
    const slanted = { x: 0.6, y: 0.8 };
    const angle: MeasureGeometry = { kind: "angle", apex: { x: 100, y: 100 }, a: { x: 150, y: 100 }, b: { x: 100 + 40 * Math.cos(Math.PI / 6), y: 100 - 40 * Math.sin(Math.PI / 6) }, arc: { x: 100 + 20 * Math.cos(0.2), y: 100 - 20 * Math.sin(0.2) } };
    const round = (of: "diameter" | "radius"): MeasureGeometry => ({ kind: "round", of, centre: { x: 80, y: 80 }, radius: 4.25, touch: { x: 80, y: 75.75 } });
    const cases: [MeasureGeometry, number, string, string][] = [
      [linear(50, slanted), 50, "50", "50"], [linear(50, { x: 0, y: -1 }), 50, "50", "50"], [round("diameter"), 8.5, "⌀8,5", "⌀8,5"], [round("radius"), 4.25, "R4,25", "R4,25"],
      [angle, 30, "30°", "30°"], [{ ...angle, arc: { x: 80, y: 100 } }, 330, "330°", "330°"],
      // A leg given by a point behind the crossing.
      [{ ...angle, a: { x: 50, y: 100 } }, 30, "30°", "30°"],
      [linear(8), 8, "4× ⌀8", "8"], [round("diameter"), 8.5, "4× ⌀8,5 H7", "⌀8,5"],
    ];
    for (const [geometry, value, said_, number_] of cases) {
      const { e, style } = one(geometry, value, { text: said_ });
      expect([said_, numberOf(e, style)]).toEqual([said_, number_]);
      expect(said(text(e, 1).replace("<>", numberOf(e, style)), true)).toEqual({ text: said_, commands: [] });
      expect(number(e, 42)).toBeCloseTo(geometry.kind === "angle" ? (value * Math.PI) / 180 : value, 6);
    }
  });

  it("keep their text as it stands where another program would find another number", () => {
    const { e } = one(linear(60), 1200, { text: "1200" }, { factor: 0.1, shortened: true });
    expect([text(e, 1), number(e, 42)]).toEqual(["1200", 1200]);
    // Also when nobody said that the view is shortened.
    expect(text(one(linear(60), 1200, { text: "1200" }, { factor: 0.1 }).e, 1)).toBe("1200");
    expect(text(one(linear(60), 60, { text: "sixty" }).e, 1)).toBe("sixty");
  });

  it("follow the unit of the numbers", () => {
    const { e, style } = one(linear(100), 1000, { text: "100" }, { factor: 0.1 }, { format: { settings: { lengthUnit: "cm" }, decimalComma: false } });
    expect([text(e, 1), numberOf(e, style), number(e, 42), number(style, 144)]).toEqual(["<>", "100", 100, 1]);
  });

  it("carry their tolerance", () => {
    const distance = { kind: "distance" } as const;
    const tolerated = (tolerance: NonNullable<Parameters<typeof dimensionWords>[0]["tolerance"]>, upper: number, lower: number) =>
      one(linear(25), 25, wordsFor({ ...distance, tolerance }, 25), { tolerance: { upper, lower, show: tolerance.kind } });
    const read = ({ e, style }: ReturnType<typeof tolerated>) => [text(e, 1), numberOf(e, style), number(style, 71), number(style, 72), number(style, 47), number(style, 48)];
    expect(read(tolerated({ kind: "even", value: 0.1 }, 0.1, -0.1))).toEqual(["<>", "25±0,1", 1, 0, 0.1, 0.1]);
    expect(read(tolerated({ kind: "deviations", upper: 0.2, lower: -0.05 }, 0.2, -0.05))).toEqual(["<>", "25[0,20|-0,05]", 1, 0, 0.2, 0.05]);
    expect(read(tolerated({ kind: "deviations", upper: -0.1, lower: -0.3 }, -0.1, -0.3))).toEqual(["<>", "25[-0,1|-0,3]", 1, 0, -0.1, 0.3]);
    expect(read(tolerated({ kind: "limits", upper: 0.2, lower: -0.1 }, 0.2, -0.1))).toEqual(["<>", "[25,2|24,9]", 0, 1, 0.2, 0.1]);
    // A fit that shows only its class keeps the values without showing them.
    expect(read(tolerated({ kind: "fit", code: "H7", show: "code" }, 0.021, 0))).toEqual(["<> H7", "25", 0, 0, 0.021, 0]);
    expect(read(tolerated({ kind: "fit", code: "H7", show: "deviations" }, 0.021, 0))).toEqual(["<>", "25[0,021|0,000]", 1, 0, 0.021, 0]);
    // The class stands between number and deviations: no style can say that, so the text is fixed.
    expect(read(tolerated({ kind: "fit", code: "H7", show: "both" }, 0.021, 0))[0]).toBe("25 H7 (\\S+0,021^ 0;)");
  });

  it("of an angle and of a diameter carry theirs too", () => {
    const right: MeasureGeometry = { kind: "angle", apex: { x: 0, y: 100 }, a: { x: 50, y: 100 }, b: { x: 0, y: 50 }, arc: { x: 14.142, y: 85.858 } };
    const angle = one(right, 90, wordsFor({ kind: "angle", tolerance: { kind: "even", value: 0.5 } }, 90), { tolerance: { upper: 0.5, lower: -0.5, show: "even" } });
    expect([text(angle.e, 1), numberOf(angle.e, angle.style)]).toEqual(["<>", "90°±0,5°"]);
    const hole: MeasureGeometry = { kind: "round", of: "diameter", centre: { x: 80, y: 80 }, radius: 10, touch: { x: 90, y: 80 } };
    const limits = one(hole, 20, wordsFor({ kind: "diameter", tolerance: { kind: "limits", upper: 0.1, lower: 0 } }, 20), { tolerance: { upper: 0.1, lower: 0, show: "limits" } });
    expect([text(limits.e, 1), numberOf(limits.e, limits.style)]).toEqual(["<>", "⌀[20,1|20,0]"]);
  });

  it("that are exact stand in a frame", () => {
    const { e, style } = one(linear(25), 25, wordsFor({ kind: "distance", exact: true }, 25));
    expect([text(e, 1), number(style, 147) < 0]).toEqual(["<>", true]);
    expect(number(one(linear(25), 25, { text: "25" }).style, 147)).toBeGreaterThan(0);
  });

  it("keep the own texts of the user harmless", () => {
    for (const [before, after] of [["\\P{", "}\\H9;"], ["<>", "[]"], ["%%u", "^J"], ["\\U+005C", "%%c"]] as const) {
      const { e, style } = one(linear(25), 25, wordsFor({ kind: "distance", before, after }, 25));
      const raw = text(e, 1);
      expect([raw.split("<>").length, raw.includes("[]")]).toEqual([2, false]);
      expect(said(raw.replace("<>", numberOf(e, style)), true).commands).toEqual([]);
    }
  });

  it("with texts longer than a value of the file may be are drawn as they are", () => {
    const long = "ä".repeat(200);
    const { marks, measure } = dimension(linear(100), 100, wordsFor({ kind: "distance", before: long, after: long }, 100));
    const made = written(plainScene(marks, [measure]));
    expect(made.dimensions).toBe(0);
    expect(saidIn(made.file.entities)[0]).toContain(long);
    // The outline alone has plain texts, and one of those cannot be said in pieces.
    expect(saidIn(written(plainScene(marks, [measure]), { plain: true }).file.entities)[0]).toContain(long);
  });

  it("without points to measure are drawn as they are, and all of them where only lines are wanted", () => {
    const { marks, measure } = dimension(linear(100), 100, { text: "100" });
    for (const made of [written(plainScene(marks)), written(plainScene(marks, [measure]), { plain: true }), written(plainScene(marks, [{ ...measure, factor: 0 }]))]) {
      expect([made.dimensions, made.file.entities.length, [...made.file.blocks.keys()]]).toEqual([0, 5, ["*Model_Space", "*Paper_Space"]]);
      expect(missingLines(plainScene(marks), made.file.entities)).toEqual([]);
    }
    // A lost one is only on the screen.
    expect(written(plainScene(marks.map((m) => ({ ...m, screenOnly: true })), [measure])).file.entities).toEqual([]);
  });
});
