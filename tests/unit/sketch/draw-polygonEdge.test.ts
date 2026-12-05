// The polygon tool built on an edge: two clicks give the first side, the polygon lies on its left; the number of sides and the length of the
// edge can be typed.
import { describe, expect, it } from "vitest";
import type { PolygonEdgeTool } from "../../../app/src/screens/sketch/polygon-tools.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<PolygonEdgeTool>("polygonEdge", seed);

describe("polygonEdge", () => {
  it("makes a hexagon on the edge between the two clicks; the length the clicks give sizes it and is no dimension", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    expect(h.shapes()).toEqual([["polygon", { mode: "edge", sides: 6, from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, length: { value: 10, unit: "mm" }, dimension: false }]]);
    expect(h.actions).toEqual([{ kind: "polygonEdge" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("keeps existing points as the corners", async () => {
    const h = setup({ points: [["p1", 0, 0], ["p2", 10, 0]] });
    await h.click(0, 0, onPoint("p1"));
    await h.click(10, 0, onPoint("p2"));
    expect(h.shapes()[0]![1]).toMatchObject({ from: { snap: "p1" }, to: { snap: "p2" } });
  });

  it("a typed length puts the second corner that far from the first, towards the pointer, and keeps the number of sides typed", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(0, 5);
    h.tool.typed.setText("sides", "5");
    h.tool.typed.setText("length", "12");
    await h.tool.commitTyped();
    const input = h.shapes()[0]![1];
    expect(input).toMatchObject({ mode: "edge", sides: 5, from: { x: 0, y: 0 }, length: { value: 12, unit: "mm" }, dimension: true });
    const to = input.to as { x: number; y: number };
    expect(to.x).toBeCloseTo(0, 9);
    expect(to.y).toBeCloseTo(12, 9);
  });

  it("shows the polygon on the left of the edge and the circle through its corners", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    const preview = h.tool.preview()!;
    expect(preview.lines).toHaveLength(6);
    expect(preview.circles).toHaveLength(1);
    expect(preview.circles![0]).toMatchObject({ construction: true });
    expect(preview.circles![0]!.r).toBeCloseTo(10, 9);
    // A hexagon on the edge from (0, 0) to (10, 0): its centre lies above, at (5, 8.66).
    expect(preview.circles![0]!.c[0]).toBeCloseTo(5, 9);
    expect(preview.circles![0]!.c[1]).toBeCloseTo(5 * Math.sqrt(3), 9);
    // Going the other way round the polygon is on the other side.
    h.tool.reset();
  });

  it("puts the polygon on the other side when the edge is drawn the other way", async () => {
    const h = setup();
    await h.click(10, 0);
    h.move(0, 0);
    expect(h.tool.preview()!.circles![0]!.c[1]).toBeLessThan(0);
  });

  it("has the number of sides first and the length second, in its live fields", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    expect(h.tool.liveFields().map((f) => [f.id, f.value])).toEqual([["sides", 6], ["length", 10]]);
    expect(h.tool.typed.selected).toBe("sides");
    expect(h.tool.prompt()).toBe("polygonEdgeEnd");
  });

  it("makes nothing from a second click on the first corner", async () => {
    const h = setup();
    await h.click(3, 3);
    await h.click(3, 3);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
  });
});
