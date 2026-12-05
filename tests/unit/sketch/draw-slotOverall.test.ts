// The slot tool by overall length: the two outermost points and the width; the end arcs' centres lie half a width inside the ends.
import { describe, expect, it } from "vitest";
import type { SlotOverallTool } from "../../../app/src/screens/sketch/draw/slotOverall.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<SlotOverallTool>("slotOverall", seed);

describe("slotOverall", () => {
  it("puts the cap centres half a width inside the clicked ends", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(30, 0);
    await h.click(15, 5);
    expect(h.shapes()).toEqual([["slot", { kind: "straight", c1: { x: 5, y: 0 }, c2: { x: 25, y: 0 }, width: { value: 10, unit: "mm" }, dimension: false }]]);
    expect(h.actions).toEqual([{ kind: "slotOverall" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("makes the cap centres free points, even where an existing point was clicked (the click is an end, not a centre)", async () => {
    const h = setup({ points: [["p1", 0, 0]] });
    await h.click(0, 0, onPoint("p1"));
    await h.click(30, 0);
    await h.click(15, 5);
    const input = h.shapes()[0]![1] as { c1: object; c2: object };
    expect("snap" in input.c1).toBe(false);
    expect("snap" in input.c2).toBe(false);
  });

  it("refuses a width as large as the length: the slot would be a circle; the last click is taken back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    await h.click(5, 5);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    await h.click(5, 3);
    expect(h.shapes()).toHaveLength(1);
    expect(h.shapes()[0]![1]).toMatchObject({ c1: { x: 3, y: 0 }, c2: { x: 7, y: 0 }, width: { value: 6 } });
  });

  it("a typed width that is too large for the length makes nothing", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    h.move(5, 1);
    h.tool.typed.setText("width", "12");
    await h.tool.commitTyped();
    expect(h.shapes()).toEqual([]);
    h.tool.typed.setText("width", "4");
    await h.tool.commitTyped();
    expect(h.shapes()).toHaveLength(1);
  });

  it("previews the whole slot with the overall length as clicked", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(30, 0);
    h.move(15, 5);
    const lines = h.tool.preview()!.lines!;
    // The straight sides run between the cap centres (5 to 25), the arcs reach the ends at 0 and 30.
    expect(lines[0]).toEqual({ a: [5, 5], b: [25, 5] });
    expect(h.tool.preview()!.arcs![0]!.r).toBeCloseTo(5, 9);
  });

  it("uses its own prompts", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("slotOverallFirst");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("slotOverallSecond");
    await h.click(10, 0);
    expect(h.tool.prompt()).toBe("slotOverallWidth");
  });
});
