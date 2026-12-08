// The symbols of the extended construction tools (planes, axes, points and the coordinate system): every name exists, every drawing keeps to the
// stroke and point scale of glyph-scale.ts and uses only theme colours, a coloured stroke or fill ends at the neutral line and never lies on top
// of it (the layers run tints, coloured strokes, neutral strokes, points), the accent keeps 3:1 against the surfaces the symbols sit on in all 14
// theme and mode pairs, and every way of making a plane, axis or point shows its own symbol in the toolbar, the dialog header and the timeline.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import { DATUM_GLYPH, glyphOfDatumKind } from "../../../app/src/steps/construction-common/glyphs.ts";
import { PLANE_METHODS, AXIS_METHODS, POINT_METHODS } from "../../../app/src/steps/construction-common/methods.ts";
import { COORDINATE_SYSTEM_GLYPH } from "../../../app/src/steps/coordinateSystem/glyph.ts";
import { glyphOfStep } from "../../../app/src/steps/registry.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { FN, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import more from "../../../app/src/ui/glyphs/construction-more.ts";

const set = more as Readonly<Record<string, readonly GlyphNode[]>>;
const NAMES = Object.keys(set);
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = set[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;

/** The paint layer of a node: 0 tint (a filled area without a line), 1 coloured line or point, 2 neutral line, 3 neutral point. */
function layerOf(n: GlyphNode): number {
  if (isDot(n)) return 3;
  if (n.s?.stroke === "none") return 0;
  return n.s?.stroke === FN ? 1 : 2;
}

const OWN = ["fnAxis2Planes", "fnAxisNormal", "fnCoordSystem", "fnPlane2Lines", "fnPlaneNormal", "fnPlanePath", "fnPlaneTangent", "fnPoint2Curves", "fnPoint3Planes", "fnPointCentre", "fnPointCurvePlane", "fnPointPath"];

describe("extended construction symbols: the set", () => {
  it("has the 12 symbols, registered in the product's glyph list", () => {
    expect([...NAMES].sort()).toEqual(OWN);
    expect(NAMES.filter((n) => !(n in glyphData))).toEqual([]);
  });

  it("draws every symbol as flat nodes without groups", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((node) => node.c !== undefined))).toEqual([]);
  });

  it("uses only theme colours, the function accent and the text colour, and fixed opacities", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|\d(\.\d+)?)$/;
    const bad = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => Object.values(n.s ?? {}).filter((v) => !ok.test(String(v))).map((v) => `${name} ${String(v)}`)));
    expect(bad).toEqual([]);
    expect(NAMES.filter((name) => nodesOf(name).some((n) => n.a && ("fill" in n.a || "stroke" in n.a)))).toEqual([]);
  });

  it("uses only the stroke and point scale of glyph-scale.ts", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const nodes = NAMES.flatMap((name) => nodesOf(name).map((node) => ({ name, node })));
    expect(nodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(Number(node.a.strokeWidth))).map(({ name }) => name)).toEqual([]);
    expect(nodes.filter(({ node }) => isDot(node) && !dots.has(Number(node.a?.r))).map(({ name }) => name)).toEqual([]);
  });

  it("gives every symbol an accent part, and none is drawn like another", () => {
    expect(NAMES.filter((name) => !nodesOf(name).some((n) => n.s?.stroke === FN || n.s?.fill === FN))).toEqual([]);
    const drawings = NAMES.map((name) => JSON.stringify(nodesOf(name)));
    expect(new Set(drawings).size).toBe(NAMES.length);
  });

  it("stays inside the 24 px grid", () => {
    const numbers = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => (n.a?.d ?? "").match(/-?\d+(\.\d+)?/g)?.map((v) => ({ name, v: Number(v) })) ?? []));
    // Arc flags and radii are small numbers too; a coordinate far outside the grid is what this catches.
    expect(numbers.filter(({ v }) => v < -0.5 || v > 24.5).map(({ name }) => name)).toEqual([]);
  });
});

