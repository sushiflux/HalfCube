// A sketch on a sheet as it leaves the program: the same places in the PDF, the SVG, the PNG and the DXF, no construction geometry anywhere, dimensions only where the
// sketch says so, and nothing that breaks the writers however far a number was put.
import { describe, expect, it } from "vitest";
import { sheetSketchProblems } from "../../../../app/src/document/drawing-sketch.ts";
import { emptySheet } from "../../../../app/src/document/drawings.ts";
import type { DrawingSheet, DrawingSheetSketch, DrawingView, SketchConstraint, SketchData } from "../../../../app/src/document/types.ts";
import { canCarrySketch, onThePaper, placeOfSketch, sheetSketchMarks } from "../../../../app/src/drawing/by-hand/sheet-sketch.ts";
import { paperView } from "../../../../app/src/drawing/dimension.ts";
import { writeSheetDxf } from "../../../../app/src/drawing/dxf/sheet/write.ts";
import { writeSheetPdf } from "../../../../app/src/drawing/pdf/write.ts";
import { paintSheetPng, type PaintContext, type PaintEnv } from "../../../../app/src/drawing/png/raster.ts";
import { buildScene } from "../../../../app/src/drawing/scene.ts";
import { sheetShapes } from "../../../../app/src/drawing/svg/shapes.ts";
import { writeSheetSvg } from "../../../../app/src/drawing/svg/write.ts";
import { LINE_WIDTHS, type SceneMark, type SceneText, type SheetScene } from "../../../../app/src/drawing/types.ts";
import { outlineStrokes } from "../../../../app/src/screens/main/drawing/output/output-model.ts";
import { number as dxfNumber, readSheet, text as dxfText, type Entity } from "../dxf-sheet-reader.ts";
import { readPages, type Segment } from "../pdf/read.ts";
import { fonts } from "../pdf/scene.ts";
import { format, inputFor, measure } from "../sheet-helpers.ts";
import { readSvg } from "../svg/read.ts";

const value = (v: number, unit: "mm" | "deg" = "mm") => ({ value: v, unit });

