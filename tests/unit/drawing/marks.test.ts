// Centre marks, the word at the arrow for the grain, and the names of cut-outs.
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import { chainDash, clearOf, crossRuns, trimToRuns, type Run } from "../../../app/src/drawing/centre.ts";
import { openingNamer, stepNamePatterns, automaticName } from "../../../app/src/drawing/names.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { SceneStroke, SheetInput, SheetScene, ViewLine } from "../../../app/src/drawing/types.ts";
import { catalogueOf, loadCatalogue } from "../../../app/src/i18n/core.ts";
import { languages } from "../../../app/src/i18n/registry.ts";
import { centreSegments, clashes, outsideFrame } from "./scene-geometry.ts";
import { WORKTOP_NAMES, namerOf, storedSheet, textsOf, words, worktopAsShown } from "./sheet-helpers.ts";

/** The centre lines of one view, by their direction. */
function centreLines(scene: SheetScene, view: string): { level: SceneStroke[]; upright: SceneStroke[] } {
  const own = scene.marks.filter((m): m is SceneStroke => {
    if (m.kind !== "stroke" || m.owner.kind !== "view" || m.owner.id !== view || m.width !== 0.25 || m.curves.length !== 1) return false;
    const c = m.curves[0]!;
    return c.kind === "line" && (Math.abs(c.start.x - c.end.x) < 1e-6 || Math.abs(c.start.y - c.end.y) < 1e-6);
  });
  const isLevel = (m: SceneStroke) => m.curves[0]!.kind === "line" && Math.abs(m.curves[0]!.start.y - m.curves[0]!.end.y) < 1e-6;
  return { level: own.filter(isLevel), upright: own.filter((m) => !isLevel(m)) };
}

const viewId = (input: SheetInput, kind: string): string => input.sheet.views.find((v) => v.kind === kind)!.id;

