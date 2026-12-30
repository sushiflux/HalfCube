// The DXF file of one view: every kind of curve and back through a reader, exact joins, no line twice, the layers, the limits, and the check the main process runs
// when the file is saved.
import { describe, expect, it, vi } from "vitest";
import type { FlatCurve, FlatPoint, SplineCurve, ViewLine } from "../../../app/src/drawing/curves.ts";
import { dxfFileName, MAX_DXF_CURVES, omittedFrom, writeViewDxf, type DxfView, type DxfViewOptions } from "../../../app/src/drawing/dxf/write.ts";
import { away, line, onArc, readDxf, segmentsOf, splineAt, straight, sweepOf, walk, type Drawing, type Read } from "./dxf-reader.ts";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn<() => void>(), on: vi.fn<() => void>() } }));
const { parseExportRequest, parseSuggestedName } = await import("../../../desktop/src/files/export-ipc.ts");

const TOLERANCE = 0.01;
const P = (x: number, y: number): FlatPoint => ({ x, y });

function written(lines: readonly ViewLine[], options?: DxfViewOptions): DxfView & { drawing: Drawing } {
  const result = writeViewDxf({ lines }, options);
  if (!result.ok) throw new Error(result.reason);
  return { ...result, drawing: readDxf(result.bytes) };
}

const only = <K extends Read["kind"]>(drawing: Drawing, kind: K): Extract<Read, { kind: K }>[] => drawing.entities.filter((e): e is Extract<Read, { kind: K }> => e.kind === kind);

/** A line from (0, 0) to (1, 0) below and left of everything, so that the file has the coordinates of the view. */
const ANCHOR = straight(0, 0, 1, 0, "sharp", true, "anchor");

/** Every point of the true curve is written, and nothing else is. */
function follows(curve: FlatCurve, truth: readonly FlatPoint[]): Drawing {
  const { drawing } = written([ANCHOR, line(curve)]);
  const rest = drawing.entities.filter((e) => !(e.kind === "LINE" && e.a.y === 0 && e.b.y === 0 && Math.max(e.a.x, e.b.x) === 1));
  for (const p of truth) expect(away(p, rest)).toBeLessThanOrEqual(TOLERANCE);
  const dense = truth.map((p): Read => ({ kind: "LINE", layer: "", a: p, b: p, raw: [] }));
  const chords: Read[] = truth.slice(1).map((p, i) => ({ kind: "LINE", layer: "", a: truth[i]!, b: p, raw: [] }));
  for (const e of rest) for (const p of walk(e)) expect(away(p, [...dense, ...chords])).toBeLessThanOrEqual(TOLERANCE);
  return { ...drawing, entities: rest };
}

const sample = (from: number, sweep: number, at: (t: number) => FlatPoint, count = 2000): FlatPoint[] => Array.from({ length: count + 1 }, (_, i) => at(from + (sweep * i) / count));

const circleAt = (c: FlatPoint, r: number) => (t: number) => P(c.x + r * Math.cos(t), c.y + r * Math.sin(t));
const ellipseAt = (c: FlatPoint, major: FlatPoint, a: number, b: number) => (t: number) =>
  P(c.x + a * Math.cos(t) * major.x - b * Math.sin(t) * major.y, c.y + a * Math.cos(t) * major.y + b * Math.sin(t) * major.x);

const spline = (degree: number, poles: FlatPoint[], knots: number[], multiplicities: number[], weights = poles.map(() => 1), periodic = false): SplineCurve => ({
  kind: "spline", degree, periodic, poles, weights, knots, multiplicities,
});

