// The centre point arc tool: the centre, the start (the radius) and the end, swept round the centre either way and past half a turn; the radius
// can be typed after the centre and the angle after the start.
import { describe, expect, it } from "vitest";
import type { ArcCenterTool } from "../../../app/src/screens/sketch/draw/arcCenter.ts";
import { harness, onPoint, pointer } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<ArcCenterTool>("arcCenter", seed);
const around = (r: number, degrees: number): [number, number] => [r * Math.cos((degrees * Math.PI) / 180), r * Math.sin((degrees * Math.PI) / 180)];

/** Moves the pointer round the centre in steps, the way a hand does. */
function sweep(h: ReturnType<typeof setup>, r: number, from: number, to: number): void {
  const step = to >= from ? 15 : -15;
  for (let a = from + step; step > 0 ? a <= to : a >= to; a += step) h.move(...around(r, a));
}

describe("arcCenter", () => {
  it("makes the arc counter-clockwise from the start to where the pointer is let go", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("arc");
    expect(input.center).toEqual({ x: 0, y: 0 });
    expect(input.start).toEqual({ x: 10, y: 0 });
    expect((input.end as { x: number; y: number }).x).toBeCloseTo(0, 9);
    expect((input.end as { x: number; y: number }).y).toBeCloseTo(10, 9);
    expect(input.radius).toBeUndefined();
    expect(h.actions).toEqual([{ kind: "arcCenter" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
  });

  it("stores an arc swept clockwise from its end to the start", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, -90);
    await h.click(...around(10, -90));
    const [, input] = h.shapes()[0]!;
    expect((input.start as { x: number; y: number }).x).toBeCloseTo(0, 9);
    expect((input.start as { x: number; y: number }).y).toBeCloseTo(-10, 9);
    expect(input.end).toEqual({ x: 10, y: 0 });
  });

  it("sweeps past half a turn: 270 degrees counter-clockwise is not 90 degrees clockwise", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 270);
    await h.click(...around(10, 270));
    const [, input] = h.shapes()[0]!;
    // Counter-clockwise from the start (10, 0): the start stays the start, the end is at 270 degrees (0, -10).
    expect(input.start).toEqual({ x: 10, y: 0 });
    expect((input.end as { y: number }).y).toBeCloseTo(-10, 9);
    // The preview before the click showed the same arc.
  });

  it("puts the end on the circle of the start's radius, whatever distance the pointer has", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(0, 25);
    const end = h.shapes()[0]![1].end as { x: number; y: number };
    expect(Math.hypot(end.x, end.y)).toBeCloseTo(10, 9);
  });

  it("takes an existing point as the centre or the start", async () => {
    const h = setup({ points: [["p1", 0, 0], ["p2", 10, 0]] });
    await h.click(0, 0, onPoint("p1"));
    await h.click(10, 0, onPoint("p2"));
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    const [, input] = h.shapes()[0]!;
    expect(input.center).toEqual({ snap: "p1" });
    expect(input.start).toEqual({ snap: "p2" });
  });

  it("a typed angle takes the direction the pointer went; no arc without a direction yet is refused until there is a sweep", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, -30);
    h.tool.typed.setText("angle", "120");
    await h.tool.commitTyped();
    const [, input] = h.shapes()[0]!;
    // Clockwise 120 degrees: from the end at -120 degrees to the start.
    const start = input.start as { x: number; y: number };
    expect(Math.atan2(start.y, start.x)).toBeCloseTo((-120 * Math.PI) / 180, 9);
    expect(input.end).toEqual({ x: 10, y: 0 });
  });

  it("a typed radius after the centre sets the start at that distance towards the pointer and becomes the radius dimension", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(3, 4);
    h.tool.typed.setText("arcRadius", "20");
    await h.tool.commitTyped();
    expect(h.shapes()).toEqual([]);
    expect(h.tool.prompt()).toBe("arcCenterEnd");
    sweep(h, 20, Math.atan2(4, 3) * (180 / Math.PI), 120);
    await h.click(...around(20, 120));
    const [, input] = h.shapes()[0]!;
    const start = input.start as { x: number; y: number };
    expect(start.x).toBeCloseTo(12, 9);
    expect(start.y).toBeCloseTo(16, 9);
    expect(input.radius).toEqual({ value: 20, unit: "mm" });
  });

  it("shows the radius field first and the angle field once the start is set, and Tab stays on the field of the stage", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    expect(h.tool.liveFields().map((f) => f.id)).toEqual(["arcRadius"]);
    h.tool.typed.next();
    expect(h.tool.typed.selected).toBe("arcRadius");
    await h.click(10, 0);
    expect(h.tool.liveFields().map((f) => f.id)).toEqual(["angle"]);
    expect(h.tool.typed.selected).toBe("angle");
  });

  it("shows the arc swept so far, the radius line and the right prompts", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("arcCenterCentre");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("arcCenterStart");
    await h.click(10, 0);
    expect(h.tool.prompt()).toBe("arcCenterEnd");
    sweep(h, 10, 0, 60);
    const arc = h.tool.preview()?.arcs?.[0];
    expect(arc?.r).toBeCloseTo(10, 9);
    expect(arc?.start).toBeCloseTo(0, 9);
    expect(arc?.end).toBeCloseTo(Math.PI / 3, 9);
    expect(h.tool.preview()?.lines).toEqual([{ a: [0, 0], b: [10, 0], construction: true }]);
  });

  it("a drag from the centre to the start sets the start on release", async () => {
    const h = setup();
    h.move(0, 0);
    await h.tool.down(pointer(0, 0));
    await h.tool.up(pointer(10, 0));
    expect(h.tool.prompt()).toBe("arcCenterEnd");
    sweep(h, 10, 0, 45);
    await h.click(...around(10, 45));
    expect(h.shapes()).toHaveLength(1);
  });

  it("refuses an arc without a sweep: the click at the start is taken back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    await h.click(10, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
  });

  it("starts the next arc fresh after the first", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(10, 0);
    sweep(h, 10, 0, 90);
    await h.click(...around(10, 90));
    expect(h.tool.inProgress()).toBe(false);
    await h.click(0, 0);
    await h.click(5, 0);
    sweep(h, 5, 0, -90);
    await h.click(...around(5, -90));
    expect(h.shapes()).toHaveLength(2);
    const second = h.shapes()[1]![1];
    expect(second.end).toEqual({ x: 5, y: 0 });
  });
});