describe("centre marks", () => {
  it("crosses every full circle seen face-on once, a counterbore and its hole as one", () => {
    const { input } = storedSheet("bracket");
    const scene = buildScene(input);
    const { level, upright } = centreLines(scene, viewId(input, "top"));
    // Two counterbored holes above each other: a cross each, not one for the hole and another for the counterbore.
    expect([level.length, upright.length]).toEqual([2, 2]);
    expect(clashes(scene)).toEqual([]);
    expect(outsideFrame(scene)).toEqual([]);
  });

  it("draws a centre line along a hole that is seen from the side, only where both of its sides are shown", () => {
    const { input } = storedSheet("bracket");
    const front = viewId(input, "front");
    const lines = centreLines(buildScene(input), front);
    expect(lines.level.length + lines.upright.length).toBeGreaterThan(0);
    const views = input.sheet.views.map((v) => {
      const { hidden: _, ...rest } = v;
      return v.id === front ? rest : v;
    });
    const without = { ...input, sheet: { ...input.sheet, views } };
    const fewer = centreLines(buildScene(without), front);
    expect(fewer.level.length + fewer.upright.length).toBeLessThan(lines.level.length + lines.upright.length);
  });

  it("takes a circle that is cut into arcs as one, and half a circle drawn twice as half", () => {
    const { input } = storedSheet("small-table");
    const top = viewId(input, "top");
    const box = input.answers.views.get(top)!.box!;
    const centre = { x: (box.minU + box.maxU) / 2, y: (box.minV + box.maxV) / 2 };
    const half = (from: number, visible: boolean): ViewLine => {
      const at = (turn: number) => ({ x: centre.x + 40 * Math.cos(turn), y: centre.y + 40 * Math.sin(turn) });
      return { curve: { kind: "arc", center: centre, radius: 40, start: at(from), end: at(from + Math.PI) }, class: "sharp", visible, entry: 0, name: `a${from}${visible}` };
    };
    const count = (lines: ViewLine[]) => {
      const views = new Map(input.answers.views);
      views.set(top, { ...views.get(top)!, lines });
      const found = centreLines(buildScene({ ...input, sheet: { ...input.sheet, dimensions: [], views: input.sheet.views.map((v) => ({ ...v, hidden: true })) }, answers: { ...input.answers, views } }), top);
      return found.level.length + found.upright.length;
    };
    expect(count([half(0, true), half(Math.PI, true)])).toBe(2);
    expect(count([half(0, true), half(0, false)])).toBe(0);
  });

  it("leaves out a circle that would only be a blot, and draws a short cross full", () => {
    expect(crossRuns({ x: 0, y: 0 }, 0.5)).toEqual([]);
    expect(crossRuns({ x: 0, y: 0 }, 1)).toHaveLength(2);
    expect(chainDash(8)).toBeUndefined();
  });

  it.each([11, 24, 60, 137, 500])("begins, ends and has its middle in a long dash (%d mm)", (length) => {
    const [long, gap, dot] = chainDash(length)!;
    const period = long! + 2 * gap! + dot!;
    const periods = (length - long!) / period;
    expect(periods).toBeCloseTo(Math.round(periods), 2);
    expect(Math.round(periods) % 2).toBe(0);
    expect(long).toBeGreaterThan(2);
    expect(long).toBeLessThan(12);
  });

  it("makes way for a text and lets an extension line go on where it ends", () => {
    const run: Run = { horizontal: false, at: 50, from: 20, to: 60 };
    expect(clearOf([run], [{ x: 45, y: 30, width: 10, height: 4 }])).toEqual([
      { ...run, to: 29.4 },
      { ...run, from: 34.6 },
    ]);
    expect(trimToRuns([{ x: 50, y: 22 }, { x: 50, y: 80 }], [run])).toEqual([
      [{ x: 50, y: 60 }, { x: 50, y: 80 }],
    ]);
    expect(trimToRuns([{ x: 52, y: 22 }, { x: 52, y: 80 }], [run])).toEqual([[{ x: 52, y: 22 }, { x: 52, y: 80 }]]);
  });

  it("never lies under an extension line", () => {
    for (const [model, way] of [["worktop", "base"], ["bracket", "base"], ["bracket", "chain"]] as const) {
      const scene = buildScene(storedSheet(model, way).input);
      expect(clashes(scene)).toEqual([]);
      for (const [p, q] of centreSegments(scene)) expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });
});

describe("the word at the arrow for the grain", () => {
  const { input } = storedSheet("worktop", "base", worktopAsShown);
  const wordsOn = (scene: SheetScene) => textsOf(scene).filter((t) => t === "Dekor").length;

  it("stands at the arrow", () => {
    const scene = buildScene(input);
    expect(wordsOn(scene)).toBe(1);
    expect(clashes(scene)).toEqual([]);
  });

  it("is the arrow alone without a word, and where the word has no room", () => {
    const { grainArrow: _, ...rest } = words;
    expect(wordsOn(buildScene({ ...input, words: rest }))).toBe(0);
    const long = "Laufrichtung ".repeat(30);
    expect(textsOf(buildScene({ ...input, words: { ...words, grainArrow: long } }))).not.toContain(long);
  });
});

const step = (id: string, type: string, name: string, more: object = {}): Feature => ({ id, type, name, component: "root", ...more }) as unknown as Feature;

describe("the names of cut-outs", () => {
  const catalogue = async () => {
    await Promise.all(languages.map(loadCatalogue));
    return languages.map(catalogueOf);
  };

  it("knows the automatic names of every language", async () => {
    const catalogues = await catalogue();
    const automatic = automaticName(stepNamePatterns(catalogues));
    for (const messages of catalogues) {
      const { sketch, extrude } = messages.model.names;
      for (const pattern of [sketch, extrude, messages.steps.hole.defaultName]) expect(automatic(pattern.replace("{n}", "12"), "f9")).toBe(true);
    }
    for (const name of ["Extrusion3", "Extrusion 3", "extrude12", "Skizze2 4", "f4", "f12"]) expect(automatic(name, "f4")).toBe(true);
    for (const name of ["Spüle", "Spüle 2", "Kochfeld", "Extrusion Spüle", "Bohrbild"]) expect(automatic(name, "f4")).toBe(false);
  });

  const cut = (name: string) => step("f4", "extrude", name, { operation: "cut", profile: { sketch: "f3", region: "r" } });
  const opening = { face: "f2:end", edges: ["f4:end:l210", "f5:edge:f2:end|f5:fillet:f4:lateral:p201"] };
  const plate = step("f2", "extrude", "Platte", { operation: "newBody" });
  const rounding = step("f5", "fillet", "Ecken");
  const named = async (timeline: Feature[], at = opening) => openingNamer(timeline, await catalogue())(at);

  it("does not take the name of the sketch for holes: it holds the points of many", async () => {
    const pattern = step("f3", "sketch", "Bohrbild");
    const hole = (name: string) => step("f4", "hole", name, { placement: { kind: "points", points: [{ sketch: "f3", point: "p1" }] } });
    expect(await named([plate, pattern, hole("Bohrung1"), rounding])).toBeUndefined();
    expect(await named([plate, pattern, hole("Kabel"), rounding])).toBe("Kabel");
  });

  it("takes the name of the step that cut, else that of its sketch, and never an automatic one", async () => {
    const sketch = step("f3", "sketch", "Becken");
    expect(await named([plate, sketch, cut("Spüle"), rounding])).toBe("Spüle");
    expect(await named([plate, sketch, cut("Extrusion2"), rounding])).toBe("Becken");
    expect(await named([plate, step("f3", "sketch", "Skizze2"), cut("Extrusion2"), rounding])).toBeUndefined();
  });

  it("names nothing that is part of the outline, or that two cuts share", async () => {
    const sketch = step("f3", "sketch", "Becken");
    expect(await named([plate, sketch], { face: "f2:end", edges: ["f2:end:l1"] })).toBeUndefined();
    const second = step("f6", "extrude", "Ablauf", { operation: "cut" });
    expect(await named([plate, sketch, cut("Spüle"), second], { face: "f2:end", edges: ["f4:end:l1", "f6:end:l2"] })).toBeUndefined();
  });

  it("writes the names in the middle of the cut-outs of the worktop, and in the table", () => {
    for (const way of ["base", "table"] as const) {
      const { input } = storedSheet("worktop", way, worktopAsShown);
      const scene = buildScene({ ...input, openingName: namerOf("worktop", WORKTOP_NAMES) });
      expect(textsOf(scene).filter((t) => t === "Spüle" || t === "Kochfeld").sort()).toEqual(["Kochfeld", "Spüle"]);
      expect(scene.marks.filter((m) => m.kind === "text" && m.text === "Spüle").map((m) => m.owner.kind)).toEqual([way === "table" ? "table" : "view"]);
      expect(clashes(scene)).toEqual([]);
      expect(outsideFrame(scene)).toEqual([]);
    }
  });

  it("leaves a name out that does not fit", () => {
    const { input } = storedSheet("worktop", "base", worktopAsShown);
    const long = "Spüle aus Edelstahl mit zwei Becken und Abtropffläche";
    expect(textsOf(buildScene({ ...input, openingName: () => long }))).not.toContain(long);
  });
});
