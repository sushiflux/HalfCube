// The arc slot tool through three points: the cap centres and a third point on the arc between them, then the width (twice the pointer's
// distance from the arc through the cap centres).
import { describe, expect, it } from "vitest";
import type { Tool } from "../../../app/src/screens/sketch/tool.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<Tool>("slotArc3p", seed);

describe("slotArc3p", () => {
  it("finds the centre of the arc through the three points and the width from the fourth click", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, 10);
    expect(h.shapes()).toEqual([]);
    await h.click(0, 13);
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("slot");
    expect(input).toMatchObject({ kind: "arc", cap1: { x: 10, y: 0 }, cap2: { x: -10, y: 0 }, width: { value: 6, unit: "mm" } });
    expect((input.center as { x: number; y: number }).x).toBeCloseTo(0, 9);
    expect((input.center as { x: number; y: number }).y).toBeCloseTo(0, 9);
    expect(h.actions).toEqual([{ kind: "slotArc3p" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("orders the cap centres counter-clockwise: an arc drawn clockwise has them swapped", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, -10);
    await h.click(0, -7);
    expect(h.shapes()[0]![1]).toMatchObject({ cap1: { x: -10, y: 0 }, cap2: { x: 10, y: 0 }, width: { value: 6 } });
  });

  it("measures the width inside and outside the arc alike", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, 10);
    await h.click(0, 7);
    // The width the pointer gives sizes the slot and is no dimension.
    expect(h.shapes()[0]![1]).toMatchObject({ width: { value: 6 }, dimension: false });
  });

  it("keeps existing points as the cap centres", async () => {
    const h = setup({ points: [["p1", 10, 0], ["p2", -10, 0]] });
    await h.click(10, 0, onPoint("p1"));
    await h.click(-10, 0, onPoint("p2"));
    await h.click(0, 10);
    await h.click(0, 13);
    expect(h.shapes()[0]![1]).toMatchObject({ cap1: { snap: "p1" }, cap2: { snap: "p2" } });
  });

  it("does not keep a third point on the line of the cap centres, and refuses a width too large for the arc", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    // Three points on a line make no centre: the third click is not kept, the tool still waits for it.
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("slotArc3pThrough");
    await h.click(0, 10);
    expect(h.tool.prompt()).toBe("slotArc3pWidth");
    await h.click(0, 40);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    await h.click(0, 12);
    expect(h.shapes()).toHaveLength(1);
  });

  it("shows the arc through the cap centres as a guide and then the slot with all four arcs", async () => {
    const h = setup();
    await h.click(10, 0);
    await h.click(-10, 0);
    await h.click(0, 10);
    h.move(0, 10);
    expect(h.tool.preview()?.arcs).toHaveLength(1);
    expect(h.tool.preview()?.arcs?.[0]).toMatchObject({ construction: true });
    h.move(0, 13);
    expect(h.tool.preview()?.arcs).toHaveLength(5);
  });

  it("uses its own prompts, four of them", async () => {
    const h = setup();
    const seen = [h.tool.prompt()];
    await h.click(10, 0);
    seen.push(h.tool.prompt());
    await h.click(-10, 0);
    seen.push(h.tool.prompt());
    await h.click(0, 10);
    seen.push(h.tool.prompt());
    expect(seen).toEqual(["slotArc3pStart", "slotArc3pEnd", "slotArc3pThrough", "slotArc3pWidth"]);
  });
});
