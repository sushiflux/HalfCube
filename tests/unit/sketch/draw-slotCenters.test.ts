// The slot tool by the centres of its end arcs: the first centre, the second, then the width (twice the pointer's distance from the axis).
// The width can be typed at any stage; existing points stay the cap centres.
import { describe, expect, it } from "vitest";
import type { SlotCentersTool } from "../../../app/src/screens/sketch/draw/slotCenters.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1], options?: Parameters<typeof harness>[2]) => harness<SlotCentersTool>("slotCenters", seed, options);

describe("slotCenters", () => {
  it("makes the slot from the two centres and the width the third click gives", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(20, 0);
    expect(h.shapes()).toEqual([]);
    await h.click(10, 4);
    expect(h.shapes()).toEqual([["slot", { kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 20, y: 0 }, width: { value: 8, unit: "mm" }, dimension: false }]]);
    expect(h.actions).toEqual([{ kind: "slotCenters" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.tool.inProgress()).toBe(false);
  });

  it("measures the width from the axis on either side, and along a slanted axis", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(30, 40);
    // The axis runs along (3, 4); the point (-4, 3) lies 5 from it on the left.
    await h.click(-4, 3);
    expect(h.shapes()[0]![1]).toMatchObject({ width: { value: 10 } });
  });

  it("keeps existing points as the cap centres", async () => {
    const h = setup({ points: [["p1", 0, 0], ["p2", 20, 0]] });
    await h.click(0, 0, onPoint("p1"));
    await h.click(20, 0, onPoint("p2"));
    await h.click(10, -3);
    expect(h.shapes()[0]![1]).toMatchObject({ c1: { snap: "p1" }, c2: { snap: "p2" }, width: { value: 6 } });
  });

  it("drops a second click on the first centre", async () => {
    const h = setup();
    await h.click(5, 5);
    await h.click(5, 5);
    expect(h.tool.inProgress()).toBe(true);
    expect(h.tool.prompt()).toBe("slotCentersSecond");
  });

  it("a typed width commits at the third stage; the pointer's width is then ignored", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(20, 0);
    h.move(10, 9);
    h.tool.typed.setText("width", "6");
    await h.tool.commitTyped();
    expect(h.shapes()[0]![1]).toMatchObject({ width: { value: 6, unit: "mm" }, dimension: true });
  });

  it("a width typed early stays typed: Enter sets the second centre where the pointer is, the next Enter makes the slot", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(20, 0);
    h.tool.typed.setText("width", "6");
    await h.tool.commitTyped();
    expect(h.shapes()).toEqual([]);
    expect(h.tool.prompt()).toBe("slotCentersWidth");
    expect(h.tool.typed.value("width")?.value).toBe(6);
    await h.tool.commitTyped();
    expect(h.shapes()).toHaveLength(1);
    expect(h.shapes()[0]![1]).toMatchObject({ c2: { x: 20, y: 0 }, width: { value: 6 } });
  });

  it("shows the guide line, then the slot following the pointer with the centre line, and a width field across it", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(20, 0);
    expect(h.tool.preview()?.lines).toEqual([{ a: [0, 0], b: [20, 0], construction: true, centerline: true }]);
    await h.click(20, 0);
    h.move(10, 4);
    const preview = h.tool.preview()!;
    expect(preview.arcs).toHaveLength(2);
    expect(preview.lines).toHaveLength(3);
    expect(preview.lines![0]).toEqual({ a: [0, 4], b: [20, 4] });
    expect(preview.lines![1]).toEqual({ a: [0, -4], b: [20, -4] });
    expect(preview.lines![2]).toMatchObject({ construction: true, centerline: true });
    const field = h.tool.liveFields()[0]!;
    expect(field).toMatchObject({ id: "width", value: 8 });
  });

  it("makes no slot without width: a click on the axis is taken back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(20, 0);
    await h.click(10, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    await h.click(10, 5);
    expect(h.shapes()).toHaveLength(1);
  });

  it("forgets everything on reset and walks through its prompts", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("slotCentersFirst");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("slotCentersSecond");
    await h.click(10, 0);
    expect(h.tool.prompt()).toBe("slotCentersWidth");
    h.tool.reset();
    expect(h.tool.inProgress()).toBe(false);
  });
});