describe("DXF of a view: every kind of curve and back", () => {
  it("writes a line as a line", () => {
    const drawing = follows({ kind: "line", start: P(10, 5), end: P(110, 45) }, [P(10, 5), P(110, 45)]);
    expect(drawing.entities).toHaveLength(1);
    expect(only(drawing, "LINE")[0]).toMatchObject({ layer: "VISIBLE", a: P(10, 5), b: P(110, 45) });
  });

  it("keeps a circle a circle", () => {
    const drawing = follows({ kind: "circle", center: P(50, 40), radius: 12.5 }, sample(0, 2 * Math.PI, circleAt(P(50, 40), 12.5)));
    expect(only(drawing, "CIRCLE")).toEqual([{ kind: "CIRCLE", layer: "VISIBLE", center: P(50, 40), radius: 12.5 }]);
  });

  it.each([
    { clockwise: false, from: 0.3, sweep: 1.9 },
    { clockwise: false, from: 5.5, sweep: 2 },
    { clockwise: true, from: 0.3, sweep: 1.9 },
    { clockwise: false, from: 1, sweep: 6.1 },
  ])("keeps an arc an arc (%o)", ({ clockwise, from, sweep }) => {
    const at = circleAt(P(50, 40), 20);
    const ends = clockwise ? { start: at(from + sweep), end: at(from), clockwise: true as const } : { start: at(from), end: at(from + sweep) };
    const drawing = follows({ kind: "arc", center: P(50, 40), radius: 20, ...ends }, sample(from, sweep, at));
    const [arc] = only(drawing, "ARC");
    expect(drawing.entities).toHaveLength(1);
    expect(arc!.radius).toBeCloseTo(20, 5);
    expect(sweepOf(arc!.from, arc!.to)).toBeCloseTo((sweep * 180) / Math.PI, 5);
  });

  const tilted = P(Math.cos(0.6), Math.sin(0.6));

  it("writes an ellipse as a closed polyline", () => {
    const drawing = follows({ kind: "ellipse", center: P(200, 150), major: tilted, longRadius: 90, shortRadius: 30 }, sample(0, 2 * Math.PI, ellipseAt(P(200, 150), tilted, 90, 30), 6000));
    expect(only(drawing, "POLYLINE")).toEqual([expect.objectContaining({ closed: true })]);
  });

  it.each([false, true])("writes an ellipse arc (clockwise: %s)", (clockwise) => {
    const at = ellipseAt(P(200, 150), tilted, 90, 30);
    const ends = clockwise ? { start: at(2.5), end: at(0.4), clockwise: true as const } : { start: at(0.4), end: at(2.5) };
    const drawing = follows({ kind: "ellipseArc", center: P(200, 150), major: tilted, longRadius: 90, shortRadius: 30, ...ends }, sample(0.4, 2.1, at, 6000));
    expect(only(drawing, "POLYLINE")).toEqual([expect.objectContaining({ closed: false })]);
  });

  it("writes an ellipse with equal radii as a circle", () => {
    const drawing = follows({ kind: "ellipse", center: P(50, 40), major: tilted, longRadius: 8, shortRadius: 8 }, sample(0, 2 * Math.PI, circleAt(P(50, 40), 8)));
    expect(only(drawing, "CIRCLE")).toHaveLength(1);
  });

  it("writes an ellipse seen edge on as the line it covers", () => {
    const drawing = follows({ kind: "ellipse", center: P(50, 40), major: P(1, 0), longRadius: 8, shortRadius: 0 }, [P(42, 40), P(58, 40)]);
    expect(only(drawing, "LINE")).toHaveLength(1);
    expect(drawing.entities).toHaveLength(1);
  });

  it("writes a spline within the tolerance", () => {
    const s = spline(3, [P(10, 10), P(40, 90), P(90, -20 + 40), P(120, 100), P(160, 30)], [0, 1, 2], [4, 1, 4]);
    const drawing = follows(s, sample(0, 1, splineAt(s), 6000));
    expect(only(drawing, "POLYLINE")).toHaveLength(1);
  });

  it("writes a rational spline within the tolerance", () => {
    // A quarter of a circle of radius 500 as the kernel writes it.
    const s = spline(2, [P(600, 100), P(600, 600), P(100, 600)], [0, 1], [3, 3], [1, Math.SQRT1_2, 1]);
    const drawing = follows(s, sample(0, Math.PI / 2, circleAt(P(100, 100), 500), 20000));
    expect(only(drawing, "POLYLINE")).toHaveLength(1);
  });

  it("writes a periodic spline as a closed polyline", () => {
    // A quadratic periodic spline runs from the middle of one side of its poles to the next, one parabola per pole.
    const poles = [P(10, 10), P(90, 10), P(90, 90), P(10, 90)];
    const drawing = written([line(spline(2, poles, [0, 1, 2, 3, 4], [1, 1, 1, 1, 1], [1, 1, 1, 1], true))]).drawing;
    expect(only(drawing, "POLYLINE")).toEqual([expect.objectContaining({ closed: true })]);
    const middle = (a: FlatPoint, b: FlatPoint) => P((a.x + b.x) / 2, (a.y + b.y) / 2);
    const truth = poles.flatMap((pole, i) => {
      const a = middle(poles[(i + 3) % 4]!, pole);
      const b = middle(pole, poles[(i + 1) % 4]!);
      return sample(0, 1, (t) => P((1 - t) ** 2 * a.x + 2 * t * (1 - t) * pole.x + t * t * b.x, (1 - t) ** 2 * a.y + 2 * t * (1 - t) * pole.y + t * t * b.y), 500);
    });
    // The file starts at the lower left corner of the curve, which lies at (10, 10).
    for (const p of truth) expect(away(P(p.x - 10, p.y - 10), drawing.entities)).toBeLessThanOrEqual(TOLERANCE);
  });

  it("writes a straight spline as a line", () => {
    const drawing = follows(spline(3, [P(10, 5), P(20, 10), P(30, 15), P(70, 35)], [0, 1], [4, 4]), [P(10, 5), P(70, 35)]);
    expect(only(drawing, "LINE")).toHaveLength(1);
    expect(drawing.entities).toHaveLength(1);
  });

  it("writes nothing for a point, for no length and for no radius", () => {
    const { drawing } = written([
      ANCHOR,
      line({ kind: "point", at: P(5, 5) }),
      straight(5, 5, 5, 5),
      straight(7, 7, 7.001, 7),
      line({ kind: "circle", center: P(9, 9), radius: 0 }),
      line({ kind: "arc", center: P(9, 9), radius: 5, start: P(14, 9), end: P(14, 9) }),
      line({ kind: "arc", center: P(9, 9), radius: 5, start: P(14, 9), end: onArc(P(9, 9), 5, 0.01) }),
    ]);
    expect(drawing.entities).toHaveLength(1);
  });
});

