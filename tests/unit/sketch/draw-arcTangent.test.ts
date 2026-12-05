// The tangent arc tool: it starts only on the end point of a line or an arc and leaves it in the same direction; the shape ties them with
// a tangent constraint. Clockwise arcs are stored from their end; a typed radius puts the end on that circle.
import { describe, expect, it } from "vitest";
import type { ArcTangentTool } from "../../../app/src/screens/sketch/draw/arcTangent.ts";
import { harness, onPoint, viewArc } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<ArcTangentTool>("arcTangent", seed);
const LINE = { points: [["p1", 0, 0], ["p2", 10, 0]] as [string, number, number][], lines: [["l1", "p1", "p2"]] as [string, string, string][] };

describe("arcTangent", () => {
  it("starts on the end of a line and bends towards the pointer: counter-clockwise when the pointer is on the left", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    expect(h.tool.prompt()).toBe("arcTangentEnd");
    await h.click(20, 10);
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("arc");
    expect(input).toEqual({ center: { x: expect.closeTo(10, 9), y: expect.closeTo(10, 9) }, start: { snap: "p2" }, end: { x: 20, y: 10 }, tangentTo: "l1" });
    expect(h.actions).toEqual([{ kind: "arcTangent" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("stores an arc that bends to the right from its end", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    await h.click(20, -10);
    const [, input] = h.shapes()[0]!;
    expect(input.start).toEqual({ x: 20, y: -10 });
    expect(input.end).toEqual({ snap: "p2" });
    expect(input.tangentTo).toBe("l1");
  });

  it("leaves a line from either end in the direction away from the line", async () => {
    const h = setup(LINE);
    // From the first point the line runs to +u, so the arc leaves towards -u: an arc bending up and to the left.
    await h.click(0, 0, onPoint("p1"));
    await h.click(-10, 10);
    const [, input] = h.shapes()[0]!;
    expect(input.tangentTo).toBe("l1");
    // The centre is on the normal of the line through (0, 0), at (0, 10): the arc bends up and to the right of its direction (-1, 0).
    expect((input.center as { x: number; y: number }).x).toBeCloseTo(0, 9);
    expect((input.center as { x: number; y: number }).y).toBeCloseTo(10, 9);
  });

  it("continues an arc at its end (counter-clockwise on) and at its start (clockwise on)", async () => {
    const seed = { points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10]] as [string, number, number][] };
    const atEnd = setup(seed);
    atEnd.editor.view.arcs.push(viewArc("r1", "c", "s", "e"));
    await atEnd.click(0, 10, onPoint("e"));
    // The arc ran counter-clockwise into (0, 10), so the new one leaves it towards -u. The end at (-10, 20) is on the right of that
    // direction: it bends clockwise, so it is stored from its end, and its centre is at (0, 20).
    await atEnd.click(-10, 20);
    const first = atEnd.shapes()[0]![1];
    expect(first.tangentTo).toBe("r1");
    expect(first.start).toEqual({ x: -10, y: 20 });
    expect(first.end).toEqual({ snap: "e" });
    expect((first.center as { x: number; y: number }).x).toBeCloseTo(0, 9);
    expect((first.center as { x: number; y: number }).y).toBeCloseTo(20, 9);

    const atStart = setup(seed);
    atStart.editor.view.arcs.push(viewArc("r1", "c", "s", "e"));
    await atStart.click(10, 0, onPoint("s"));
    // The arc ran counter-clockwise away from the start, so the new one leaves it the other way, towards -v.
    await atStart.click(20, -10);
    const second = atStart.shapes()[0]![1];
    expect(second.tangentTo).toBe("r1");
    // The circle touches the vertical through (10, 0) there and passes (20, -10): its centre is (20, 0), and it bends counter-clockwise.
    expect((second.center as { x: number; y: number }).x).toBeCloseTo(20, 9);
    expect((second.center as { x: number; y: number }).y).toBeCloseTo(0, 9);
    expect(second.start).toEqual({ snap: "s" });
  });

  it("takes the newest curve when several end at the point", async () => {
    const h = setup({ points: [["p1", 0, 0], ["p2", 10, 0], ["p3", 10, 10]], lines: [["l1", "p1", "p2"], ["l4", "p3", "p2"]] });
    await h.click(10, 0, onPoint("p2"));
    await h.click(20, 5);
    expect(h.shapes()[0]![1].tangentTo).toBe("l4");
  });

  it("ignores a first click that is not the end point of a line or an arc", async () => {
    const h = setup({ ...LINE, points: [...LINE.points, ["p9", 50, 50]] });
    await h.click(30, 30);
    expect(h.tool.inProgress()).toBe(false);
    await h.click(50, 50, onPoint("p9"));
    expect(h.tool.inProgress()).toBe(false);
    await h.click(5, 0, { kind: "line", id: "l1", u: 5, v: 0 });
    expect(h.tool.inProgress()).toBe(false);
    expect(h.tool.prompt()).toBe("arcTangentStart");
    expect(h.shapes()).toEqual([]);
  });

  it("refuses an end on the tangent line, and keeps the start so it can be set again", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    await h.click(30, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    await h.click(30, 10);
    expect(h.shapes()).toHaveLength(1);
  });

  it("a typed radius sets the circle, the end follows the pointer's direction from its centre, and the radius becomes a dimension", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    h.move(10, 40);
    h.tool.typed.setText("arcRadius", "5");
    await h.tool.commitTyped();
    const [, input] = h.shapes()[0]!;
    // The pointer is on the left of the direction: the centre is at (10, 5); the end is on the circle towards (10, 40): the top, (10, 10).
    expect((input.center as { x: number; y: number }).y).toBeCloseTo(5, 9);
    expect((input.end as { x: number; y: number }).y).toBeCloseTo(10, 9);
    expect(input.start).toEqual({ snap: "p2" });
    expect(input.radius).toEqual({ value: 5, unit: "mm" });
  });

  it("shows the arc from the start to the pointer with the tangent hint", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    h.move(20, 10);
    const preview = h.tool.preview();
    expect(preview?.arcs).toHaveLength(1);
    expect(preview?.arcs?.[0]?.r).toBeCloseTo(10, 9);
    expect(preview?.hints).toContainEqual({ kind: "tangent", at: [10, 0] });
    expect(h.tool.liveFields().map((f) => f.id)).toEqual(["arcRadius"]);
    expect(h.tool.liveFields()[0]!.value).toBeCloseTo(10, 9);
  });

  it("forgets the start and the curve on reset", async () => {
    const h = setup(LINE);
    await h.click(10, 0, onPoint("p2"));
    h.tool.reset();
    expect(h.tool.inProgress()).toBe(false);
    expect(h.tool.prompt()).toBe("arcTangentStart");
  });
});
