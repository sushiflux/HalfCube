// The field kind "count" of the typed values: a whole number without a unit and without conversion, with its own limits and its own
// messages (German and English) that name the number typed. Used by the polygon tools (sides, 3 to 100) and the pattern tools (places,
// 2 to 500, the two counts of the rectangular pattern together too). The read of the text (parseCount), the messages (countErrorText),
// the state the session hands to the overlay, and the tools that use it.
import { describe, expect, it } from "vitest";
import { parseCount, type CountRule } from "../../../app/src/document/quantity.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { countErrorText, fieldErrorText } from "../../../app/src/model/texts.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { PatternCircTool } from "../../../app/src/screens/sketch/draw/patternCirc.ts";
import { PatternRectTool } from "../../../app/src/screens/sketch/draw/patternRect.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";
import { setup as relationSetup, shapeCalls } from "./relation-fixture.ts";
import { MAX_PATTERN_COPIED_VALUES, MAX_PATTERN_INSTANCES } from "../../../app/src/engine/generated/protocol.ts";
import type { SketchPattern } from "../../../app/src/document/types.ts";

const t = (language: Language) => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params);

const SIDES: CountRule = { min: 3, max: 100, word: "sides" };
const PLACES: CountRule = { min: 2, max: 500, word: "places" };

/**
 * Patterns of the line l9 (4 values a place) that leave `leave` of the copied values of the sketch (MAX_PATTERN_COPIED_VALUES), so the room
 * of a new pattern is what the test asks for: full rows of the most places, then one shorter row.
 */
function leaveRoom(editor: { view: { patterns?: SketchPattern[] } }, leave: number): void {
  let fill = MAX_PATTERN_COPIED_VALUES - leave;
  if (fill < 0 || fill % 4 !== 0) throw new Error(`cannot leave ${leave} values with rows of a line`);
  const patterns: SketchPattern[] = [];
  while (fill > 0) {
    const copies = Math.min(MAX_PATTERN_INSTANCES - 1, fill / 4);
    patterns.push({
      id: `fill${patterns.length}`, kind: "rectangular", sources: ["l9"], count1: copies + 1, direction1: { value: 0, unit: "deg" }, spacing1: { value: 1, unit: "mm" },
      instances: Array.from({ length: copies }, (_, i) => ({ index: [i + 1, 0], copies: [] })),
    });
    fill -= 4 * copies;
  }
  editor.view.patterns = patterns;
}

function failure(text: string, rule: CountRule) {
  const read = parseCount(text, rule);
  if (read.ok) throw new Error(`"${text}" should not be a count`);
  return read;
}

describe("parseCount", () => {
  it("reads digits only, with an optional sign, and trims the text", () => {
    expect(parseCount("6", SIDES)).toEqual({ ok: true, count: 6 });
    expect(parseCount("  100 ", SIDES)).toEqual({ ok: true, count: 100 });
    expect(parseCount("+8", SIDES)).toEqual({ ok: true, count: 8 });
    expect(parseCount("007", SIDES)).toEqual({ ok: true, count: 7 });
  });

  it("is no whole number for a decimal, a unit, a formula or letters", () => {
    for (const text of ["6.5", "6,5", "6 mm", "2*3", "d1", "six", "1e2", "", " "]) expect([text, failure(text, SIDES).error]).toEqual([text, "notWhole"]);
  });

  it("names the number outside the limits", () => {
    expect(failure("2", SIDES)).toMatchObject({ error: "tooFew", value: 2 });
    expect(failure("-4", SIDES)).toMatchObject({ error: "tooFew", value: -4 });
    expect(failure("101", SIDES)).toMatchObject({ error: "tooMany", value: 101 });
    expect(failure("501", PLACES)).toMatchObject({ error: "tooMany", value: 501 });
  });
});

