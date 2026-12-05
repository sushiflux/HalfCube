// The tool that edits a pattern after it was made (screens/sketch/modify/patternEdit.ts): a click on an element of a pattern opens it with the fields
// of drawing, filled with what it is now; a marker per place switches the place; Enter hands ONE modification to the editor, and only what changed is
// in it; Esc and the right button drop the changes and keep the tool.
import { describe, expect, it } from "vitest";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import type { SketchPattern } from "../../../app/src/document/types.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import patternEdit, { PatternEditTool } from "../../../app/src/screens/sketch/modify/patternEdit.ts";
import { onLine, pointer, setup } from "./relation-fixture.ts";
import { PX_PER_MM } from "./fakes.ts";
import { liveDimensionGraphic } from "../../../app/src/viewport/sketch/dimensions.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const deg = (value: number) => ({ value, unit: "deg" as const });

/** The fixture sketch (a rectangle l1..l4, l9, c1) with a pattern of l1: rectangular, three places 20 mm apart along u, or circular about (50, 50). */
function withPattern(kind: "rectangular" | "circular" = "rectangular", extra: Partial<SketchPattern> = {}, selection: readonly string[] = []) {
  const s = setup(selection);
  const { editor } = s;
  editor.seed({
    points: [["p11", 20, 0], ["p12", 30, 0], ["p13", 40, 0], ["p14", 50, 0], ["p20", 50, 50]],
    lines: [["l11", "p11", "p12"], ["l12", "p13", "p14"]],
  });
  const pattern: SketchPattern =
    kind === "rectangular"
      ? {
          id: "m1",
          kind: "rectangular",
          sources: ["l1"],
          count1: 3,
          direction1: deg(0),
          spacing1: mm(20),
          instances: [{ index: [1, 0], copies: ["l11"] }, { index: [2, 0], copies: ["l12"] }],
          ...extra,
        }
      : { id: "m1", kind: "circular", sources: ["l1"], count1: 3, center: "p20", angle: deg(360), instances: [{ index: [1], copies: ["l11"] }, { index: [2], copies: ["l12"] }], ...extra };
  editor.view.patterns = [pattern];
  const modifies: { id: string; input: Record<string, unknown> }[] = [];
  let answer: EditOutcome = { ok: true };
  (editor as unknown as { modify: (id: string, input: Record<string, unknown>) => Promise<EditOutcome> }).modify = async (id, input) => {
    modifies.push({ id, input });
    return answer;
  };
  return { ...s, modifies, answer: (o: EditOutcome) => (answer = o), tool: new PatternEditTool(s.ctx), editor };
}

const texts = (t: PatternEditTool): Record<string, string> => Object.fromEntries((t.typed?.defs ?? []).map((d) => [d.id, t.typed!.text(d.id)]));

describe("the module of the tool", () => {
  it("is registered in the modify group, family transform, after scale, with its symbol and no pointer symbol of its own", () => {
    expect(drawToolOf("patternEdit")).toBe(patternEdit);
    expect(patternEdit).toMatchObject({ id: "patternEdit", glyph: "toolPatternEdit", draws: false, order: 240, repeatable: true, toolbar: { group: "modify", family: "transform" } });
    expect(patternEdit.toolbar.button).toBeUndefined();
  });
});

describe("opening a pattern", () => {
  it("waits for a click on an element of a pattern: a source, a copy; an element of no pattern does nothing", async () => {
    const { tool, modifies } = withPattern();
    expect(tool.prompt()).toBe("patternEditChoose");
    expect(tool.inProgress()).toBe(false);
    expect(tool.typed).toBeNull();
    await tool.down(pointer(5, 0, onLine("l9", 20, 0)));
    expect(tool.inProgress()).toBe(false);
    await tool.down(pointer(25, 0, onLine("l11", 25, 0)));
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("patternEditValues");
    expect(tool.highlight()).toEqual(["l1"]);
    expect(modifies).toEqual([]);
    const other = withPattern();
    await other.tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    expect(other.tool.inProgress()).toBe(true);
  });

  it("an element selected before the tool started opens its pattern at once", () => {
    const { tool } = withPattern("rectangular", {}, ["l11"]);
    expect(tool.inProgress()).toBe(true);
  });

  it("fills the fields of a rectangular pattern with what it is, and shows them (typing is not open yet)", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    expect(texts(tool)).toEqual({ count: "3", spacing: "20", angle: "0", count2: "1", spacing2: "" });
    expect(tool.typed!.isOpen).toBe(false);
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["count", 3], ["spacing", 20], ["angle", 0], ["count2", 1], ["spacing2", 20]]);
  });

  it("fills the fields of a circular pattern", async () => {
    const { tool } = withPattern("circular");
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    expect(texts(tool)).toEqual({ count: "3", angle: "360" });
    expect(tool.liveFields().map((f) => [f.id, f.value])).toEqual([["count", 3], ["angle", 360]]);
  });

  it("a formula stands in its field as the text it is", async () => {
    const { tool } = withPattern("rectangular", { spacing1: mm(15, "Abstand * 3"), count2: 2, direction2: deg(90), spacing2: mm(15, "Abstand * 3") });
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    expect(texts(tool)).toMatchObject({ spacing: "Abstand * 3", count2: "2", spacing2: "Abstand * 3" });
  });
});