/** An L of two lines with its construction diagonal, a circle, a quarter arc, construction twins of both, a centre line and a single point. Coordinates with v up. */
const SKETCH: SketchData = {
  points: [
    { id: "p1", x: 40, y: 50 }, { id: "p2", x: 120, y: 50 }, { id: "p3", x: 120, y: 110 }, { id: "p4", x: 200, y: 80 }, { id: "p5", x: 260, y: 80 }, { id: "p6", x: 280, y: 80 }, { id: "p7", x: 260, y: 100 },
    { id: "p8", x: 150, y: 150 }, { id: "p9", x: 30, y: 30 }, { id: "p10", x: 180, y: 30 }, { id: "p11", x: 290, y: 80 }, { id: "p12", x: 260, y: 110 },
  ],
  lines: [
    { id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p2", p2: "p3", construction: false }, { id: "l3", p1: "p3", p2: "p1", construction: true },
    { id: "l4", p1: "p9", p2: "p10", construction: true, role: "centerline" },
  ],
  circles: [{ id: "c1", center: "p4", radius: 20, construction: false }, { id: "c2", center: "p4", radius: 30, construction: true }],
  arcs: [{ id: "a1", center: "p5", start: "p6", end: "p7", construction: false }, { id: "a2", center: "p5", start: "p11", end: "p12", construction: true }],
  constraints: [
    { id: "h1", kind: "horizontal", refs: ["l1"] },
    { id: "d1", kind: "distance", refs: ["l1"], value: value(80), driving: true, label: { x: 0, y: -12 } },
    { id: "d2", kind: "distanceY", refs: ["p2", "p3"], value: value(60), driving: true, label: { x: 0, y: 15 } },
    { id: "d3", kind: "diameter", refs: ["c1"], value: value(40), driving: true, label: { x: 1.5, y: 1.5 } },
    { id: "d4", kind: "radius", refs: ["a1"], value: value(999), driving: false, label: { x: 1.5, y: -1 } },
    { id: "d5", kind: "angle", refs: ["l1", "l3"], value: value(1, "deg"), driving: false, reverse: [false, true], label: { x: 0.5, y: 32 } },
    { id: "d6", kind: "distance", refs: ["p1", "p3"], value: value(5), driving: false, label: { x: 0, y: 12 } },
    { id: "d7", kind: "distanceX", refs: ["p1", "p3"], value: value(80), driving: true, label: { x: 0, y: 40 } },
  ],
};

const sketch = (more: Partial<DrawingSheetSketch> = {}, data: SketchData = SKETCH): DrawingSheetSketch => ({ id: "z90", sketch: data, ...more });
const sheetWith = (...sketches: DrawingSheetSketch[]): DrawingSheet => ({ ...emptySheet("z1"), ...(sketches.length ? { sketches } : {}) });
const sceneOf = (...sketches: DrawingSheetSketch[]): SheetScene => buildScene(inputFor("worktop", sheetWith(...sketches)));
const own = (scene: SheetScene): SceneMark[] => scene.marks.filter((m) => m.owner.kind === "sheetSketch");
const ofDimension = (scene: SheetScene, id: string): SceneMark[] => own(scene).filter((m) => m.owner.kind === "sheetSketch" && m.owner.dimension === id);
const wordsOf = (marks: readonly SceneMark[]): SceneText[] => marks.filter((m): m is SceneText => m.kind === "text");
const doesNotFit = (scene: SheetScene): boolean => scene.warnings.some((w) => w.kind === "doesNotFit");

const bare = sceneOf();
/** The height of the paper: v of the sketch is this far minus y of the paper. */
const H = bare.height;
const down = (x: number, v: number): [number, number] => [x, H - v];

const round = (n: number): number => Math.round(n * 1000) / 1000 + 0;
const key = (p: readonly [number, number]): string => `${round(p[0])},${round(p[1])}`;
const segmentKey = (a: readonly [number, number], b: readonly [number, number]): string => [key(a), key(b)].sort().join(" ");
const straightKeys = (segments: readonly Segment[]): Set<string> => new Set(segments.filter((s) => !s.controls.length).map((s) => segmentKey(s.from, s.to)));

/** What the sheet has with the sketch and not without it. */
function added<T>(withIt: readonly T[], without: readonly T[]): T[] {
  const left = new Map<string, number>();
  for (const x of without) left.set(JSON.stringify(x), (left.get(JSON.stringify(x)) ?? 0) + 1);
  return withIt.filter((x) => {
    const n = left.get(JSON.stringify(x)) ?? 0;
    left.set(JSON.stringify(x), n - 1);
    return n <= 0;
  });
}

const pdfOf = (scene: SheetScene) => readPages(writeSheetPdf({ scene, title: "t", fonts, picture: () => undefined }).bytes)[0]!;
const svgOf = (scene: SheetScene) => readSvg(writeSheetSvg({ scene, fonts, picture: () => undefined }).bytes).paths;
function dxfOf(scene: SheetScene): readonly Entity[] {
  const written = writeSheetDxf(scene, { format });
  if (!written.ok) throw new Error(written.reason);
  return readSheet(written.bytes).entities;
}

/** The paths a canvas is given when the sheet is painted as a PNG. */
async function paintedPaths(scene: SheetScene): Promise<Set<string>> {
  const painted = new Set<string>();
  const context: PaintContext<string, string> = {
    setTransform: () => undefined, fillStyle: "", strokeStyle: "", lineWidth: 0, lineCap: "butt", lineJoin: "miter", miterLimit: 0, setLineDash: () => undefined,
    fillRect: () => undefined, fill: (path) => void painted.add(path), stroke: (path) => void painted.add(path), drawImage: () => undefined,
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  const env: PaintEnv<string, string> = { canvas: () => context, path: (d) => d, picture: async () => "" };
  await paintSheetPng(sheetShapes({ scene, fonts, picture: () => undefined }), 150, env);
  return painted;
}

/** The lines the sketch must come out with: its own two, and those of its dimensions, in paper coordinates. */
const OWN_LINES = [segmentKey(down(40, 50), down(120, 50)), segmentKey(down(120, 50), down(120, 110))];
const DIMENSION_LINES = [
  // d1: the line 12 below the measured one, its two extension lines 2 away from the points and 2 past the line.
  segmentKey(down(40, 38), down(120, 38)), segmentKey(down(40, 48), down(40, 36)), segmentKey(down(120, 48), down(120, 36)),
  // d2: upright at u = 135.
  segmentKey(down(135, 50), down(135, 110)), segmentKey(down(122, 50), down(137, 50)), segmentKey(down(122, 110), down(137, 110)),
  // d7: level at v = 120, from the two points at different heights.
  segmentKey(down(40, 120), down(120, 120)), segmentKey(down(40, 52), down(40, 122)), segmentKey(down(120, 112), down(120, 122)),
  // d6: slanted, 12 beside the diagonal of 100.
  segmentKey(down(32.8, 59.6), down(112.8, 119.6)), segmentKey(down(38.8, 51.6), down(31.6, 61.2)), segmentKey(down(118.8, 111.6), down(111.6, 121.2)),
];
/** What must be nowhere: the construction diagonal and the centre line. */
const HIDDEN_LINES = [segmentKey(down(120, 110), down(40, 50)), segmentKey(down(30, 30), down(180, 30))];

/** The distance of every end of a curved piece from a centre. */
const radiiOf = (segments: readonly Segment[], centre: readonly [number, number]): number[] =>
  segments.filter((s) => s.controls.length === 2).flatMap((s) => [s.from, s.to]).map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]));

