// The shape "text" (model/sketch-shapes/text.ts): a line of text made through the sketch editor and through the command sketch.text.add. It is
// checked against the rules of the protocol for a text (what the engine refuses when it reads the sketch): at least one outline, every outline
// starting with code 0, advance and height above 0, finite numbers within the model extent, an anchor that differs from the direction point;
// and against what the app adds: only the fonts of the program, a weight from 100 to 900, a height that is a plain length in mm.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CommandRegistry, CommandWorkspace } from "../../../app/src/commands/index.ts";
import { defineShapeCommands } from "../../../app/src/commands/builtin-sketch.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData, SketchText } from "../../../app/src/document/types.ts";
import { MAX_MODEL_EXTENT_MM } from "../../../app/src/engine/generated/protocol.ts";
import { contourProblem, forgetFonts, textOutline } from "../../../app/src/fonts/outline.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import textShape, { type TextShapeInput } from "../../../app/src/model/sketch-shapes/text.ts";
import { shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { solveLink } from "../model/solve-link.ts";
import { FakeEditor } from "./fakes.ts";
import { setup } from "../commands/helpers.ts";

beforeAll(() => registerShippedFonts());

const mm = (value: number) => ({ value, unit: "mm" as const });
const base = (over: Partial<TextShapeInput> = {}): TextShapeInput => ({ anchor: { x: 5, y: 7 }, text: "Hallo", font: "Geist", weight: 400, height: mm(10), ...over });

async function open() {
  const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
  const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
  const sketch = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
  const add = (input: TextShapeInput) => editor.addShape("text", input);
  return { store, editor, sketch, add };
}

let s: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  s = await open();
});

const point = (sketch: SketchData, id: string) => sketch.points.find((p) => p.id === id)!;
const only = (sketch: SketchData): SketchText => {
  expect(sketch.texts).toHaveLength(1);
  return sketch.texts![0]!;
};

