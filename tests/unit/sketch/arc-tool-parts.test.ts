// What the arc, polygon and slot tools share (screens/sketch/arc-tool-parts.ts): typed fields with a side count and with stages, the curve
// a tangent arc leaves, and the small helpers of the previews.
import { describe, expect, it } from "vitest";
import { arcPreview, curveEndingAt, labelOnly, lengthAlong, outlineLines, sameSpot, SIDES_RULE, ToolFields } from "../../../app/src/screens/sketch/arc-tool-parts.ts";
import type { Anchor } from "../../../app/src/screens/sketch/snap.ts";
import { FakeEditor } from "./fakes.ts";
import { viewArc } from "./arc-harness.ts";

describe("ToolFields: a count of sides", () => {
  const fields = () => new ToolFields<"sides" | "diameter">([{ id: "sides", kind: "count", rule: SIDES_RULE }, { id: "diameter", kind: "length", sign: "positive" }]);

  it("reads a whole number from 3 to 100", () => {
    const f = fields();
    for (const [text, n] of [["3", 3], ["6", 6], [" 12 ", 12], ["100", 100]] as const) {
      f.setText("sides", text);
      expect([text, f.count("sides")]).toEqual([text, n]);
      expect(f.parse("sides")).toEqual({ ok: true, count: n });
    }
  });

  it("says why a text is no count: not a whole number, too few, too many, with the number that was typed", () => {
    const f = fields();
    const failure = (text: string) => {
      f.setText("sides", text);
      const p = f.parse("sides");
      return p && !p.ok ? [p.error, "value" in p ? p.value : undefined] : "ok";
    };
    expect([failure("abc"), failure("5.5"), failure("1,5"), failure("4 mm"), failure("2*3"), failure("-4"), failure("2"), failure("0"), failure("101"), failure("9999")]).toEqual([
      // A word is read as a formula ("abc" could be a parameter), a number with a comma or a unit is no count.
      ["expression", undefined],
      ["notWhole", undefined],
      ["notWhole", undefined],
      ["notWhole", undefined],
      "ok",
      ["tooFew", -4],
      ["tooFew", 2],
      ["tooFew", 0],
      ["tooMany", 101],
      ["tooMany", 9999],
    ]);
    expect(f.count("sides")).toBeUndefined();
    expect(f.hasError()).toBe(true);
  });

  it("takes a formula that gives a whole number within the limits, and never rounds one", () => {
    const f = fields();
    f.setText("sides", "if(2 > 1; 2 * 3; 4)");
    expect(f.count("sides")).toBe(6);
    expect(f.countInput("sides")).toEqual({ value: 6, expression: "if(2 > 1; 2 * 3; 4)" });
    f.setText("sides", "8");
    expect(f.countInput("sides")).toBe(8);
    for (const [text, code] of [["13 / 2", "countNotWhole"], ["4 - 2", "countTooSmall"], ["50 * 3", "countTooLarge"], ["2 * 3 mm", "resultKind"]] as const) {
      f.setText("sides", text);
      expect([text, f.parse("sides")]).toMatchObject([text, { ok: false, error: "expression", expression: { code } }]);
    }
  });

  it("has no unit and no conversion: the number is the same in every document unit, and it is no quantity", () => {
    const inch = new ToolFields<"sides">([{ id: "sides", kind: "count", rule: SIDES_RULE }], () => ({ lengthUnit: "in" }));
    inch.setText("sides", "6");
    expect(inch.count("sides")).toBe(6);
    expect(inch.value("sides")).toBeUndefined();
  });

  it("is quiet while nothing is typed, and the other fields are read as lengths", () => {
    const f = fields();
    expect(f.parse("sides")).toBeNull();
    f.setText("diameter", "2 cm");
    expect(f.value("diameter")).toEqual({ value: 20, unit: "mm" });
    f.setText("diameter", "-3");
    expect(f.hasError()).toBe(true);
  });

  it("answers the count of a field: the typed number, the fallback while empty, null while wrong", () => {
    const f = fields();
    expect(f.countOr("sides", 6)).toBe(6);
    f.setText("sides", "8");
    expect(f.countOr("sides", 6)).toBe(8);
    f.setText("sides", "2");
    expect(f.countOr("sides", 6)).toBeNull();
  });

  it("counts as typed: a valid count alone is a value, a wrong one blocks", () => {
    const f = fields();
    f.open("5", "sides");
    expect(f.hasValues).toBe(true);
    f.setText("sides", "5.5");
    expect(f.hasValues).toBe(false);
  });
});