describe("extended construction symbols: the colour ends at the line", () => {
  it("paints in the order tints, coloured lines, neutral lines, points", () => {
    const outOfOrder = NAMES.filter((name) => {
      const layers = nodesOf(name).map(layerOf);
      // A coloured point (the result of the tool) sits in layer 1; the neutral points of the tool come last.
      return layers.some((layer, i) => i > 0 && layer < (layers[i - 1] ?? 0) && !(layer === 1 && isDot(nodesOf(name)[i]!)));
    });
    expect(outOfOrder).toEqual([]);
  });

  it("ends every coloured line with a flat cap, the open arrow heads of the coordinate system excepted (their tips are rounded)", () => {
    const arrowHead = /^M[-\d. ]+L[-\d. ]+L[-\d. ]+$/;
    const round = NAMES.flatMap((name) => nodesOf(name).filter((n) => n.s?.stroke === FN && n.a?.strokeLinecap !== "butt").map((n) => ({ name, d: n.a?.d ?? "" })));
    expect(round.filter(({ name, d }) => !(name === "fnCoordSystem" && arrowHead.test(d)))).toEqual([]);
    expect(round.length).toBe(3);
  });
});

describe("extended construction symbols: the accent stays visible", () => {
  it("keeps the function accent at 3:1 against the toolbar, its hover and selected surfaces and the background in all 14 theme and mode pairs", () => {
    const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
    const blocks = [...css.matchAll(/:root\[data-theme="(\w+)"\]\[data-mode="(\w+)"\] \{([\s\S]*?)\n\}/g)];
    expect(blocks.length).toBe(14);
    for (const [, theme, mode, body] of blocks) {
      const token = (name: string): string => body!.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";
      for (const ground of ["surface", "surface-2", "bg", "primary-soft"]) {
        expect(contrastRatio(token("fn"), token(ground)), `${theme} ${mode} accent on ${ground}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("extended construction symbols: the wiring", () => {
  it("gives every method its symbol, and each of the twelve is used by a way (the tangent plane by two)", () => {
    const methods = [...PLANE_METHODS, ...AXIS_METHODS, ...POINT_METHODS];
    expect(Object.keys(DATUM_GLYPH).sort()).toEqual([...methods].sort());
    for (const name of OWN.filter((n) => n !== "fnCoordSystem")) expect(Object.values(DATUM_GLYPH)).toContain(name);
    expect(DATUM_GLYPH.tangent).toBe(DATUM_GLYPH.tangentAngle);
    // Every way but the tangent plane at an angle has a symbol of its own.
    const others = methods.filter((m) => m !== "tangentAngle").map((m) => DATUM_GLYPH[m]);
    expect(new Set(others).size).toBe(others.length);
    for (const glyph of Object.values(DATUM_GLYPH)) expect(glyph in glyphData).toBe(true);
  });

  it("shows the coordinate system with its own symbol", () => {
    expect(COORDINATE_SYSTEM_GLYPH).toBe("fnCoordSystem");
    expect(glyphOfStep({ type: "coordinateSystem" } as unknown as Feature)).toBe("fnCoordSystem");
  });

  it("reads a stored definition by its kind together with the step type: alongPath is a plane's and a point's, each with its own symbol", () => {
    expect(glyphOfDatumKind("constructionPlane", "alongPath")).toBe("fnPlanePath");
    expect(glyphOfDatumKind("constructionPoint", "alongPath")).toBe("fnPointPath");
    expect(glyphOfDatumKind("constructionPlane", "tangentAngle")).toBe("fnPlaneTangent");
    expect(glyphOfDatumKind("constructionPoint", "vertex")).toBe("toolPoint");
    expect(glyphOfDatumKind("constructionPlane", "somethingNew")).toBeNull();
    const step = (type: string, kind: string) => ({ type, definition: { kind } }) as unknown as Feature;
    expect(glyphOfStep(step("constructionPlane", "alongPath"))).toBe("fnPlanePath");
    expect(glyphOfStep(step("constructionPoint", "alongPath"))).toBe("fnPointPath");
    expect(glyphOfStep(step("constructionPoint", "twoCurves"))).toBe("fnPoint2Curves");
    expect(glyphOfStep(step("constructionPoint", "at"))).toBe("fnPointCentre");
    expect(glyphOfStep(step("constructionAxis", "twoPlanes"))).toBe("fnAxis2Planes");
    expect(glyphOfStep(step("constructionAxis", "normalToFace"))).toBe("fnAxisNormal");
    // A kind of a newer document keeps the family symbol of its step type.
    expect(glyphOfStep(step("constructionPlane", "somethingNew"))).toBe(DATUM_GLYPH.offset);
    expect(glyphOfStep(step("constructionPoint", "somethingNew"))).toBe(DATUM_GLYPH.vertex);
  });
});
