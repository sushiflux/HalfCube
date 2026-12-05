// The symbols of the sketch constraints (decision E116, scale E117, no needless points E119): every constraint tool and constraint has a
// symbol, only the part that identifies the constraint is in the constraint accent, a point is drawn only where it carries the meaning (and
// then thin), the strokes come from the one scale, and the accent token itself meets 3:1 in all 14 theme variants.
import { describe, expect, it } from "vitest";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { CA, FN, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import constraints from "../../../app/src/ui/glyphs/constraints.ts";
import { contrastRatio, parseHex } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themes } from "../../../app/src/theme/themes.ts";

const data = glyphData as Readonly<Record<string, readonly GlyphNode[]>>;
/** Every constraint symbol: the 13 older and new tool symbols and the symbols at the geometry. */
const NAMES = [
  "cCoincident", "cHorizontal", "cVertical", "cParallel", "cPerpendicular", "cEqual", "cFix", "cOnCurve",
  "cTangent", "cMidpoint", "cConcentric", "cCollinear", "cSymmetric", "cCurvature", "cAuto",
  "conTangent", "conMidpoint", "conConcentric", "conCollinear", "conSymmetric", "conCurvature", "conPolygon",
] as const;
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = data[name];
  if (!nodes) throw new Error(`No glyph ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;
const colourOf = (n: GlyphNode): string | undefined => (isDot(n) ? n.s?.fill : n.s?.stroke);
const accentNodes = (name: string): GlyphNode[] => nodesOf(name).filter((n) => colourOf(n) === CA);
const neutralNodes = (name: string): GlyphNode[] => nodesOf(name).filter((n) => colourOf(n) === "currentColor");
const numbers = (d: string): number[] => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe("constraint symbols", () => {
  it("has every tool and geometry symbol, the new ones from the file constraints.ts", () => {
    expect(NAMES.filter((name) => nodesOf(name).length === 0)).toEqual([]);
    expect(Object.keys(constraints).sort()).toEqual(
      ["cAuto", "cCollinear", "cConcentric", "cCurvature", "cMidpoint", "cSymmetric", "cTangent", "conCurvature", "conPolygon"].sort(),
    );
  });

  it("draws every symbol flat, with theme colours only, and never in the function accent", () => {
    const problems = NAMES.flatMap((name) =>
      nodesOf(name).flatMap((node) => {
        const colour = isDot(node) ? node.s?.fill : node.s?.stroke;
        const found: string[] = [];
        if (node.c !== undefined) found.push(`${name}: nested node`);
        if (!["none", "currentColor", CA].includes(colour ?? "")) found.push(`${name}: colour ${colour}`);
        if (Object.values(node.s ?? {}).includes(FN)) found.push(`${name}: function accent`);
        if (!isDot(node) && node.a?.fill !== "none") found.push(`${name}: outline without fill none`);
        return found;
      }),
    );
    expect(problems).toEqual([]);
  });

  it("puts the identifying part in the accent, in every symbol, and keeps the rest neutral", () => {
    expect(NAMES.filter((name) => accentNodes(name).length === 0)).toEqual([]);
    // Symbols that are only the accent: the stroke alone is the meaning.
    const onlyAccent = ["cHorizontal", "cVertical", "cParallel", "cEqual"];
    expect(onlyAccent.filter((name) => accentNodes(name).length !== nodesOf(name).length || neutralNodes(name).length > 0)).toEqual([]);
    // Symbols with a neutral frame: the frame is neutral, the identifying part is accent.
    const framed = ["cPerpendicular", "cFix", "cOnCurve", "cCoincident", "cTangent", "cMidpoint", "cConcentric", "cCollinear", "cSymmetric", "cCurvature", "cAuto", "conPolygon"];
    expect(framed.filter((name) => neutralNodes(name).length === 0)).toEqual([]);
  });

  it("draws a tool and its constraint with the same shape", () => {
    const kinds = ["Tangent", "Midpoint", "Concentric", "Collinear", "Symmetric", "Curvature"];
    expect(kinds.filter((kind) => JSON.stringify(nodesOf(`c${kind}`)) !== JSON.stringify(nodesOf(`con${kind}`)))).toEqual([]);
  });

  it("uses only strokes and points from the one scale, points thin", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const off = NAMES.flatMap((name) =>
      nodesOf(name)
        .filter((node) => (isDot(node) ? !dots.has(Number(node.a?.r)) : !strokes.has(Number(node.a?.strokeWidth))))
        .map((node) => `${name} ${node.a?.r ?? node.a?.strokeWidth}`),
    );
    expect(off).toEqual([]);
    // Thin: no dot bigger than the result dot of the scale, a created stroke is the 1.25 of E117.
    expect(Math.max(...dots)).toBeLessThanOrEqual(1.5);
    expect(SKETCH_STROKE.made).toBe(1.25);
    expect(SKETCH_STROKE.given).toBe(1);
    expect(SKETCH_STROKE.help).toBe(0.75);
  });

  it("draws a point only where the point itself is the meaning, always in the accent and never more than one", () => {
    // Coincident: the point where two things meet; point on curve: the point; midpoint: the point in the middle. No other symbol has one (E119).
    const withDots = NAMES.filter((name) => nodesOf(name).some(isDot)).sort();
    expect(withDots).toEqual(["cCoincident", "cMidpoint", "cOnCurve", "conMidpoint"].sort());
    const dotColours = withDots.map((name) => nodesOf(name).filter(isDot).map((n) => n.s?.fill));
    expect(dotColours).toEqual(withDots.map(() => [CA]));
  });

  it("draws the coincident symbol as two arrows that meet in the accent point, mirrored around it", () => {
    const [arrows, point] = [nodeAt("cCoincident", 0), nodeAt("cCoincident", 1)];
    expect(arrows.s?.stroke).toBe("currentColor");
    expect(isDot(point)).toBe(true);
    // x of every vertex: H takes one number (x), M and L two (x then y).
    const x = [...(arrows.a?.d ?? "").matchAll(/([MLH])(-?[0-9.]+)/g)].map((m) => Number(m[2]));
    // The shaft ends and the arrow tips lie at the same distance on both sides of the point.
    expect(Math.min(...x) + Math.max(...x)).toBeCloseTo(24, 1);
    expect(x.filter((v) => v < 12).length).toBe(x.filter((v) => v > 12).length);
    expect(Number(point.a?.cx)).toBe(12);
  });

  it("draws the symmetric symbol as an accent axis with two neutral arrows pointing outward", () => {
    const nodes = nodesOf("cSymmetric");
    expect(nodes.map(colourOf)).toEqual([CA, "currentColor"]);
    expect(nodes[0]?.a?.strokeDasharray).toBeUndefined();
  });

  it("draws the curvature symbol as two arcs of one circle that change colour at the seam, without a dash and without a point", () => {
    const [left, right] = [nodeAt("cCurvature", 0), nodeAt("cCurvature", 1)];
    expect(nodesOf("cCurvature").length).toBe(2);
    expect(colourOf(left)).toBe("currentColor");
    expect(colourOf(right)).toBe(CA);
    const l = numbers(left.a?.d ?? "");
    const r = numbers(right.a?.d ?? "");
    // M x0 y0 A rx ry rot large sweep x1 y1: the first arc ends where the second starts.
    expect([l[l.length - 2], l[l.length - 1]]).toEqual([r[0], r[1]]);
    expect(l[2]).toBe(r[2]);
    expect(nodesOf("cCurvature").some((n) => n.a?.strokeDasharray !== undefined || isDot(n))).toBe(false);
  });

  it("draws the polygon symbol as a hexagon whose corners lie on the neutral circle", () => {
    const [circle, hexagon] = [nodeAt("conPolygon", 0), nodeAt("conPolygon", 1)];
    expect(colourOf(circle)).toBe("currentColor");
    expect(circle.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    expect(colourOf(hexagon)).toBe(CA);
    const v = numbers(hexagon.a?.d ?? "");
    expect(v.length).toBe(12);
    for (let i = 0; i < 6; i++) expect(Math.hypot(v[2 * i]! - 12, v[2 * i + 1]! - 12)).toBeCloseTo(Number(circle.a?.r), 1);
    // Equal sides: the six side lengths agree.
    const sides = Array.from({ length: 6 }, (_, i) => Math.hypot(v[2 * i]! - v[(2 * i + 2) % 12]!, v[2 * i + 1]! - v[(2 * i + 3) % 12]!));
    for (const s of sides) expect(s).toBeCloseTo(sides[0]!, 1);
  });

  it("draws the automatic symbol as a neutral corner and an accent sparkle that do not touch", () => {
    const [corner, spark] = [nodeAt("cAuto", 0), nodeAt("cAuto", 1)];
    expect(colourOf(corner)).toBe("currentColor");
    expect(colourOf(spark)).toBe(CA);
    const c = numbers(corner.a?.d ?? "");
    const s = numbers(spark.a?.d ?? "");
    const xs = s.filter((_, i) => i % 2 === 0);
    const ys = s.filter((_, i) => i % 2 === 1);
    // The corner is the vertical line at x = c[0] down to y = c[3] and then the horizontal line to the right; the sparkle lies above and right of both.
    expect(Math.min(...xs)).toBeGreaterThan(c[0]! + 4);
    expect(Math.max(...ys)).toBeLessThan(c[3]! - 4);
  });
});

function nodeAt(name: string, i: number): GlyphNode {
  const node = nodesOf(name)[i];
  if (!node) throw new Error(`${name} has no node ${i}`);
  return node;
}

describe("the constraint accent token", () => {
  const rgbDistance = (a: string, b: string): number => {
    const [x, y] = [parseHex(a), parseHex(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };
  const hue = (hex: string): number => {
    const [r, g, b] = parseHex(hex).map((v) => v / 255) as [number, number, number];
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
    if (max === min) return 0;
    const d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };

  it("is defined in all seven themes, light and dark, and differs between the two modes", () => {
    expect(themes.length).toBe(7);
    for (const theme of themes) {
      for (const mode of modes) expect(theme.tokens[mode].constraintAccent).toMatch(/^#[0-9a-f]{6}$/);
      expect(theme.tokens.light.constraintAccent).not.toBe(theme.tokens.dark.constraintAccent);
    }
  });

  it("has at least 3:1 against the sketch background and the toolbar in all 14 variants (4.5:1 in High contrast)", () => {
    const low: string[] = [];
    let checked = 0;
    for (const theme of themes) {
      for (const mode of modes) {
        const tokens = theme.tokens[mode];
        // The sketch background (both stops), the toolbar and the states of a toolbar button (hover, selected).
        for (const bg of ["viewport", "viewport2", "surface", "surface2", "primarySoft"] as const) {
          const ratio = contrastRatio(tokens.constraintAccent, tokens[bg]);
          checked++;
          if (ratio < (theme.highContrast ? 4.5 : 3)) low.push(`${theme.key} ${mode} on ${bg}: ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(low).toEqual([]);
    expect(checked).toBe(70);
  });

  it("stays clearly apart from selection, hover (the colour of 'partly redundant'), error and the neutral constraint colour", () => {
    const close: string[] = [];
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const other of ["selection", "hover", "error", "constraint"] as const) {
          if (rgbDistance(t.constraintAccent, t[other]) < 50) close.push(`${theme.key} ${mode} against ${other}`);
        }
      }
    }
    expect(close).toEqual([]);
  });

  it("takes in 'Skizze → Körper' another hue than the neutral constraint colour, which is nearly the same hue as the selection there", () => {
    const apart = modes.map((mode) => {
      const t = getTheme("skizze").tokens[mode];
      const diff = Math.abs(hue(t.constraintAccent) - hue(t.constraint));
      return Math.min(diff, 360 - diff) > 90;
    });
    expect(apart).toEqual([true, true]);
  });
});
