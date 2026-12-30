// Tolerance frames, datum letters and surface signs on a sheet: their lines and boxes, how they follow their line, what is said when it changed or is gone, where a
// symbol about an axis sits, and the hints about what the user entered.
import { describe, expect, it } from "vitest";
import type { DrawingView } from "../../../app/src/document/types.ts";
import type { FlatCurve, ViewLine, ViewLines } from "../../../app/src/drawing/curves.ts";
import { paperView, type DrawnDimension } from "../../../app/src/drawing/dimension.ts";
import { surfaceAt } from "../../../app/src/drawing/symbols/blocks.ts";
import { TOLERANCE_SIGNS, datumTriangle, surfaceSign, toleranceSign } from "../../../app/src/drawing/symbols/glyphs.ts";
import { dimensionOf, reachOf, symbolDimensions, symbolsOnSheet, type SymbolDimension, type SymbolView } from "../../../app/src/drawing/symbols/sheet.ts";
import { nextDatumLetter, surfaceText, symbolHints, symbolNumber, typedNumber, typedTolerance } from "../../../app/src/drawing/symbols/words.ts";
import type { DimensionFormat } from "../../../app/src/drawing/tolerance.ts";
import type { SceneMark, ShownBody } from "../../../app/src/drawing/types.ts";
import type { DrawingDatumSymbol, DrawingFrameSymbol, DrawingSurfaceSymbol, DrawingSymbol } from "../../../app/src/engine/generated/protocol.ts";
import { format as millimetres, measure, settings } from "./sheet-helpers.ts";

const bodies: readonly ShownBody[] = [{ body: "b1", path: [], name: "Platte" }];
const frame = { x: 20, y: 10, width: 390, height: 277 };
const view: DrawingView = { id: "z3", kind: "top", shown: [], omitted: [], sight: [] };
// A place (u, v) of the model is at (50 + u, 150 - v) on the paper.
const paper = paperView({ minU: 0, minV: 0, maxU: 200, maxV: 100 }, 50, 50, 1);
const straight = (x1: number, y1: number, x2: number, y2: number): FlatCurve => ({ kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
const line = (curve: FlatCurve, name: string, extra: Partial<ViewLine> = {}): ViewLine => ({ curve, name, class: "sharp", visible: true, entry: 0, ...extra });
const linesOf = (...lines: ViewLine[]): ViewLines => ({ trust: "exact", doubts: [], leftOut: [], box: { minU: 0, minV: 0, maxU: 200, maxV: 100 }, lines });
const top = linesOf(line(straight(0, 100, 200, 100), "e1"), line(straight(0, 0, 0, 100), "e2"), line({ kind: "circle", center: { x: 100, y: 50 }, radius: 10 }, "e3"));
const at = { body: "b1" };
const spot = (edge = "e1") => ({ kind: "edge", at, edge }) as const;

const frameSymbol = (extra: Partial<DrawingFrameSymbol> = {}): DrawingFrameSymbol => ({ id: "z9", view: "z3", spot: spot(), share: 0.5, to: { x: 9, y: -9 }, kind: "frame", sign: "flatness", value: 0.05, ...extra });
const datum = (extra: Partial<DrawingDatumSymbol> = {}): DrawingDatumSymbol => ({ id: "z8", view: "z3", spot: spot(), share: 0.25, to: { x: 0, y: -10 }, kind: "datum", letter: "A", ...extra });
const surface = (extra: Partial<DrawingSurfaceSymbol> = {}): DrawingSurfaceSymbol => ({ id: "z7", view: "z3", spot: spot(), share: 0.5, to: { x: 9, y: -9 }, kind: "surface", process: "any", parameter: "Ra", value: 3.2, ...extra });

function draw(symbols: readonly DrawingSymbol[], lines: ViewLines | null = top, dimensions: readonly SymbolDimension[] = [], format: DimensionFormat = millimetres) {
  const views = new Map<string, SymbolView>([["z3", { view, lines: lines ?? undefined, whole: lines ?? undefined, paper: lines ? paper : null }]]);
  return symbolsOnSheet({ symbols, views, bodies, dimensions, frame, measure, format });
}

const texts = (marks: readonly SceneMark[]) => marks.flatMap((m) => (m.kind === "text" ? [m.text] : []));
const points = (marks: readonly SceneMark[]) =>
  marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])) : m.kind === "fill" ? [...m.points] : []));

