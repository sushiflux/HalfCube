// The generic commands of the line, rectangle and circle shapes (sketch.centerline.add, sketch.rectangle3p.add, sketch.circle2p.add,
// sketch.circle3p.add): they exist, take their parameters (a length with a unit, a point that may be an existing one), make one undo step and
// answer in the shape's own words when it refuses. The shapes whose id has a hyphen have their command under the camel case word
// (sketch.lineMidpoint.add, sketch.rectangleCenter.add, sketch.circleTan.add).
import { describe, expect, it } from "vitest";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

async function withSketchOpen() {
  const s = setup();
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  const sketchOf = (): SketchData => (s.store.getSnapshot().timeline as SketchFeature[]).find((f) => f.id === sketch)!.sketch;
  return { ...s, sketch, sketchOf };
}

describe("which shapes have a command", () => {
  it("defines the four whose ids are command words, and the three with a hyphen under their camel case word", () => {
    const { commands } = setup();
    for (const id of ["centerline", "rectangle3p", "circle2p", "circle3p"]) expect([id, commands.has(`sketch.${id}.add`)]).toEqual([id, true]);
    for (const word of ["lineMidpoint", "rectangleCenter", "circleTan"]) expect([word, commands.has(`sketch.${word}.add`)]).toEqual([word, true]);
    for (const id of ["line-midpoint", "rectangle-center", "circle-tan"]) expect([id, commands.has(`sketch.${id}.add`)]).toEqual([id, false]);
  });
});