describe("the messages of a count", () => {
  it("name the limit and the number that was typed, in German and in English", () => {
    expect(countErrorText(t("de"), failure("2", SIDES))).toBe("Mindestens 3 Seiten. Du hast 2 getippt.");
    expect(countErrorText(t("de"), failure("150", SIDES))).toBe("Höchstens 100 Seiten. Du hast 150 getippt.");
    expect(countErrorText(t("de"), failure("1", PLACES))).toBe("Mindestens 2 Plätze. Du hast 1 getippt.");
    expect(countErrorText(t("de"), failure("600", PLACES))).toBe("Höchstens 500 Plätze. Du hast 600 getippt.");
    expect(countErrorText(t("de"), failure("2.5", SIDES))).toBe("„2.5“ ist keine ganze Zahl. Tippe eine ganze Zahl von 3 bis 100.");
    expect(countErrorText(t("en"), failure("2", SIDES))).toBe("At least 3 sides. You typed 2.");
    expect(countErrorText(t("en"), failure("150", SIDES))).toBe("At most 100 sides. You typed 150.");
    expect(countErrorText(t("en"), failure("600", PLACES))).toBe("At most 500 places. You typed 600.");
    expect(countErrorText(t("en"), failure("2.5", SIDES))).toBe("“2.5” is not a whole number. Type a whole number from 3 to 100.");
  });

  it("say one place in the singular", () => {
    expect(countErrorText(t("de"), failure("0", { min: 1, max: 500, word: "places" }))).toBe("Mindestens 1 Platz. Du hast 0 getippt.");
    expect(countErrorText(t("en"), failure("0", { min: 1, max: 500, word: "places" }))).toBe("At least 1 place. You typed 0.");
  });

  it("say what the places of two counts make together", () => {
    const together = (error: "totalTooMany" | "totalTooFew", a: number, b: number) =>
      ({ ok: false, error, text: String(b), rule: PLACES, total: { a, b, product: a * b } }) as const;
    expect(countErrorText(t("de"), together("totalTooMany", 30, 20))).toBe("Höchstens 500 Plätze zusammen: 30 × 20 ergibt 600.");
    expect(countErrorText(t("en"), together("totalTooMany", 30, 20))).toBe("At most 500 places together: 30 × 20 gives 600.");
    expect(countErrorText(t("de"), together("totalTooFew", 1, 1))).toBe("Mindestens 2 Plätze zusammen: 1 × 1 ergibt 1.");
  });

  it("go through fieldErrorText for a count and leave the texts of a length as they were", () => {
    expect(fieldErrorText(t("de"), failure("2", SIDES), "count")).toBe("Mindestens 3 Seiten. Du hast 2 getippt.");
    expect(fieldErrorText(t("de"), { ok: false, error: "notPositive", text: "0" }, "length")).toBe(lookup(catalogues.de, "model.quantity.notPositive"));
  });
});

describe("the state of a count field in the session", () => {
  function started() {
    const editor = new FakeEditor();
    const layer = new FakeLayer(editor);
    const session = new SketchSession({
      editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
    });
    return { session };
  }

  it("is of the kind count, shows the plain number and says what is wrong at every keystroke", async () => {
    const { session } = started();
    session.setTool("polygonOuter");
    const [x, y] = px(0, 0);
    session.pointerMove(x, y, false);
    await session.pointerDown(x, y, false);
    await session.pointerUp(x, y, false);
    const [x2, y2] = px(10, 0);
    session.pointerMove(x2, y2, false);
    const sides = () => session.getState().typed!.fields.find((f) => f.id === "sides")!;
    expect(sides()).toMatchObject({ kind: "count", live: 6, locked: false, error: null });
    const typed = ["1", "10", "100", "1000"];
    const seen = typed.map((text) => {
      session.setTyped("sides", text);
      const f = sides();
      return [f.text, f.error && "value" in f.error ? f.error.error : null];
    });
    expect(seen).toEqual([["1", "tooFew"], ["10", null], ["100", null], ["1000", "tooMany"]]);
    session.setTyped("sides", "6.5");
    expect(sides().error).toMatchObject({ error: "notWhole" });
  });
});