describe("a pattern that does not store its numbers", () => {
  /** The copies lie 20 mm from the source at 53.13 degrees; the pattern stores neither the direction nor the spacing. */
  function unstored() {
    const s = withPattern("rectangular", { direction1: undefined, spacing1: undefined });
    const p11 = s.editor.view.points.find((p) => p.id === "p11")!;
    p11.x = 12;
    p11.y = 16;
    return s;
  }

  it("shows the numbers the copies are laid with, not the defaults", async () => {
    const { tool } = unstored();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    const t = texts(tool);
    expect(t.spacing).toBe("20");
    expect(Number(t.angle)).toBeCloseTo(53.130102, 5);
    expect(tool.liveFields().find((f) => f.id === "spacing")!.value).toBe(20);
  });

  it("a count typed alone changes only the count: the measured numbers are no change, and no default is stored", async () => {
    const { tool, modifies } = unstored();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("5", "count");
    await tool.commitTyped();
    expect(modifies).toEqual([{ id: "pattern-edit", input: { pattern: "m1", count1: 5 } }]);
  });

  it("the preview of a changed count lays the copies with the measured numbers (the model gets the layout as its third argument)", async () => {
    const { tool } = unstored();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("4", "count");
    tool.typedChanged();
    const marks = tool.preview()!.marks!;
    // Place [3, 0] lies three spacings out along the measured direction from the source's centre (5, 0): 5 + 60 cos, 60 sin.
    const far = marks.find((m) => Math.abs(m.at[0] - (5 + 60 * 0.6)) < 1e-6 && Math.abs(m.at[1] - 60 * 0.8) < 1e-6);
    expect(far).toBeDefined();
  });
});