describe("the same sketch in every output", () => {
  const scene = sceneOf(sketch({ showDimensions: true }));

  it("is one a document can hold, and fits its sheet", () => {
    expect(sheetSketchProblems(sketch({ showDimensions: true }), "s")).toEqual([]);
    expect(doesNotFit(scene)).toBe(false);
  });

  const check = (segments: readonly Segment[]): void => {
    const lines = straightKeys(segments);
    for (const line of [...OWN_LINES, ...DIMENSION_LINES]) expect(lines).toContain(line);
    for (const line of HIDDEN_LINES) expect(lines).not.toContain(line);
    // The circle of 20 and nothing of the construction circle of 30.
    const circle = radiiOf(segments, down(200, 80));
    expect(circle.filter((r) => Math.abs(r - 20) < 0.01).length).toBeGreaterThanOrEqual(8);
    expect(circle.filter((r) => Math.abs(r - 30) < 0.01)).toEqual([]);
    // The quarter arc from three o'clock to twelve o'clock, and nothing of the construction arc of 30.
    const arc = segments.filter((s) => s.controls.length === 2 && [s.from, s.to].every((p) => Math.abs(Math.hypot(p[0] - 260, p[1] - (H - 80)) - 20) < 0.01));
    const ends = arc.flatMap((s) => [key(s.from), key(s.to)]);
    expect(ends).toContain(key(down(280, 80)));
    expect(ends).toContain(key(down(260, 100)));
    for (const s of arc) for (const p of [s.from, s.to]) expect(p[0] >= 260 - 0.01 && p[1] <= H - 80 + 0.01).toBe(true);
    expect(radiiOf(segments, down(260, 80)).filter((r) => Math.abs(r - 30) < 0.01)).toEqual([]);
  };

  it("PDF", () => {
    const page = pdfOf(scene), without = pdfOf(bare);
    check(added(page.painted, without.painted).flatMap((p) => p.segments));
    const runs = added(page.runs, without.runs);
    expect(runs.map((r) => r.text).sort()).toEqual(["(100)", "(36,87°)", "(R20)", "60", "80", "80", "⌀40"]);
  });

  it("SVG", () => {
    const paths = added(svgOf(scene), svgOf(bare)).filter((p) => !p.curvedLetter);
    expect(paths.length).toBeGreaterThan(0);
    check(paths.flatMap((p) => p.segments));
  });

  it("PNG, painted from the very paths of the SVG", async () => {
    expect(await paintedPaths(scene)).toEqual(new Set(svgOf(scene).map((p) => p.d)));
  });

  it("DXF, in coordinates that are those of the sketch itself", () => {
    const entities = added(dxfOf(scene).map(stripped), dxfOf(bare).map(stripped));
    const lines = entities.filter((e) => e.kind === "LINE");
    const found = new Set(lines.map((e) => segmentKey(down(dxfNumber(e, 10), dxfNumber(e, 20)), down(dxfNumber(e, 11), dxfNumber(e, 21)))));
    for (const line of [...OWN_LINES, ...DIMENSION_LINES]) expect(found).toContain(line);
    for (const line of HIDDEN_LINES) expect(found).not.toContain(line);
    const circles = entities.filter((e) => e.kind === "CIRCLE").map((e) => [dxfNumber(e, 10), dxfNumber(e, 20), dxfNumber(e, 40)]);
    expect(circles).toEqual([[200, 80, 20]]);
    const arcs = entities.filter((e) => e.kind === "ARC").map((e) => [10, 20, 40, 50, 51].map((c) => round(dxfNumber(e, c))));
    expect(arcs).toContainEqual([260, 80, 20, 0, 90]);
    expect(arcs.filter((a) => a[2] === 30)).toEqual([]);
    expect(entities.filter((e) => e.kind === "POINT")).toEqual([]);
  });

  it("the arrows and the numbers stand at the same places in all of them", () => {
    const fills = own(scene).filter((m) => m.kind === "fill");
    const corners = new Set(fills.flatMap((m) => (m.kind === "fill" ? [m.points.map((p) => key([p.x, p.y])).sort().join(" ")] : [])));
    expect(corners.size).toBeGreaterThanOrEqual(12);
    const triangle = (segments: readonly Segment[]): string => [...new Set(segments.map((s) => key(s.from)))].sort().join(" ");
    const inPdf = new Set(added(pdfOf(scene).painted, pdfOf(bare).painted).filter((p) => p.op === "f").map((p) => triangle(p.segments)));
    const inSvg = new Set(added(svgOf(scene), svgOf(bare)).filter((p) => p.fill && !p.curvedLetter).map((p) => triangle(p.segments)));
    const inDxf = new Set(added(dxfOf(scene).map(stripped), dxfOf(bare).map(stripped)).filter((e) => e.kind === "SOLID").map((e) => [...new Set([0, 1, 2, 3].map((i) => key(down(dxfNumber(e, 10 + i), dxfNumber(e, 20 + i)))))].sort().join(" ")));
    for (const corner of corners) {
      expect(inPdf).toContain(corner);
      expect(inSvg).toContain(corner);
      expect(inDxf).toContain(corner);
    }
    // The numbers: on the line of d1, upright beside that of d2, on that of d7.
    const at = (id: string) => wordsOf(ofDimension(scene, id)).map((t) => [t.text, round(t.at.x), round(t.at.y), t.upright ?? false]);
    expect(at("d1")).toEqual([["80", 80, round(H - 39), false]]);
    expect(at("d2")).toEqual([["60", 134, round(H - 80), true]]);
    expect(at("d7")).toEqual([["80", 80, round(H - 121), false]]);
    const inText = dxfOf(scene).filter((e) => e.kind === "MTEXT" && dxfText(e, 8) === "DIMENSIONS");
    const d1 = wordsOf(ofDimension(scene, "d1"))[0]!;
    // The DXF places a text by the top of its capitals.
    expect(inText.map((e) => [dxfText(e, 1), round(dxfNumber(e, 10)), round(dxfNumber(e, 20))])).toContainEqual(["80", 80, round(H - d1.at.y + d1.height)]);
    const run = pdfOf(scene).runs.find((r) => r.text === "60")!;
    // Upright: the run starts below the middle and reads upwards.
    expect(round(run.matrix[4])).toBe(134);
    expect(run.matrix[5]).toBeGreaterThan(H - 80);
  });
});