describe("the pattern fields stay on the screen while a value is wrong", () => {
  function startedPattern(tool: "patternRect" | "patternCirc") {
    const editor = new FakeEditor();
    editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0]], lines: [["l1", "p1", "p2"]] });
    const layer = new FakeLayer(editor);
    const session = new SketchSession({
      editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
    });
    session.select(["l1"]);
    session.setTool(tool);
    return { session, editor, layer };
  }
  const field = (session: SketchSession, id: string) => session.getState().typed?.fields.find((f) => f.id === id);

  it("rectangular: every wrong count keeps its fields, names the error on the field, and makes nothing", async () => {
    const { session, editor, layer } = startedPattern("patternRect");
    const [x, y] = px(30, 0);
    session.pointerMove(x, y, false);
    expect(session.getState().typed?.fields.map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    for (const [text, error] of [["1", "totalTooFew"], ["0", "tooFew"], ["501", "tooMany"], ["x", "expression"], ["7 / 2", "expression"]] as const) {
      session.setTyped("count", text);
      const state = session.getState().typed!;
      expect([text, state.fields.map((f) => f.id), state.active, state.typing]).toEqual([text, ["count", "spacing", "angle", "count2", "spacing2"], "count", true]);
      expect([text, field(session, "count")!.error]).toEqual([text, expect.objectContaining({ error })]);
      expect([text, layer.preview?.lines ?? []]).toEqual([text, []]);
    }
    session.setTyped("count", "30");
    session.setTyped("count2", "20");
    expect(session.getState().typed!.fields.map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    expect(field(session, "count2")!.error).toMatchObject({ error: "totalTooMany", total: { a: 30, b: 20, product: 600 } });
    await session.commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
    // A wrong spacing or angle keeps them as well.
    session.setTyped("count", "3");
    session.setTyped("count2", "");
    session.setTyped("spacing", "abc");
    expect(session.getState().typed!.fields.map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    expect(field(session, "spacing")!.error).not.toBeNull();
    expect(field(session, "count")!.error).toBeNull();
  });

  it("says there is no room, not \"at most 1 places\", when the other patterns of the sketch use all the copied values it takes", () => {
    const { ctx, editor } = relationSetup(["l1"]);
    // l9 (a line, 4 values a place) patterned until its copies are all the sketch takes.
    leaveRoom(editor, 0);
    for (const tool of [new PatternRectTool(ctx), new PatternCircTool(ctx)]) {
      tool.typed.setText("count", "2");
      const read = tool.typed.parse("count");
      if (!read || read.ok) throw new Error("no room, 2 places should not be taken");
      expect(read).toMatchObject({ error: "valuesTooMany", values: { places: 1 } });
      expect("rule" in read && read.rule.max >= read.rule.min).toBe(true);
      expect(fieldErrorText(t("de"), read, "count")).toBe(`Mit dieser Quelle ist in dieser Skizze kein Platz mehr für eine Anordnung (höchstens ${MAX_PATTERN_COPIED_VALUES} kopierte Werte je Skizze).`);
      expect(fieldErrorText(t("en"), read, "count")).toBe(`With this source this sketch has no room left for a pattern (at most ${MAX_PATTERN_COPIED_VALUES} copied values per sketch).`);
    }
  });

  it("an emptied field forgets what it read, so a wrong text typed later does not bring the old value back", async () => {
    for (const make of [() => new PatternRectTool(relationSetup(["l1"]).ctx), () => new PatternCircTool(relationSetup(["l1"]).ctx)]) {
      const tool = make();
      if (tool instanceof PatternCircTool) await tool.down({ x: 0, y: 0, at: [-10, 0], hit: null, shift: false });
      const read = (): number | undefined => tool.liveFields().find((f) => f.id === "count")?.value;
      tool.typed.setText("count", "4");
      expect(read()).toBe(4);
      tool.typed.setText("count", "");
      expect(read()).toBe(2);
      tool.typed.setText("count", "x");
      expect(read()).toBe(2);
    }
  });

  it("rectangular: a wrong count stays where the last right one put its dimension, so nothing under the message moves", () => {
    const { ctx } = relationSetup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "4");
    const right = tool.liveFields();
    for (const wrong of ["600", "0", "x", "2.5"]) {
      tool.typed.setText("count", wrong);
      expect([wrong, tool.liveFields()]).toEqual([wrong, right]);
    }
    // Emptied: the field follows its start value again (count 2, a shorter dimension).
    tool.typed.setText("count", "");
    expect(tool.liveFields()[0]!.value).toBe(2);
    // A wrong spacing and a wrong angle hold their last right values too.
    tool.typed.setText("spacing", "15");
    tool.typed.setText("angle", "30");
    const set = tool.liveFields();
    tool.typed.setText("spacing", "abc");
    tool.typed.setText("angle", "?");
    expect(tool.liveFields()).toEqual(set);
    tool.reset();
    expect(tool.liveFields()).toEqual([]);
  });

  it("circular: a wrong count or angle keeps the fields, names the error on the field, and makes nothing", async () => {
    const { session, editor } = startedPattern("patternCirc");
    const [x, y] = px(0, 0);
    session.pointerMove(x, y, false);
    await session.pointerDown(x, y, false);
    await session.pointerUp(x, y, false);
    const [x2, y2] = px(0, 10);
    session.pointerMove(x2, y2, false);
    expect(session.getState().typed?.fields.map((f) => f.id)).toEqual(["count", "angle"]);
    for (const [text, error] of [["1", "tooFew"], ["501", "tooMany"], ["2.5", "notWhole"]] as const) {
      session.setTyped("count", text);
      expect([text, session.getState().typed?.fields.map((f) => f.id)]).toEqual([text, ["count", "angle"]]);
      expect([text, field(session, "count")!.error]).toEqual([text, expect.objectContaining({ error })]);
    }
    session.setTyped("count", "4");
    session.setTyped("angle", "abc");
    expect(session.getState().typed?.fields.map((f) => f.id)).toEqual(["count", "angle"]);
    expect(field(session, "angle")!.error).not.toBeNull();
    await session.commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
  });
});

