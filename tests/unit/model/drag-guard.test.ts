// The minimum length of a line that is pulled by one end (model/drag-guard.ts): the end stops short of the other one.
import { describe, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { keepMinimumLength, MIN_DRAGGED_LENGTH_MM } from "../../../app/src/model/drag-guard.ts";
import { rectangle } from "../../fixtures/engine/cases.ts";

const line: SketchData = {
  points: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 10, y: 0 },
  ],
  lines: [{ id: "l1", p1: "a", p2: "b", construction: false }],
  circles: [],
  constraints: [],
};

const length = (t: readonly { x: number; y: number }[], from: { x: number; y: number }) => Math.hypot(t[0]!.x - from.x, t[0]!.y - from.y);

describe("keepMinimumLength", () => {
  it("leaves a target that keeps the line long enough (the same array comes back)", () => {
    const targets = [{ id: "b", x: 5, y: 3 }];
    expect(keepMinimumLength(line, targets)).toBe(targets);
  });

  it("pushes the end out to the minimum, on the side of the pointer, when it lands next to the other end", () => {
    const out = keepMinimumLength(line, [{ id: "b", x: 0, y: 0.0001 }]);
    expect(out[0]).toMatchObject({ id: "b", x: 0 });
    expect(out[0]!.y).toBeCloseTo(MIN_DRAGGED_LENGTH_MM, 12);
    const left = keepMinimumLength(line, [{ id: "b", x: -0.00005, y: 0 }]);
    expect(left[0]!.x).toBeCloseTo(-MIN_DRAGGED_LENGTH_MM, 12);
    expect(left[0]!.y).toBeCloseTo(0, 12);
  });

  it("keeps the direction the line had when the pointer is exactly on the other end", () => {
    const out = keepMinimumLength(line, [{ id: "b", x: 0, y: 0 }]);
    expect(out[0]!.x).toBeCloseTo(MIN_DRAGGED_LENGTH_MM, 12);
    expect(out[0]!.y).toBeCloseTo(0, 12);
    // Dragging the other end the same way.
    const back = keepMinimumLength(line, [{ id: "a", x: 10, y: 0 }]);
    expect(back[0]!.x).toBeCloseTo(10 - MIN_DRAGGED_LENGTH_MM, 12);
  });

  it("does not guard a drag of several points: a group keeps its shape (a line dragged as a whole)", () => {
    const targets = [
      { id: "a", x: 5, y: 5 },
      { id: "b", x: 5, y: 5 },
    ];
    expect(keepMinimumLength(line, targets)).toBe(targets);
  });

  it("does not make a line longer than it is: a line shorter than the minimum keeps its length as the floor", () => {
    const short: SketchData = { ...line, points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 0.002, y: 0 }] };
    // It may not get shorter than the 0.002 it has, and a target farther away than that is untouched.
    const out = keepMinimumLength(short, [{ id: "b", x: 0, y: 0 }]);
    expect(length(out, { x: 0, y: 0 })).toBeCloseTo(0.002, 12);
    const far = [{ id: "b", x: 0.005, y: 0 }];
    expect(keepMinimumLength(short, far)).toBe(far);
    // A line of no length at all is not guarded: there is nothing to keep.
    const none: SketchData = { ...line, points: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 0, y: 0 }] };
    const target = [{ id: "b", x: 0, y: 0 }];
    expect(keepMinimumLength(none, target)).toBe(target);
  });

  it("keeps the distance from the other end of every line of a corner (a rectangle's corner dragged onto its neighbour)", () => {
    const s = rectangle(0);
    // p2 is joined to p1 (l1) and p3 (l2). Dragged next to p1, it stays the minimum from p1 and far from p3.
    const p1 = s.points.find((p) => p.id === "p1")!;
    const out = keepMinimumLength(s, [{ id: "p2", x: p1.x + 0.0001, y: p1.y }]);
    expect(length(out, p1)).toBeCloseTo(MIN_DRAGGED_LENGTH_MM, 12);
    // A target near p1 AND p3 cannot happen far apart: a target right on p3 is pushed from p3 only.
    const p3 = s.points.find((p) => p.id === "p3")!;
    const onP3 = keepMinimumLength(s, [{ id: "p2", x: p3.x, y: p3.y }]);
    expect(length(onP3, p3)).toBeCloseTo(MIN_DRAGGED_LENGTH_MM, 12);
  });

  it("ignores a point that is no end of any line and a point the sketch does not know", () => {
    const circleOnly: SketchData = { ...line, points: [...line.points, { id: "c", x: 3, y: 3 }] };
    const free = [{ id: "c", x: 0, y: 0 }];
    expect(keepMinimumLength(circleOnly, free)).toBe(free);
    const unknown = [{ id: "zz", x: 0, y: 0 }];
    expect(keepMinimumLength(line, unknown)).toBe(unknown);
  });

  it("is a minimum an order of magnitude over the solver's threshold and below anything drawn by hand", () => {
    expect(MIN_DRAGGED_LENGTH_MM).toBeGreaterThan(1e-6 * 1000);
    expect(MIN_DRAGGED_LENGTH_MM).toBeLessThanOrEqual(0.01);
  });
});