describe("DXF of a view: what a cutter needs", () => {
  const plate = [straight(0, 0, 100, 0), straight(100, 0, 100, 50), straight(100, 50, 0, 50), straight(0, 50, 0, 0)];

  it("starts at the lower left corner of what is written", () => {
    const moved = written([straight(-40, 7, 60, 7), line({ kind: "arc", center: P(0, 7), radius: 30, start: P(30, 7), end: P(-30, 7) })]);
    expect(moved.drawing.low).toEqual(P(0, 0));
    expect(moved.drawing.high).toEqual(P(100, 30));
    expect([moved.width, moved.height]).toEqual([100, 30]);
    expect(only(moved.drawing, "ARC")[0]!.center).toEqual(P(40, 0));
  });

  it("bounds an arc by what it covers, not by its circle", () => {
    const { width, height } = written([line({ kind: "arc", center: P(0, 0), radius: 10, start: onArc(P(0, 0), 10, 30), end: onArc(P(0, 0), 10, 60) })]);
    expect(width).toBeCloseTo(10 * (Math.cos(Math.PI / 6) - 0.5), 6);
    expect(height).toBeCloseTo(10 * (Math.sin(Math.PI / 3) - 0.5), 6);
  });

  it("leaves hidden and tangent lines out unless asked, and puts them on their own layers", () => {
    const lines = [...plate, straight(10, 0, 10, 50, "smooth"), straight(20, 10, 80, 10, "sharp", false), straight(30, 0, 30, 50, "smooth", false)];
    const plain = written(lines);
    expect(plain.drawing.layers).toEqual(["VISIBLE"]);
    expect(plain.drawing.entities).toHaveLength(4);
    expect(plain.tangentLeftOut).toBe(1);
    expect(plain.openEnds).toBe(0);
    const hidden = written(lines, { hidden: true });
    expect(hidden.drawing.layers).toEqual(["VISIBLE", "HIDDEN"]);
    expect(hidden.drawing.entities.filter((e) => e.layer === "HIDDEN")).toHaveLength(1);
    expect(new TextDecoder().decode(hidden.bytes)).toContain("DASHED");
    const all = written(lines, { hidden: true, tangent: true });
    expect(all.drawing.entities.map((e) => e.layer)).toEqual(["VISIBLE", "VISIBLE", "VISIBLE", "VISIBLE", "TANGENT", "HIDDEN", "HIDDEN"]);
  });

  it("keeps outlines of curved faces and cut faces on VISIBLE", () => {
    const { drawing } = written([straight(0, 0, 10, 0, "outline"), straight(10, 0, 10, 10, "cut"), straight(10, 10, 0, 10), straight(0, 10, 0, 0, "outline")]);
    expect(drawing.entities.map((e) => e.layer)).toEqual(["VISIBLE", "VISIBLE", "VISIBLE", "VISIBLE"]);
  });

  /** A plate seen from above whose top edges are all rounded: its whole contour is where the rounding meets the side faces, a tangent edge. */
  const rounded: ViewLine[] = [
    straight(10, 0, 90, 0, "smooth"), straight(100, 10, 100, 40, "smooth"), straight(90, 50, 10, 50, "smooth"), straight(0, 40, 0, 10, "smooth"),
    ...([[90, 10, 270], [90, 40, 0], [10, 40, 90], [10, 10, 180]] as const).map(([x, y, from]) =>
      line({ kind: "arc", center: P(x, y), radius: 10, start: onArc(P(x, y), 10, from), end: onArc(P(x, y), 10, from + 90) }, "smooth")),
    // Where the rounding meets the top face, further in.
    straight(10, 10, 90, 10, "smooth"), straight(90, 10, 90, 40, "smooth"), straight(90, 40, 10, 40, "smooth"), straight(10, 40, 10, 10, "smooth"),
  ];

  it("keeps the tangent edges that are the contour of the part", () => {
    const result = written(rounded);
    expect(result.drawing.entities).toHaveLength(8);
    expect(result.drawing.entities.every((e) => e.layer === "VISIBLE")).toBe(true);
    expect([result.width, result.height]).toEqual([100, 50]);
    expect(result.tangentLeftOut).toBe(4);
    expect(result.openEnds).toBe(0);
  });

  it("closes a gap in the contour with the tangent edges that fill it", () => {
    // A U: the inner sides of its arms are tangent edges that nothing outward can tell from an inner line.
    const result = written([
      straight(0, 0, 90, 0), straight(90, 0, 90, 60), straight(90, 60, 60, 60), straight(30, 60, 0, 60), straight(0, 60, 0, 0),
      straight(60, 60, 60, 25, "smooth"), straight(60, 25, 60, 20, "smooth"), straight(60, 20, 30, 20, "smooth"), straight(30, 20, 30, 60, "smooth"),
    ]);
    expect(result.openEnds).toBe(0);
    expect(result.drawing.entities).toHaveLength(9);
  });

  it("says where a contour stays open", () => {
    expect(written([straight(0, 0, 10, 0), straight(10, 0, 10, 10)]).openEnds).toBe(2);
    // A line that ends in the middle of another one is not open there.
    expect(written([...plate, straight(50, 0, 50, 50)]).openEnds).toBe(0);
  });

  it("joins connected lines exactly", () => {
    const { drawing, openEnds } = written([straight(0, 0, 100, 0), straight(100.0004, 0.0003, 100, 50), straight(99.9996, 50.0002, 0, 50), straight(0.0005, 50, 0.0002, -0.0004)]);
    const ends = only(drawing, "LINE").flatMap((e) => [`${e.raw[0]} ${e.raw[1]}`, `${e.raw[2]} ${e.raw[3]}`]);
    expect(new Set(ends).size).toBe(4);
    expect(openEnds).toBe(0);
  });

  it("joins arcs and lines exactly, also where their ends differ", () => {
    // A slot whose straight sides stop a little beside the arcs.
    const { drawing, openEnds } = written([
      straight(10, 0, 50.0008, 0.0006), straight(49.9994, 20.0005, 10, 20),
      line({ kind: "arc", center: P(50, 10), radius: 10, start: P(50, 0), end: P(50, 20) }),
      line({ kind: "arc", center: P(10, 10), radius: 10, start: P(10, 20), end: P(10, 0) }),
    ]);
    expect(openEnds).toBe(0);
    const ends = drawing.entities.flatMap((e) => (e.kind === "LINE" ? [e.a, e.b] : e.kind === "ARC" ? [onArc(e.center, e.radius, e.from), onArc(e.center, e.radius, e.to)] : []));
    expect(ends).toHaveLength(8);
    for (const p of ends) expect(ends.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 3e-6)).toHaveLength(2);
  });

  const total = (d: Drawing): number =>
    d.entities.reduce((sum, e) => {
      if (e.kind === "LINE") return sum + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      if (e.kind === "POLYLINE") return sum + segmentsOf(e.points, e.closed).reduce((n, [a, b]) => n + Math.hypot(b.x - a.x, b.y - a.y), 0);
      return sum + (e.radius * Math.PI * (e.kind === "CIRCLE" ? 360 : sweepOf(e.from, e.to))) / 180;
    }, 0);

  it.each([
    { what: "the same line, also turned round", lines: [straight(0, 0, 100, 0), straight(0, 0, 100, 0), straight(100, 0, 0, 0)], length: 100 },
    { what: "lines that overlap", lines: [straight(0, 0, 60, 0), straight(40, 0, 100, 0)], length: 100 },
    { what: "a line within another", lines: [straight(0, 0, 100, 0), straight(20, 0, 30, 0), straight(70, 0, 100, 0)], length: 100 },
    { what: "lines that only touch", lines: [straight(0, 0, 50, 0), straight(50, 0, 100, 0)], length: 100 },
    { what: "sloped lines that overlap", lines: [straight(0, 0, 60, 80), straight(30, 40, 90, 120)], length: 150 },
    { what: "parallel lines beside each other", lines: [straight(0, 0, 100, 0), straight(0, 0.5, 100, 0.5)], length: 200 },
  ])("writes no line twice: $what", ({ lines, length }) => {
    expect(total(written(lines).drawing)).toBeCloseTo(length, 5);
  });

  const C = P(20, 20);
  const arc = (from: number, to: number, visible = true): ViewLine => line({ kind: "arc", center: C, radius: 10, start: onArc(C, 10, from), end: onArc(C, 10, to) }, "sharp", visible);

  it.each([
    { what: "the same arc", lines: [arc(0, 90), arc(0, 90)], degrees: 90 },
    { what: "arcs that overlap", lines: [arc(0, 90), arc(60, 150)], degrees: 150 },
    { what: "arcs that overlap across zero", lines: [arc(300, 40), arc(350, 100)], degrees: 160 },
    { what: "an arc within another", lines: [arc(10, 200), arc(50, 60)], degrees: 190 },
    { what: "two halves", lines: [arc(0, 180), arc(180, 0)], degrees: 360 },
    { what: "arcs on a circle", lines: [line({ kind: "circle", center: C, radius: 10 }), arc(0, 90), line({ kind: "circle", center: C, radius: 10 })], degrees: 360 },
    { what: "a clockwise twin", lines: [arc(0, 90), line({ kind: "arc", center: C, radius: 10, start: onArc(C, 10, 90), end: onArc(C, 10, 0), clockwise: true })], degrees: 90 },
    { what: "a tiny arc on top of a large one, at zero", lines: [arc(359.99, 0.001), arc(0, 90)], degrees: 90.01 },
  ])("writes no arc twice: $what", ({ lines, degrees }) => {
    expect(total(written(lines).drawing)).toBeCloseTo((10 * Math.PI * degrees) / 180, 2);
  });

  it("splits a hidden circle where a visible arc lies on it", () => {
    const { drawing } = written([arc(0, 90), line({ kind: "circle", center: C, radius: 10 }, "sharp", false)], { hidden: true });
    expect(drawing.entities.map((e) => e.layer)).toEqual(["VISIBLE", "HIDDEN"]);
    expect(total(drawing)).toBeCloseTo(20 * Math.PI, 4);
  });

  it("writes no hidden line under a visible one", () => {
    const { drawing } = written([straight(0, 0, 100, 0), straight(0, 0, 100, 0, "sharp", false), straight(50, 0, 140, 0, "sharp", false)], { hidden: true });
    expect(drawing.entities.map((e) => e.layer)).toEqual(["VISIBLE", "HIDDEN"]);
    expect(total(drawing)).toBeCloseTo(140, 5);
  });

  it("writes no ellipse and no spline twice", () => {
    const ellipse = { kind: "ellipse" as const, center: P(0, 0), major: P(1, 0), longRadius: 20, shortRadius: 8 };
    const poles = [P(10, 10), P(40, 90), P(90, 20), P(120, 100)];
    const once = written([line(ellipse), line(spline(3, poles, [0, 1], [4, 4]))]);
    const twice = written([line(ellipse), line({ ...ellipse, major: P(-1, 0) }), line(spline(3, poles, [0, 1], [4, 4])), line(spline(3, poles.toReversed(), [0, 1], [4, 4]))]);
    expect(once.entities).toBe(2);
    expect(twice.entities).toBe(2);
  });

  it("keeps a curve that other lines cover only in places", () => {
    // Two straight stretches as one spline; another line covers the start, the end and the middle of the first stretch, not all of it.
    const bent = spline(1, [P(0, 0), P(100, 0), P(100, 100)], [0, 1, 2], [2, 1, 2]);
    const { drawing } = written([line(bent), straight(0, 0, 10, 0), straight(45, 0, 55, 0), straight(90, 0, 100, 0), straight(100, 0, 100, 100)]);
    expect(only(drawing, "POLYLINE")).toHaveLength(1);
  });

  it("keeps the corners of a curve that pass the place where it ends", () => {
    const back = spline(1, [P(0, 0), P(100, 0), P(50, 40), P(100.0001, 0)], [0, 1, 2, 3], [2, 1, 1, 2]);
    const { drawing } = written([line(back), straight(100, 0, 120, 0)]);
    expect(only(drawing, "POLYLINE")[0]!.points).toHaveLength(4);
  });

  it("leaves out what was removed from the view", () => {
    const lines = [line({ kind: "line", start: P(0, 0), end: P(10, 0) }, "sharp", true, "a"), line({ kind: "line", start: P(0, 5), end: P(10, 5) }, "outline", true, "f"),
      line({ kind: "line", start: P(0, 9), end: P(10, 9) }, "sharp", true, "b"), line({ kind: "line", start: P(0, 20), end: P(10, 20) }, "sharp", true, "c", 1)];
    const at = { body: "b1", path: [] };
    const leaveOut = omittedFrom(
      { omitted: [{ kind: "edge", at, edge: "a" }, { kind: "outline", at, face: "f" }, { kind: "body", at: { body: "b2", path: [] } }] },
      [{ body: "b1", path: [], name: "One" }, { body: "b2", path: [], name: "Two" }],
    );
    const { drawing } = written(lines, { leaveOut });
    expect(drawing.entities).toHaveLength(1);
  });
});