describe("a text made through the editor", () => {
  it("is registered as the shape text and records the step of its own kind", () => {
    expect(shapeModule("text")).toBe(textShape);
    expect(textShape.step).toBe("text");
  });

  it("stores the letters as fixed outlines, the baseline as two points and everything the document needs to show the same text anywhere", async () => {
    expect(await s.add(base())).toEqual({ ok: true });
    const sk = s.sketch();
    const t = only(sk);
    const expected = textOutline({ text: "Hallo", font: "Geist", weight: 400, height: 10 });
    expect(t).toMatchObject({ text: "Hallo", font: "Geist", weight: 400, height: { value: 10, unit: "mm" }, construction: false, advance: expected.advance });
    expect(t.id.startsWith("t")).toBe(true);
    expect(t.contours).toEqual(expected.contours);
    // The anchor is where the text was put, the direction point lies one advance along the baseline (to the right).
    expect(point(sk, t.anchor)).toMatchObject({ x: 5, y: 7 });
    expect(point(sk, t.direction).x).toBeCloseTo(5 + expected.advance, 9);
    expect(point(sk, t.direction).y).toBeCloseTo(7, 9);
    expect(sk.steps!.at(-1)).toMatchObject({ kind: "text", number: 1 });
    expect(sk.steps!.at(-1)!.members).toContain(t.id);
    expect(sk.shapeCounts?.text).toBe(1);
    // No constraints and no dimension: the text can be moved and turned.
    expect(sk.constraints).toEqual([]);
  });

  it("the stored text is what the document schema and the engine's rules for a text accept", async () => {
    await s.add(base({ text: "Äpfel & Öl 0815", font: "Geist Mono", weight: 700, height: mm(3.5) }));
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    const t = only(s.sketch());
    expect(t.advance).toBeGreaterThan(0);
    expect(t.height.value).toBeGreaterThan(0);
    expect(contourProblem(t.contours)).toBeNull();
    expect(t.anchor).not.toBe(t.direction);
  });

  it("turns the baseline by the angle: the direction point is one advance away in that direction, the outlines stay in the text frame", async () => {
    await s.add(base({ anchor: { x: 0, y: 0 }, angle: 90 }));
    const sk = s.sketch();
    const t = only(sk);
    const d = point(sk, t.direction);
    expect(d.x).toBeCloseTo(0, 6);
    expect(d.y).toBeCloseTo(t.advance, 6);
    expect(t.contours).toEqual(textOutline({ text: "Hallo", font: "Geist", weight: 400, height: 10 }).contours);
    await s.add(base({ anchor: { x: 100, y: 0 }, angle: -45 }));
    const t2 = s.sketch().texts![1]!;
    const d2 = point(s.sketch(), t2.direction);
    expect(Math.hypot(d2.x - 100, d2.y)).toBeCloseTo(t2.advance, 6);
    expect(Math.atan2(d2.y, d2.x - 100)).toBeCloseTo(-Math.PI / 4, 6);
  });

  it("puts the anchor on an existing point when it is given one", async () => {
    await s.editor.addLine({ x: 0, y: 0 }, { x: 10, y: 0 });
    const p = s.sketch().points[0]!.id;
    await s.add(base({ anchor: { snap: p } }));
    expect(only(s.sketch()).anchor).toBe(p);
    expect(s.sketch().points).toHaveLength(3);
  });

  it("is a construction text when asked, and takes the weight and the height it is given, scaled by the height", async () => {
    await s.add(base({ construction: true, weight: 800, height: mm(20) }));
    const t = only(s.sketch());
    expect(t).toMatchObject({ construction: true, weight: 800, height: { value: 20, unit: "mm" } });
    expect(t.advance).toBeCloseTo(textOutline({ text: "Hallo", font: "Geist", weight: 800, height: 20 }).advance, 9);
  });

  it("numbers the texts one after the other, and removing a point of the text takes the text with it", async () => {
    await s.add(base());
    await s.add(base({ anchor: { x: 0, y: 40 } }));
    expect(s.sketch().steps!.filter((x) => x.kind === "text").map((x) => x.number)).toEqual([1, 2]);
    const first = s.sketch().texts![0]!;
    expect(await s.editor.remove([first.direction])).toEqual({ ok: true });
    expect(s.sketch().texts).toHaveLength(1);
    expect(s.sketch().texts![0]!.id).not.toBe(first.id);
    expect(s.sketch().points).toHaveLength(2);
    await s.editor.remove([s.sketch().texts![0]!.id]);
    // The last text is gone with its list: the sketch is written as if it never had one.
    expect("texts" in s.sketch()).toBe(false);
    expect(s.sketch().points).toEqual([]);
  });
});

describe("what the shape refuses (the rules of a text), and leaves the sketch as it was", () => {
  /** The message the shape refuses the input with; the sketch is as it was before (no point, no text, the same object). */
  const refusal = async (input: TextShapeInput): Promise<string> => {
    const before = s.sketch();
    const outcome = await s.add(input);
    expect(outcome).toMatchObject({ ok: false, reason: "invalid" });
    expect(s.sketch()).toBe(before);
    expect(s.sketch().points).toEqual([]);
    return (outcome as { message: string }).message;
  };

  it("an empty text, a text with a line break, a text of spaces only", async () => {
    expect(await refusal(base({ text: "" }))).toMatch(/text is empty/);
    expect(await refusal(base({ text: "eins" + String.fromCharCode(10) + "zwei" }))).toMatch(/one line/);
    expect(await refusal(base({ text: "     " }))).toMatch(/no visible character/);
  });

  it("characters the font has no glyph for, named", async () => {
    expect(await refusal(base({ text: "Hallo 世界" }))).toMatch(/no glyph for "世", "界"/);
  });

  it("a weight that is not a whole number from 100 to 900", async () => {
    for (const weight of [0, 99, 901, 1000, 450.5, Number.NaN]) expect(await refusal(base({ weight }))).toMatch(/weight .* is not a whole number from 100 to 900/);
  });

  it("a height that is not greater than 0, not in mm, or a formula", async () => {
    expect(await refusal(base({ height: mm(0) }))).toMatch(/height 0 is not greater than 0/);
    expect(await refusal(base({ height: mm(-2) }))).toMatch(/not greater than 0/);
    expect(await refusal(base({ height: { value: 1, unit: "deg" } as never }))).toMatch(/height of a text must be a length in mm/);
    expect(await refusal(base({ height: { value: 10, unit: "mm", expression: "2 * 5" } }))).toMatch(/plain length/);
  });

  it("a direction that is not a number", async () => {
    expect(await refusal(base({ angle: Number.NaN }))).toMatch(/finite angle/);
    expect(await refusal(base({ angle: Number.POSITIVE_INFINITY }))).toMatch(/finite angle/);
  });

  it("a text longer than the model", async () => {
    expect(await refusal(base({ text: "A".repeat(500), height: mm(1e6) }))).toMatch(/every length may be at most 500000 mm/);
    expect(MAX_MODEL_EXTENT_MM).toBe(500000);
  });

  it("a font that is not loaded", async () => {
    forgetFonts();
    try {
      expect(await refusal(base())).toMatch(/font Geist is not loaded yet/);
    } finally {
      registerShippedFonts();
    }
  });
});

