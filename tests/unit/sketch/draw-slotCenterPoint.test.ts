// The slot tool by its middle and one outermost point: the other end mirrors the first; an existing point as the middle is tied to the
// middle of the centre line.
import { describe, expect, it } from "vitest";
import type { SlotCenterPointTool } from "../../../app/src/screens/sketch/draw/slotCenterPoint.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<SlotCenterPointTool>("slotCenterPoint", seed);

describe("slotCenterPoint", () => {
  it("mirrors the clicked end through the middle: the cap centres lie half a width inside both ends", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(15, 0);
    await h.click(0, 3);
    expect(h.shapes()).toEqual([["slot", { kind: "straight", c1: { x: -12, y: 0 }, c2: { x: 12, y: 0 }, width: { value: 6, unit: "mm" }, dimension: false }]]);
    expect(h.actions).toEqual([{ kind: "slotCenterPoint" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("ties an existing point, the origin or a point on a curve as the middle to the middle of the centre line; a free middle is not stored", async () => {
    const h = setup({ points: [["p1", 0, 0]] });
    await h.click(0, 0, onPoint("p1"));
    await h.click(15, 0);
    await h.click(0, 3);
    expect(h.shapes()[0]![1]).toMatchObject({ middle: { snap: "p1" } });

    const free = setup();
    await free.click(0, 0);
    await free.click(15, 0);
    await free.click(0, 3);
    expect("middle" in free.shapes()[0]![1]).toBe(false);

    const origin = setup();
    await origin.click(0, 0, { kind: "origin" });
    await origin.click(15, 0);
    await origin.click(0, 3);
    expect(origin.shapes()[0]![1]).toMatchObject({ middle: { snap: "@origin" } });
  });

  it("works along any direction", async () => {
    const h = setup();
    await h.click(10, 10);
    await h.click(10, 30);
    await h.click(13, 10);
    expect(h.shapes()[0]![1]).toMatchObject({ c1: { x: 10, y: expect.closeTo(-7, 9) }, c2: { x: 10, y: expect.closeTo(27, 9) }, width: { value: 6 } });
  });

  it("refuses a width that leaves no room between the caps; the click is taken back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(3, 0);
    await h.click(0, 4);
    expect(h.shapes()).toEqual([]);
    await h.click(0, 1);
    expect(h.shapes()).toHaveLength(1);
  });

  it("uses its own prompts", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("slotCenterPointMiddle");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("slotCenterPointEnd");
    await h.click(5, 0);
    expect(h.tool.prompt()).toBe("slotCenterPointWidth");
  });
});
