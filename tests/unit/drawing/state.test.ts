// The states of dimensions, the warnings, what may and may not move, and the limits of a hostile document.
import { describe, expect, it } from "vitest";
import { snapLinePlace } from "../../../app/src/drawing/dimension.ts";
import { rowOffset } from "../../../app/src/drawing/paper.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { readDimension } from "../../../app/src/drawing/state.ts";
import type { DrawingDimension } from "../../../app/src/document/types.ts";
import type { DrawingAnchorResult } from "../../../app/src/engine/generated/protocol.ts";
import type { AnchorAnswers, SheetInput, SheetScene } from "../../../app/src/drawing/types.ts";
import { storedSheet, textsOf, worktopAsShown } from "./sheet-helpers.ts";
import { clashes } from "./scene-geometry.ts";

const { sheet, input } = storedSheet("worktop", "base", worktopAsShown);
const scene = buildScene(input);
const dimension = (value: string): DrawingDimension => sheet.dimensions.find((d) => scene.dimensions.get(d.id)!.text === value)!;

function withAnswer(id: string, change: ((a: AnchorAnswers) => AnchorAnswers) | null): SheetInput {
  const anchors = new Map(input.answers.anchors);
  if (change) anchors.set(id, change(anchors.get(id)!));
  else anchors.delete(id);
  return { ...input, answers: { ...input.answers, anchors } };
}

const marksOf = (s: SheetScene, id: string) => s.marks.filter((m) => m.owner.kind === "dimension" && m.owner.id === id);

function moved(result: DrawingAnchorResult, by: number): DrawingAnchorResult {
  if (result.state !== "ok" || result.shape.kind !== "line") throw new Error("a straight edge");
  const shift = (p: { x: number; y: number; z: number }) => ({ ...p, x: p.x + by });
  return { state: "ok", shape: { kind: "line", start: shift(result.shape.start), end: shift(result.shape.end) } };
}

const round = (diameter: number): DrawingAnchorResult => ({ state: "ok", shape: { kind: "circle", center: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 }, radius: diameter / 2 } });