/** Without the handles, which count up through the whole file. */
const stripped = (e: Entity): Entity => ({ kind: e.kind, groups: e.groups.filter((g) => g.code !== 5 && g.code !== 330 && g.code !== 2) });

describe("what a sketch puts on paper", () => {
  it("its own lines only, narrow and full unless it says wide or dashed", () => {
    const plain = own(sceneOf(sketch()));
    expect(plain.map((m) => (m.kind === "stroke" ? [m.curves.map((c) => c.kind).join(), m.width, m.dash] : m.kind))).toEqual([
      ["line", LINE_WIDTHS.thin, undefined], ["line", LINE_WIDTHS.thin, undefined], ["circle", LINE_WIDTHS.thin, undefined], ["arc", LINE_WIDTHS.thin, undefined],
    ]);
    const styled = own(sceneOf(sketch({ wide: true, dashed: true })));
    expect(styled.every((m) => m.kind === "stroke" && m.width === LINE_WIDTHS.edge && m.dash?.length === 2)).toBe(true);
  });

  it("no dimension without the tick", () => {
    const scene = sceneOf(sketch());
    expect(wordsOf(own(scene))).toEqual([]);
    expect(own(scene).filter((m) => m.kind === "fill")).toEqual([]);
    expect(dxfOf(scene).filter((e) => e.kind !== "MTEXT" && dxfText(e, 8) === "DIMENSIONS")).toEqual(dxfOf(bare).filter((e) => e.kind !== "MTEXT" && dxfText(e, 8) === "DIMENSIONS"));
  });

  it("numbers as the sheet writes them, a reference dimension in brackets and measured on the sketch as it is", () => {
    const scene = sceneOf(sketch({ showDimensions: true }));
    expect(["d1", "d2", "d3", "d4", "d5", "d6", "d7"].map((id) => wordsOf(ofDimension(scene, id))[0]!.text)).toEqual(["80", "60", "⌀40", "(R20)", "(36,87°)", "(100)", "80"]);
  });

  it("the leader of a radius touches the arc itself, also where the number stands beside its ends", () => {
    const [leader] = ofDimension(sceneOf(sketch({ showDimensions: true })), "d4");
    const [first] = leader!.kind === "stroke" ? leader!.curves : [];
    expect(first?.kind === "line" && [round(first.start.x), round(first.start.y)]).toEqual([round(260 + 20 * Math.SQRT1_2), round(H - 80 - 20 * Math.SQRT1_2)]);
  });

  it("lines on the layers of thin or visible lines, dimensions on theirs", () => {
    const layers = (scene: SheetScene) => added(dxfOf(scene).map(stripped), dxfOf(bare).map(stripped)).map((e) => `${e.kind} ${dxfText(e, 8)}`);
    expect(new Set(layers(sceneOf(sketch())))).toEqual(new Set(["LINE NARROW", "CIRCLE NARROW", "ARC NARROW"]));
    expect(new Set(layers(sceneOf(sketch({ wide: true }))))).toEqual(new Set(["LINE VISIBLE", "CIRCLE VISIBLE", "ARC VISIBLE"]));
    expect(new Set(layers(sceneOf(sketch({ showDimensions: true }))))).toEqual(new Set(["LINE NARROW", "CIRCLE NARROW", "ARC NARROW", "LINE DIMENSIONS", "ARC DIMENSIONS", "SOLID DIMENSIONS", "MTEXT DIMENSIONS"]));
  });

  it("nothing of it is in the outline of a view", () => {
    expect(outlineStrokes(sceneOf(sketch({ showDimensions: true })), "z33", { hidden: true, smooth: true })).toEqual([]);
  });
});