describe("the command sketch.text.add", () => {
  function registry() {
    const t = setup();
    const r = new CommandRegistry({ model: t.model, store: t.store, workspace: new CommandWorkspace(t.store) });
    defineShapeCommands(r, [textShape]);
    const editor = new FakeEditor();
    r.workspace.attachSketch(editor);
    return { r, editor };
  }
  const sent = (editor: FakeEditor) => editor.calls.filter((c) => c.name === "addShape");

  it("is defined from the shape's own description", () => {
    const { r } = registry();
    expect(r.has("sketch.text.add")).toBe(true);
    const info = r.list().find((c) => c.id === "sketch.text.add")!;
    const props = JSON.stringify(info.params);
    for (const name of ["text", "anchor", "font", "weight", "height", "angle", "construction"]) expect(props).toContain(`"${name}"`);
  });

  it("starts from Geist, weight 400 and 10 mm when only the text and the place are given", async () => {
    const { r, editor } = registry();
    expect(await r.run("sketch.text.add", { text: "Maß", anchor: { x: 1, y: 2 } })).toMatchObject({ ok: true });
    expect(sent(editor)).toEqual([{ name: "addShape", args: ["text", { anchor: { x: 1, y: 2 }, text: "Maß", font: "Geist", weight: 400, height: mm(10) }] }]);
  });

  it("hands on what it is given: the font, the weight, a height with a unit, the direction and the construction flag", async () => {
    const { r, editor } = registry();
    const ok = await r.run("sketch.text.add", { text: "A", anchor: { snap: "p1" }, font: "Geist Mono", weight: 900, height: "2 cm", angle: 30, construction: true });
    expect(ok).toMatchObject({ ok: true });
    expect(sent(editor)[0]!.args[1]).toEqual({ anchor: { snap: "p1" }, text: "A", font: "Geist Mono", weight: 900, height: mm(20), angle: 30, construction: true });
  });

  it("checks the parameters: no text, an unknown font, a weight outside the axis or not whole, a height that is not positive, a formula", async () => {
    const { r, editor } = registry();
    const run = (p: Record<string, unknown>) => r.run("sketch.text.add", { text: "A", anchor: { x: 0, y: 0 }, ...p });
    for (const p of [{ text: "" }, { font: "Arial" }, { weight: 99 }, { weight: 901 }, { weight: 400.5 }, { height: 0 }, { height: -1 }, { height: "zehn" }, { angle: 400 }]) {
      expect(await run(p)).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    }
    // A formula of numbers has a value and an expression: the stored outlines could not follow it, so it is refused by name.
    const formula = await run({ height: "2 * 5" });
    expect(formula).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(JSON.stringify(formula)).toContain("plain length");
    expect(sent(editor)).toEqual([]);
  });

  it("needs an open sketch", async () => {
    const t = setup();
    const r = new CommandRegistry({ model: t.model, store: t.store, workspace: new CommandWorkspace(t.store) });
    defineShapeCommands(r, [textShape]);
    expect(await r.run("sketch.text.add", { text: "A", anchor: { x: 0, y: 0 } })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});