describe("making the change", () => {
  it("Enter with typed values hands over only what changed, in one modification, and leaves the tool", async () => {
    const { tool, modifies, done, runs } = withPattern("rectangular", { spacing1: mm(15, "Abstand * 3") });
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("5", "count");
    expect(texts(tool)).toMatchObject({ count: "5", spacing: "Abstand * 3", angle: "0" });
    await tool.commitTyped();
    // The count only: the formula of the spacing is not in the input, so it is never touched.
    expect(modifies).toEqual([{ id: "pattern-edit", input: { pattern: "m1", count1: 5 } }]);
    expect(runs).toEqual(["patternEdit"]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a typed plain number replaces a formula", async () => {
    const { tool, modifies } = withPattern("rectangular", { spacing1: mm(15, "Abstand * 3") });
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("25", "spacing");
    await tool.commitTyped();
    expect(modifies[0]!.input).toEqual({ pattern: "m1", spacing1: mm(25) });
  });

  it("a second direction typed for the first time makes the second spacing follow the first, as when drawing", async () => {
    const { tool, modifies } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("3", "count2");
    await tool.commitTyped();
    expect(modifies[0]!.input).toEqual({ pattern: "m1", count2: 3, spacing2: mm(20) });
  });

  it("a circular pattern: the count and the angle", async () => {
    const { tool, modifies } = withPattern("circular");
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("6", "count");
    tool.typed!.setText("angle", "180");
    await tool.commitTyped();
    expect(modifies[0]!.input).toEqual({ pattern: "m1", count1: 6, angle: deg(180) });
  });

  it("Enter with nothing changed makes no modification and no undo step, and leaves the tool", async () => {
    const { tool, modifies, done } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    await tool.finish();
    expect(modifies).toEqual([]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("a wrong value makes nothing; the fields stay", async () => {
    const { tool, modifies, done } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("abc", "count");
    await tool.commitTyped();
    await tool.finish();
    expect(modifies).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
  });

  it("a refusal of the editor keeps the pattern open with its values, so they can be corrected", async () => {
    const { tool, modifies, done, answer } = withPattern();
    answer({ ok: false, reason: "invalid", message: "No.", code: "patternValues", params: { places: 2, perPlace: 4, max: 800 } });
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("9", "count");
    await tool.commitTyped();
    expect(modifies).toHaveLength(1);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    expect(texts(tool).count).toBe("9");
  });
});

describe("cancelling", () => {
  it("closing the fields (Esc or the right button while typing) drops the changes and keeps the tool; nothing is made", async () => {
    const { tool, modifies, done } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("9", "count");
    tool.typed!.close();
    expect(tool.inProgress()).toBe(false);
    expect(tool.typed).toBeNull();
    expect(tool.prompt()).toBe("patternEditChoose");
    expect(modifies).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    // The tool is still there: another pattern can be opened.
    await tool.down(pointer(45, 0, onLine("l12", 45, 0)));
    expect(tool.inProgress()).toBe(true);
  });

  it("reset (Esc with the fields not open) drops the changes too", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.reset();
    expect(tool.inProgress()).toBe(false);
  });
});

describe("the markers of the places", () => {
  it("one per place except the sources' own: small while the place is on", async () => {
    const { tool } = withPattern();
    expect(tool.preview()).toBeNull();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    const preview = tool.preview()!;
    expect(preview.marks).toEqual([{ at: [25, 0], active: false }, { at: [45, 0], active: false }]);
    // The copies are there already: no rubber band for them.
    expect(preview.lines).toEqual([]);
  });

  it("a click on a marker switches the place off (a cross instead of the dot, its copy dashed) and on again", async () => {
    const { tool, modifies } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    await tool.down(pointer(45, 0));
    const off = tool.preview()!;
    // The place that is off has no dot; it has a cross of two lines, 5 px (0.5 mm here) to each side of the place's marker point.
    expect(off.marks).toEqual([{ at: [25, 0], active: false }]);
    expect(off.lines).toEqual([
      { a: [40, 0], b: [50, 0], construction: true },
      { a: [44.5, -0.5], b: [45.5, 0.5] },
      { a: [44.5, 0.5], b: [45.5, -0.5] },
    ]);
    await tool.finish();
    expect(modifies).toEqual([{ id: "pattern-edit", input: { pattern: "m1", suppressed: [[2, 0]] } }]);
  });

  it("clicking the same marker again undoes it: nothing changed, nothing made", async () => {
    const { tool, modifies } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    await tool.down(pointer(45, 0));
    await tool.down(pointer(45, 0.3));
    expect(tool.preview()!.marks!.map((m) => m.active)).toEqual([false, false]);
    await tool.finish();
    expect(modifies).toEqual([]);
  });

  it("a click beside every marker does nothing", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    await tool.down(pointer(35, 20));
    expect(tool.preview()!.marks!.map((m) => m.active)).toEqual([false, false]);
  });

  it("a place that is off already stands as a cross and is switched on by a click; the new copies are the rubber band", async () => {
    const { tool, modifies } = withPattern("rectangular", { instances: [{ index: [1, 0], copies: ["l11"] }, { index: [2, 0], copies: [], suppressed: true }] });
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    expect(tool.preview()!.marks).toEqual([{ at: [25, 0], active: false }]);
    expect(tool.preview()!.lines!.filter((l) => l.construction !== true)).toHaveLength(2);
    await tool.down(pointer(45, 0));
    const preview = tool.preview()!;
    expect(preview.marks!.map((m) => m.active)).toEqual([false, false]);
    expect(preview.lines).toEqual([{ a: [40, 0], b: [50, 0], construction: false }]);
    await tool.finish();
    expect(modifies[0]!.input).toEqual({ pattern: "m1", suppressed: [] });
  });

  it("the places follow the values: a larger count has more markers, and the copies the new values make are the rubber band", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("4", "count");
    expect(tool.preview()!.marks).toHaveLength(3);
    expect(tool.preview()!.lines).toHaveLength(3);
    tool.typed!.setText("spacing", "30");
    expect(tool.preview()!.marks!.map((m) => m.at)).toEqual([[35, 0], [65, 0], [95, 0]]);
  });
});

describe("the fields of the edit do not follow the pointer", () => {
  it("whatever the pointer does, every field stands where it stood", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.hover(pointer(100, 3));
    const here = tool.liveFields();
    tool.hover(pointer(-100, 3));
    expect(tool.liveFields()).toEqual(here);
    tool.hover(pointer(0, 100));
    expect(tool.liveFields()).toEqual(here);
  });

  it("a click on a value field types into it, and is no click on a marker", async () => {
    const { tool, modifies } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    const [count] = tool.liveFields();
    const at = liveDimensionGraphic("count", count!.dim, 1 / PX_PER_MM, false).label;
    await tool.down(pointer(at[0], at[1]));
    expect(tool.typed!.isOpen).toBe(true);
    expect(tool.typed!.active).toBe("count");
    expect(texts(tool).count).toBe("3");
    expect(modifies).toEqual([]);
  });
});

describe("a typed key keeps the other fields filled", () => {
  it("typing into one field leaves what the others say (a plain draw would start every other field from nothing)", async () => {
    const { tool } = withPattern();
    await tool.down(pointer(5, 0, onLine("l1", 5, 0)));
    tool.typed!.open("7", "spacing");
    expect(texts(tool)).toEqual({ count: "3", spacing: "7", angle: "0", count2: "1", spacing2: "" });
    expect(tool.typed!.active).toBe("spacing");
  });
});
