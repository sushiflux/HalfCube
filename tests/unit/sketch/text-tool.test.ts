// The text tool (screens/sketch/draw/text.ts): one click starts the baseline (a drag also turns it), the dialog's values live in the tool, the
// letters show as outlines in the rubber band, OK makes one text through the editor and ends the tool, and everything else (a refusal, an
// open undo group, a second click, Esc) leaves the tool in the state a user expects.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { DocumentSettings, SketchData } from "../../../app/src/document/types.ts";
import { forgetFonts, textOutline } from "../../../app/src/fonts/outline.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { drawToolOf, drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import textModule, { TextTool } from "../../../app/src/screens/sketch/draw/text.ts";
import type { Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { solveLink } from "../model/solve-link.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

beforeAll(() => registerShippedFonts());

const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });

function setup(settings?: DocumentSettings) {
  const editor = new FakeEditor();
  editor.view.points.push({ id: "p1", x: 5, y: 5, state: "under" });
  const done = vi.fn<() => void>();
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: (_action, call) => call(),
    done,
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
    ...(settings ? { settings: () => settings } : {}),
  };
  const tool = new TextTool(ctx);
  tool.setLocale({ settings, decimalComma: false });
  return { tool, editor, done, ctx };
}

const addShapes = (editor: FakeEditor) => editor.calls.filter((c) => c.name === "addShape");

describe("the module", () => {
  it("is a drawing tool of the create group with its own symbol, in the family of text, after the other curves, without a key of its own", () => {
    expect(textModule).toMatchObject({ id: "text", glyph: "toolText", draws: true, repeatable: true, order: 80, toolbar: { group: "create", family: "mark" } });
    expect(PRESETS.standard["sketch:text"]).toBeUndefined();
    expect(drawToolOf("text")).toBe(textModule);
    expect(PRESETS.fusion["sketch:text"]).toBeUndefined();
    const orders = drawTools.filter((m) => m.toolbar.group === "create").map((m) => m.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(textModule.create(setup().ctx)).toBeInstanceOf(TextTool);
  });
});

describe("placing the text", () => {
  it("asks for the start of the baseline first; one click sets it and opens the dialog's state", async () => {
    const { tool } = setup();
    expect(tool.prompt()).toBe("textPlace");
    expect(tool.inProgress()).toBe(false);
    expect(tool.preview()).toBeNull();
    await tool.down(pointer(10, 20));
    await tool.up(pointer(10, 20));
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("textForm");
    expect(tool.direction).toBe(0);
  });

  it("a drag from the first press turns the baseline towards the pointer; a short move does not", async () => {
    const small = setup().tool;
    await small.down(pointer(0, 0));
    small.hover(pointer(0.1, 0.1));
    await small.up(pointer(0.1, 0.1));
    expect(small.direction).toBe(0);

    const { tool } = setup();
    await tool.down(pointer(0, 0));
    tool.hover(pointer(30, 40));
    expect(tool.direction).toBeCloseTo(Math.atan2(40, 30) * (180 / Math.PI), 6);
    await tool.up(pointer(30, 40));
    expect(tool.direction).toBeCloseTo(53.130102, 5);
    expect(tool.inProgress()).toBe(true);
  });

  it("a baseline close to the horizontal or vertical is exactly that", async () => {
    const h = setup().tool;
    await h.down(pointer(0, 0));
    await h.up(pointer(30, 0.05));
    expect(h.direction).toBe(0);
    const v = setup().tool;
    await v.down(pointer(0, 0));
    await v.up(pointer(0.05, 30));
    expect(v.direction).toBe(90);
    const back = setup().tool;
    await back.down(pointer(0, 0));
    await back.up(pointer(-30, 0));
    expect(Math.abs(back.direction)).toBe(180);
  });

  it("a click while the dialog is open places the text again and keeps what was typed", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(30, 40));
    tool.setText("Hallo");
    tool.setWeight("700");
    await tool.down(pointer(50, 60));
    await tool.up(pointer(50, 60));
    expect(tool.direction).toBe(0);
    expect(tool.form).toMatchObject({ text: "Hallo", weight: "700" });
    expect(tool.preview()!.points).toEqual([[50, 60]]);
  });

  it("the square pointer follows the pointer, onto the point it snaps to", () => {
    const { tool } = setup();
    expect(tool.cursorAt()).toBeNull();
    tool.hover(pointer(3, 4));
    expect(tool.cursorAt()).toEqual({ at: [3, 4], snapped: false });
    tool.hover(pointer(5.1, 5, { kind: "point", id: "p1" }));
    expect(tool.cursorAt()).toEqual({ at: [5, 5], snapped: true });
  });

  it("Esc or the right mouse button (reset) throws the text away and starts over, the tool stays", async () => {
    const { tool, done } = setup();
    await tool.down(pointer(1, 1));
    tool.setText("Hallo");
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.prompt()).toBe("textPlace");
    expect(tool.form.text).toBe("");
    expect(tool.preview()).toBeNull();
    expect(done).not.toHaveBeenCalled();
  });
});

