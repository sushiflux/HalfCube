// The symbols of the body and datum tools (revolve, loft, sweep, thicken, rib, web, emboss, hole, thread, box, cylinder, sphere, torus, coil, pipe,
// the three patterns, the mirror, the construction planes and axes, project and intersect, plus the construction point of the sketch set): all names
// exist and are wired to their tools, every drawing keeps to the stroke and point scale of glyph-scale.ts and uses only theme colours, a
// coloured stroke or fill ends at the neutral line and never lies on top of it (the layers run tints, coloured strokes, neutral strokes, points),
// no body-making kind is left with the neutral placeholder symbol, and the accent keeps 3:1 against the toolbar, the background and the
// selected surface in all 14 theme and mode pairs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { glyphOfStep, allSteps, stepFor } from "../../../app/src/steps/registry.ts";
import { toolbarTools } from "../../../app/src/screens/main/toolbar-registry.ts";
import { PATTERN_GLYPH } from "../../../app/src/steps/pattern/glyphs.ts";
import { DATUM_GLYPH } from "../../../app/src/steps/construction-common/glyphs.ts";
import { AXIS_METHODS, BASE_AXIS_METHODS, BASE_PLANE_METHODS, BASE_POINT_METHODS, PLANE_METHODS, POINT_METHODS } from "../../../app/src/steps/construction-common/methods.ts";
import constructionTools from "../../../app/src/screens/main/toolbar/construction.ts";
import projectTool from "../../../app/src/screens/sketch/project/tools/project.ts";
import intersectTool from "../../../app/src/screens/sketch/project/tools/intersect.ts";
import type { Feature } from "../../../app/src/document/types.ts";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { FN, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import bodyCreate from "../../../app/src/ui/glyphs/body-create.ts";
import construction from "../../../app/src/ui/glyphs/construction.ts";
import sketchCreate from "../../../app/src/ui/glyphs/sketch-create.ts";
import { KIND_SAMPLES, sampleStep } from "../../fixtures/kinds/samples.ts";

const bodySet = bodyCreate as Readonly<Record<string, readonly GlyphNode[]>>;
const constructionSet = construction as Readonly<Record<string, readonly GlyphNode[]>>;
const sets: Readonly<Record<string, readonly GlyphNode[]>> = { ...bodySet, ...constructionSet };
const NAMES = Object.keys(sets);
/** All 29 tool symbols of the package: the 28 of the two new sets plus the sketch point the construction point reuses. */
const ALL_TOOL_SYMBOLS = [...NAMES, "toolPoint"];

const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = name === "toolPoint" ? (sketchCreate as Readonly<Record<string, readonly GlyphNode[]>>).toolPoint : sets[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;
const isColoured = (n: GlyphNode): boolean => n.s?.stroke === FN || n.s?.fill === FN;

/** The paint layer of a node: 0 tint (a filled area without a line), 1 coloured line, 2 neutral line, 3 point. */
function layerOf(n: GlyphNode): number {
  if (isDot(n)) return 3;
  if (n.s?.stroke === "none") return 0;
  return n.s?.stroke === FN ? 1 : 2;
}

describe("body and datum symbols: the sets", () => {
  it("has the 28 symbols the package draws, in two sets, registered in the product's list", () => {
    expect(Object.keys(bodySet).sort()).toEqual(
      [
        "fnBox",
        "fnCoil",
        "fnCylinder",
        "fnEmboss",
        "fnHole",
        "fnLoft",
        "fnMirror",
        "fnPatternCirc",
        "fnPatternPath",
        "fnPatternRect",
        "fnPipe",
        "fnRevolve",
        "fnRib",
        "fnSphere",
        "fnSweep",
        "fnThicken",
        "fnThread",
        "fnTorus",
        "fnWeb",
      ].sort(),
    );
    expect(Object.keys(constructionSet).sort()).toEqual(["fnAxis2Pt", "fnAxisCyl", "fnAxisEdge", "fnIntersect", "fnPlane3Pt", "fnPlaneAngle", "fnPlaneMid", "fnPlaneOffset", "fnProject"].sort());
    expect(ALL_TOOL_SYMBOLS.length).toBe(29);
    expect(ALL_TOOL_SYMBOLS.filter((n) => !(n in glyphData))).toEqual([]);
  });

  it("draws every symbol as flat nodes without groups", () => {
    expect(ALL_TOOL_SYMBOLS.filter((n) => nodesOf(n).some((node) => node.c !== undefined))).toEqual([]);
  });

  it("uses only theme colours, the function accent and the text colour, and fixed opacities", () => {
    const ok = /^(none|currentColor|var\(--c-fn,currentColor\)|\d(\.\d+)?)$/;
    const bad = NAMES.flatMap((name) => nodesOf(name).flatMap((n) => Object.values(n.s ?? {}).filter((v) => !ok.test(String(v))).map((v) => `${name} ${String(v)}`)));
    expect(bad).toEqual([]);
    const attrColours = NAMES.flatMap((name) => nodesOf(name).filter((n) => n.a && ("fill" in n.a || "stroke" in n.a)).map(() => name));
    expect(attrColours).toEqual([]);
  });

  it("uses only the stroke and point scale of glyph-scale.ts, with no width of its own", () => {
    const strokes = new Set<number>(Object.values(SKETCH_STROKE));
    const dots = new Set<number>(Object.values(SKETCH_DOT));
    const nodes = ALL_TOOL_SYMBOLS.flatMap((name) => nodesOf(name).map((node) => ({ name, node })));
    const badStroke = nodes.filter(({ node }) => node.a?.strokeWidth !== undefined && !strokes.has(Number(node.a.strokeWidth)));
    expect(badStroke.map(({ name, node }) => `${name} ${node.a?.strokeWidth}`)).toEqual([]);
    const badDot = nodes.filter(({ node }) => isDot(node) && !dots.has(Number(node.a?.r)));
    expect(badDot.map(({ name, node }) => `${name} ${node.a?.r}`)).toEqual([]);
  });

  it("draws every outline with fill none (a neutral outline may carry a faint tint of the text colour) and every filled area without a line", () => {
    // The accent outlines are never filled; the one filled outline is the neutral frame of the web, tinted by 7 %.
    const tinted = (n: GlyphNode): boolean => n.s?.stroke === "currentColor" && n.s.fill === "currentColor" && Number(n.s.fillOpacity) <= 0.1;
    const wrong = NAMES.flatMap((name) =>
      nodesOf(name)
        .filter((node) => {
          if (isDot(node)) return node.s?.stroke !== "none";
          if (node.a?.strokeWidth !== undefined) return node.s?.fill !== "none" && !tinted(node);
          return node.s?.stroke !== "none";
        })
        .map(() => name),
    );
    expect(wrong).toEqual([]);
    const tintedOutlines = NAMES.filter((name) => nodesOf(name).some((n) => n.a?.strokeWidth !== undefined && n.s?.fill !== "none"));
    expect(tintedOutlines).toEqual(["fnWeb"]);
  });
});

describe("body and datum symbols: the colour ends at the line (E125)", () => {
  it("paints in the order tints, coloured lines, neutral lines, points, so no colour lies on a black line", () => {
    // The sketch point of the construction point is the one exception: its accent dot is the point itself and sits on the neutral cross.
    const outOfOrder = NAMES.filter((name) => {
      const layers = nodesOf(name).map(layerOf);
      return layers.some((layer, i) => i > 0 && layer < (layers[i - 1] ?? 0));
    });
    expect(outOfOrder).toEqual([]);
    const point = nodesOf("toolPoint").map(layerOf);
    expect(point.some((layer, i) => i > 0 && layer < (point[i - 1] ?? 0))).toBe(false);
  });

  it("ends every coloured line with a flat cap, so it stops at the neutral line instead of reaching over it", () => {
    const rounded = NAMES.flatMap((name) => nodesOf(name).filter((n) => n.s?.stroke === FN && n.a?.strokeLinecap !== "butt").map(() => name));
    expect(rounded).toEqual([]);
  });

  it("keeps the revolve's profile face and its edge under the body's outlines (the one drawing that was re-ordered)", () => {
    const nodes = nodesOf("fnRevolve");
    const firstNeutralLine = nodes.findIndex((n) => layerOf(n) === 2);
    const lastColoured = nodes.map((n, i) => (isColoured(n) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    expect(firstNeutralLine).toBeGreaterThan(lastColoured);
    // The axis is the last node: the finest dashed neutral line.
    const axis = nodes[nodes.length - 1];
    expect(axis?.a?.strokeWidth).toBe(String(SKETCH_STROKE.help));
    expect(axis?.a?.strokeDasharray).toBeDefined();
  });

  it("gives every symbol its colour, and a neutral part wherever the tool works on something that stays", () => {
    // What the tool makes is in the accent; what it works on or what stays is neutral. A new body (box, cylinder, sphere, torus, coil, pipe) is
    // made entirely by the tool, so it is accent alone.
    const accentOnly = ["fnBox", "fnCoil", "fnCylinder", "fnPipe", "fnSphere", "fnTorus"];
    for (const name of ALL_TOOL_SYMBOLS) expect([name, nodesOf(name).some(isColoured)]).toEqual([name, true]);
    expect(ALL_TOOL_SYMBOLS.filter((name) => !nodesOf(name).some((n) => !isColoured(n))).sort()).toEqual(accentOnly);
  });
});

describe("body and datum symbols: the three symbols of the last round (E128)", () => {
  const layerRuns = (name: string): number[] => nodesOf(name).map(layerOf);
  const strokesOf = (name: string, colour: string): GlyphNode[] => nodesOf(name).filter((n) => !isDot(n) && n.s?.stroke === colour);
  const width = (n: GlyphNode): number => Number(n.a?.strokeWidth);

  it("draws no point in them: none of the three has a meaning that sits on a point", () => {
    for (const name of ["fnSweep", "fnThicken", "fnPatternCirc"]) expect([name, nodesOf(name).filter(isDot).length]).toEqual([name, 0]);
    // The only symbols of the package with points: the plane through three points, the axis through two points and the construction point.
    expect(ALL_TOOL_SYMBOLS.filter((name) => nodesOf(name).some(isDot)).sort()).toEqual(["fnAxis2Pt", "fnPlane3Pt", "toolPoint"]);
  });

  it("draws the circular pattern as five circles on a pitch circle: the top one neutral as the original, four copies in the accent, no hub", () => {
    const nodes = nodesOf("fnPatternCirc");
    // One neutral tint and four accent tints, one accent outline for each copy, the original's neutral outline, and the pitch circle in pieces.
    expect(nodes.filter((n) => layerOf(n) === 0 && !isColoured(n)).length).toBe(1);
    expect(nodes.filter((n) => layerOf(n) === 0 && isColoured(n)).length).toBe(4);
    expect(strokesOf("fnPatternCirc", FN).length).toBe(4);
    const neutral = strokesOf("fnPatternCirc", "currentColor");
    expect(neutral.length).toBe(6);
    // The original's outline is a closed circle, the five pieces of the pitch circle lie between the circles and are open arcs with flat ends.
    const closed = neutral.filter((n) => /Z$/.test(n.a?.d ?? ""));
    expect(closed.length).toBe(1);
    const pieces = neutral.filter((n) => !/Z$/.test(n.a?.d ?? ""));
    expect(pieces.length).toBe(5);
    for (const piece of pieces) {
      expect(piece.a?.strokeLinecap).toBe("butt");
      expect(width(piece)).toBe(SKETCH_STROKE.given);
    }
  });

  it("ends the pitch circle at the outlines of the circles it meets: no piece starts or ends inside a circle", () => {
    // The circles stand on a circle of radius 6.6 around (12, 12), each of radius 2.35 (plus half its own stroke); a piece's end lies outside
    // every circle, at the outer edge of its outline.
    const centre = (i: number): [number, number] => [12 + 6.6 * Math.cos(((-90 + i * 72) * Math.PI) / 180), 12 + 6.6 * Math.sin(((-90 + i * 72) * Math.PI) / 180)];
    const pieces = strokesOf("fnPatternCirc", "currentColor").filter((n) => !/Z$/.test(n.a?.d ?? ""));
    for (const piece of pieces) {
      const values = (piece.a?.d?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const ends = [values.slice(0, 2), values.slice(-2)] as [number, number][];
      for (const [x, y] of ends) {
        const nearest = Math.min(...[0, 1, 2, 3, 4].map((i) => Math.hypot(x - centre(i)[0], y - centre(i)[1])));
        expect(nearest).toBeGreaterThanOrEqual(2.35);
      }
    }
  });

  it("draws the thickness as a cut solid: accent hatching in the band between the accent outline and the neutral surface line, the surface unhatched", () => {
    const nodes = nodesOf("fnThicken");
    const accent = strokesOf("fnThicken", FN);
    const outline = accent.filter((n) => width(n) === SKETCH_STROKE.made);
    const hatching = accent.filter((n) => width(n) === SKETCH_STROKE.help);
    expect(outline.length).toBe(1);
    expect(hatching.length).toBeGreaterThanOrEqual(6);
    expect(hatching.length + outline.length).toBe(accent.length);
    // Each hatch line is one straight line at the same slant, and every one ends flat.
    for (const line of hatching) {
      expect(line.a?.d).toMatch(/^M[-\d. ]+L[-\d. ]+$/);
      expect(line.a?.strokeLinecap).toBe("butt");
    }
    // The surface is the one neutral line and is painted last; nothing neutral is hatched.
    const neutral = strokesOf("fnThicken", "currentColor");
    expect(neutral.length).toBe(1);
    expect(width(neutral[0]!)).toBe(SKETCH_STROKE.given);
    expect(nodes[nodes.length - 1]).toBe(neutral[0]);
    // The tint of the thickness is the only filled area, in the accent.
    expect(nodes.filter((n) => layerOf(n) === 0).map((n) => n.s?.fill)).toEqual([FN]);
  });

  it("draws the sweep as the profile on its way: the profile neutral on top of the body, the path ahead of it as the finest line", () => {
    const nodes = nodesOf("fnSweep");
    // The profile face is the only neutral area and has its own neutral outline; the body behind it is accent tints and accent edges.
    expect(nodes.filter((n) => layerOf(n) === 0 && !isColoured(n)).length).toBe(1);
    expect(nodes.filter((n) => layerOf(n) === 0 && isColoured(n)).length).toBe(3);
    const neutral = strokesOf("fnSweep", "currentColor");
    expect(neutral.map(width)).toEqual([SKETCH_STROKE.given, SKETCH_STROKE.help]);
    expect(strokesOf("fnSweep", FN).every((n) => width(n) === SKETCH_STROKE.made)).toBe(true);
    // The path is the last node and runs on past the profile, with an arrowhead (three points on one stroke).
    const path = nodes[nodes.length - 1];
    expect(path?.s?.stroke).toBe("currentColor");
    expect(path?.a?.d).toMatch(/^M[-\d. ]+L[-\d. ]+/);
    expect(layerRuns("fnSweep").at(-1)).toBe(2);
  });
});

describe("body and datum symbols: the accent stays visible", () => {
  it("keeps the function accent at 3:1 against the toolbar, the background and the selected surface in all 14 theme and mode pairs", () => {
    const css = readFileSync(join(import.meta.dirname, "../../../app/src/theme/themes.generated.css"), "utf8");
    const blocks = [...css.matchAll(/:root\[data-theme="(\w+)"\]\[data-mode="(\w+)"\] \{([\s\S]*?)\n\}/g)];
    expect(blocks.length).toBe(14);
    for (const [, theme, mode, body] of blocks) {
      const token = (name: string): string => body!.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? "";
      for (const ground of ["surface", "bg", "primary-soft"]) {
        expect(contrastRatio(token("fn"), token(ground)), `${theme} ${mode} accent on ${ground}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("body and datum symbols: the wiring", () => {
  it("shows the kinds' own symbols in their descriptors, in the toolbar menu and the timeline", () => {
    const glyphs = Object.fromEntries(allSteps().map((d) => [d.type, d.glyph]));
    expect(glyphs).toMatchObject({
      box: "fnBox",
      cylinder: "fnCylinder",
      sphere: "fnSphere",
      torus: "fnTorus",
      rib: "fnRib",
      web: "fnWeb",
      emboss: "fnEmboss",
      thread: "fnThread",
      loft: "fnLoft",
      mirror: "fnMirror",
      revolve: "fnRevolve",
      hole: "fnHole",
      coil: "fnCoil",
      pipe: "fnPipe",
      sweep: "fnSweep",
      thicken: "fnThicken",
      pattern: "fnPatternRect",
      constructionPlane: "fnPlaneOffset",
      constructionAxis: "fnAxisCyl",
      constructionPoint: "toolPoint",
    });
    for (const [type, glyph] of Object.entries(glyphs)) expect([type, glyph in glyphData]).toEqual([type, true]);
  });

  it("leaves no body-making kind with the neutral placeholder symbol, whatever way the step is shown", () => {
    // The kinds' own symbols, the symbols of the pattern layouts and of the datum methods: none is the neutral "body".
    expect(allSteps().filter((d) => d.glyph === "body").map((d) => d.type)).toEqual([]);
    expect((Object.values(PATTERN_GLYPH) as string[]).filter((g) => g === "body")).toEqual([]);
    expect((Object.values(DATUM_GLYPH) as string[]).filter((g) => g === "body")).toEqual([]);
  });

  it("gives the sweep, the thickening and the pattern their entry in the menu of the group Erstellen, with their own symbols", () => {
    const tools = Object.fromEntries(toolbarTools().map((t) => [t.id, t]));
    expect(tools.sweep?.glyph).toBe("fnSweep");
    expect(tools.thicken?.glyph).toBe("fnThicken");
    // The pattern is one entry for all three layouts (the dialog chooses the layout); it carries the symbol of the layout a new pattern starts with.
    expect(tools.pattern?.glyph).toBe("fnPatternRect");
    for (const id of ["sweep", "thicken", "pattern"]) expect([id, tools[id]?.group]).toEqual([id, "create"]);
    expect(toolbarTools().filter((t) => t.id.startsWith("pattern")).map((t) => t.id)).toEqual(["pattern"]);
  });

  it("shows a pattern step with the symbol of its layout: rows, around an axis, along a path", () => {
    expect(PATTERN_GLYPH).toEqual({ rectangular: "fnPatternRect", circular: "fnPatternCirc", path: "fnPatternPath" });
    expect(new Set(Object.values(PATTERN_GLYPH)).size).toBe(3);
    const pattern = sampleStep("pattern");
    expect(glyphOfStep(pattern)).toBe(PATTERN_GLYPH[pattern.layout]);
    for (const layout of ["rectangular", "circular", "path"] as const) {
      const step = { ...pattern, layout } as Feature;
      expect([layout, glyphOfStep(step)]).toEqual([layout, PATTERN_GLYPH[layout]]);
    }
  });

  it("names a symbol for every method of the construction tools, one each for the ways of package 4n and its own for every extended way, with the construction point at a corner reusing the sketch point", () => {
    const methods = [...PLANE_METHODS, ...AXIS_METHODS, ...POINT_METHODS];
    expect(Object.keys(DATUM_GLYPH).sort()).toEqual([...methods].sort());
    const base = [...BASE_PLANE_METHODS, ...BASE_AXIS_METHODS, ...BASE_POINT_METHODS];
    expect(Object.fromEntries(base.map((m) => [m, DATUM_GLYPH[m]]))).toEqual({
      offset: "fnPlaneOffset",
      angle: "fnPlaneAngle",
      midplane: "fnPlaneMid",
      threePoints: "fnPlane3Pt",
      faceAxis: "fnAxisCyl",
      edge: "fnAxisEdge",
      twoPoints: "fnAxis2Pt",
      vertex: "toolPoint",
    });
    expect(new Set(base.map((m) => DATUM_GLYPH[m])).size).toBe(base.length);
    // The extended ways have their own symbols (glyphs/construction-more.ts, tested in glyphs-construction-more.test.ts): the tangent plane shares one for both ways.
    const extended = [...PLANE_METHODS, ...AXIS_METHODS, ...POINT_METHODS].filter((m) => !(base as readonly string[]).includes(m));
    expect(Object.fromEntries(extended.map((m) => [m, DATUM_GLYPH[m]]))).toEqual({
      tangent: "fnPlaneTangent",
      tangentAngle: "fnPlaneTangent",
      normalToCurve: "fnPlaneNormal",
      twoLines: "fnPlane2Lines",
      planeAlongPath: "fnPlanePath",
      normalToFace: "fnAxisNormal",
      twoPlanes: "fnAxis2Planes",
      at: "fnPointCentre",
      twoCurves: "fnPoint2Curves",
      threePlanes: "fnPoint3Planes",
      curvePlane: "fnPointCurvePlane",
      pointAlongPath: "fnPointPath",
    });
    // A tool shows its method's symbol (the extended ways are not offered yet, so they have no tool: see construction-block6.test.ts).
    const tools = Object.fromEntries((constructionTools as readonly { id: string; glyph: string }[]).map((t) => [t.id, t.glyph]));
    for (const method of base) {
      const id = Object.keys(tools).find((key) => key.endsWith(`-${method}`));
      expect([method, id ? tools[id] : undefined]).toEqual([method, DATUM_GLYPH[method]]);
    }
  });

  it("shows a datum step in the timeline with the symbol of its method, every method of a plane and of an axis", () => {
    const plane = sampleStep("constructionPlane");
    const axis = sampleStep("constructionAxis");
    expect(glyphOfStep(plane)).toBe("fnPlaneOffset");
    expect(glyphOfStep(axis)).toBe("fnAxisEdge");
    for (const method of PLANE_METHODS) {
      const step = { ...plane, definition: { ...plane.definition, kind: method } } as unknown as Feature;
      expect([method, glyphOfStep(step)]).toEqual([method, DATUM_GLYPH[method]]);
    }
    for (const method of AXIS_METHODS) {
      const step = { ...axis, definition: { ...axis.definition, kind: method } } as unknown as Feature;
      expect([method, glyphOfStep(step)]).toEqual([method, DATUM_GLYPH[method]]);
    }
    expect(glyphOfStep(sampleStep("constructionPoint"))).toBe("toolPoint");
  });

  it("leaves every other kind with its descriptor's symbol", () => {
    for (const type of Object.keys(KIND_SAMPLES) as Feature["type"][]) {
      const step = sampleStep(type);
      if (stepFor(step).glyphOf) continue;
      expect([type, glyphOfStep(step)]).toEqual([type, stepFor(step).glyph]);
    }
  });

  it("gives the two sketch tools Projizieren and Schnittmenge their own symbols", () => {
    expect(projectTool.glyph).toBe("fnProject");
    expect(intersectTool.glyph).toBe("fnIntersect");
  });
});