describe("DXF of a view: the file", () => {
  const lines = [straight(0, 0, 10, 0), line({ kind: "circle", center: P(5, 5), radius: 2 }), line({ kind: "ellipse", center: P(5, 5), major: P(1, 0), longRadius: 4, shortRadius: 1 })];

  it("passes the check of the main process when it is saved", () => {
    const { bytes } = written(lines);
    const request = parseExportRequest({ format: "dxf", bytes, suggestedName: dxfFileName("Zeichnung 1", "Vorne") }, 256 * 1024 * 1024);
    expect(request.format).toBe("dxf");
    expect(request.suggestedName).toBe("Zeichnung 1-Vorne.dxf");
  });

  it("is AutoCAD R12 and holds no text of the user", () => {
    const evil = "0\r\nEOF\r\nSECTION";
    const { bytes } = written([line({ kind: "line", start: P(0, 0), end: P(10, 0) }, "sharp", true, evil)]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("AC1009");
    expect(text.match(/\bEOF\b/g)).toHaveLength(1);
    expect(text).toBe(new TextDecoder().decode(written([straight(0, 0, 10, 0)]).bytes));
  });

  it("gives the same bytes for the same view", () => {
    expect(written(lines).bytes).toEqual(written(lines).bytes);
  });

  it.each(['a\\b/c:d*e?f"g<h>i|j', "\u202eexe.\u0000name", "...", "x".repeat(500), ""])("suggests a file name the main process accepts for %j", (name) => {
    const suggested = dxfFileName(name, name);
    expect(suggested.endsWith(".dxf")).toBe(true);
    expect(parseSuggestedName(suggested)).toBe(suggested);
  });

  it("says why there is no file", () => {
    const reason = (input: readonly ViewLine[]) => {
      const result = writeViewDxf({ lines: input });
      return result.ok ? "ok" : result.reason;
    };
    expect(reason([])).toBe("empty");
    expect(reason([straight(0, 0, 10, 0, "sharp", false)])).toBe("empty");
    expect(reason([straight(0, 0, Number.NaN, 0)])).toBe("badGeometry");
    expect(reason([straight(0, 0, Number.POSITIVE_INFINITY, 0)])).toBe("badGeometry");
    expect(reason([straight(0, 0, 1e21, 0)])).toBe("badGeometry");
    expect(reason([line({ kind: "circle", center: P(0, 0), radius: -1 })])).toBe("badGeometry");
    expect(reason([line({ kind: "circle", center: P(0, 0), radius: Number.NaN })])).toBe("badGeometry");
    expect(reason([line(spline(3, [P(0, 0), P(1, 1)], [0, 1], [4, 4]))])).toBe("badGeometry");
    expect(reason(Array.from({ length: MAX_DXF_CURVES + 1 }, () => straight(0, 0, 1, 0)))).toBe("tooLarge");
  });

  it("stays quick with many lines", () => {
    const many = Array.from({ length: 20_000 }, (_, i) => straight((i % 200) * 10, Math.floor(i / 200) * 10, (i % 200) * 10 + 8, Math.floor(i / 200) * 10 + 7));
    const start = performance.now();
    expect(written(many).entities).toBe(20_000);
    expect(performance.now() - start).toBeLessThan(15_000);
  });
});