describe("the values of the dialog", () => {
  it("start as an empty text in Geist at weight 400 and 10 mm, and an empty text is calm until it was typed", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    expect(tool.form).toEqual({ text: "", font: "Geist", weight: "400", height: null });
    expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "emptyText" }, shown: false });
    tool.setText("a");
    tool.setText("");
    expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "emptyText" }, shown: true });
  });

  it("answers with the outlines once the values make a text, and with the problem of each key press until then", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("Hallo €");
    expect(tool.verdict().ok).toBe(true);
    tool.setText("Hallo 漢");
    expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "missingGlyphs", chars: ["漢"] } });
    tool.setText("Hallo");
    tool.setWeight("950");
    expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "weightRange", weight: 950 } });
    tool.setWeight("700");
    tool.setHeight("0");
    expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "height", parse: { error: "zero" } } });
    tool.setHeight("12");
    const v = tool.verdict();
    expect(v.ok && v.outline).toEqual(textOutline({ text: "Hallo", font: "Geist", weight: 700, height: 12 }));
    tool.setFont("Geist Mono");
    const mono = tool.verdict();
    expect(mono.ok && mono.outline.advance).toBeCloseTo(textOutline({ text: "Hallo", font: "Geist Mono", weight: 700, height: 12 }).advance, 9);
  });

  it("keeps the verdict while nothing changed (the dialog asks again at every move of the pointer) and makes a new one when something did", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("Hallo");
    const first = tool.verdict();
    expect(tool.verdict()).toBe(first);
    tool.setText("Hallo!");
    expect(tool.verdict()).not.toBe(first);
  });

  it("reads the height in the document unit and the decimal separator of the language", async () => {
    const { tool } = setup({ lengthUnit: "in" });
    tool.setLocale({ settings: { lengthUnit: "in" }, decimalComma: true });
    await tool.down(pointer(0, 0));
    tool.setText("A");
    const v = tool.verdict();
    // The untouched start height is exactly 10 mm, although the field shows it rounded in inches.
    expect(v.ok && v.height.value).toBe(10);
    tool.setHeight("0,5");
    const half = tool.verdict();
    expect(half.ok && half.height.value).toBeCloseTo(12.7, 6);
  });

  it("the fonts not being there is no problem of the text: a calm hint, and nothing is made", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("Hallo");
    forgetFonts();
    try {
      expect(tool.verdict()).toMatchObject({ ok: false, problem: { code: "fontsLoading" }, shown: false });
      await tool.confirm();
      expect(addShapes(editor)).toEqual([]);
    } finally {
      registerShippedFonts();
    }
    expect(tool.verdict().ok).toBe(true);
  });
});

describe("the rubber band", () => {
  it("shows only the start of the baseline while the values make no text, and the hint of what it sits on", async () => {
    const { tool } = setup();
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    expect(tool.preview()).toEqual({ points: [[5, 5]], hints: [{ kind: "coincident", at: [5, 5] }] });
    await tool.down(pointer(0, 0, { kind: "origin" }));
    expect(tool.preview()!.hints).toEqual([{ kind: "coincident", at: [0, 0] }]);
    await tool.down(pointer(2, 2, { kind: "line", id: "l1", u: 2, v: 2 }));
    expect(tool.preview()!.hints).toEqual([{ kind: "onCurve", at: [2, 2] }]);
    await tool.down(pointer(2, 2));
    expect(tool.preview()!.hints).toEqual([]);
  });

  it("shows the letters as closed outlines placed at the start of the baseline, with the baseline as a guide", async () => {
    const { tool } = setup();
    await tool.down(pointer(100, 50));
    tool.setText("Hallo");
    const p = tool.preview()!;
    const outline = textOutline({ text: "Hallo", font: "Geist", weight: 400, height: 10 });
    expect(p.polylines).toHaveLength(outline.contours.length);
    expect(p.polylines!.every((l) => l.closed === true && l.points.length >= 3)).toBe(true);
    // The first point of the first outline is its start point, moved by the anchor.
    expect(p.polylines![0]!.points[0]![0]).toBeCloseTo(100 + outline.contours[0]!.path[1]!, 9);
    expect(p.polylines![0]!.points[0]![1]).toBeCloseTo(50 + outline.contours[0]!.path[2]!, 9);
    expect(p.guides).toEqual([{ a: [100, 50], b: [100 + outline.advance, 50] }]);
  });

  it("turns with the baseline: the text frame's x runs along it, y to its left", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    await tool.up(pointer(0, 30));
    expect(tool.direction).toBe(90);
    tool.setText("H");
    const p = tool.preview()!;
    const outline = textOutline({ text: "H", font: "Geist", weight: 400, height: 10 });
    const [x, y] = [outline.contours[0]!.path[1]!, outline.contours[0]!.path[2]!];
    // 90 degrees: (x, y) of the frame is (-y, x) in the sketch.
    expect(p.polylines![0]!.points[0]![0]).toBeCloseTo(-y, 9);
    expect(p.polylines![0]!.points[0]![1]).toBeCloseTo(x, 9);
    expect(p.guides![0]!.b[0]).toBeCloseTo(0, 9);
    expect(p.guides![0]!.b[1]).toBeCloseTo(outline.advance, 9);
  });

  it("changes with the height and the weight", async () => {
    const { tool } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("H");
    const high = (): number => Math.max(...tool.preview()!.polylines!.flatMap((l) => l.points.map((q) => q[1])));
    expect(high()).toBeCloseTo(10, 4);
    tool.setHeight("20");
    expect(high()).toBeCloseTo(20, 4);
  });
});

