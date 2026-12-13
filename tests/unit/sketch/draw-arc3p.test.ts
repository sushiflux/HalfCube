// The three point arc tool: the start, the end and a point the arc passes through; an arc drawn clockwise is stored from its end.
import { describe, expect, it } from "vitest";
import type { Arc3PTool } from "../../../app/src/screens/sketch/draw/arc3p.ts";
import { harness, onPoint, pointer } from "./arc-harness.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

const setup = (seed?: Parameters<typeof harness>[1], options?: Parameters<typeof harness>[2]) => harness<Arc3PTool>("arc3p", seed, options);

describe("arc3p", () => {
  it("makes the arc through the three points: the centre between them, counter-clockwise from the start", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    expect(h.shapes()).toEqual([]);
    await h.click(0, 10);
    expect(h.shapes()).toEqual([["arc", { center: { x: 0, y: expect.closeTo(0, 9) }, start: { x: 10, y: 0 }, end: { x: -10, y: 0 } }]]);
    expect(h.actions).toEqual([{ kind: "arc3p" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.tool.inProgress()).toBe(false);
  });

  it("stores an arc the user went round clockwise from the second point to the first", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, -10);
    const [, input] = h.shapes()[0]!;
    expect(input.start).toEqual({ x: -10, y: 0 });
    expect(input.end).toEqual({ x: 10, y: 0 });
  });

  it("takes existing points as they are and points on a curve as points on it", async () => {
    const h = setup({ points: [["p1", 10, 0], ["p2", 40, 40], ["p3", 40, 0]], lines: [["l1", "p2", "p3"]] });
    await h.click(10, 0, onPoint("p1"));
    await h.click(-10, 0, { kind: "line", id: "l1", u: -10, v: 0 });
    await h.click(0, 10);
    const [, input] = h.shapes()[0]!;
    expect(input.start).toEqual({ snap: "p1" });
    expect(input.end).toEqual({ x: -10, y: 0, onCurve: "l1" });
  });

  it("refuses three points on a line and keeps the first two, so the third can be set again", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    await h.click(5, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    expect(h.tool.prompt()).toBe("arc3pThrough");
    await h.click(5, 5);
    expect(h.shapes()).toHaveLength(1);
  });

  it("shows the chord, then the arc following the pointer, and the hints of existing points", async () => {
    const h = setup({ points: [["p1", 10, 0]] });
    await h.click(10, 0, onPoint("p1"));
    h.move(-10, 0);
    expect(h.tool.preview()?.lines).toEqual([{ a: [10, 0], b: [-10, 0], construction: true }]);
    expect(h.tool.preview()?.hints).toEqual([{ kind: "coincident", at: [10, 0] }]);
    await h.click(-10, 0);
    h.move(0, 10);
    const arc = h.tool.preview()?.arcs?.[0];
    expect(arc?.r).toBeCloseTo(10, 9);
    expect(arc?.end).toBeCloseTo(Math.PI, 9);
    expect(arc?.start).toBeCloseTo(0, 9);
  });

  it("walks through its prompts and forgets everything on reset (Esc)", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("arc3pStart");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("arc3pEnd");
    await h.click(10, 0);
    expect(h.tool.prompt()).toBe("arc3pThrough");
    h.tool.reset();
    expect(h.tool.inProgress()).toBe(false);
    expect(h.tool.preview()).toBeNull();
  });

  it("does not finish the tool when the editor refuses the arc", async () => {
    const h = setup(undefined, { refuse: true });
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, 10);
    expect(h.shapes()).toHaveLength(1);
    expect(h.done).not.toHaveBeenCalled();
    expect(h.tool.inProgress()).toBe(false);
  });

  it("takes the last click back while an undo group is open, and takes it again later", async () => {
    const h = setup();
    const group = h.editor.beginGroup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.tool.down(pointer(0, 10));
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    group.close();
    await h.tool.down(pointer(0, 10));
    expect(h.shapes()).toHaveLength(1);
  });

  it("has the toolbar entry of the arc family and the key A of the HalfCube preset", async () => {
    const { default: module } = await import("../../../app/src/screens/sketch/draw/arc3p.ts");
    expect(module).toMatchObject({ id: "arc3p", glyph: "toolArc3P", draws: true, order: 40, repeatable: true, toolbar: { group: "create", family: "arc" } });
    expect(PRESETS.standard[`sketch:${module.id}`]).toBe("A");
  });
});
