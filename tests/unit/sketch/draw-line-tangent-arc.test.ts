// The line tool's tangent arc: pressing on the point the chain stands on and dragging away makes an arc that leaves the last line (or arc) in
// the same direction, instead of a line; the chain goes on from the arc's end. Plain clicks and drags elsewhere still make lines.
import { describe, expect, it } from "vitest";
import type { LineTool } from "../../../app/src/screens/sketch/draw/line.ts";
import { harness, pointer } from "./arc-harness.ts";

const setup = () => harness<LineTool>("line");
const calls = (h: ReturnType<typeof setup>, name: string) => h.editor.calls.filter((c) => c.name === name);

/** A chain with one segment from (0, 0) to (20, 0): the tool stands on its end. */
async function oneSegment() {
  const h = setup();
  await h.click(0, 0);
  await h.click(20, 0);
  expect(h.tool.inProgress()).toBe(true);
  return h;
}

/** Presses on the chain's point, drags to (u, v) in steps and lets go. */
async function dragFromEnd(h: ReturnType<typeof setup>, u: number, v: number, from: [number, number] = [20, 0]): Promise<void> {
  const down = pointer(from[0], from[1]);
  h.tool.hover(down);
  await h.tool.down(down);
  for (const t of [0.25, 0.5, 0.75, 1]) h.tool.hover(pointer(from[0] + (u - from[0]) * t, from[1] + (v - from[1]) * t));
  await h.tool.up(pointer(u, v));
}

describe("the line tool's tangent arc", () => {
  it("drags an arc out of the end of the last line, tangent to it, ending where the pointer is let go", async () => {
    const h = await oneSegment();
    await dragFromEnd(h, 30, 10);
    expect(calls(h, "addLine")).toHaveLength(1);
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("arc");
    const lineEnd = h.editor.view.lines[0]!.p2;
    expect(input).toMatchObject({ start: { snap: lineEnd }, end: { x: 30, y: 10 }, tangentTo: h.editor.view.lines[0]!.id });
    // The circle touches the line at (20, 0) and passes (30, 10): its centre is (20, 10).
    expect((input.center as { x: number; y: number }).x).toBeCloseTo(20, 9);
    expect((input.center as { x: number; y: number }).y).toBeCloseTo(10, 9);
    expect(h.actions.at(-1)).toEqual({ kind: "arcTangent" });
  });

  it("stores an arc bending to the right from its end", async () => {
    const h = await oneSegment();
    await dragFromEnd(h, 30, -10);
    const [, input] = h.shapes()[0]!;
    expect(input.start).toEqual({ x: 30, y: -10 });
    expect(input.end).toEqual({ snap: h.editor.view.lines[0]!.p2 });
  });

  it("shows the arc while dragging, and nothing but the point for a short drag", async () => {
    const h = await oneSegment();
    const down = pointer(20, 0);
    await h.tool.down(down);
    h.tool.hover(pointer(20.1, 0));
    expect(h.tool.preview()?.arcs).toBeUndefined();
    h.tool.hover(pointer(30, 10));
    const preview = h.tool.preview()!;
    expect(preview.arcs).toHaveLength(1);
    expect(preview.arcs![0]!.r).toBeCloseTo(10, 9);
    expect(preview.hints).toEqual([{ kind: "tangent", at: [20, 0] }]);
    expect(preview.lines).toBeUndefined();
    expect(h.tool.liveFields()).toEqual([]);
  });

  it("goes on from the end of the arc: the next click makes a line from there", async () => {
    const h = await oneSegment();
    // The fake editor only records a shape: make it put the arc into the view like the real one (the centre, the new end and the arc).
    const record = h.editor.addShape.bind(h.editor);
    h.editor.addShape = async (id, input) => {
      const outcome = await record(id, input);
      const i = input as { start: { snap?: string }; end: { snap?: string; x?: number; y?: number } };
      h.editor.view.points.push({ id: "pc", x: 20, y: 10, state: "under" }, { id: "pe", x: 30, y: 10, state: "under" });
      h.editor.view.arcs.push({ id: "r60", center: "pc", start: i.start.snap ?? "pe", end: i.end.snap ?? "pe", construction: false, state: "under" });
      return outcome;
    };
    await dragFromEnd(h, 30, 10);
    expect(h.tool.inProgress()).toBe(true);
    expect(h.tool.prompt()).toBe("lineEnd");
    await h.click(40, 30);
    const second = calls(h, "addLine")[1]!;
    expect(second.args[0]).toEqual({ snap: "pe" });
  });

  it("finishes the chain when the arc ends on an existing point", async () => {
    const h = await oneSegment();
    h.editor.seed({ points: [["p77", 30, 10]] });
    const down = pointer(20, 0);
    await h.tool.down(down);
    h.tool.hover(pointer(30, 10, ));
    await h.tool.up(pointer(30, 10, { kind: "point", id: "p77" }));
    expect(h.shapes()).toHaveLength(1);
    expect(h.shapes()[0]![1].end).toEqual({ snap: "p77" });
    expect(h.tool.inProgress()).toBe(false);
  });

  it("is a click on the chain's point and nothing else when there is no drag", async () => {
    const h = await oneSegment();
    const p = pointer(20, 0);
    await h.tool.down(p);
    await h.tool.up(p);
    expect(h.shapes()).toEqual([]);
    expect(calls(h, "addLine")).toHaveLength(1);
    expect(h.tool.inProgress()).toBe(true);
  });

  it("makes no arc when the pointer is let go on the line's own direction, and the chain stays", async () => {
    const h = await oneSegment();
    await dragFromEnd(h, 40, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
  });

  it("does not arm away from the point: a click elsewhere still makes the next line, a drag there too", async () => {
    const h = await oneSegment();
    await h.click(30, 20);
    expect(calls(h, "addLine")).toHaveLength(2);
    expect(h.shapes()).toEqual([]);
  });

  it("does not arm on the first point of a chain (nothing to be tangent to): a press and drag there makes a line", async () => {
    const h = setup();
    await h.tool.down(pointer(0, 0));
    await h.tool.up(pointer(20, 0));
    expect(calls(h, "addLine")).toHaveLength(1);
    expect(h.shapes()).toEqual([]);
  });

  it("Esc ends the press: nothing is made", async () => {
    const h = await oneSegment();
    await h.tool.down(pointer(20, 0));
    h.tool.hover(pointer(30, 10));
    h.tool.reset();
    expect(h.tool.preview()).toBeNull();
    expect(h.shapes()).toEqual([]);
  });

  it("a refused arc leaves the chain finished and the tool free for the next try", async () => {
    const h = await oneSegment();
    h.editor.refuse = (name) => (name === "addShape" ? { ok: false, reason: "invalid", message: "Refused for the test." } : undefined);
    await dragFromEnd(h, 30, 10);
    expect(h.shapes()).toHaveLength(1);
    expect(h.tool.inProgress()).toBe(false);
  });

  it("continues a tangent arc with another one (the curve the chain stands on is an arc then)", async () => {
    const h = setup();
    // A chain that stands on the end of an arc already: seed the arc and its points in the view and start on its end.
    h.editor.seed({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10]] });
    h.editor.view.arcs.push({ id: "r1", center: "c", start: "s", end: "e", construction: false, state: "under" });
    await h.click(0, 10, { kind: "point", id: "e" });
    await dragFromEnd(h, -10, 20, [0, 10]);
    const [, input] = h.shapes()[0]!;
    expect(input.tangentTo).toBe("r1");
  });
});
