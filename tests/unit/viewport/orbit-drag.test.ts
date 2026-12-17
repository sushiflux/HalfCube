// The orbit by dragging: the turn with a fixed up axis, the last bit to a straight view on release, the steps, the point it turns around, an open sketch on a
// slanted plane, and the views before.
import { describe, expect, it } from "vitest";
import { cameraBasis, defaultView, DEFAULT_FOV_Y, HALF_PI, HOME_ELEVATION, ORBIT_RADIANS_PER_PIXEL, worldToScreen, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { OrbitDrag, RELEASE_ANGLE, straightNameOf, type OrbitDragOptions } from "../../../app/src/viewport/orbit-drag.ts";
import { centreInSight } from "../../../app/src/viewport/orbit-state.ts";
import { MAX_VIEW_HISTORY, ViewHistory } from "../../../app/src/viewport/view-history.ts";

const DEG = Math.PI / 180;
const lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 700 };
const front: ViewState = { target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 200 };
const px = (deg: number): number => (deg * DEG) / ORBIT_RADIANS_PER_PIXEL;
const begin = (view: ViewState, over: Partial<OrbitDragOptions> = {}) => new OrbitDrag(view, { mode: "turntable", pivot: null, ...over });
/** A drag by a hand: many small moves that add up to these angles. */
function turn(drag: OrbitDrag, azimuth: number, elevation: number, steps = false, moves = 20): ViewState {
  for (let i = 0; i < moves; i++) drag.move(-px(azimuth) / moves, px(elevation) / moves, steps);
  return drag.view;
}

describe("turning", () => {
  it("follows the mouse freely: nothing holds the view at a straight direction while it turns", () => {
    const drag = begin(front);
    for (let i = 1; i <= 100; i++) expect(drag.move(-1, 0).azimuth).toBeCloseTo(i * ORBIT_RADIANS_PER_PIXEL, 9);
  });

  it("keeps the up axis upright, stops straight above and below, and does not drift on the way back", () => {
    const drag = begin({ ...front, azimuth: 0.3, elevation: 0.2 }, { pivot: [30, -20, 10] });
    const up = turn(drag, 40, 300);
    expect(up.elevation).toBe(HALF_PI);
    expect(up.roll ?? 0).toBe(0);
    const there = begin({ ...front, azimuth: 0.3, elevation: 0.2 }, { pivot: [30, -20, 10] });
    turn(there, 35, 20);
    const back = turn(there, -35, -20);
    for (let i = 0; i < 3; i++) expect(back.target[i]).toBeCloseTo(0, 8);
  });

  it("a point off the target keeps its place on the screen, in perspective and orthographic", () => {
    const pivot: Vec3 = [35, -12, 22];
    for (const projection of ["perspective", "orthographic"] as const) {
      const start: ViewState = { ...front, azimuth: 0.4, elevation: 0.3, projection };
      const before = worldToScreen(start, lens, pivot)!;
      const drag = begin(start, { pivot });
      turn(drag, 50, 25);
      for (const view of [drag.view, drag.goal() ?? drag.view]) {
        const after = worldToScreen(view, lens, pivot)!;
        expect(after.x).toBeCloseTo(before.x, 3);
        expect(after.y).toBeCloseTo(before.y, 3);
      }
    }
  });

  it("a view that is tilted to the side comes upright on the way, without a jump", () => {
    const drag = begin({ ...front, elevation: 0.3, roll: 0.5 });
    expect(drag.move(-1, 0).roll).toBeGreaterThan(0.45);
    expect(turn(drag, 30, 0).roll ?? 0).toBe(0);
  });

  it("the free orbit still goes over the top and is never made straight", () => {
    const drag = begin(front, { mode: "free" });
    turn(drag, 3, 100);
    expect(drag.goal()).toBeNull();
    expect(cameraBasis(drag.view).up[2]).toBeLessThan(0);
  });
});

describe("the last bit to a straight view", () => {
  it("turned by 45 degrees and back by hand, it is exactly the front again", () => {
    const drag = begin(front);
    turn(drag, 45, 8);
    turn(drag, -42, -5);
    expect(drag.goalName()).toEqual({ kind: "standard", view: "front" });
    const goal = drag.goal()!;
    expect(goal.azimuth).toBeCloseTo(0, 12);
    expect(goal.elevation).toBe(0);
  });

  it("works up to 6 degrees beside it and not beyond", () => {
    const near = begin({ ...front, azimuth: 20 * DEG, elevation: 0 });
    turn(near, -14.1, 0);
    expect(near.goal()?.azimuth).toBeCloseTo(0, 12);
    const far = begin({ ...front, azimuth: 20 * DEG, elevation: 0 });
    turn(far, -13.9, 0);
    expect(far.goal()).toBeNull();
  });

  it("takes the turn and the tilt each on its own", () => {
    const drag = begin({ ...front, azimuth: 70 * DEG, elevation: 20 * DEG });
    turn(drag, 0, -17);
    const goal = drag.goal()!;
    expect(goal.elevation).toBe(0);
    expect(goal.azimuth).toBeCloseTo(70 * DEG, 12);
    expect(drag.goalName()).toEqual({ kind: "straight" });
  });

  it("straight from above the picture goes to the nearest quarter", () => {
    const drag = begin({ ...front, azimuth: 60 * DEG, elevation: 70 * DEG });
    turn(drag, 18, 16);
    expect(drag.goalName()).toEqual({ kind: "standard", view: "top" });
    expect(drag.goal()!.elevation).toBe(HALF_PI);
    expect(drag.goal()!.azimuth).toBeCloseTo(90 * DEG, 12);
  });

  it("a small turn out of a straight view is kept, a longer one that comes back is not", () => {
    const small = begin(front);
    turn(small, 4, 0);
    expect(small.goal()).toBeNull();
    turn(small, 10, 0);
    turn(small, -10, 0);
    expect(small.goal()?.azimuth).toBeCloseTo(0, 12);
  });

  it("a press without a move changes nothing", () => {
    expect(begin({ ...front, azimuth: 3 * DEG }).goal()).toBeNull();
  });
});