describe("the signs as lines", () => {
  it("draws all fourteen signs inside a compartment seven millimetres square", () => {
    expect(TOLERANCE_SIGNS).toHaveLength(14);
    for (const sign of TOLERANCE_SIGNS) {
      const glyph = toleranceSign(sign, 0, 0);
      const corners = [
        ...glyph.fills.flat(),
        ...glyph.curves.flatMap((c) =>
          c.kind === "line" ? [c.start, c.end] : c.kind === "circle" || c.kind === "arc" ? [{ x: c.center.x - c.radius, y: c.center.y }, { x: c.center.x + c.radius, y: c.center.y }] : [],
        ),
      ];
      const out = corners.filter((p) => Math.abs(p.x) > 3 || Math.abs(p.y) > 2.8);
      expect({ sign, drawn: glyph.curves.length > 0, outside: out }).toEqual({ sign, drawn: true, outside: [] });
    }
  });

  it("closes the surface sign for removal, sets a circle for none, and adds the bar only in the form of today", () => {
    const count = (symbol: Parameters<typeof surfaceSign>[2]) => surfaceSign(0, 0, symbol, 10);
    expect(count({ process: "any", older: true })).toHaveLength(2);
    expect(count({ process: "removed", older: true })).toHaveLength(3);
    expect(count({ process: "kept", older: true }).filter((c) => c.kind === "circle")).toHaveLength(1);
    const bar = count({ process: "any" }).at(-1)!;
    expect(bar.kind === "line" && bar.start.y === bar.end.y && bar.start.y).toBeCloseTo(-10.5);
  });

  it("gives the datum triangle one side of a letter's height, its tip on the side of the symbol", () => {
    const { points: corners, apex } = datumTriangle({ x: 10, y: 20 }, { x: 0, y: -1 });
    expect(Math.hypot(corners[0]!.x - corners[1]!.x, corners[0]!.y - corners[1]!.y)).toBeCloseTo(3.5);
    expect(apex).toEqual({ x: 10, y: expect.closeTo(20 - 3.03, 2) });
  });
});

describe("the words of a sign", () => {
  it("writes a number as typed, with no rounding and no trailing zeros", () => {
    expect(symbolNumber(0.05, true)).toBe("0,05");
    expect(symbolNumber(0.0125, false)).toBe("0.0125");
    expect(symbolNumber(12, true)).toBe("12");
    expect(symbolNumber(1e-12, false)).toBe("1e-12");
    expect(surfaceText({ parameter: "Rz", value: 6.3 }, true)).toBe("Rz 6,3");
    expect(surfaceText({ text: "geschliffen" }, true)).toBe("geschliffen");
  });

  it("writes a tolerance in the unit of the document like that of a dimension, and a roughness always in µm", () => {
    const written = (lengthUnit: "mm" | "cm" | "in", symbol: DrawingSymbol) => texts(draw([symbol], top, [], { settings: { lengthUnit }, decimalComma: true }).marks);
    expect(written("mm", frameSymbol({ value: 0.1, round: true }))).toContain("⌀0,1");
    expect(written("cm", frameSymbol({ value: 0.1, round: true }))).toContain("⌀0,01");
    // 0,1 mm is no round number of inches: it is written with so many digits that it stays the same tolerance.
    const inches = written("in", frameSymbol({ value: 0.1 })).find((word) => word.startsWith("0,0"))!;
    expect(Number(inches.replace(",", ".")) * 25.4).toBeCloseTo(0.1, 6);
    expect(written("in", frameSymbol({ value: 0.254 }))).toContain("0,01");
    expect(written("in", surface())).toEqual(["Ra 3,2"]);
  });

  it("reads a tolerance typed in the unit of the document", () => {
    const inches = { settings: { lengthUnit: "in" as const } };
    expect(typedTolerance("0,01", inches)).toBeCloseTo(0.254, 12);
    expect(typedTolerance("0,05", { settings })).toBe(0.05);
    expect(["", "0", "-1", "9999999"].map((typed) => typedTolerance(typed, inches))).toEqual([null, null, null, null]);
  });

  it("reads a typed number with a comma or a point, above 0 only", () => {
    expect(typedNumber(" 0,05 ")).toBe(0.05);
    expect(typedNumber("3.2")).toBe(3.2);
    expect(typedNumber(".5")).toBe(0.5);
    expect(["", "0", "-1", "1e3", "1,2,3", "abc", "20000000"].map(typedNumber)).toEqual([null, null, null, null, null, null, null]);
  });

  it("gives the next free datum letter over all sheets, without I, O and Q", () => {
    const drawing = (letters: string[]) => ({ sheets: [{ symbols: letters.map((letter, i) => datum({ id: `z${i}`, letter })) }] }) as never;
    expect(nextDatumLetter(drawing([]))).toBe("A");
    expect(nextDatumLetter(drawing(["A", "C"]))).toBe("B");
    expect(nextDatumLetter(drawing("ABCDEFGH".split("")))).toBe("J");
    expect(nextDatumLetter(drawing("ABCDEFGHJKLMNPRSTUVWXYZ".split("")))).toBe("AA");
  });

  it("hints at what the user's own entry leaves open, and at nothing else", () => {
    const hints = (s: DrawingSymbol, ...others: DrawingSymbol[]) => symbolHints(s, [s, ...others]).map((h) => h.kind);
    expect(hints(frameSymbol())).toEqual([]);
    expect(hints(frameSymbol({ sign: "perpendicularity" }))).toEqual(["datumMissing"]);
    expect(hints(frameSymbol({ sign: "position" }))).toEqual([]);
    expect(hints(frameSymbol({ sign: "surfaceProfile" }))).toEqual([]);
    expect(hints(frameSymbol({ datums: ["A"] }), datum())).toEqual(["datumNotNeeded"]);
    expect(symbolHints(frameSymbol({ sign: "parallelism", datums: ["A", "B"] }), [datum()])).toEqual([{ kind: "datumUnknown", letters: "B" }]);
    expect(hints(datum(), datum({ id: "z6" }))).toEqual(["letterTwice"]);
    expect(hints(surface())).toEqual([]);
  });
});