describe("the state of a dimension", () => {
  const d = dimension("200");

  it("is changed with the new value, and ok as long as nothing else is printed", () => {
    for (const [by, state, value] of [[0.0004, "ok", 200.0004], [25, "changed", 225]] as const) {
      const built = buildScene(withAnswer(d.id, (a) => ({ ...a, b: moved(a.b!, by) })));
      expect(built.dimensions.get(d.id)).toMatchObject({ state, value: expect.closeTo(value, 6) });
      expect(marksOf(built, d.id).some((m) => m.screenOnly)).toBe(false);
      expect(built.warnings.filter((w) => w.kind === "dimensionChanged")).toHaveLength(state === "changed" ? 1 : 0);
    }
    // Nothing is stored: the sheet still says what was accepted.
    expect(d.was).toBe(200);
  });

  /** The built sheet with this dimension changed, and its second edge moved by so much. */
  const built = (own: Partial<DrawingDimension>, by: number, lengthUnit: "mm" | "in" = "mm") => {
    const from = withAnswer(d.id, (a) => ({ ...a, b: moved(a.b!, by) })), settings = { lengthUnit };
    return buildScene({ ...from, format: { settings, decimalComma: true }, sheet: { ...sheet, dimensions: [{ ...d, ...own }] } });
  };

  it("is changed as soon as another number is printed, however little it is", () => {
    // 200 and 200.004: the same with two decimals, another one with three, which a sheet in mm has by itself.
    expect(built({ decimals: 2 }, 0.004).dimensions.get(d.id)).toMatchObject({ state: "ok", text: "200" });
    expect(built({}, 0.004).dimensions.get(d.id)).toMatchObject({ state: "changed", text: "200,004", was: "200" });
    expect(built({ decimals: 6 }, 0.00002).dimensions.get(d.id)).toMatchObject({ state: "changed", text: "200,00002" });
    expect(built({ decimals: 6 }, 0.001, "in").dimensions.get(d.id)).toMatchObject({ state: "changed" });
    // Two decimals as well, right at a border between two numbers.
    expect(built({ decimals: 2, was: 200.004 }, 0.0055).dimensions.get(d.id)).toMatchObject({ state: "changed", text: "200,01", was: "200" });
    // What is further off is changed even when few decimals say the same number; the text of before then says enough to see why.
    expect(built({ decimals: 0 }, 0.3).dimensions.get(d.id)).toMatchObject({ state: "changed", text: "200", was: "200" });
  });

  it("is never changed by the noise of the calculation, also where a number is about to be rounded up", () => {
    for (const decimals of [0, 1, 2, 3, 4, 5, undefined])
      for (const border of [200.5, 200.25, 200.125, 200.05, 200.005, 200.0005, 200.00005, 200.000005])
        for (const noise of [-1e-9, 0, 1e-9, 4e-7, -4e-7]) {
          const was = Number(border.toFixed(6)), own = decimals === undefined ? {} : { decimals };
          expect(built({ ...own, was }, border - 200 + noise).dimensions.get(d.id)!.state, `${border} with ${decimals} decimals, off by ${noise}`).toBe("ok");
        }
    // A size that lies between two millionths was stored as either of them, and one of the two is printed as the next number.
    for (const [decimals, border] of [[0, 200.5], [1, 200.25], [2, 200.125]] as const)
      for (const was of [border, border - 1e-6])
        for (const noise of [-1e-9, 1e-9]) expect(built({ decimals, was: Number(was.toFixed(6)) }, border - 5e-7 - 200 + noise).dimensions.get(d.id)!.state, `${was} with ${decimals} decimals, off by ${noise}`).toBe("ok");
  });

  it("counts a place no more that has another printed number", () => {
    const { b: _b, ...one } = d;
    const reading = (decimals: number, off: number) =>
      readDimension({ ...one, kind: "diameter", was: 8, more: [d.a], decimals }, "top", input.answers.bodies, { a: round(8), more: [round(8 + off)] }, input.format).state;
    expect([reading(2, 0.002), reading(3, 0.002), reading(0, 0.02), reading(3, 1e-9)]).toEqual(["ok", "lost", "lost", "ok"]);
  });

  it.each([
    ["lost", { state: "lost" }],
    ["lost", { state: "split", pieces: 2 }],
    ["unknown", { state: "notBuilt" }],
  ] as const)("is %s for %o: the old value stays on the screen only and nothing else is taken instead", (state, result) => {
    const built = buildScene(withAnswer(d.id, (a) => ({ ...a, b: result as DrawingAnchorResult })));
    expect(built.dimensions.get(d.id)).toMatchObject({ state, value: 200, text: "200" });
    const marks = marksOf(built, d.id);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((m) => m.screenOnly)).toBe(true);
    expect(built.warnings).toContainEqual({ kind: state === "lost" ? "dimensionLost" : "dimensionUnknown", dimension: d.id });
  });

  it("is lost when the body is no longer shown, even while answers are missing", () => {
    const gone = { ...d, a: { kind: "edge", at: { body: "b1" }, edge: "f1" } } as DrawingDimension;
    const built = buildScene({ ...input, sheet: { ...sheet, dimensions: [gone] }, answers: { ...input.answers, anchors: new Map() } });
    expect(built.dimensions.get(d.id)!.state).toBe("lost");
    expect(built.pending).toBe(false);
  });

  it("is pending while an answer is missing, and the sheet with it", () => {
    const built = buildScene(withAnswer(d.id, null));
    expect(built.dimensions.get(d.id)).toMatchObject({ state: "pending", value: 200 });
    expect(built.pending).toBe(true);
    expect(buildScene({ ...input, answers: { ...input.answers, views: new Map() } }).pending).toBe(true);
  });

  it("says what a view could not show", () => {
    const [id, lines] = [...input.answers.views][0]!;
    const views = new Map(input.answers.views).set(id, { ...lines, trust: "none", lines: [], doubts: ["failed" as never], leftOut: [{ entry: 0, reason: "failed" }] });
    const built = buildScene({ ...input, answers: { ...input.answers, views } });
    expect(built.warnings).toContainEqual({ kind: "viewEmpty", view: id, doubts: ["failed"], leftOut: [{ body: "b900", name: "Platte", reason: "failed" }] });
    expect(textsOf(built)).toContain("Diese Ansicht konnte nicht gerechnet werden.");
  });
});