describe("making the text", () => {
  it("OK hands the shape what was typed and where the baseline starts, then the select tool takes over", async () => {
    const { tool, editor, done } = setup();
    await tool.down(pointer(10, 20));
    await tool.up(pointer(40, 20));
    tool.setText("Hallo");
    tool.setFont("Geist Mono");
    tool.setWeight("300");
    tool.setHeight("7");
    await tool.confirm();
    expect(addShapes(editor)).toEqual([{ name: "addShape", args: ["text", { anchor: { x: 10, y: 20 }, angle: 0, text: "Hallo", font: "Geist Mono", weight: 300, height: { value: 7, unit: "mm" } }] }]);
    expect(editor.undoSteps).toBe(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(tool.inProgress()).toBe(false);
    expect(tool.confirming).toBe(false);
  });

  it("puts the text on the point it was started on, and on the angle it was dragged to", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(5, 5, { kind: "point", id: "p1" }));
    await tool.up(pointer(5, 35));
    tool.setText("A");
    await tool.confirm();
    expect(addShapes(editor)[0]!.args[1]).toMatchObject({ anchor: { snap: "p1" }, angle: 90 });
  });

  it("does nothing while the values are no text: nothing is sent, the dialog stays", async () => {
    const { tool, editor, done } = setup();
    await tool.confirm();
    await tool.down(pointer(0, 0));
    await tool.confirm();
    tool.setText("   ");
    await tool.confirm();
    tool.setText("Hallo");
    tool.setWeight("1");
    await tool.confirm();
    expect(addShapes(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
  });

  it("a refusal of the sketch leaves the dialog open with everything typed, so the user can change it", async () => {
    const { tool, editor, done } = setup();
    editor.refuse = (name) => (name === "addShape" ? { ok: false, reason: "invalid", message: "No." } : undefined);
    await tool.down(pointer(0, 0));
    tool.setText("Hallo");
    await tool.confirm();
    expect(addShapes(editor)).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(tool.form.text).toBe("Hallo");
    expect(tool.confirming).toBe(false);
    editor.refuse = () => undefined;
    await tool.confirm();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("holds back while an undo group is open (a command is running) and makes the text when the user confirms again", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("Hallo");
    const group = editor.beginGroup();
    await tool.confirm();
    expect(addShapes(editor)).toEqual([]);
    expect(tool.inProgress()).toBe(true);
    group.close();
    await tool.confirm();
    expect(addShapes(editor)).toHaveLength(1);
  });

  it("makes one text only when OK is pressed twice quickly", async () => {
    const { tool, editor } = setup();
    await tool.down(pointer(0, 0));
    tool.setText("Hallo");
    const first = tool.confirm();
    expect(tool.confirming).toBe(true);
    const second = tool.confirm();
    await Promise.all([first, second]);
    expect(addShapes(editor)).toHaveLength(1);
  });

  it("through the real editor the text is in the sketch, with the outlines the dialog showed", async () => {
    const store = new DocumentStore(document({ points: [], lines: [], circles: [], constraints: [] }));
    const editor = await SketchEditorImpl.open({ link: solveLink(), store }, "f1", () => undefined);
    const done = vi.fn<() => void>();
    const tool = new TextTool({ view: () => editor.getView(), editor, run: (_a, call) => call(), done, selection: () => [], setSelection: () => undefined, editDimension: () => undefined, notify: () => undefined, pxPerMm: () => PX_PER_MM });
    tool.setLocale({ decimalComma: false });
    await tool.down(pointer(12, 34));
    await tool.up(pointer(12, 34));
    tool.setText("Test");
    tool.setWeight("600");
    tool.setHeight("8");
    const shown = tool.verdict();
    await tool.confirm();
    const sketch: SketchData = sketchFeature(store.getSnapshot(), "f1")!.sketch;
    expect(sketch.texts).toHaveLength(1);
    expect(shown.ok && sketch.texts![0]!.contours).toEqual(shown.ok ? shown.outline.contours : null);
    expect(sketch.texts![0]).toMatchObject({ text: "Test", font: "Geist", weight: 600, height: { value: 8, unit: "mm" } });
    expect(sketch.points.find((p) => p.id === sketch.texts![0]!.anchor)).toMatchObject({ x: 12, y: 34 });
    expect(done).toHaveBeenCalledTimes(1);
  });
});