describe("a frame on its line", () => {
  it("points with an arrow at its share and stands where it was put", () => {
    const out = draw([frameSymbol()]);
    expect(out.symbols.get("z9")).toMatchObject({ state: "ok", touch: { x: 150, y: 50 } });
    // Sign and value, each compartment at least 7 mm, 2 mm behind the end of the leader, the middle on it.
    expect(out.symbols.get("z9")!.box).toEqual({ x: 161, y: 37.5, width: expect.any(Number), height: 7 });
    expect(out.symbols.get("z9")!.box!.width).toBeGreaterThanOrEqual(14);
    expect(texts(out.marks)).toEqual(["0,05"]);
    expect(out.marks.filter((m) => m.kind === "fill")).toHaveLength(1);
    expect(out.marks.some((m) => m.screenOnly)).toBe(false);
    expect(out.warnings).toEqual([]);
    expect(out.boxes).toHaveLength(1);
  });

  it("names a round zone and its datums in their order, on the left when it was dragged there", () => {
    const out = draw([frameSymbol({ sign: "position", value: 0.2, round: true, datums: ["B", "A"], to: { x: -20, y: -9 } })]);
    expect(texts(out.marks)).toEqual(["\u23000,2", "B", "A"]);
    const box = out.symbols.get("z9")!.box!;
    expect(box.x + box.width).toBeCloseTo(150 - 20 - 2);
  });

  it("stays inside the frame of the sheet", () => {
    const box = draw([frameSymbol({ to: { x: 900, y: -900 } })]).symbols.get("z9")!.box!;
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(box.y).toBeGreaterThanOrEqual(frame.y);
  });

  it("goes along when the part gets longer, and says that it changed until it is confirmed", () => {
    const was = reachOf(spot(), top, bodies)!;
    expect(was).toBe(200);
    const longer = linesOf(line(straight(0, 100, 120, 100), "e1"));
    const out = draw([frameSymbol({ was })], longer);
    expect(out.symbols.get("z9")).toMatchObject({ state: "changed", touch: { x: 110, y: 50 } });
    expect(out.warnings).toEqual([{ kind: "symbolChanged", symbol: "z9" }]);
    expect(out.marks.some((m) => m.screenOnly)).toBe(false);
    expect(draw([frameSymbol({ was: 120 })], longer).symbols.get("z9")!.state).toBe("ok");
    expect(draw([frameSymbol({ was: 120.04 })], longer).symbols.get("z9")!.state).toBe("ok");
    expect(draw([frameSymbol({ was: 120.06 })], longer).symbols.get("z9")!.state).toBe("changed");
    // Without a stored length nothing is compared.
    expect(draw([frameSymbol()], longer).symbols.get("z9")!.state).toBe("ok");
  });

  it("measures over all pieces, so a covered middle piece changes nothing", () => {
    const pieces = linesOf(line(straight(0, 100, 50, 100), "e1"), line(straight(150, 100, 200, 100), "e1"), line(straight(50, 100, 150, 100), "e1", { visible: false }));
    expect(reachOf(spot(), pieces, bodies)).toBe(200);
    expect(reachOf(spot("gone"), pieces, bodies)).toBeNull();
  });

  it("is lost on the screen only, with no leader and nothing else taken in its place", () => {
    const out = draw([frameSymbol({ spot: spot("gone") })]);
    expect(out.symbols.get("z9")!.state).toBe("lost");
    expect(out.symbols.get("z9")!.touch).toBeUndefined();
    expect(out.marks.length).toBeGreaterThan(0);
    expect(out.marks.every((m) => m.screenOnly)).toBe(true);
    expect(out.boxes).toEqual([]);
    expect(out.warnings).toEqual([{ kind: "symbolLost", symbol: "z9" }]);
  });

  it("is unknown when its body was left out, and pending before the view is calculated", () => {
    const left: ViewLines = { trust: "partial", doubts: [], leftOut: [{ entry: 0, reason: "failed" }], box: top.box, lines: [] } as never;
    expect(draw([frameSymbol()], left).symbols.get("z9")!.state).toBe("unknown");
    const out = draw([frameSymbol()], null);
    expect(out.pending).toBe(true);
    expect(out.marks).toEqual([]);
  });
});

