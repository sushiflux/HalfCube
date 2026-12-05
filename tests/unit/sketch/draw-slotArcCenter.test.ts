// The arc slot tool around a centre: the centre, the first cap centre (the radius), the second one swept round the centre either way, then the
// width.
import { describe, expect, it } from "vitest";
import type { Tool } from "../../../app/src/screens/sketch/tool.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<Tool>("slotArcCenter", seed);
const around = (r: number, degrees: number): [number, number] => [r * Math.cos((degrees * Math.PI) / 180), r * Math.sin((degrees * Math.PI) / 180)];

function sweep(h: ReturnType<typeof setup>, r: number, from: number, to: number): void {
  const step = to >= from ? 15 : -15;
  for (let a = from + step; step > 0 ? a <= to : a >= to; a += step) h.move(...around(r, a));
}

describe("slotArcCenter", () => {
  it("makes the slot from the centre, the cap centres at the start and the end of the sweep, and the width", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    expect(h.shapes()).toEqual([]);
    await h.click(12, 0);
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("slot");
    expect(input).toMatchObject({ kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, width: { value: 4, unit: "mm" } });
    const cap2 = input.cap2 as { x: number; y: number };
    expect(cap2.x).toBeCloseTo(0, 9);
    expect(cap2.y).toBeCloseTo(10, 9);
    expect(h.actions).toEqual([{ kind: "slotArcCenter" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("orders the cap centres counter-clockwise: swept clockwise, the end comes first", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, -90);
    await h.click(...around(10, -90));
    await h.click(12, 0);
    const input = h.shapes()[0]![1];
    const cap1 = input.cap1 as { x: number; y: number };
    expect(cap1.x).toBeCloseTo(0, 9);
    expect(cap1.y).toBeCloseTo(-10, 9);
    expect(input.cap2).toEqual({ x: 10, y: 0 });
  });

  it("sweeps past half a turn", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 240);
    await h.click(...around(10, 240));
    await h.click(12, 0);
    const input = h.shapes()[0]![1];
    expect(input.cap1).toEqual({ x: 10, y: 0 });
    const cap2 = input.cap2 as { x: number; y: number };
    expect(Math.atan2(cap2.y, cap2.x)).toBeCloseTo((-120 * Math.PI) / 180, 9);
  });

  it("keeps existing points as the centre and the first cap centre, and puts the second on the circle", async () => {
    const h = setup({ points: [["c", 0, 0], ["k", 10, 0]] });
    await h.click(0, 0, onPoint("c"));
    await h.click(10, 0, onPoint("k"));
    sweep(h, 10, 0, 90);
    await h.click(0, 30);
    await h.click(12, 0);
    const input = h.shapes()[0]![1];
    expect(input).toMatchObject({ center: { snap: "c" }, cap1: { snap: "k" } });
    const cap2 = input.cap2 as { x: number; y: number };
    expect(Math.hypot(cap2.x, cap2.y)).toBeCloseTo(10, 9);
  });

  it("a typed width commits at the fourth stage", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    h.move(5, 5);
    const typed = (h.tool.typed as unknown as { setText(id: string, text: string): void });
    typed.setText("width", "3");
    await h.tool.commitTyped();
    expect(h.shapes()[0]![1]).toMatchObject({ width: { value: 3 }, dimension: true });
  });

  it("refuses a width that is too large for the arc; the click is taken back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    await h.click(40, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
  });

  it("shows the sweep as a guide arc, then the slot", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 60);
    expect(h.tool.preview()?.arcs).toHaveLength(1);
    expect(h.tool.preview()?.arcs?.[0]).toMatchObject({ construction: true });
    await h.click(...around(10, 60));
    h.move(12, 0);
    expect(h.tool.preview()?.arcs).toHaveLength(5);
    expect(h.tool.liveFields()[0]).toMatchObject({ id: "width", value: 4 });
  });

  it("uses its own prompts, four of them", async () => {
    const h = setup();
    const seen = [h.tool.prompt()];
    await h.click(0, 0);
    seen.push(h.tool.prompt());
    await h.click(10, 0);
    seen.push(h.tool.prompt());
    sweep(h, 10, 0, 30);
    await h.click(...around(10, 30));
    seen.push(h.tool.prompt());
    expect(seen).toEqual(["slotArcCenterCentre", "slotArcCenterStart", "slotArcCenterEnd", "slotArcCenterWidth"]);
  });
});
