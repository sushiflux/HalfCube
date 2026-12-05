// The symbols of the sketch "Ändern" tools (decision E119): all names exist, the sketch symbols are flat (the drawing pointer re-draws them in one
// colour) and use no fixed colours, only the function accent and the text colour; they use only the stroke and point scale of glyph-scale.ts;
// dots appear only where the point carries the meaning of the tool; the pieces the owner decided (upright scissors with the dashed trace through
// them, the angle arc of the distance-and-angle chamfer, the original of the scale dashed, the offset dimension drawn like the offset tool) are drawn so.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { dashFit, FN, pc, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import { fnParametersOutlines } from "../../../app/src/ui/fn-parameters.generated.ts";
import sketchModify from "../../../app/src/ui/glyphs/sketch-modify.ts";
// @ts-expect-error plain ESM script without type declarations
import * as fnSymbolScript from "../../../scripts/make-fn-symbol.mjs";

const makeFnSymbol = fnSymbolScript as unknown as { generate: (root?: string) => string };
const sets = sketchModify as Readonly<Record<string, readonly GlyphNode[]>>;
const toolNames = Object.keys(sets).filter((n) => n.startsWith("tool"));
/** Every node of the sketch symbols (fnParameters is the formula f(x) of filled letter outlines and is tested on its own). */
const sketchNodes = Object.entries(sets)
  .filter(([name]) => name !== "fnParameters")
  .flatMap(([name, nodes]) => nodes.map((node) => ({ name, node })));

