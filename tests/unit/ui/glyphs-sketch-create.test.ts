// The symbols of the sketch "Erstellen" tools: every name exists, the drawings are flat and use only theme colours, one stroke and point scale
// holds for all sketch symbols (create, modify and the three base tools), strokes that belong together touch exactly, and the pieces the
// owner pointed out (centre of the rectangle from the centre, midpoint, collinear) are drawn as decided.
import { describe, expect, it } from "vitest";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { CA, dashFit, dashRing, FN, nudge, pc, SKETCH_DOT, SKETCH_STROKE, touching, UNIT_PER_PX } from "../../../app/src/ui/glyph-scale.ts";
import sketchCreate from "../../../app/src/ui/glyphs/sketch-create.ts";
import sketchModify from "../../../app/src/ui/glyphs/sketch-modify.ts";

const create = sketchCreate as Readonly<Record<string, readonly GlyphNode[]>>;
const modify = sketchModify as Readonly<Record<string, readonly GlyphNode[]>>;
const sketchSets: Record<string, readonly GlyphNode[]> = {
  ...create,
  ...Object.fromEntries(Object.entries(modify).filter(([name]) => name !== "fnParameters")),
  toolLine: glyphData.toolLine,
  toolRect: glyphData.toolRect,
  toolCircle: glyphData.toolCircle,
};
const allNodes = Object.entries(sketchSets).flatMap(([name, nodes]) => nodes.map((node) => ({ name, node })));
const num = (v: string | undefined): number => Number(v);
const numbers = (d: string): number[] => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const nodeOf = (name: string, i: number): GlyphNode => {
  const node = sketchSets[name]?.[i];
  if (!node) throw new Error(`${name} has no node ${i}`);
  return node;
};
/** Distance from a point to the infinite line through two points. */
const distanceToLine = (p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number =>
  Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / Math.hypot(b[0] - a[0], b[1] - a[1]);

describe("sketch-create symbols", () => {
  it("has every tool and constraint symbol, registered in the product's list", () => {
    const names = Object.keys(create);
    expect(names.length).toBe(33);
    expect(names.filter((n) => !(n in glyphData))).toEqual([]);
    expect(names.filter((n) => n.startsWith("tool")).length).toBe(28);
    expect(names.filter((n) => n.startsWith("con")).sort()).toEqual(["conCollinear", "conConcentric", "conMidpoint", "conSymmetric", "conTangent"]);
  });

  it("draws every symbol as flat nodes: outlines carry fill none, everything else is a filled dot", () => {
    expect(allNodes.filter(({ node }) => node.c !== undefined).map(({ name }) => name)).toEqual([]);
    const bad = allNodes.filter(({ node }) => (node.t === "circle" && node.a?.strokeWidth === undefined ? node.s?.stroke !== "none" : node.a?.fill !== "none"));
    expect(bad.map(({ name }) => name)).toEqual([]);
  });

  it("uses only theme colours: the function accent, the constraint accent and the text colour", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|var\(--c-constraint-accent,currentColor\))$/;
    const bad = allNodes.filter(({ node }) => Object.values(node.s ?? {}).some((v) => !ok.test(v)));
    expect(bad.map(({ name }) => name)).toEqual([]);
  });

  it("keeps one stroke and point scale for all sketch symbols (create, modify, base tools)", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const badStroke = allNodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(num(node.a.strokeWidth)));
    expect(badStroke.map(({ name, node }) => `${name} ${node.a?.strokeWidth}`)).toEqual([]);
    const badDot = allNodes.filter(({ node }) => node.t === "circle" && node.a?.strokeWidth === undefined && !dots.has(num(node.a?.r)));
    expect(badDot.map(({ name, node }) => `${name} ${node.a?.r}`)).toEqual([]);
    // Thinner than round 2 of the mockup (1.5 drawn, 1.0 helper, points 1.3 and 1.8).
    expect(SKETCH_STROKE.made).toBeLessThan(1.5);
    expect(SKETCH_STROKE.help).toBeLessThan(1);
    expect(SKETCH_DOT.set).toBeLessThan(1.3);
    expect(SKETCH_DOT.result).toBeLessThan(1.8);
  });

  it("colours the result and its own points in the accent, the points the user sets stay neutral", () => {
    // Only the point symbols may carry accent dots (the point itself, the midpoint mark).
    const accentDots = Object.entries(create)
      .filter(([name]) => !["toolPoint", "conMidpoint"].includes(name))
      .filter(([, nodes]) => nodes.some((n) => n.t === "circle" && n.a?.strokeWidth === undefined && n.s?.fill === FN))
      .map(([name]) => name);
    expect(accentDots).toEqual([]);
  });

  it("draws the rectangle from the centre with the point exactly in the middle and the dashed diagonals ending at the inner corners of the stroke", () => {
    // Node order is part of the drawing: the diagonals come first, so a dash never lies on top of the accent stroke of the rectangle.
    const [diagonals, rect, centre] = [nodeOf("toolRectCenter", 0), nodeOf("toolRectCenter", 1), nodeOf("toolRectCenter", 2)];
    expect(rect.t).toBe("path");
    // The rectangle path is M x0 y0 H x1 V y1 H x0 Z.
    const [left, top, right, bottom] = numbers(rect.a?.d ?? "") as [number, number, number, number];
    expect(num(centre.a?.cx)).toBeCloseTo((left + right) / 2, 5);
    expect(num(centre.a?.cy)).toBeCloseTo((top + bottom) / 2, 5);
    const hw = SKETCH_STROKE.made / 2;
    const d = numbers(diagonals.a?.d ?? "");
    // Both diagonals run from inner corner to inner corner.
    const expected = [left + hw, top + hw, right - hw, bottom - hw, left + hw, bottom - hw, right - hw, top + hw];
    expect(d.length).toBe(8);
    // The numbers are rounded to two decimals in the path.
    expected.forEach((v, i) => expect(d[i]).toBeCloseTo(v, 1));
    expect(diagonals.a?.strokeLinecap).toBe("butt");
    expect(diagonals.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    // The dash pattern fills the diagonal exactly, with a dash at both ends and one in the middle (under the point): five dashes.
    const [dash, gap] = (diagonals.a?.strokeDasharray ?? "").split(" ").map(Number) as [number, number];
    const length = Math.hypot(right - left - 2 * hw, bottom - top - 2 * hw);
    expect(5 * dash + 4 * gap).toBeCloseTo(length, 1);
  });

  it("lets the circle at two tangent lines touch both lines from inside with the stroke edges just meeting", () => {
    const [lines, circle] = [nodeOf("toolCircle2T", 0), nodeOf("toolCircle2T", 1)];
    const [left, , , bottom] = [numbers(lines.a?.d ?? "")[0]!, numbers(lines.a?.d ?? "")[1]!, 0, numbers(lines.a?.d ?? "")[2]!];
    const [cx, cy, r] = [num(circle.a?.cx), num(circle.a?.cy), num(circle.a?.r)];
    expect(cx - left - r).toBeCloseTo(touching("made", "given"), 1);
    expect(bottom - cy - r).toBeCloseTo(touching("made", "given"), 1);
  });

  it("lets the circle at three tangent lines touch all three sides of the triangle", () => {
    const [tri, circle] = [nodeOf("toolCircle3T", 0), nodeOf("toolCircle3T", 1)];
    const v = numbers(tri.a?.d ?? "");
    const corners: [number, number][] = [
      [v[0]!, v[1]!],
      [v[2]!, v[3]!],
      [v[4]!, v[5]!],
    ];
    const centre: [number, number] = [num(circle.a?.cx), num(circle.a?.cy)];
    const r = num(circle.a?.r);
    for (let i = 0; i < 3; i++) expect(distanceToLine(centre, corners[i]!, corners[(i + 1) % 3]!) - r).toBeCloseTo(touching("made", "given"), 1);
  });

  it("draws the outer polygon with a circle that touches the middle of every side, the inner one with a circle through the corners", () => {
    const hexagon = (name: string): [number, number][] => {
      const v = numbers(nodeOf(name, 0).a?.d ?? "");
      return Array.from({ length: 6 }, (_, i) => [v[2 * i]!, v[2 * i + 1]!] as [number, number]);
    };
    const outer = hexagon("toolPolygonOuter");
    const apothem = distanceToLine([12, 12], outer[0]!, outer[1]!);
    const outerRing = nodeOf("toolPolygonOuter", 1);
    // Inner edge of the polygon stroke meets the outer edge of the circle stroke.
    expect(apothem - SKETCH_STROKE.made / 2).toBeCloseTo(num(outerRing.a?.r) + SKETCH_STROKE.help / 2, 1);
    expect(outerRing.a?.strokeDasharray).toBeUndefined();
    const inner = hexagon("toolPolygonInner");
    expect(num(nodeOf("toolPolygonInner", 1).a?.r)).toBeCloseTo(Math.hypot(inner[0]![0] - 12, inner[0]![1] - 12), 1);
    // Polygon on an edge keeps its two set points on the lower edge, and no circle.
    expect(sketchCreate.toolPolygonEdge.filter((n) => n.t === "circle" && n.a?.strokeWidth !== undefined)).toEqual([]);
  });

  it("puts only the midpoint in the constraint accent: the line of the midpoint symbol is neutral", () => {
    const nodes = sketchCreate.conMidpoint;
    const accent = nodes.filter((n) => n.s?.stroke === CA || n.s?.fill === CA);
    expect(accent.length).toBe(1);
    expect(accent[0]?.t).toBe("circle");
    expect(nodes.filter((n) => n.t === "path").every((n) => n.s?.stroke === "currentColor")).toBe(true);
  });

  it("keeps the collinear gap in the accent without touching a neutral line", () => {
    const [lines, gap] = [nodeOf("conCollinear", 0), nodeOf("conCollinear", 1)];
    expect(lines.s?.stroke).toBe("currentColor");
    expect(gap.s?.stroke).toBe(CA);
    expect(gap.a?.strokeLinecap).toBe("butt");
    const pattern = (gap.a?.strokeDasharray ?? "").split(" ").map(Number);
    // [0-length dash, gap, dash, gap]: nothing is drawn at the start, so the accent never touches the round end cap of the neutral line.
    expect(pattern[0]).toBe(0);
    expect(pattern[1]!).toBeGreaterThan(SKETCH_STROKE.given / 2);
    const [x0, y0, x1, y1] = numbers(gap.a?.d ?? "");
    expect(pattern.reduce((a, b) => a + b, 0)).toBeCloseTo(Math.hypot(x1! - x0!, y1! - y0!), 1);
    // The accent dash is long enough to stay visible at the smallest size.
    expect(pattern[2]!).toBeGreaterThan(3);
  });

  it("lets the circle of the tangent constraint touch its line", () => {
    const [line, circle] = [nodeOf("conTangent", 0), nodeOf("conTangent", 1)];
    const x = numbers(line.a?.d ?? "")[0]!;
    expect(num(circle.a?.cx) - x - num(circle.a?.r)).toBeCloseTo(touching("made", "given"), 1);
  });

  it("takes the slot, arc slot and conic variants that match what the tool asks for", () => {
    // Slot from the middle: the middle and an outer end (x = 21), not the centre of the end arc.
    const dots = (name: string): number[] => sketchCreate[name as keyof typeof sketchCreate].filter((n) => n.t === "circle" && n.a?.strokeWidth === undefined).map((n) => num(n.a?.cx));
    expect(dots("toolSlotCenterPoint")).toEqual([12, 21]);
    // Arc slot by three points: the dashed centre line through the three points; by centre: two thin radii.
    expect(sketchCreate.toolSlotArc3P.some((n) => n.a?.strokeDasharray !== undefined && n.a.strokeWidth === String(SKETCH_STROKE.help))).toBe(true);
    expect(sketchCreate.toolSlotArcCenter.filter((n) => n.a?.strokeWidth === String(SKETCH_STROKE.help)).length).toBe(1);
    // Conic: start, end and apex with the dashed tangents.
    expect(dots("toolConic").length).toBe(3);
  });
});

