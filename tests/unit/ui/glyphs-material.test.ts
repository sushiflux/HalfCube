// The symbols of the material tools (physical material, appearance, manage materials, bill of materials): every name exists, every drawing keeps
// to the stroke and point scale of glyph-scale.ts, the three single-colour symbols use only theme colours, the appearance symbol shows four real
// paint colours through its own tokens with a thin rim each, and the dabs neither touch each other nor a neutral line.
import { describe, expect, it } from "vitest";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { FN, PALETTE_COLOURS, SKETCH_DOT, SKETCH_STROKE, palFill, palRim } from "../../../app/src/ui/glyph-scale.ts";
import material from "../../../app/src/ui/glyphs/material.ts";

const set = material as Readonly<Record<string, readonly GlyphNode[]>>;
const NAMES = Object.keys(set);
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = set[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;
const isPalette = (n: GlyphNode): boolean => String(n.s?.fill).includes("--c-pal-");
const SINGLE = NAMES.filter((n) => n !== "fnAppearance");

/** The paint layer of a node: 0 tint, 1 coloured line, point or paint dab, 2 neutral line, 3 neutral point. */
function layerOf(n: GlyphNode): number {
  if (isPalette(n)) return 1;
  if (isDot(n)) return n.s?.fill === FN ? 1 : 3;
  if (n.s?.stroke === "none") return 0;
  return n.s?.stroke === FN ? 1 : 2;
}

describe("material symbols: the set", () => {
  it("has the 4 symbols, registered in the product's glyph list", () => {
    expect([...NAMES].sort()).toEqual(["fnAppearance", "fnBom", "fnMaterial", "fnMaterials"]);
    expect(NAMES.filter((n) => !(n in glyphData))).toEqual([]);
  });

  it("draws every symbol as flat nodes without groups", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((node) => node.c !== undefined))).toEqual([]);
    expect(NAMES.filter((name) => nodesOf(name).some((n) => n.a && ("fill" in n.a || "stroke" in n.a)))).toEqual([]);
  });

  it("uses only theme colours, the function accent and the text colour in the three single-colour symbols", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|\d(\.\d+)?)$/;
    const bad = SINGLE.flatMap((name) => nodesOf(name).flatMap((n) => Object.values(n.s ?? {}).filter((v) => !ok.test(String(v))).map((v) => `${name} ${String(v)}`)));
    expect(bad).toEqual([]);
    expect(SINGLE.filter((name) => !nodesOf(name).some((n) => n.s?.stroke === FN || n.s?.fill === FN))).toEqual([]);
  });

  it("uses only the stroke and point scale of glyph-scale.ts, the nodes of the lattice excepted (a point of radius 1.6)", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const nodes = NAMES.flatMap((name) => nodesOf(name).map((node) => ({ name, node })));
    expect(nodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(Number(node.a.strokeWidth))).map(({ name }) => name)).toEqual([]);
    expect(nodes.filter(({ node }) => isDot(node) && !dots.has(Number(node.a?.r)) && !(node.a?.r === "1.6")).map(({ name }) => name)).toEqual([]);
    expect([...new Set(nodes.filter(({ node }) => isDot(node) && node.a?.r === "1.6").map(({ name }) => name))]).toEqual(["fnMaterial"]);
  });

  it("stays inside the 24 px grid, and no symbol is drawn like another", () => {
    const numbers = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => (n.a?.d ?? "").match(/-?\d+(\.\d+)?/g)?.map((v) => ({ name, v: Number(v) })) ?? []));
    expect(numbers.filter(({ v }) => v < -0.5 || v > 24.5).map(({ name }) => name)).toEqual([]);
    expect(new Set(NAMES.map((name) => JSON.stringify(nodesOf(name)))).size).toBe(NAMES.length);
  });
});

describe("material symbols: the colour ends at the line", () => {
  it("paints in the order tints, coloured lines or dabs, neutral lines, points", () => {
    const outOfOrder = NAMES.filter((name) => {
      const layers = nodesOf(name).map(layerOf);
      return layers.some((layer, i) => i > 0 && layer < (layers[i - 1] ?? 0) && !(layer === 1 && isDot(nodesOf(name)[i]!)));
    });
    expect(outOfOrder).toEqual([]);
  });

  it("ends every coloured line with a flat cap", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((n) => n.s?.stroke === FN && n.a?.strokeLinecap !== "butt"))).toEqual([]);
  });
});

describe("appearance symbol: the paint palette", () => {
  const dabs = nodesOf("fnAppearance").filter(isPalette);

  it("has one dab each of red, yellow, green and blue, filled and rimmed with the palette tokens only", () => {
    expect(dabs.map((n) => n.s?.fill)).toEqual(PALETTE_COLOURS.map(palFill));
    expect(dabs.map((n) => n.s?.stroke)).toEqual(PALETTE_COLOURS.map(palRim));
    expect(dabs.every((n) => n.a?.strokeWidth === String(SKETCH_STROKE.help))).toBe(true);
    const other = nodesOf("fnAppearance").filter((n) => !isPalette(n)).flatMap((n) => Object.values(n.s ?? {}));
    expect(other.filter((v) => !/^(none|currentColor|\d(\.\d+)?)$/.test(String(v)))).toEqual([]);
  });

  it("keeps the dabs clear of each other and of the neutral lines (a gap of at least a fifth of a unit)", () => {
    const circle = (n: GlyphNode): { x: number; y: number; r: number } => ({ x: Number(n.a?.cx), y: Number(n.a?.cy), r: Number(n.a?.r) + Number(n.a?.strokeWidth) / 2 });
    for (let i = 0; i < dabs.length; i++) {
      for (let j = i + 1; j < dabs.length; j++) {
        const a = circle(dabs[i]!);
        const b = circle(dabs[j]!);
        expect(Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r, `dab ${i} and ${j}`).toBeGreaterThan(0.2);
      }
    }
    // The finger hole is the neutral circle in front; every dab keeps its distance from it.
    const hole = nodesOf("fnAppearance").find((n) => n.s?.stroke === "currentColor" && /^M[-\d.]+ [-\d.]+A1\.5 1\.5 /.test(n.a?.d ?? ""));
    expect(hole).toBeDefined();
    const [left, y] = (hole?.a?.d?.match(/^M([-\d.]+) ([-\d.]+)/) ?? []).slice(1).map(Number);
    const h = { x: (left ?? 0) + 1.5, y: y ?? 0, r: 1.5 + SKETCH_STROKE.given / 2 };
    for (const dab of dabs) {
      const c = circle(dab);
      expect(Math.hypot(c.x - h.x, c.y - h.y) - c.r - h.r).toBeGreaterThan(0.2);
    }
  });
});