const numbers = (d: string | undefined): number[] => (d?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = sets[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;
const isRing = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth !== undefined;
const dotsOf = (name: string): GlyphNode[] => nodesOf(name).filter(isDot);
const accent = (n: GlyphNode): boolean => n.s?.stroke === FN || n.s?.fill === FN;

describe("sketch-modify symbols", () => {
  it("has every symbol the plan names and registers it in the product's list", () => {
    const all = [...toolNames, "fnParameters", "conOffset"];
    expect(all.filter((n) => !(n in glyphData))).toEqual([]);
    expect([...toolNames].sort()).toEqual(
      ["toolBlend", "toolBreak", "toolEllipseArc", "toolExtend", "toolOffset", "toolPatternEdit", "toolSketchChamfer", "toolSketchChamfer2D", "toolSketchChamferDA", "toolSketchCopy", "toolSketchFillet", "toolSketchMove", "toolSketchScale", "toolTrim"].sort(),
    );
  });

  it("draws the tool and constraint symbols as flat nodes without groups", () => {
    expect(sketchNodes.filter(({ node }) => node.c !== undefined).map(({ name }) => name)).toEqual([]);
  });

  it("outlines carry fill none themselves, everything else is a filled dot", () => {
    const bad = sketchNodes.filter(({ node }) => (node.t === "circle" && node.a?.strokeWidth === undefined ? node.s?.stroke !== "none" : node.a?.fill !== "none"));
    expect(bad.map(({ name }) => name)).toEqual([]);
  });

  it("uses only theme colours", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|\d(\.\d+)?)$/;
    const bad = Object.entries(sets).flatMap(([name, nodes]) => nodes.flatMap((n) => Object.values(n.s ?? {}).filter((v) => !ok.test(String(v))).map(() => name)));
    expect(bad).toEqual([]);
  });

  it("uses only the stroke and point scale of glyph-scale.ts, with no magic width of its own", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const badStroke = sketchNodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(Number(node.a.strokeWidth)));
    expect(badStroke.map(({ name, node }) => `${name} ${node.a?.strokeWidth}`)).toEqual([]);
    const badDot = sketchNodes.filter(({ node }) => isDot(node) && !dots.has(Number(node.a?.r)));
    expect(badDot.map(({ name, node }) => `${name} ${node.a?.r}`)).toEqual([]);
  });

  it("draws the parameter symbol as the formula f(x): four filled letter outlines, only the f in the function accent (E120)", () => {
    const nodes = nodesOf("fnParameters");
    // f ( x ) in typeset order, nothing else: no frame, no box, no background, no body, no dot.
    expect(nodes.map((n) => n.t)).toEqual(["path", "path", "path", "path"]);
    expect(nodes.map((n) => n.s?.fill)).toEqual([FN, "currentColor", "currentColor", "currentColor"]);
    for (const node of nodes) {
      // A filled area without any stroke: no stroke width, no dash, no line attributes, no group.
      expect(node.s).toEqual({ fill: node.s?.fill, stroke: "none" });
      expect(Object.keys(node.a ?? {})).toEqual(["d"]);
      expect(node.c).toBeUndefined();
      // Closed outlines made of the font's own commands only.
      const d = node.a?.d ?? "";
      expect(d).toMatch(/^M[-\d. QLCMZ]+Z$/);
      expect(d).not.toMatch(/[HVAmlhvasctq]/);
    }
  });

  it("keeps the formula inside the grid, as wide as the room allows, centred, and no letter is as big as a frame", () => {
    const boxes = nodesOf("fnParameters").map((n) => {
      const values = numbers(n.a?.d);
      const xs = values.filter((_, i) => i % 2 === 0);
      const ys = values.filter((_, i) => i % 2 === 1);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const x0 = Math.min(...boxes.map((b) => b.x0));
    const x1 = Math.max(...boxes.map((b) => b.x1));
    const y0 = Math.min(...boxes.map((b) => b.y0));
    const y1 = Math.max(...boxes.map((b) => b.y1));
    // 22 of 24 units wide (1 unit free on each side), centred in both directions; the ink of the control points reaches at most to the outline.
    expect(x1 - x0).toBeCloseTo(22, 1);
    expect((x0 + x1) / 2).toBeCloseTo(12, 1);
    expect((y0 + y1) / 2).toBeCloseTo(12, 1);
    expect(x0).toBeGreaterThanOrEqual(1 - 0.01);
    expect(x1).toBeLessThanOrEqual(23 + 0.01);
    for (const b of boxes) expect(b.x1 - b.x0).toBeLessThan(10);
    // The f is the leftmost letter, then the parentheses around the x, in this order from left to right.
    const [f, open, x, close] = boxes as [(typeof boxes)[number], (typeof boxes)[number], (typeof boxes)[number], (typeof boxes)[number]];
    expect(f.x0).toBeLessThan(open.x0);
    expect(open.x1).toBeLessThan(x.x0);
    expect(x.x1).toBeLessThan(close.x0);
  });

  it("makes the parameter symbol exactly from the outlines the generator gives for the fonts", () => {
    const generated = readFileSync(join(import.meta.dirname, "../../../app/src/ui/fn-parameters.generated.ts"), "utf8");
    // The shipped file is what the generator writes now (the check mode of scripts/make-fn-symbol.mjs does the same).
    expect(generated.replaceAll("\r\n", "\n")).toBe(makeFnSymbol.generate());
    expect(nodesOf("fnParameters").map((n) => n.a?.d)).toEqual([fnParametersOutlines.f, fnParametersOutlines.open, fnParametersOutlines.x, fnParametersOutlines.close]);
  });

  it("keeps the f of the parameter symbol readable on the toolbar in all 14 theme and mode pairs, at rest and under the pointer", () => {
    // The symbol sits on the toolbar (surface) and under the pointer on the hover tint (surface-2): the accent f needs 3:1 against both
    // (WCAG, meaningful graphic); the neutral letters take the text colour, which is far above that.
    const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
    const lin = (v: number): number => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = (h: string): number => 0.2126 * lin(parseInt(h.slice(1, 3), 16)) + 0.7152 * lin(parseInt(h.slice(3, 5), 16)) + 0.0722 * lin(parseInt(h.slice(5, 7), 16));
    const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const blocks = [...css.matchAll(/:root\[data-theme="(\w+)"\]\[data-mode="(\w+)"\] \{([\s\S]*?)\n\}/g)];
    expect(blocks.length).toBe(14);
    for (const [, theme, mode, body] of blocks) {
      const token = (name: string): string => body!.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";
      for (const ground of ["surface", "surface-2"]) {
        expect(ratio(token("fn"), token(ground)), `${theme} ${mode} f on ${ground}`).toBeGreaterThanOrEqual(3);
        expect(ratio(token("text"), token(ground)), `${theme} ${mode} letters on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("draws dots only where the point carries the meaning of the tool", () => {
    const withDots = Object.keys(sets)
      .filter((name) => name !== "fnParameters" && dotsOf(name).length > 0)
      .sort();
    expect(withDots).toEqual(["toolBlend", "toolBreak", "toolEllipseArc", "toolSketchScale"]);
    expect(dotsOf("toolBlend").length).toBe(2);
    expect(dotsOf("toolEllipseArc").length).toBe(2);
    expect(dotsOf("toolSketchScale").length).toBe(1);
    // The break's points are its result: accent. Every other dot is a point the user sets: neutral.
    expect(dotsOf("toolBreak").every((n) => n.s?.fill === FN)).toBe(true);
    for (const name of ["toolBlend", "toolEllipseArc", "toolSketchScale"]) expect(dotsOf(name).every((n) => n.s?.fill === "currentColor")).toBe(true);
  });

  it("draws no dot in the three chamfers and the fillet, neither as a point nor as a ring (Fase mit zwei Abständen in particular)", () => {
    const withCircles = ["toolSketchChamfer2D", "toolSketchChamfer", "toolSketchChamferDA", "toolSketchFillet"].filter((name) => nodesOf(name).some((n) => n.t === "circle"));
    expect(withCircles).toEqual([]);
    // The two distances show as unequal legs: the cut leaves the vertical leg higher and the horizontal one nearer than the equal chamfer does.
    const legs = (name: string): { cutHeight: number; cutWidth: number } => {
      const cut = nodesOf(name).find(accent);
      const [x0, y0, x1, y1] = numbers(cut?.a?.d) as [number, number, number, number];
      return { cutHeight: y1 - y0, cutWidth: x1 - x0 };
    };
    const equal = legs("toolSketchChamfer");
    const two = legs("toolSketchChamfer2D");
    expect(equal.cutHeight).toBeCloseTo(equal.cutWidth, 1);
    expect(two.cutHeight).toBeGreaterThan(two.cutWidth + 2);
  });

  it("gives the distance-and-angle chamfer a clear angle arc and a flat cut", () => {
    const nodes = nodesOf("toolSketchChamferDA");
    const cut = nodes.find(accent);
    const [x0, y0, x1, y1] = numbers(cut?.a?.d) as [number, number, number, number];
    // Flatter than 45 degrees (the equal chamfer), so the angle is not mistaken for it.
    expect(Math.atan2(y1 - y0, x1 - x0)).toBeLessThan(Math.PI / 4);
    const arc = nodes.find((n) => n.t === "path" && n.a?.d?.includes("A"));
    expect(arc?.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    // The radius of the arc: well above the 4.5 units of the earlier drawing.
    expect(Number(arc?.a?.d?.match(/A(\d+(?:\.\d+)?)/)?.[1])).toBeGreaterThanOrEqual(8);
    // The removed continuation of the bottom line is the thin dashed line that ends with a dash on both sides.
    const dashed = nodes.find((n) => n.a?.strokeDasharray !== undefined);
    expect(dashed?.a?.strokeLinecap).toBe("butt");
    const [dash, gap] = (dashed?.a?.strokeDasharray ?? "").split(" ").map(Number) as [number, number];
    const [px, , qx] = numbers(dashed?.a?.d) as [number, number, number];
    expect(4 * dash + 3 * gap).toBeCloseTo(Math.abs(px - qx), 1);
  });

  it("puts the scissors in toolTrim: upright between the cutting lines, ring handles down, with the dashed trace through them", () => {
    const nodes = nodesOf("toolTrim");
    const rings = nodes.filter(isRing);
    expect(rings.length).toBe(2);
    // Neutral, in the scale of the geometry that stays.
    for (const r of rings) expect(r.a?.strokeWidth).toBe(String(SKETCH_STROKE.given));
    const lines = nodes.filter((n) => n.t === "path" && n.a?.strokeWidth === String(SKETCH_STROKE.given) && n.a.d?.startsWith("M") && /^M[\d. ]+V[\d.]+$/.test(n.a.d));
    expect(lines.length).toBe(2);
    const [leftX, rightX] = lines.map((n) => numbers(n.a?.d)[0]!) as [number, number];
    expect(leftX).toBe(pc(3));
    expect(rightX).toBe(pc(18));
    // The trace: the finest neutral dashed line, horizontal, from one cutting line to the other, with a dash at both ends.
    const trace = nodes.find((n) => n.a?.strokeDasharray !== undefined);
    expect(trace?.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    const [tx0, ty0, tx1] = numbers(trace?.a?.d) as [number, number, number];
    expect(tx0).toBeGreaterThan(leftX);
    expect(tx1).toBeLessThan(rightX);
    expect(trace?.a?.d).toMatch(/H/);
    const [dash, gap] = (trace?.a?.strokeDasharray ?? "").split(" ").map(Number) as [number, number];
    expect(5 * dash + 4 * gap).toBeCloseTo(tx1 - tx0, 1);
    expect(trace?.a?.strokeDasharray).toBe(dashFit(tx1 - tx0, dash, 5));
    expect(trace?.a?.strokeLinecap).toBe("butt");
    // The rings lie below the trace, side by side and between the cutting lines; the blades end above it and cross at its middle.
    for (const r of rings) {
      expect(Number(r.a?.cy)).toBeGreaterThan(ty0 + 3);
      expect(Number(r.a?.cx)).toBeGreaterThan(leftX);
      expect(Number(r.a?.cx)).toBeLessThan(rightX);
    }
    const [ringA, ringB] = rings.map((r) => Number(r.a?.cx)) as [number, number];
    expect(Math.abs(ringA - ringB) - 2 * Number(rings[0]?.a?.r)).toBeGreaterThan(2);
    const pivotX = (leftX + rightX) / 2;
    expect((ringA + ringB) / 2).toBeCloseTo(pivotX, 1);
    const blades = nodes.filter((n) => n.t === "path" && n.a?.strokeWidth === String(SKETCH_STROKE.given) && /^M[\d. ]+L[\d. ]+$/.test(n.a.d ?? ""));
    expect(blades.length).toBe(2);
    for (const blade of blades) {
      const [bx0, by0, bx1, by1] = numbers(blade.a?.d) as [number, number, number, number];
      expect(by0).toBeGreaterThan(ty0);
      expect(by1).toBeLessThan(ty0 - 5);
      // The blade passes through the pivot (on the trace, in the middle between the lines).
      const t = (ty0 - by0) / (by1 - by0);
      expect(bx0 + t * (bx1 - bx0)).toBeCloseTo(pivotX, 1);
    }
    // The two blades end on opposite sides: they cross.
    const [t0, t1] = blades.map((b) => numbers(b.a?.d)[2]!) as [number, number];
    expect(Math.sign(t0 - pivotX)).toBe(-Math.sign(t1 - pivotX));
    // The pieces that are made lie outside the cutting lines, in the accent.
    const stubs = nodes.filter(accent);
    expect(stubs.length).toBe(2);
    const stubEnds = stubs.map((n) => numbers(n.a?.d)).map(([x0, , x1]) => [x0!, x1!] as const);
    expect(Math.max(...stubEnds[0]!)).toBeLessThanOrEqual(leftX);
    expect(Math.min(...stubEnds[1]!)).toBeGreaterThanOrEqual(rightX);
  });

  it("lets the extension end exactly on the centre line of the boundary, and draws the original of the scale dashed under the accent square", () => {
    const [boundary, , grown] = nodesOf("toolExtend");
    expect(numbers(grown?.a?.d)[2]).toBe(numbers(boundary?.a?.d)[0]);
    expect(grown?.a?.strokeLinecap).toBe("butt");
    expect(grown && accent(grown)).toBe(true);
    const [big, original] = nodesOf("toolSketchScale");
    expect(big && accent(big)).toBe(true);
    expect(original?.a?.strokeDasharray).toBeDefined();
    expect(original?.s?.stroke).toBe("currentColor");
    // The dashed original lies on two sides of the large square (they share the base point), so it starts at the large square's corner.
    const [bx, by, , bottom] = numbers(big?.a?.d) as [number, number, number, number];
    const [ox, oy] = numbers(original?.a?.d) as [number, number];
    expect(ox).toBe(bx);
    expect(oy).toBeGreaterThan(by);
    expect(oy).toBeLessThan(bottom);
  });

  it("draws the offset dimension symbol like the offset tool: same paths, only the copy in the accent", () => {
    const tool = nodesOf("toolOffset");
    const dimension = nodesOf("conOffset");
    expect(dimension.length).toBe(tool.length);
    expect(dimension.map((n) => [n.t, n.a])).toEqual(tool.map((n) => [n.t, n.a]));
    // The original is neutral and the copy (the outer, larger bend) takes the accent.
    const [original, copy] = dimension;
    expect(original?.s?.stroke).toBe("currentColor");
    expect(copy?.s?.stroke).toBe(FN);
    expect(dimension.filter(accent).length).toBe(1);
    expect(Number(numbers(copy?.a?.d)[0])).toBeLessThan(Number(numbers(original?.a?.d)[0]));
    // Both bends share one centre: the radii differ by the distance.
    expect(numbers(copy?.a?.d)[2]).toBe(numbers(original?.a?.d)[2]);
  });

  it("fits the dash patterns exactly: dashed squares of move and scale start and end with a dash", () => {
    const [movedFrom] = nodesOf("toolSketchMove");
    const side = numbers(movedFrom?.a?.d?.split("M")[1]); // the first of the four sides
    const length = Math.abs(side[2]! - side[0]!);
    const [dash, gap] = (movedFrom?.a?.strokeDasharray ?? "").split(" ").map(Number) as [number, number];
    expect(3 * dash + 2 * gap).toBeCloseTo(length, 1);
    expect(movedFrom?.a?.strokeLinecap).toBe("butt");
    const [, scaleOriginal] = nodesOf("toolSketchScale");
    const [d2, g2] = (scaleOriginal?.a?.strokeDasharray ?? "").split(" ").map(Number) as [number, number];
    const [sx, sy, hx, by] = numbers(scaleOriginal?.a?.d) as [number, number, number, number];
    expect(5 * d2 + 4 * g2).toBeCloseTo(hx - sx + (by - sy), 1);
  });

  it("puts the straight strokes of the corners on pixel middles of the 22 px raster", () => {
    const legX = ["toolSketchFillet", "toolSketchChamfer", "toolSketchChamferDA", "toolSketchChamfer2D"].map((name) => numbers(nodesOf(name)[0]?.a?.d)[0]);
    expect(legX).toEqual([pc(4), pc(4), pc(4), pc(4)]);
  });

  it("keeps the colour of the offset dimension symbol readable on the view in all 14 theme and mode pairs", () => {
    // The symbol sits on the colour of the view (next to the number of the dimension): the accent needs 3:1 against it (WCAG, meaningful graphic).
    const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
    const lin = (v: number): number => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = (h: string): number => 0.2126 * lin(parseInt(h.slice(1, 3), 16)) + 0.7152 * lin(parseInt(h.slice(3, 5), 16)) + 0.0722 * lin(parseInt(h.slice(5, 7), 16));
    const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const blocks = [...css.matchAll(/:root\[data-theme="(\w+)"\]\[data-mode="(\w+)"\] \{([\s\S]*?)\n\}/g)];
    expect(blocks.length).toBe(14);
    for (const [, theme, mode, body] of blocks) {
      const token = (name: string): string => body!.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";
      expect(ratio(token("fn"), token("viewport")), `${theme} ${mode} accent on the view`).toBeGreaterThanOrEqual(3);
      expect(ratio(token("constraint"), token("viewport")), `${theme} ${mode} neutral part on the view`).toBeGreaterThanOrEqual(3);
    }
  });
});