describe("sketches that are not on paper", () => {
  it("one on a view that is not on the sheet is not drawn, and the sheet comes out as without it, byte for byte", () => {
    const scene = sceneOf(sketch({ view: "z999", showDimensions: true }));
    expect(scene.marks).toEqual(bare.marks);
    expect(scene.warnings).toEqual(bare.warnings);
    expect(writeSheetPdf({ scene, title: "t", fonts, picture: () => undefined }).bytes).toEqual(writeSheetPdf({ scene: bare, title: "t", fonts, picture: () => undefined }).bytes);
  });

  it("the place of one on a view is that of the view, and it has none while that is not there", () => {
    const paper = paperView({ minU: 0, minV: 0, maxU: 10, maxV: 10 }, 40, 50, 0.5);
    expect(placeOfSketch({ view: "z33" }, H, (view) => (view === "z33" ? paper : null))).toEqual({ paper });
    expect(placeOfSketch({ view: "z33" }, H, () => paper, true)).toEqual({ paper, lost: true });
    expect([placeOfSketch({ view: "z33" }, H), placeOfSketch({ view: "z33" }, H, () => null)]).toEqual([undefined, undefined]);
    // On the paper nothing can be lost.
    expect(placeOfSketch({}, H, () => paper, true)).not.toHaveProperty("lost");
  });

  it("only a view with the lengths of the part everywhere can carry one", () => {
    const view = (id: string, kind: DrawingView["kind"], more: Partial<DrawingView> = {}): DrawingView => ({ id, kind, shown: [], omitted: [], sight: [], ...more });
    const cut = { axis: "horizontal", legs: [{ at: 1 }] } as unknown as NonNullable<DrawingView["cut"]>;
    const views = [
      view("z1", "top"), view("z2", "pictorial"), view("z3", "pictorial", { explode: {} as never }), view("z4", "front", { shorten: {} as never }),
      view("z5", "section", { from: "z1", cut }), view("z6", "section", { from: "z1", cut: { ...cut, bend: {} as never } }), view("z7", "auxiliary", { from: "z1" }),
      view("z8", "detail", { from: "z1" }), view("z9", "detail", { from: "z2" }), view("z10", "detail", { from: "z4" }),
    ];
    const said = views.map((v) => {
      const carries = canCarrySketch(v, views);
      return carries.ok ? "ok" : carries.reason;
    });
    // A detail of a shortened view shows its piece as it is.
    expect(said).toEqual(["ok", "pictorial", "exploded", "shortened", "ok", "bent", "ok", "ok", "pictorial", "ok"]);
  });

  it("a lost one is marked for the screen only", () => {
    const { marks, numbers, leftOut } = sheetSketchMarks(sketch({ showDimensions: true }), { ...onThePaper(H), lost: true }, format, measure);
    expect(marks.length).toBeGreaterThan(10);
    expect(marks.every((m) => m.screenOnly === true)).toBe(true);
    expect([numbers, leftOut]).toEqual([[], false]);
  });
});