describe("the circular pattern with a count field", () => {
  it("shows its count as a plain number and refuses one place or more than 500", async () => {
    const { ctx, editor, done } = relationSetup(["l1"]);
    leaveRoom(editor, 800);
    const tool = new PatternCircTool(ctx);
    await tool.down({ x: 0, y: 0, at: [-10, 0], hit: null, shift: false });
    expect(tool.typed.defs.find((d) => d.id === "count")).toMatchObject({ kind: "count", rule: { min: 2, max: 500, word: "places" } });
    expect(tool.liveFields().find((f) => f.id === "count")!.value).toBe(2);
    for (const bad of ["1", "501", "2.5"]) {
      tool.typed.setText("count", bad);
      expect([bad, tool.typed.hasError()]).toEqual([bad, true]);
      await tool.commitTyped();
    }
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    // The line l1 copies 4 values a place (two points): with 800 values left, 1 + 800 / 4 = 201 places fit, so 201 is the most and 202 is
    // said with that number.
    tool.typed.setText("count", "202");
    expect(tool.typed.parse("count")).toMatchObject({ ok: false, error: "valuesTooMany", values: { places: 201, perPlace: 4, max: MAX_PATTERN_COPIED_VALUES } });
    await tool.commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
    tool.typed.setText("count", "201");
    expect(tool.typed.hasError()).toBe(false);
    await tool.commitTyped();
    expect(shapeCalls(editor)[0]![1]).toMatchObject({ kind: "circular", count1: 201 });
  });

  it("says the most places that fit, in both languages, in the words of the field", () => {
    const { ctx, editor } = relationSetup(["l1"]);
    leaveRoom(editor, 800);
    const tool = new PatternCircTool(ctx);
    tool.typed.setText("count", "300");
    const read = tool.typed.parse("count");
    if (!read || read.ok) throw new Error("300 places should not fit");
    expect(fieldErrorText(t("de"), read, "count")).toBe(`Mit dieser Quelle gehen höchstens 201 Plätze (jeder Platz kopiert 4 Werte, höchstens ${MAX_PATTERN_COPIED_VALUES} je Skizze).`);
    expect(fieldErrorText(t("en"), read, "count")).toBe(`With this source at most 201 places fit (each place copies 4 values, at most ${MAX_PATTERN_COPIED_VALUES} per sketch).`);
    // Above 500 the rule of the count says so first.
    tool.typed.setText("count", "501");
    expect(tool.typed.parse("count")).toMatchObject({ error: "tooMany" });
  });

  it("an angle above a full turn is said at the field with its limit, and makes nothing", async () => {
    const { ctx, editor } = relationSetup(["l1"]);
    const tool = new PatternCircTool(ctx);
    await tool.down({ x: 0, y: 0, at: [-10, 0], hit: null, shift: false });
    tool.typed.setText("angle", "361");
    const read = tool.typed.parse("angle");
    expect(read).toMatchObject({ ok: false, error: "angleTooLarge", max: 360 });
    if (!read || read.ok) throw new Error("361 degrees should not be taken");
    expect(fieldErrorText(t("de"), read, "angle")).toBe("Der Winkel darf höchstens 360° betragen.");
    expect(fieldErrorText(t("en"), read, "angle")).toBe("The angle may be at most 360°.");
    expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "angle"]);
    await tool.commitTyped();
    expect(shapeCalls(editor)).toEqual([]);
    tool.typed.setText("angle", "360");
    expect(tool.typed.parse("angle")).toMatchObject({ ok: true });
  });

});