describe("what moves", () => {
  it("leaves every other dimension where it was when one is deleted or added, and says which opening has none", () => {
    const radius = dimension("4× R10");
    const without = buildScene({ ...input, sheet: { ...sheet, dimensions: sheet.dimensions.filter((d) => d.view !== radius.view || !["200", "840", "480", "60", "4× R10"].includes(scene.dimensions.get(d.id)!.text)) } });
    for (const [id] of without.dimensions) expect(marksOf(without, id)).toEqual(marksOf(scene, id));
    expect(without.scale).toEqual(scene.scale);
    expect(without.views).toEqual(scene.views);
    expect(without.warnings.map((w) => w.kind)).toEqual(["openingWithoutDimension"]);

    const extra: DrawingDimension = { ...dimension("2460"), id: "extra", place: { kind: "row", side: "below", row: 2 } };
    const more = buildScene(withAnswerFor({ ...input, sheet: { ...sheet, dimensions: [...sheet.dimensions, extra] } }, "extra", input.answers.anchors.get(dimension("2460").id)!));
    for (const d of sheet.dimensions) expect(marksOf(more, d.id)).toEqual(marksOf(scene, d.id));
    expect(more.warnings.filter((w) => w.kind === "overlap")).toHaveLength(1);
  });

  it("snaps a dragged line to a fixed row or to one other line of its side, and to nothing else", () => {
    const view = { x: 50, y: 50, width: 100, height: 40 };
    const below = (y: number, others: Parameters<typeof snapLinePlace>[3] = []) => snapLinePlace(view, true, { x: 70, y }, others);
    expect(below(90 + rowOffset(1) + 1)).toEqual({ kind: "row", side: "below", row: 1 });
    expect(below(90 + 13.4)).toEqual({ kind: "line", side: "below", offset: 13.4 });
    expect(below(90 + 13.4, [{ kind: "line", side: "below", offset: 12.9 }, { kind: "line", side: "above", offset: 13.4 }])).toEqual({ kind: "line", side: "below", offset: 12.9 });
    expect(snapLinePlace(view, false, { x: 30, y: 70 }, [])).toEqual({ kind: "line", side: "left", offset: 20 });
    expect(snapLinePlace(view, true, { x: 70, y: 49 }, [])).toEqual({ kind: "line", side: "above", offset: 5 });
  });
});

function withAnswerFor(of: SheetInput, id: string, answers: AnchorAnswers): SheetInput {
  return { ...of, answers: { ...of.answers, anchors: new Map(of.answers.anchors).set(id, answers) } };
}

describe("limits", () => {
  it("builds a sheet of 1000 dimensions with 4000 references and full fields in well under a second", () => {
    const radius = dimension("4× R10");
    const long = "Ä".repeat(200);
    const anchors = new Map(input.answers.anchors);
    const answer = input.answers.anchors.get(radius.id)!;
    const dimensions = Array.from({ length: 1000 }, (_, i): DrawingDimension => {
      const id = `h${i}`;
      const more = i < 800 ? radius.more!.slice(0, 3) : undefined;
      anchors.set(id, { a: answer.a, ...(more ? { more: answer.more!.slice(0, 3) } : {}) });
      const { more: _dropped, ...one } = radius;
      return { ...one, id, before: long, after: long, ...(more ? { more } : {}) };
    });
    const hostile: SheetInput = {
      ...input,
      sheet: { ...sheet, dimensions, notes: Array.from({ length: 20 }, () => long), title: { title: long, material: long, edges: long, tolerance: long, name: long, date: long } },
      answers: { ...input.answers, anchors },
    };
    const start = performance.now();
    const built = buildScene(hostile);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(built.dimensions.size).toBe(1000);
    expect(built.warnings.filter((w) => w.kind === "overlap").length).toBeLessThanOrEqual(100);
    expect(built.marks.length).toBeGreaterThan(3000);
  });

  it("stays clean without a limit broken", () => {
    expect(clashes(scene)).toEqual([]);
  });
});