describe("a datum and a surface sign", () => {
  it("stands a datum triangle on the line, the box at the end of its line", () => {
    const out = draw([datum()]);
    const triangle = out.marks.find((m) => m.kind === "fill")!;
    expect(triangle.kind === "fill" && triangle.points.filter((p) => p.y === 50)).toHaveLength(2);
    expect(out.symbols.get("z8")!.box).toEqual({ x: 96.5, y: 33, width: 7, height: 7 });
    expect(texts(out.marks)).toEqual(["A"]);
  });

  it("stands a surface sign on a shelf at the end of its leader and reads from left to right on both sides", () => {
    for (const x of [9, -9]) {
      const out = draw([surface({ to: { x, y: -9 } })]);
      const box = out.symbols.get("z7")!.box!;
      expect(box.height).toBeCloseTo(10.5);
      // Its tip is on the shelf, which lies level with the end of the leader.
      expect(box.y + box.height).toBeCloseTo(41);
      expect(x > 0 ? box.x >= 159 : box.x + box.width <= 141).toBe(true);
      expect(texts(out.marks)).toEqual(["Ra 3,2"]);
    }
  });

  it("puts the text under the bar", () => {
    const { marks } = surfaceAt({ kind: "symbol", id: "z7" }, surface({ text: "geschliffen", parameter: undefined, value: undefined }), { x: 100, y: 100 }, measure, true);
    const word = marks.find((m) => m.kind === "text")!;
    expect(word.kind === "text" && word.at.y - 3.5).toBeGreaterThan(100 - 10.5);
  });
});