describe("the rectangular pattern with two count fields", () => {
  const failureOf = (tool: PatternRectTool, id: "count" | "count2") => {
    const read = tool.typed.parse(id);
    return read && !read.ok ? read : null;
  };

  it("checks each count alone, from 1 to 500", () => {
    const { ctx } = relationSetup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "0");
    expect(failureOf(tool, "count")).toMatchObject({ error: "tooFew", value: 0 });
    tool.typed.setText("count", "501");
    expect(failureOf(tool, "count")).toMatchObject({ error: "tooMany", value: 501 });
    tool.typed.setText("count", "2");
    expect(failureOf(tool, "count")).toBeNull();
  });

  it("checks the places together on both fields: at most 500, at least 2", () => {
    const { ctx, editor } = relationSetup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "30");
    tool.typed.setText("count2", "20");
    for (const id of ["count", "count2"] as const) {
      expect(failureOf(tool, id)).toMatchObject({ error: "totalTooMany", total: { a: 30, b: 20, product: 600 } });
    }
    expect(tool.preview()).toBeNull();
    // The fields stay while the places are wrong (so the message stays with its field and the focus is kept); nothing of the copies is drawn.
    expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    tool.typed.setText("count2", "6");
    expect(failureOf(tool, "count")).toBeNull();
    expect(tool.preview()).not.toBeNull();
    // One place only: the sources alone.
    tool.typed.setText("count", "1");
    tool.typed.setText("count2", "1");
    expect(failureOf(tool, "count2")).toMatchObject({ error: "totalTooFew", total: { a: 1, b: 1, product: 1 } });
    expect(shapeCalls(editor)).toEqual([]);
  });

  it("says on both fields how many places fit when the product is within 500 but more than the other patterns leave for the sources", () => {
    const { ctx, editor } = relationSetup(["l1"]);
    leaveRoom(editor, 800);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "15");
    tool.typed.setText("count2", "14");
    for (const id of ["count", "count2"] as const) {
      expect(failureOf(tool, id)).toMatchObject({ error: "valuesTooMany", total: { a: 15, b: 14, product: 210 }, values: { places: 201, perPlace: 4, max: MAX_PATTERN_COPIED_VALUES } });
    }
    expect(tool.preview()).toBeNull();
    expect(tool.liveFields().map((f) => f.id)).toEqual(["count", "spacing", "angle", "count2", "spacing2"]);
    // 201 places exactly fit (3 x 67).
    tool.typed.setText("count", "3");
    tool.typed.setText("count2", "67");
    expect(failureOf(tool, "count")).toBeNull();
    expect(shapeCalls(editor)).toEqual([]);
    // A single row of 202 does not, and 600 is still said by the rule of the counts together.
    tool.typed.setText("count", "202");
    tool.typed.setText("count2", "");
    expect(failureOf(tool, "count")).toMatchObject({ error: "valuesTooMany", values: { places: 201 } });
    tool.typed.setText("count", "30");
    tool.typed.setText("count2", "20");
    expect(failureOf(tool, "count")).toMatchObject({ error: "totalTooMany" });
  });

  it("names the wrong count first when the other one is wrong, and counts nothing together then", () => {
    const { ctx } = relationSetup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "4");
    tool.typed.setText("count2", "x");
    expect(failureOf(tool, "count2")).toMatchObject({ error: "expression", expression: { code: "unknownName" } });
    expect(failureOf(tool, "count")).toBeNull();
  });

  it("makes the pattern for the counts that fit, with a count that has no unit", async () => {
    const { ctx, editor } = relationSetup(["l1"]);
    const tool = new PatternRectTool(ctx);
    tool.typed.setText("count", "10");
    tool.typed.setText("count2", "20");
    await tool.commitTyped();
    expect(shapeCalls(editor)[0]![1]).toMatchObject({ count1: 10, count2: 20 });
  });
});
