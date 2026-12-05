// The symbols of the body-modify tools (push/pull, chamfer, shell, draft, scale, combine, offset face, replace face, split face, split body,
// split silhouette, move/copy, align, remove, recompute all): every name exists, every drawing keeps to the stroke and point scale of
// glyph-scale.ts and uses only theme colours, a coloured stroke or fill ends at the neutral line and never lies on top of it (the layers run
// tints, coloured strokes, neutral strokes, points), and the accent keeps 3:1 against the toolbar, the background and the selected surface in
// all 14 theme and mode pairs.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { bodyGroups, toolbarTools, toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import { buildTimeline, type TimelineText } from "../../../app/src/screens/main/timeline-model.ts";
import { allSteps, glyphOfStep, stepFor } from "../../../app/src/steps/registry.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { glyphData, type GlyphNode } from "../../../app/src/ui/glyph-data.ts";
import { FN, SKETCH_DOT, SKETCH_STROKE } from "../../../app/src/ui/glyph-scale.ts";
import bodyModify from "../../../app/src/ui/glyphs/body-modify.ts";
import { KIND_SAMPLES, sampleStep } from "../../fixtures/kinds/samples.ts";

const set = bodyModify as Readonly<Record<string, readonly GlyphNode[]>>;
const NAMES = Object.keys(set);
const nodesOf = (name: string): readonly GlyphNode[] => {
  const nodes = set[name];
  if (!nodes) throw new Error(`no symbol ${name}`);
  return nodes;
};
const isDot = (n: GlyphNode): boolean => n.t === "circle" && n.a?.strokeWidth === undefined;

/** The paint layer of a node: 0 tint (a filled area without a line), 1 coloured line, 2 neutral line, 3 point. */
function layerOf(n: GlyphNode): number {
  if (isDot(n)) return 3;
  if (n.s?.stroke === "none") return 0;
  return n.s?.stroke === FN ? 1 : 2;
}