describe("ToolFields: stages", () => {
  const fields = () => new ToolFields<"a" | "b">([{ id: "a", kind: "length", sign: "positive" }, { id: "b", kind: "angle", sign: "positive" }]);

  it("starts with every field, the first one selected", () => {
    const f = fields();
    expect(f.selected).toBe("a");
    f.next();
    expect(f.selected).toBe("b");
  });

  it("moves the selection to the first field of a stage and lets Tab go round only among the stage's fields", () => {
    const f = fields();
    f.setStage(["b"]);
    expect(f.selected).toBe("b");
    f.next();
    expect(f.selected).toBe("b");
    f.setStage(["a", "b"]);
    f.next();
    expect(f.selected).toBe("a");
    f.next();
    expect(f.selected).toBe("b");
  });

  it("goes back to the stage's first field when typing is closed", () => {
    const f = fields();
    f.setStage(["b"]);
    f.open("5");
    expect(f.active).toBe("b");
    f.close();
    expect(f.active).toBeNull();
    expect(f.selected).toBe("b");
  });
});

describe("curveEndingAt", () => {
  const view = (seed: Parameters<FakeEditor["seed"]>[0], arcs: ReturnType<typeof viewArc>[] = []) => {
    const e = new FakeEditor();
    e.seed(seed);
    e.view.arcs.push(...arcs);
    return e.view;
  };

  it("gives a line's direction away from the line at either end", () => {
    const v = view({ points: [["a", 0, 0], ["b", 10, 0]], lines: [["l1", "a", "b"]] });
    expect(curveEndingAt(v, "b")).toEqual({ id: "l1", kind: "line", direction: [1, 0] });
    expect(curveEndingAt(v, "a")).toEqual({ id: "l1", kind: "line", direction: [-1, 0] });
  });

  it("gives an arc's direction: on at its end, back along the way at its start", () => {
    const v = view({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10]] }, [viewArc("r1", "c", "s", "e")]);
    const atEnd = curveEndingAt(v, "e")!;
    expect(atEnd.kind).toBe("arc");
    expect(atEnd.direction[0]).toBeCloseTo(-1, 12);
    expect(atEnd.direction[1]).toBeCloseTo(0, 12);
    const atStart = curveEndingAt(v, "s")!;
    expect(atStart.direction[0]).toBeCloseTo(0, 12);
    expect(atStart.direction[1]).toBeCloseTo(-1, 12);
  });

  it("takes the newest curve by its id number, a line or an arc", () => {
    const v = view({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10], ["p", 30, 30]], lines: [["l20", "e", "p"]] }, [viewArc("r5", "c", "s", "e")]);
    expect(curveEndingAt(v, "e")?.id).toBe("l20");
    const w = view({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10], ["p", 30, 30]], lines: [["l2", "e", "p"]] }, [viewArc("r5", "c", "s", "e")]);
    expect(curveEndingAt(w, "e")?.id).toBe("r5");
  });

  it("is null where no line or arc ends, for an unknown point and for a curve without a direction", () => {
    const v = view({ points: [["a", 0, 0], ["b", 10, 0], ["z", 50, 50]], lines: [["l1", "a", "b"]] });
    expect(curveEndingAt(v, "z")).toBeNull();
    expect(curveEndingAt(v, "nope")).toBeNull();
    const flat = view({ points: [["a", 3, 3], ["b", 3, 3]], lines: [["l1", "a", "b"]] });
    expect(curveEndingAt(flat, "b")).toBeNull();
  });
});

describe("small helpers", () => {
  const anchor = (at: [number, number], ref?: string): Anchor => ({ kind: ref ? "point" : "free", input: { x: at[0], y: at[1] }, at, ...(ref ? { ref } : {}) });

  it("sameSpot: the same existing point or less than a micron apart", () => {
    expect(sameSpot(anchor([0, 0], "p1"), anchor([5, 5], "p1"))).toBe(true);
    expect(sameSpot(anchor([0, 0]), anchor([0, 0.0000001]))).toBe(true);
    expect(sameSpot(anchor([0, 0]), anchor([0, 0.01]))).toBe(false);
  });

  it("outlineLines closes the polygon", () => {
    expect(outlineLines([[0, 0], [1, 0], [1, 1]])).toEqual([{ a: [0, 0], b: [1, 0] }, { a: [1, 0], b: [1, 1] }, { a: [1, 1], b: [0, 0] }]);
  });

  it("arcPreview runs counter-clockwise from the start to the end, past the turn when it has to", () => {
    const a = arcPreview([0, 0], [10, 0], [0, -10]);
    expect(a.r).toBe(10);
    expect(a.start).toBe(0);
    expect(a.end).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(arcPreview([0, 0], [10, 0], [0, 10], true)).toMatchObject({ construction: true });
  });

  it("labelOnly has no length to draw, lengthAlong runs along the segment itself", () => {
    expect(labelOnly([3, 4], [0, -1], 30)).toEqual({ shape: "linear", a: [3, 4], b: [3, 4], n: [0, -1], offsetPx: 30 });
    expect(lengthAlong([0, 0], [10, 0])).toEqual({ shape: "linear", a: [0, 0], b: [10, 0], n: [-0, 1], offsetPx: 0 });
  });
});