describe("sketch.centerline.add", () => {
  it("makes a centre line, with a length that is read in the unit it carries, in one undo step", async () => {
    const s = await withSketchOpen();
    const before = undoDepth(s.store);
    const answer = okResult<{ added: { lines?: string[]; points?: string[] } }>(
      await s.commands.run("sketch.centerline.add", { start: { x: 0, y: 0 }, end: { x: 40, y: 0 }, length: "4 cm" }),
    );
    expect(answer.added.lines).toHaveLength(1);
    expect(s.sketchOf().lines[0]).toMatchObject({ construction: true, role: "centerline" });
    expect(s.sketchOf().constraints.find((c) => c.kind === "distance")).toMatchObject({ value: { value: 40, unit: "mm" } });
    expect(undoDepth(s.store)).toBe(before + 1);
  });

  it("answers invalid_params for a point that is not a point and a length that is not positive", async () => {
    const s = await withSketchOpen();
    expect(await s.commands.run("sketch.centerline.add", { start: 5, end: { x: 1, y: 1 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.centerline.add", { start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, length: "-3" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("needs an open sketch", async () => {
    const s = setup();
    expect(await s.commands.run("sketch.centerline.add", { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("sketch.rectangle3p.add", () => {
  it("makes the rectangle with the width on the left of the first edge, and one on the right for a negative width", async () => {
    const s = await withSketchOpen();
    okResult(await s.commands.run("sketch.rectangle3p.add", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, width: "4" }));
    okResult(await s.commands.run("sketch.rectangle3p.add", { a: { x: 0, y: 20 }, b: { x: 10, y: 20 }, width: "-3 mm" }));
    const ys = s.sketchOf().points.map((p) => p.y);
    expect(ys).toEqual([0, 0, 4, 4, 20, 20, 17, 17]);
    expect(s.sketchOf().steps!.map((step) => step.kind)).toEqual(["rectangle", "rectangle"]);
  });

  it("refuses a width of 0 in the shape's words", async () => {
    const s = await withSketchOpen();
    expect(await s.commands.run("sketch.rectangle3p.add", { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, width: "0" })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("The width of a rectangle must be a length other than 0.") },
    });
  });
});

describe("sketch.circle2p.add and sketch.circle3p.add", () => {
  it("make a circle through two points (the diameter as given, or measured) and through three", async () => {
    const s = await withSketchOpen();
    okResult(await s.commands.run("sketch.circle2p.add", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, diameter: "10" }));
    okResult(await s.commands.run("sketch.circle3p.add", { p1: { x: 20, y: 0 }, p2: { x: 30, y: 0 }, p3: { x: 25, y: 5 }, construction: true }));
    const sketch = s.sketchOf();
    expect(sketch.circles.map((c) => [c.radius, c.construction])).toEqual([[5, false], [expect.closeTo(5, 9), true]]);
    expect(sketch.steps!.map((step) => step.kind)).toEqual(["circle", "circle"]);
  });

  it("circle3p refuses three points on a line with the shape's message", async () => {
    const s = await withSketchOpen();
    const answer = await s.commands.run("sketch.circle3p.add", { p1: { x: 0, y: 0 }, p2: { x: 1, y: 0 }, p3: { x: 2, y: 0 } });
    expect(answer).toMatchObject({ ok: false, error: { message: expect.stringContaining("The three points lie on one line") } });
  });
});

describe("sketch.lineMidpoint.add", () => {
  it("makes the line from its middle and one end, with the other end mirrored and the length as a dimension, in one undo step", async () => {
    const s = await withSketchOpen();
    const before = undoDepth(s.store);
    okResult(await s.commands.run("sketch.lineMidpoint.add", { mid: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: "2 cm" }));
    const sketch = s.sketchOf();
    expect(sketch.lines).toHaveLength(1);
    expect(sketch.points.map((p) => [p.x, p.y]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual([[-10, 0], [0, 0], [10, 0]]);
    expect(sketch.constraints.find((c) => c.kind === "midpoint")).toBeDefined();
    expect(sketch.constraints.find((c) => c.kind === "distance")).toMatchObject({ value: { value: 20, unit: "mm" } });
    expect(sketch.steps!.map((step) => step.kind)).toEqual(["line"]);
    expect(undoDepth(s.store)).toBe(before + 1);
  });

  it("refuses the same point twice in the shape's words, and a length that is not positive", async () => {
    const s = await withSketchOpen();
    expect(await s.commands.run("sketch.lineMidpoint.add", { mid: { x: 1, y: 1 }, end: { x: 1, y: 1 } })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("A line from its middle needs two different points.") },
    });
    expect(await s.commands.run("sketch.lineMidpoint.add", { mid: { x: 0, y: 0 }, end: { x: 1, y: 1 }, length: "-3" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("sketch.rectangleCenter.add", () => {
  it("makes the rectangle around the centre, with width and height as dimensions, in one undo step", async () => {
    const s = await withSketchOpen();
    const before = undoDepth(s.store);
    okResult(await s.commands.run("sketch.rectangleCenter.add", { center: { x: 0, y: 0 }, corner: { x: 20, y: 10 }, width: "40", height: "2 cm" }));
    const sketch = s.sketchOf();
    // Four sides and the construction diagonal.
    expect(sketch.lines.filter((l) => !l.construction)).toHaveLength(4);
    expect(sketch.lines.filter((l) => l.construction)).toHaveLength(1);
    expect(sketch.constraints.filter((c) => c.kind === "distance").map((c) => (c as { value: unknown }).value)).toEqual([{ value: 40, unit: "mm" }, { value: 20, unit: "mm" }]);
    expect(sketch.steps!.map((step) => step.kind)).toEqual(["rectangle"]);
    expect(undoDepth(s.store)).toBe(before + 1);
  });

  it("refuses a corner in line with the centre in the shape's words", async () => {
    const s = await withSketchOpen();
    expect(await s.commands.run("sketch.rectangleCenter.add", { center: { x: 0, y: 0 }, corner: { x: 5, y: 0 } })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("The corner of a rectangle must differ from its centre in both directions.") },
    });
  });
});

describe("sketch.circleTan.add", () => {
  async function withLines() {
    const s = await withSketchOpen();
    for (const [a, b] of [[{ x: 0, y: 0 }, { x: 100, y: 0 }], [{ x: 0, y: 0 }, { x: 30, y: 80 }], [{ x: 100, y: 0 }, { x: 30, y: 80 }]] as const) {
      okResult(await s.commands.run("sketch.centerline.add", { start: a, end: b }));
    }
    return { ...s, ids: s.sketchOf().lines.map((l) => l.id) };
  }

  it("makes the circle that touches two lines for a radius, tangent to both, in one undo step", async () => {
    const s = await withLines();
    const before = undoDepth(s.store);
    okResult(await s.commands.run("sketch.circleTan.add", { targets: [s.ids[0], s.ids[1]], near: [{ x: 30, y: 0 }, { x: 9, y: 24 }], radius: "10" }));
    const sketch = s.sketchOf();
    expect(sketch.circles).toHaveLength(1);
    expect(sketch.circles[0]!.radius).toBe(10);
    expect(sketch.constraints.filter((c) => c.kind === "tangent")).toHaveLength(2);
    expect(sketch.steps!.at(-1)).toMatchObject({ kind: "circle" });
    expect(undoDepth(s.store)).toBe(before + 1);
  });

  it("makes the circle that touches three lines without a radius", async () => {
    const s = await withLines();
    okResult(await s.commands.run("sketch.circleTan.add", { targets: s.ids, near: [{ x: 40, y: 0 }, { x: 60, y: 34 }, { x: 11.5, y: 30.7 }] }));
    expect(s.sketchOf().circles[0]!.radius).toBeCloseTo(27.4215, 3);
  });

  it("answers invalid_params for one curve or four, and in the shape's words for a radius with three curves", async () => {
    const s = await withLines();
    expect(await s.commands.run("sketch.circleTan.add", { targets: [s.ids[0]], near: [{ x: 1, y: 0 }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.circleTan.add", { targets: [...s.ids, "l9"], near: [{ x: 1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 }] })).toMatchObject({
      ok: false,
      error: { code: "invalid_params" },
    });
    expect(await s.commands.run("sketch.circleTan.add", { targets: s.ids, near: [{ x: 40, y: 0 }, { x: 60, y: 34 }, { x: 11.5, y: 30.7 }], radius: "5" })).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining("A circle that touches three curves has no radius to choose.") },
    });
  });
});
