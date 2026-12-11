// The symbols of the inspect tools (measure, section analysis, overlap check, centre of mass, draft analysis, minimum radius, environment map,
// isocurves, accessibility, component colours, mesh face groups, insert mesh): every name exists, every drawing keeps to the stroke and point scale
// of glyph-scale.ts and uses only theme colours (the overlap check also its own red), a coloured stroke or fill ends at the neutral line and never
// lies on top of it (the layers run tints, coloured strokes, neutral strokes, points), and the colours keep 3:1 against the toolbar, its hover and
// selected surfaces and the background in all 14 theme and mode pairs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { FN, OV, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import inspect from "../../../app/src/ui/glyphs/inspect.ts";

const set = inspect as Readonly<Record<string, readonly GlyphNode[]>>;
const NAMES = Object.keys(set);
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = set[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;
const isAccent = (colour: string | undefined): boolean => colour === FN || colour === OV;

/** The paint layer of a node: 0 tint (a filled area without a line), 1 coloured line or point, 2 neutral line, 3 neutral point. */
function layerOf(n: GlyphNode): number {
  if (isDot(n)) return isAccent(n.s?.fill) ? 1 : 3;
  if (n.s?.stroke === "none") return 0;
  return isAccent(n.s?.stroke) ? 1 : 2;
}

const OWN = [
  "fnAccess", "fnCentreOfMass", "fnComponentColors", "fnDraftAnalysis", "fnEnvMap", "fnInsertMesh", "fnInterference", "fnIsocurves", "fnMeasure", "fnMeshGroups", "fnMinRadius", "fnSection",
];

describe("inspect symbols: the set", () => {
  it("has the 12 symbols, registered in the product's glyph list", () => {
    expect([...NAMES].sort()).toEqual(OWN);
    expect(NAMES.filter((n) => !(n in glyphData))).toEqual([]);
  });

  it("draws every symbol as flat nodes without groups", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((node) => node.c !== undefined))).toEqual([]);
  });

  it("uses only theme colours, the function accent, the overlap red and the text colour, and fixed opacities", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|var\(--c-overlap,currentColor\)|\d(\.\d+)?)$/;
    const bad = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => Object.values(n.s ?? {}).filter((v) => !ok.test(String(v))).map((v) => `${name} ${String(v)}`)));
    expect(bad).toEqual([]);
    expect(NAMES.filter((name) => nodesOf(name).some((n) => n.a && ("fill" in n.a || "stroke" in n.a)))).toEqual([]);
  });

  it("uses only the overlap red in the overlap check, and the function accent everywhere else", () => {
    const uses = (name: string, colour: string): boolean => nodesOf(name).some((n) => Object.values(n.s ?? {}).includes(colour));
    expect(NAMES.filter((name) => uses(name, OV))).toEqual(["fnInterference"]);
    expect(uses("fnInterference", FN)).toBe(false);
    expect(NAMES.filter((name) => name !== "fnInterference" && !uses(name, FN))).toEqual([]);
  });

  it("uses only the stroke and point scale of glyph-scale.ts", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const nodes = NAMES.flatMap((name) => nodesOf(name).map((node) => ({ name, node })));
    expect(nodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(Number(node.a.strokeWidth))).map(({ name }) => name)).toEqual([]);
    expect(nodes.filter(({ node }) => isDot(node) && !dots.has(Number(node.a?.r))).map(({ name }) => name)).toEqual([]);
  });

  it("gives every symbol a coloured part, and none is drawn like another", () => {
    expect(NAMES.filter((name) => !nodesOf(name).some((n) => isAccent(n.s?.stroke) || isAccent(n.s?.fill)))).toEqual([]);
    const drawings = NAMES.map((name) => JSON.stringify(nodesOf(name)));
    expect(new Set(drawings).size).toBe(NAMES.length);
  });

  it("stays inside the 24 px grid", () => {
    const numbers = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => (n.a?.d ?? "").match(/-?\d+(\.\d+)?/g)?.map((v) => ({ name, v: Number(v) })) ?? []));
    expect(numbers.filter(({ v }) => v < -0.5 || v > 24.5).map(({ name }) => name)).toEqual([]);
  });
});

describe("inspect symbols: the colour ends at the line", () => {
  it("paints in the order tints, coloured lines, neutral lines, points", () => {
    const outOfOrder = NAMES.filter((name) => {
      const layers = nodesOf(name).map(layerOf);
      return layers.some((layer, i) => i > 0 && layer < (layers[i - 1] ?? 0) && !(layer === 1 && isDot(nodesOf(name)[i]!)));
    });
    expect(outOfOrder).toEqual([]);
  });

  it("ends every coloured line with a flat cap", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((n) => isAccent(n.s?.stroke) && n.a?.strokeLinecap !== "butt"))).toEqual([]);
  });
});

describe("section analysis: the cutting plane", () => {
  const nodes = nodesOf("fnSection");
  const hatch = nodes.filter((n) => n.s?.stroke === FN);
  const help = nodes.filter((n) => n.s?.stroke === "currentColor" && n.a?.strokeWidth === String(SKETCH_STROKE.help));
  const given = nodes.filter((n) => n.s?.stroke === "currentColor" && n.a?.strokeWidth === String(SKETCH_STROKE.given));
  const points = (d: string): number[][] => (d.match(/-?\d+(\.\d+)?\s-?\d+(\.\d+)?/g) ?? []).map((p) => p.split(" ").map(Number));
  const box = (d: string): { x0: number; y0: number; x1: number; y1: number } => {
    const p = points(d);
    return { x0: Math.min(...p.map((q) => q[0]!)), y0: Math.min(...p.map((q) => q[1]!)), x1: Math.max(...p.map((q) => q[0]!)), y1: Math.max(...p.map((q) => q[1]!)) };
  };

  it("hatches the cut face finely: the thinnest accent stroke, many lines", () => {
    expect(hatch.length).toBe(1);
    expect(hatch[0]?.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    expect((hatch[0]?.a?.d?.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(8);
  });

  it("draws the plane as a thin neutral frame that reaches beyond the profile on the left and at the bottom", () => {
    expect(help.length).toBe(1);
    const frame = box(help[0]?.a?.d ?? "");
    const face = box(given.map((n) => n.a?.d ?? "").join(" "));
    expect(frame.x0).toBeLessThan(face.x0 - 1.5);
    expect(frame.y1).toBeGreaterThan(face.y1 + 1.5);
  });
});

describe("inspect symbols: the colours stay visible", () => {
  const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
  const blocks = [...css.matchAll(/:root\[data-theme="(\w+)"\]\[data-mode="(\w+)"\] \{([\s\S]*?)\n\}/g)];
  const modeBlock = (mode: string): string => css.match(new RegExp(`:root\\[data-mode="${mode}"\\] \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
  const token = (body: string, name: string): string => body.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";

  it("keeps the function accent and the overlap red at 3:1 against the toolbar, its hover and selected surfaces and the background in all 14 theme and mode pairs", () => {
    expect(blocks.length).toBe(14);
    for (const [, theme, mode, body] of blocks) {
      const overlap = token(modeBlock(mode!), "overlap");
      expect(overlap, `${theme} ${mode} has the overlap token`).not.toBe("");
      for (const ground of ["surface", "surface-2", "bg", "primary-soft"]) {
        expect(contrastRatio(token(body!, "fn"), token(body!, ground)), `${theme} ${mode} accent on ${ground}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(overlap, token(body!, ground)), `${theme} ${mode} overlap red on ${ground}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