describe("steps of 15 degrees", () => {
  it("stand on whole steps of the world, whatever the view began at, and end where they are", () => {
    const drag = begin({ ...front, azimuth: 4 * DEG, elevation: 3 * DEG });
    const view = turn(drag, 28, 29, true);
    expect(view.azimuth).toBeCloseTo(30 * DEG, 12);
    expect(view.elevation).toBeCloseTo(30 * DEG, 12);
    expect(drag.goal()).toBeNull();
  });

  it("the free orbit turns in whole steps too", () => {
    const view = turn(begin(front, { mode: "free" }), 32, 0, true);
    expect(view.azimuth).toBeCloseTo(30 * DEG, 9);
  });
});

describe("an open sketch on a slanted plane", () => {
  const sketch = { azimuth: 25 * DEG, elevation: 50 * DEG };

  it("straight means looking exactly onto the sketch", () => {
    const drag = begin({ ...front, ...sketch }, { sketch });
    turn(drag, 30, 10);
    turn(drag, -27, -13);
    expect(drag.goalName()).toEqual({ kind: "sketch" });
    expect(drag.goal()!.azimuth).toBeCloseTo(sketch.azimuth, 12);
    expect(drag.goal()!.elevation).toBeCloseTo(sketch.elevation, 12);
  });

  it("a straight view of the world does not pull the view away from it, and steps are counted from it", () => {
    const drag = begin({ ...front, ...sketch }, { sketch });
    turn(drag, 18, -13);
    expect(drag.goal()).toBeNull();
    const steps = turn(begin({ ...front, ...sketch }, { sketch }), 16, -14, true);
    expect(steps.azimuth).toBeCloseTo(40 * DEG, 12);
    expect(steps.elevation).toBeCloseTo(35 * DEG, 12);
  });

  it("a sketch along the world axes changes nothing", () => {
    const drag = begin({ ...front, azimuth: 20 * DEG }, { sketch: { azimuth: 0, elevation: HALF_PI } });
    turn(drag, -17, 0);
    expect(drag.goalName()).toEqual({ kind: "standard", view: "front" });
  });
});

describe("names", () => {
  it("names the standard views, sides and corners, and nothing in between", () => {
    const at = (azimuth: number, elevation: number, roll?: number) => straightNameOf({ ...front, azimuth: azimuth * DEG, elevation, ...(roll ? { roll } : {}) });
    expect(at(0, 0)).toEqual({ kind: "standard", view: "front" });
    expect(at(90, 0)).toEqual({ kind: "standard", view: "right" });
    expect(at(-90, 0)).toEqual({ kind: "standard", view: "left" });
    expect(at(0, -HALF_PI)).toEqual({ kind: "standard", view: "bottom" });
    expect(at(45, HOME_ELEVATION)).toEqual({ kind: "side", side: "frontRight", tilt: "above" });
    expect(at(-135, 0)).toEqual({ kind: "side", side: "backLeft", tilt: "level" });
    expect(at(20, 0)).toBeNull();
    expect(at(0, 0, 0.2)).toBeNull();
    expect(RELEASE_ANGLE).toBeCloseTo(6 * DEG, 12);
  });
});

describe("the point that adapts", () => {
  const box = { min: [-20, -20, -20] as Vec3, max: [20, 40, 20] as Vec3 };

  it("is the middle of the part while all of it is in sight", () => {
    expect(centreInSight(box, { ...defaultView(), distance: 400 }, lens)).toEqual([0, 10, 0]);
  });

  it("is left to the spot under the pointer once a part of it is outside, and without content", () => {
    expect(centreInSight(box, { ...defaultView(), distance: 40 }, lens)).toBeNull();
    expect(centreInSight(box, { ...defaultView(), distance: 400, target: [600, 0, 0] }, lens)).toBeNull();
    expect(centreInSight({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, defaultView(), lens)).toBeNull();
  });
});

describe("the views before", () => {
  const at = (azimuth: number): ViewState => ({ ...front, azimuth });

  it("goes back and forward, and a new move ends the way forward", () => {
    const h = new ViewHistory();
    h.remember(at(0));
    h.remember(at(1));
    expect(h.back(at(2))?.azimuth).toBe(1);
    expect(h.back(at(1))?.azimuth).toBe(0);
    expect(h.back(at(0))).toBeNull();
    expect(h.forward(at(0))?.azimuth).toBe(1);
    h.remember(at(1));
    expect(h.forward(at(1.5))).toBeNull();
  });

  it("takes a run of the wheel as one entry, skips entries that changed nothing, and keeps a limited number", () => {
    const h = new ViewHistory();
    for (let i = 0; i < 5; i++) h.rememberRun("zoom 1", at(i));
    expect(h.back(at(9))?.azimuth).toBe(0);
    expect(h.back(at(0))).toBeNull();
    h.remember(at(3));
    expect(h.back(at(3))).toBeNull();
    for (let i = 0; i < MAX_VIEW_HISTORY + 20; i++) h.remember(at(i + 10));
    let n = 0;
    for (let now = at(0), v = h.back(now); v; v = h.back(now)) { now = v; n++; }
    expect(n).toBe(MAX_VIEW_HISTORY);
    h.remember(at(5));
    h.clear();
    expect(h.back(at(1))).toBeNull();
  });
});