describe("glyph scale helpers", () => {
  it("places a line on the middle of a pixel of the 22 px raster", () => {
    expect(UNIT_PER_PX).toBeCloseTo(24 / 22, 10);
    for (const k of [0, 5, 10, 11, 21]) expect((pc(k) / UNIT_PER_PX) % 1).toBeCloseTo(0.5, 1);
    // The grid middle is mirrored onto itself by the pixel middles.
    expect(pc(10) + pc(11)).toBeCloseTo(24, 1);
  });

  it("gives the distance of touching strokes and fits dashes exactly", () => {
    expect(touching("made", "given")).toBeCloseTo((SKETCH_STROKE.made + SKETCH_STROKE.given) / 2, 10);
    const [dash, gap] = dashFit(18.25, 2.2, 5).split(" ").map(Number) as [number, number];
    expect(5 * dash + 4 * gap).toBeCloseTo(18.25, 1);
    const [d2, g2] = dashRing(7.5, 2, 12).split(" ").map(Number) as [number, number];
    expect(12 * (d2 + g2)).toBeCloseTo(2 * Math.PI * 7.5, 1);
  });

  it("moves a whole drawing with a transform and leaves the originals alone", () => {
    const original: GlyphNode[] = [{ t: "path", a: { d: "M0 0L1 1" } }];
    const moved = nudge(original, -0.55, 0);
    expect(moved[0]?.a?.transform).toBe("translate(-0.55 0)");
    expect(original[0]?.a?.transform).toBeUndefined();
  });
});