describe("numbers and lines beside the paper", () => {
  const withLabel = (label: { x: number; y: number }, id = "d1"): SheetScene =>
    sceneOf(sketch({ showDimensions: true }, { ...SKETCH, constraints: SKETCH.constraints.map((c): SketchConstraint => (c.id === id ? ({ ...c, label } as SketchConstraint) : c)) }));
  const written = (scene: SheetScene): void => {
    expect(() => pdfOf(scene)).not.toThrow();
    expect(() => svgOf(scene)).not.toThrow();
    expect(() => dxfOf(scene)).not.toThrow();
  };

  it("a number the edge of the paper cuts off is reported; one in the margin is not", () => {
    // d1 lies 50 above the lower edge: moved down it first crosses the frame, then the edge.
    expect(doesNotFit(withLabel({ x: 0, y: -46 }))).toBe(false);
    const cut = withLabel({ x: 0, y: -60 });
    expect(doesNotFit(cut)).toBe(true);
    expect(ofDimension(cut, "d1").length).toBeGreaterThan(0);
    written(cut);
  });

  it("a dimension no sheet could reach is left out whole, and the sheet says that something is missing", () => {
    for (const id of ["d1", "d2", "d3", "d4", "d5", "d6", "d7"]) {
      for (const label of [{ x: 1e308, y: 1e308 }, { x: -1e308, y: -1e308 }, { x: 0, y: 1e9 }, { x: 1e12, y: 0 }]) {
        const scene = withLabel(label, id);
        // Of an angle the first number only turns the place about the crossing: with no radius it is the crossing itself, and the arc has its smallest one.
        const drawn = id === "d5" && label.y === 0;
        expect([id, label, ofDimension(scene, id).length > 0, doesNotFit(scene)]).toEqual([id, label, drawn, !drawn]);
        written(scene);
      }
    }
  });

  it("lines over the edge stand in the DXF in full length, as free shapes do", () => {
    const data: SketchData = { points: [{ id: "p1", x: -100, y: 20 }, { id: "p2", x: 1900, y: 20 }], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] };
    const [line] = added(dxfOf(sceneOf(sketch({}, data))).map(stripped), dxfOf(bare).map(stripped));
    expect([dxfNumber(line!, 10), dxfNumber(line!, 11)]).toEqual([-100, 1900]);
  });

  it("geometry without a size draws nothing and breaks nothing", () => {
    const data: SketchData = {
      points: [{ id: "p1", x: 50, y: 50 }, { id: "p2", x: 50, y: 50 }, { id: "p3", x: 90, y: 50 }, { id: "p4", x: 90, y: 60 }, { id: "p5", x: 130, y: 60 }],
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p1", p2: "p3", construction: false }, { id: "l3", p1: "p4", p2: "p5", construction: false }],
      circles: [{ id: "c1", center: "p1", radius: 1e-9, construction: false }],
      arcs: [{ id: "a1", center: "p1", start: "p3", end: "p4", construction: false }],
      constraints: [
        { id: "d1", kind: "distance", refs: ["l1"], value: value(3), driving: false, label: { x: 0, y: 5 } },
        { id: "d2", kind: "distanceX", refs: ["p1", "p2"], value: value(3), driving: false, label: { x: 0, y: 5 } },
        { id: "d3", kind: "angle", refs: ["l2", "l3"], value: value(0, "deg"), driving: false, label: { x: 0, y: 5 } },
        { id: "d4", kind: "distance", refs: ["p3", "l2"], value: value(3), driving: false, label: { x: 0, y: 5 } },
        { id: "d5", kind: "distance", refs: ["l1", "l2"], value: value(3), driving: false, label: { x: 0, y: 5 } },
      ],
    };
    const scene = sceneOf(sketch({ showDimensions: true }, data));
    expect(own(scene).map((m) => m.kind === "stroke" && m.curves[0]!.kind)).toEqual(["line", "line", "arc"]);
    written(scene);
  });

  it("an arc whose ends are one place is the whole circle, as the editor shows it", () => {
    const data: SketchData = { points: [{ id: "p1", x: 100, y: 100 }, { id: "p2", x: 120, y: 100 }, { id: "p3", x: 120, y: 100 }], lines: [], circles: [], arcs: [{ id: "a1", center: "p1", start: "p2", end: "p3", construction: false }], constraints: [] };
    expect(own(sceneOf(sketch({}, data))).map((m) => m.kind === "stroke" && m.curves[0]!.kind)).toEqual(["circle"]);
  });

  it("an angle past half a turn is shown as the one between the rays", () => {
    const data: SketchData = { ...SKETCH, constraints: [{ id: "d1", kind: "angle", refs: ["l1", "l3"], value: value(-143.13, "deg"), driving: true, label: { x: 0.5, y: 30 } }] };
    expect(wordsOf(own(sceneOf(sketch({ showDimensions: true }, data)))).map((t) => t.text)).toEqual(["143,13°"]);
  });

  it("whatever a sketch of the most it may hold puts where, every file is written", () => {
    let seed = 7;
    const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const wild = (): number => [0, 1, -1, 1e-12, 30, -500, 2000, 1e7, -1e300][Math.floor(random() * 9)]!;
    const data: SketchData = {
      ...SKETCH,
      points: SKETCH.points.map((p) => ({ ...p, x: (random() - 0.5) * 4000, y: (random() - 0.5) * 4000 })),
      constraints: Array.from({ length: 200 }, (_, i): SketchConstraint => {
        const base = SKETCH.constraints[1 + (i % 7)]!;
        return { ...base, id: `d${i}`, label: { x: wild(), y: wild() } } as SketchConstraint;
      }),
    };
    for (let round = 0; round < 3; round++) {
      const scene = sceneOf(sketch({ showDimensions: true }, data));
      expect(own(scene).length).toBeGreaterThan(0);
      written(scene);
    }
  });
});