describe("a symbol about an axis or a middle plane", () => {
  const drawn = (over: Partial<DrawnDimension>): DrawnDimension => ({ lines: [], extensions: [], arrows: [], text: { at: { x: 0, y: 0 }, anchor: "start" } as never, textBox: { x: 0, y: 0, width: 0, height: 0 }, bounds: { x: 0, y: 0, width: 0, height: 0 }, ...over });
  // The hole e3 is a circle of radius 10 around (150, 100) on the paper; its diameter is written above and to the right.
  const diameter: SymbolDimension = {
    id: "d1",
    view: "z3",
    size: "diameter",
    anchors: [{ kind: "edge", at, edge: "e3" }],
    drawn: drawn({ arrows: [{ tip: { x: 157, y: 93 }, direction: { x: -1, y: 1 } }], text: { at: { x: 168, y: 80 }, anchor: "start" } as never, textBox: { x: 168, y: 76, width: 14, height: 5 } }),
    circle: { centre: { x: 150, y: 100 }, radius: 10 },
  };
  // The height of the part, measured level above it from x 50 to x 250.
  const distance: SymbolDimension = {
    id: "d2",
    view: "z3",
    size: "width",
    anchors: [{ kind: "edge", at, edge: "e2" }],
    drawn: drawn({ arrows: [{ tip: { x: 50, y: 30 }, direction: { x: -1, y: 0 } }, { tip: { x: 250, y: 30 }, direction: { x: 1, y: 0 } }], textBox: { x: 140, y: 25, width: 20, height: 4 } }),
  };

  it("counts sizes only: no radius, no angle, and no distance that says where a hole is", () => {
    const edge = (name: string) => ({ kind: "edge" as const, at, edge: name });
    const d = (id: string, kind: string, a: string, b?: string) => ({ id, view: "z3", kind, a: edge(a), ...(b ? { b: edge(b) } : {}) }) as never;
    const all = [d("width", "distance", "e1", "e2"), d("where", "distance", "e2", "e3"), d("bend", "radius", "e3"), d("slope", "angle", "e1", "e2"), d("hole", "diameter", "e3")];
    const printed = ["width", "where", "bend", "slope", "hole"].map((id) => ({ id, drawn: drawn({}), onPaper: true }));
    const views = new Map<string, SymbolView>([["z3", { view, lines: top, whole: top, paper }]]);
    expect(symbolDimensions(all, printed, [], views, bodies).map((x) => [x.id, x.size])).toEqual([["width", "width"], ["hole", "diameter"]]);
  });

  it("takes a diameter for a round line and either size for a straight one", () => {
    expect(dimensionOf(spot("e3"), "z3", true, { x: 157, y: 93 }, [distance, diameter])?.id).toBe("d1");
    expect(dimensionOf(spot("e3"), "z3", true, { x: 157, y: 93 }, [{ ...distance, anchors: diameter.anchors }])).toBeUndefined();
    expect(dimensionOf(spot("e2"), "z3", false, { x: 50, y: 100 }, [distance, diameter])?.id).toBe("d2");
    // The same circle under another name, as the other end of the hole.
    expect(dimensionOf(spot("e9"), "z3", true, { x: 160, y: 100 }, [diameter])?.id).toBe("d1");
    expect(dimensionOf(spot("e3"), "z4", true, { x: 157, y: 93 }, [diameter])).toBeUndefined();
  });

  it("sits under the number of a diameter, the next one under that, with no leader of its own", () => {
    const hole = (extra: Partial<DrawingFrameSymbol>) => frameSymbol({ spot: spot("e3"), axis: true, sign: "perpendicularity", datums: ["A"], ...extra });
    const out = draw([hole({}), datum({ id: "z6", spot: spot("e3"), axis: true, letter: "B" })], top, [diameter]);
    const first = out.symbols.get("z9")!, second = out.symbols.get("z6")!;
    expect(first).toMatchObject({ state: "ok", atDimension: true });
    expect(first.box).toMatchObject({ x: 167.5, y: 81.9, height: 7 });
    expect(second.box!.y).toBeGreaterThan(first.box!.y + first.box!.height);
    // Only the triangle of the datum is filled: no arrow points at the face.
    expect(out.marks.filter((m) => m.kind === "fill")).toHaveLength(1);
  });

  it("runs on in line with a dimension line, beyond the arrow it is nearer to", () => {
    const out = draw([frameSymbol({ spot: spot("e2"), axis: true, sign: "symmetry", datums: ["A"], to: { x: 250, y: -60 } })], top, [distance]);
    const box = out.symbols.get("z9")!.box!;
    expect(box.x).toBeGreaterThanOrEqual(256);
    expect(box.y + box.height / 2).toBeCloseTo(30);
    expect(points(out.marks)).toContainEqual({ x: 250, y: 30 });
  });

  it("is shown on the screen only while no dimension stands there, and is said so", () => {
    const out = draw([frameSymbol({ spot: spot("e3"), axis: true })]);
    expect(out.symbols.get("z9")!.state).toBe("noSize");
    expect(out.marks.every((m) => m.screenOnly)).toBe(true);
    expect(out.warnings).toEqual([{ kind: "symbolNoSize", symbol: "z9" }]);
    expect(out.boxes).toEqual([]);
  });
});