describe("body-modify symbols: the set", () => {
  it("has the 15 new symbols, registered in the product's glyph list", () => {
    expect(NAMES.sort()).toEqual(
      ["fnAlign", "fnChamfer", "fnCombine", "fnDraft", "fnMove", "fnOffsetFace", "fnPushPull", "fnRecompute", "fnRemove", "fnReplaceFace", "fnScale", "fnShell", "fnSplitBody", "fnSplitFace", "fnSplitSilhouette"].sort(),
    );
    expect(NAMES.filter((n) => !(n in glyphData))).toEqual([]);
  });

  it("draws every symbol as flat nodes without groups", () => {
    expect(NAMES.filter((n) => nodesOf(n).some((node) => node.c !== undefined))).toEqual([]);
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

  it("gives every symbol an accent part", () => {
    expect(NAMES.filter((name) => !nodesOf(name).some((n) => n.s?.stroke === FN || n.s?.fill === FN))).toEqual([]);
  });
});

describe("body-modify symbols: the colour ends at the line (E125)", () => {
  it("paints in the order tints, coloured lines, neutral lines, points", () => {
    const outOfOrder = NAMES.filter((name) => {
      const layers = nodesOf(name).map(layerOf);
      return layers.some((layer, i) => i > 0 && layer < (layers[i - 1] ?? 0));
    });
    expect(outOfOrder).toEqual([]);
  });

  it("ends every coloured line with a flat cap", () => {
    expect(NAMES.filter((name) => nodesOf(name).some((n) => n.s?.stroke === FN && n.a?.strokeLinecap !== "butt"))).toEqual([]);
  });
});

describe("body-modify symbols: the accent stays visible", () => {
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

// The symbol of each kind and of each command of the group Ändern that has no kind of its own, as the owner chose them (decision E129).
const KIND_GLYPH = {
  fillet: "fnFillet",
  chamfer: "fnChamfer",
  shell: "fnShell",
  draft: "fnDraft",
  scale: "fnScale",
  combine: "fnCombine",
  offsetFace: "fnOffsetFace",
  replaceFace: "fnReplaceFace",
  splitFace: "fnSplitFace",
  splitBody: "fnSplitBody",
  splitSilhouette: "fnSplitSilhouette",
  move: "fnMove",
  align: "fnAlign",
  remove: "fnRemove",
} as const satisfies Partial<Record<Feature["type"], string>>;
const COMMAND_GLYPH = { pressPull: "fnPushPull", delete: "fnRemove", recompute: "fnRecompute" } as const;

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const toolbarContext = { t: german, engineReady: true, commands: { list: [], active: null }, pickingPlane: false, onNewSketch: () => undefined, analysisMenuOpen: false, onAnalysisMenu: () => undefined };
const timelineText: TimelineText = { line: "Linie", construction: "Hilfslinie", rectangle: "Rechteck", circle: "Kreis", shape: (kind, n) => `${kind} ${n}`, constructionNamed: (name) => name, dimension: () => "d", constraint: () => "c" };

describe("body-modify symbols: the wiring", () => {
  const types = Object.keys(KIND_GLYPH) as (keyof typeof KIND_GLYPH)[];

  it("gives every kind its own symbol in its descriptor, and every such symbol exists", () => {
    const glyphs = Object.fromEntries(allSteps().map((d) => [d.type, d.glyph]));
    expect(Object.fromEntries(types.map((type) => [type, glyphs[type]]))).toEqual(KIND_GLYPH);
    for (const glyph of [...Object.values(KIND_GLYPH), ...Object.values(COMMAND_GLYPH)]) expect([glyph, glyph in glyphData]).toEqual([glyph, true]);
    // The neutral placeholder "body" is no kind's symbol.
    expect(types.filter((type) => glyphs[type] === "body")).toEqual([]);
  });

  it("shows the symbol of the kind in the toolbar, as a button or in the menu of the group Ändern, and in the timeline", () => {
    const views = Object.fromEntries(toolViews("body", toolbarContext).map((v) => [v.id, v]));
    const rows = buildTimeline(KIND_SAMPLES.fillet(), [], timelineText);
    expect(rows.find((r) => r.kind === "fillet")?.glyph).toBe("fnFillet");
    for (const type of types) {
      expect([type, views[type]?.glyph, views[type]?.group]).toEqual([type, KIND_GLYPH[type], "modify"]);
      // The timeline row of the sample step of the kind shows the same symbol as the toolbar tool.
      const row = buildTimeline(KIND_SAMPLES[type](), [], timelineText).find((r) => r.featureId === sampleStep(type).id);
      expect([type, row?.glyph]).toEqual([type, KIND_GLYPH[type]]);
      expect([type, glyphOfStep(sampleStep(type))]).toEqual([type, KIND_GLYPH[type]]);
    }
  });

  it("shows Drücken/Ziehen, Löschen and Alle berechnen as tools of the group with their symbols", () => {
    const tools = Object.fromEntries(toolbarTools().map((t) => [t.id, t]));
    // Built tools, each with its own state (Drücken/Ziehen, Löschen and Alle berechnen start their commands).
    for (const [id, glyph] of Object.entries(COMMAND_GLYPH)) expect([id, tools[id]?.glyph, tools[id]?.group, tools[id] !== undefined && "state" in tools[id]]).toEqual([id, glyph, "modify", true]);
  });

  it("shows the same symbol in the group's buttons and in its menu as the tool has, and uses every symbol of the set", () => {
    const modify = bodyGroups(toolbarContext).find((g) => g.id === "modify")!;
    const shown = Object.fromEntries([...modify.buttons, ...modify.menu].map((v) => [v.id, v.glyph]));
    expect(modify.buttons).toHaveLength(4);
    for (const [id, glyph] of [...Object.entries(KIND_GLYPH), ...Object.entries(COMMAND_GLYPH)]) expect([id, shown[id]]).toEqual([id, glyph]);
    // The 14 new symbols and fnFillet are all in the group; none of the 15 drawings is left without a tool.
    expect(NAMES.filter((name) => !Object.values(shown).includes(name as never))).toEqual([]);
  });

  it("shows an offset-face step made by Drücken/Ziehen with the push/pull symbol in the timeline, and every other with the offset-face symbol", () => {
    const step = sampleStep("offsetFace");
    expect(step.tool).toBe("offsetFace");
    expect(glyphOfStep(step)).toBe("fnOffsetFace");
    const pressed = { ...step, tool: "pressPull" } as Feature;
    expect(glyphOfStep(pressed)).toBe("fnPushPull");
    expect(stepFor(pressed).glyph).toBe("fnOffsetFace");
    const doc = KIND_SAMPLES.offsetFace();
    const rows = buildTimeline({ ...doc, timeline: doc.timeline.map((f) => (f.id === step.id ? pressed : f)) }, [], timelineText);
    expect(rows.find((r) => r.featureId === step.id)?.glyph).toBe("fnPushPull");
  });
});
