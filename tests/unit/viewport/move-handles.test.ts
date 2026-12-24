// The arrows and rings of the move command (viewport/move-handles.ts): where they are drawn, what the pointer is on, which motion a drag means, and the
// states of the handles (rest, over an arrow, over the pivot, over a ring, dragging an arrow, dragging a ring) as the session goes through them.
import { describe, expect, it } from "vitest";
import { axisDirections } from "../../../app/src/viewport/axis-style.ts";
import { cameraBasis, DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { add, dot, scale, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import {
  arrowShape,
  boxEdges,
  cursorOf,
  dimensionGeometry,
  drawMoveHandles,
  handleFrame,
  hitMoveHandles,
  MOVE_HANDLE_PX,
  moveHandlesValid,
  MoveHandleSession,
  QUIET_LOOK,
  ringAngleAtPointer,
  ringBasis,
  ringPoints,
  type AxisIndex,
  type MoveHandlesData,
} from "../../../app/src/viewport/move-handles.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const centre: Vec3 = [100, 50, 30];
const viewOf = (azimuth: number, elevation: number, distance = 400, projection?: "orthographic"): ViewState => ({ target: centre, azimuth, elevation, distance, ...(projection ? { projection } : {}) });
const iso = viewOf(0.7, 0.5);
const bounds = { min: [75, 30, 17] as Vec3, max: [125, 70, 43] as Vec3 };
const rest: MoveHandlesData = { start: centre, offset: [0, 0, 0], bounds, turned: false, dimension: null };
const px = (view: ViewState, p: Vec3) => worldToScreen(view, lens, p)!;
const arrowTip = (view: ViewState, data: MoveHandlesData, axis: AxisIndex) => arrowShape(handleFrame(view, lens, data)!, axis).tip;

/** The pointer position of a point at `s` pixels along an arrow's shaft (between the gap and the tip). */
function onShaft(view: ViewState, data: MoveHandlesData, axis: AxisIndex, t: number): { x: number; y: number } {
  const a = arrowShape(handleFrame(view, lens, data)!, axis);
  return px(view, add(a.from, scale(sub(a.tip, a.from), t)));
}

describe("the size of the handles on the screen", () => {
  it("is the same at every zoom: an arrow across the view is 100 px from its tip to the pivot, in perspective and orthographic", () => {
    for (const projection of [undefined, "orthographic" as const]) {
      for (const distance of [40, 400, 20000]) {
        // Looking down on the XY plane: the X arrow lies across the screen at one depth.
        const view = viewOf(0, Math.PI / 2 - 1e-4, distance, projection);
        const f = handleFrame(view, lens, rest)!;
        const a = arrowShape(f, 0);
        const p0 = px(view, f.origin), p1 = px(view, a.tip);
        expect(Math.hypot(p1.x - p0.x, p1.y - p0.y), `${projection ?? "perspective"} ${distance}`).toBeCloseTo(MOVE_HANDLE_PX.armLength, 1);
        const q = px(view, a.from);
        expect(Math.hypot(q.x - p0.x, q.y - p0.y)).toBeCloseTo(MOVE_HANDLE_PX.armGap, 1);
      }
    }
  });

  it("gives an arrow an open head: two arms from the tip, each as long as the head, no filled shape", () => {
    const view = viewOf(0, Math.PI / 2 - 1e-4);
    const f = handleFrame(view, lens, rest)!;
    const a = arrowShape(f, 0);
    const tip = px(view, a.tip), armA = px(view, a.armA), armB = px(view, a.armB);
    expect(Math.hypot(armA.x - tip.x, armA.y - tip.y)).toBeCloseTo(MOVE_HANDLE_PX.headLength, 1);
    expect(Math.hypot(armB.x - tip.x, armB.y - tip.y)).toBeCloseTo(MOVE_HANDLE_PX.headLength, 1);
    // The arms lie on both sides of the shaft.
    const side = (p: { x: number; y: number }) => Math.sign((p.x - tip.x) * 0 + (p.y - tip.y));
    expect(side(armA)).not.toBe(side(armB));
    const drawing = drawMoveHandles(view, lens, rest, QUIET_LOOK)!;
    // Shaft plus two arms: three segments per arrow.
    expect(drawing.arrows[0].length).toBe(18);
  });

  it("puts the arrows along the world axes: X, Y and Z, the colours of the axes belong to the same indices", () => {
    const f = handleFrame(iso, lens, rest)!;
    for (const axis of [0, 1, 2] as const) {
      const a = arrowShape(f, axis);
      const dir = sub(a.tip, f.origin);
      const d = axisDirections[axis]!;
      expect(dot(dir, d) / Math.hypot(...dir)).toBeCloseTo(1, 9);
    }
  });

  it("draws the rings in the plane about their own axis (the ring of Z lies flat), at the same pixel radius", () => {
    const f = handleFrame(iso, lens, rest)!;
    for (const axis of [0, 1, 2] as const) {
      const [u, v] = ringBasis(axis);
      // u x v is the axis: the angle counts counter-clockwise looking down it.
      expect(dot([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], axisDirections[axis]!)).toBe(1);
      for (const p of ringPoints(f, axis)) {
        expect(dot(sub(p, f.origin), axisDirections[axis]!)).toBeCloseTo(0, 9);
        expect(Math.hypot(...sub(p, f.origin)) / f.wpp).toBeCloseTo(MOVE_HANDLE_PX.ringRadius, 6);
      }
    }
  });
});

describe("what is drawn", () => {
  it("shows at rest three arrows and the pivot: no ring, no ghost, no dimension line", () => {
    const d = drawMoveHandles(iso, lens, rest, QUIET_LOOK)!;
    expect(d.arrows.every((a) => a.length > 0)).toBe(true);
    expect(d.rings.every((r) => r.length === 0)).toBe(true);
    expect(d.pivot.length).toBeGreaterThan(0);
    expect(d.ghost).toEqual([]);
    expect(d.dimension).toEqual([]);
    expect(d.sweep).toEqual([]);
  });

  it("opens the three rings when the pivot is touched; a hovered ring or arrow is drawn heavier", () => {
    const d = drawMoveHandles(iso, lens, rest, { ...QUIET_LOOK, hover: { kind: "pivot" }, ringsOpen: true })!;
    expect(d.rings.every((r) => r.length > 0)).toBe(true);
    const lit = drawMoveHandles(iso, lens, rest, { ...QUIET_LOOK, hover: { kind: "ring", axis: 2 }, ringsOpen: true })!;
    expect(lit.ringWidth[2]).toBe(MOVE_HANDLE_PX.ringHoverWidth);
    expect(lit.ringWidth[0]).toBe(MOVE_HANDLE_PX.ringWidth);
    const arrow = drawMoveHandles(iso, lens, rest, { ...QUIET_LOOK, hover: { kind: "arrow", axis: 1 } })!;
    expect(arrow.arrowWidth).toEqual([MOVE_HANDLE_PX.arrowWidth, MOVE_HANDLE_PX.arrowHoverWidth, MOVE_HANDLE_PX.arrowWidth]);
    expect(arrow.rings.every((r) => r.length === 0)).toBe(true);
  });

  it("while a ring is dragged only that ring stays, with the arc it swept", () => {
    const look = { hover: { kind: "ring", axis: 2 } as const, drag: { kind: "ring", axis: 2 } as const, ringsOpen: true, sweep: { axis: 2 as const, from: 0.4, angle: 1.2 } };
    const d = drawMoveHandles(iso, lens, rest, look)!;
    expect(d.rings[2].length).toBeGreaterThan(0);
    expect(d.rings[0]).toEqual([]);
    expect(d.rings[1]).toEqual([]);
    expect(d.sweep.length).toBeGreaterThan(0);
    expect(d.sweepAxis).toBe(2);
    // The ghost of the start is shown while something is dragged, even with a zero offset.
    expect(d.ghost.length).toBe(12 * 6);
  });

  it("shows the ghost of the start only once the bodies moved or turned: the twelve edges of the box at its start position", () => {
    const moved = drawMoveHandles(iso, lens, { ...rest, offset: [30, 0, 0] }, QUIET_LOOK)!;
    expect(moved.ghost).toEqual(boxEdges(bounds));
    expect(drawMoveHandles(iso, lens, { ...rest, turned: true }, QUIET_LOOK)!.ghost.length).toBe(72);
    expect(drawMoveHandles(iso, lens, { ...rest, offset: [30, 0, 0], bounds: null }, QUIET_LOOK)!.ghost).toEqual([]);
  });

  it("follows the offset: the handles sit at start + offset", () => {
    const data = { ...rest, offset: [30, -10, 5] as Vec3 };
    expect(handleFrame(iso, lens, data)!.origin).toEqual([130, 40, 35]);
  });

  it("draws nothing for data that is not valid or a pivot behind the camera", () => {
    expect(moveHandlesValid({ ...rest, offset: [Number.NaN, 0, 0] })).toBe(false);
    expect(drawMoveHandles(iso, lens, { ...rest, start: [Infinity, 0, 0] }, QUIET_LOOK)).toBeNull();
    const behind: MoveHandlesData = { ...rest, start: add(cameraBasis(iso).eye, scale(cameraBasis(iso).forward, -50)) };
    expect(drawMoveHandles(iso, lens, behind, QUIET_LOOK)).toBeNull();
  });
});

describe("the dimension line", () => {
  const data = (axis: AxisIndex, offset: Vec3): MoveHandlesData => ({ ...rest, offset, dimension: axis });

  it("lies under the box on the ground plane for X and Y, in front of it (X) or at its right (Y), as long as the way", () => {
    const x = dimensionGeometry(data(0, [44, 0, 0]))!;
    expect(x.a[2]).toBe(bounds.min[2]);
    expect(x.a[1]).toBeLessThan(bounds.min[1]);
    expect(x.b[0] - x.a[0]).toBeCloseTo(44, 9);
    expect(x.value).toBe(44);
    expect(x.extA[0]).toEqual([centre[0], bounds.min[1], bounds.min[2]]);
    const y = dimensionGeometry(data(1, [0, -25, 0]))!;
    expect(y.a[2]).toBe(bounds.min[2]);
    expect(y.a[0]).toBeGreaterThan(bounds.max[0]);
    expect(y.b[1] - y.a[1]).toBeCloseTo(-25, 9);
  });

  it("stands beside the box's edge for Z, and has the value in the middle", () => {
    const z = dimensionGeometry(data(2, [0, 0, 18]))!;
    expect(z.b[2] - z.a[2]).toBeCloseTo(18, 9);
    expect(z.mid).toEqual([(z.a[0] + z.b[0]) / 2, (z.a[1] + z.b[1]) / 2, (z.a[2] + z.b[2]) / 2]);
  });

  it("is set off by a share of the box's size and does not depend on the camera", () => {
    const small = dimensionGeometry({ ...data(0, [10, 0, 0]), bounds: { min: [0, 0, 0], max: [10, 10, 10] }, start: [5, 5, 5] })!;
    expect(small.a[1]).toBeLessThan(0);
    expect(dimensionGeometry(data(0, [44, 0, 0]))).toEqual(dimensionGeometry(data(0, [44, 0, 0])));
  });

  it("is absent without a dimension, without bounds, or for a length of 0", () => {
    expect(dimensionGeometry(rest)).toBeNull();
    expect(dimensionGeometry({ ...data(0, [44, 0, 0]), bounds: null })).toBeNull();
    expect(dimensionGeometry(data(0, [0, 30, 0]))).toBeNull();
  });

  it("is part of the drawing with its two extension lines and the arrowheads", () => {
    const d = drawMoveHandles(iso, lens, data(0, [44, 0, 0]), QUIET_LOOK)!;
    // Line, two extension lines (3 segments), and at least the four segments of two arrowheads.
    expect(d.dimension.length).toBeGreaterThanOrEqual(6 * 3 + 6 * 4);
  });
});

describe("what the pointer is on", () => {
  const at = (p: Vec3) => px(iso, p);

  it("finds an arrow along its shaft and at its head, and the pivot at the centre", () => {
    for (const axis of [0, 1, 2] as const) {
      const s = onShaft(iso, rest, axis, 0.5);
      expect(hitMoveHandles(iso, lens, rest, false, s.x + 2, s.y), `shaft ${axis}`).toEqual({ kind: "arrow", axis });
      const tip = at(arrowTip(iso, rest, axis));
      expect(hitMoveHandles(iso, lens, rest, false, tip.x, tip.y), `tip ${axis}`).toEqual({ kind: "arrow", axis });
    }
    const c = at(centre);
    expect(hitMoveHandles(iso, lens, rest, false, c.x + 3, c.y - 2)).toEqual({ kind: "pivot" });
  });

  it("finds nothing far from the handles, and nothing at the corners of the box (no handle sits on the box)", () => {
    const c = at(centre);
    expect(hitMoveHandles(iso, lens, rest, false, c.x + 300, c.y + 200)).toBeNull();
    // (The corner at the front right that an arrow happens to pass in this view is left out: there the arrow is hit, not the box.)
    for (const corner of [[75, 30, 17], [125, 70, 43], [75, 70, 17]] as Vec3[]) {
      const p = at(corner);
      expect(hitMoveHandles(iso, lens, rest, false, p.x, p.y)).toBeNull();
    }
  });

  it("finds a ring only while the rings are out", () => {
    const f = handleFrame(iso, lens, rest)!;
    // A point of the Z ring between the arrows (45 degrees from X).
    const ringPoint = ringPoints(f, 2, 8)[1]!;
    const p = at(ringPoint);
    expect(hitMoveHandles(iso, lens, rest, true, p.x, p.y)).toEqual({ kind: "ring", axis: 2 });
    expect(hitMoveHandles(iso, lens, rest, false, p.x, p.y)).toBeNull();
  });

  it("keeps the rings out while the pointer moves from the pivot into the ring, and lets go outside", () => {
    const c = at(centre);
    // Somewhere between the pivot and the rings (30 px away) the pointer is on nothing, and still counts as on the pivot while the rings are out.
    let kept = 0;
    const outsiders: string[] = [];
    for (let a = 0; a < 360; a += 10) {
      const x = c.x + 30 * Math.cos((a * Math.PI) / 180), y = c.y + 30 * Math.sin((a * Math.PI) / 180);
      const closed = hitMoveHandles(iso, lens, rest, false, x, y);
      const open = hitMoveHandles(iso, lens, rest, true, x, y);
      if (closed === null) {
        outsiders.push(open?.kind ?? "none");
        if (open?.kind === "pivot") kept++;
      }
    }
    expect(outsiders.every((k) => k === "none" || k === "ring" || k === "pivot")).toBe(true);
    expect(kept).toBeGreaterThan(5);
    expect(hitMoveHandles(iso, lens, rest, true, c.x + 150, c.y + 150)).toBeNull();
  });

  it("takes the arrow where an arrow and a ring are as near, and always the nearer one otherwise", () => {
    const f = handleFrame(iso, lens, rest)!;
    // Where the rings of Y and Z cross the X arrow's shaft (the arrow of X reaches from 18 to 100 px, the rings have a radius of 72 px).
    const cross = at(add(f.origin, scale(axisDirections[0]!, MOVE_HANDLE_PX.ringRadius * f.wpp)));
    expect(hitMoveHandles(iso, lens, rest, true, cross.x, cross.y)).toEqual({ kind: "arrow", axis: 0 });
  });
});

describe("the angle on a ring", () => {
  const origin = centre;
  const pointAt = (view: ViewState, axis: AxisIndex, angle: number, r = 30): { x: number; y: number } => {
    const [u, v] = ringBasis(axis);
    return px(view, add(origin, add(scale(u, r * Math.cos(angle)), scale(v, r * Math.sin(angle)))));
  };

  it("is read exactly for a pointer on the ring's plane, from any side that does not look along the plane", () => {
    let checked = 0;
    for (const azimuth of [0, 0.7, 2.1, -1.2, Math.PI]) {
      for (const elevation of [0.4, 1.0, 1.4, -0.5, -1.2]) {
        const view = viewOf(azimuth, elevation);
        for (const axis of [0, 1, 2] as const) {
          if (Math.abs(dot(cameraBasis(view).forward, axisDirections[axis]!)) < 0.2) continue;
          for (const angle of [-2.5, -0.4, 0, 0.9, 2.8]) {
            const p = pointAt(view, axis, angle);
            const got = ringAngleAtPointer(view, lens, origin, axis, p.x, p.y);
            expect(got, `az ${azimuth} el ${elevation} axis ${axis}`).not.toBeNull();
            expect(Math.cos(got! - angle)).toBeCloseTo(1, 6);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(150);
  });

  it("is not read when the view looks along the plane of the ring: the ring has to be turned towards the eye first", () => {
    // Looking horizontally: the plane of the Z ring is edge-on.
    const edgeOn = viewOf(0.7, 0);
    const p = pointAt(edgeOn, 2, 0.3);
    expect(ringAngleAtPointer(edgeOn, lens, origin, 2, p.x, p.y)).toBeNull();
  });

  it("is the same in the orthographic projection", () => {
    const view = viewOf(0.7, 0.9, 400, "orthographic");
    for (const angle of [-1.5, 0.2, 2.2]) {
      const p = pointAt(view, 2, angle);
      expect(Math.cos(ringAngleAtPointer(view, lens, origin, 2, p.x, p.y)! - angle)).toBeCloseTo(1, 6);
    }
  });
});

describe("the states of the handles (the session)", () => {
  const fresh = () => {
    const s = new MoveHandleSession();
    s.setData(rest);
    return s;
  };

  it("goes from rest over an arrow, over the pivot (rings out), over a ring, and back", () => {
    const s = fresh();
    expect(s.state).toBe("rest");
    expect(s.look().ringsOpen).toBe(false);
    const a = onShaft(iso, rest, 0, 0.5);
    expect(s.hoverAt(iso, lens, a.x, a.y)).toBe(true);
    expect(s.state).toBe("overArrow");
    // Moving on along the same arrow changes nothing.
    expect(s.hoverAt(iso, lens, a.x + 1, a.y)).toBe(false);
    const c = px(iso, centre);
    expect(s.hoverAt(iso, lens, c.x, c.y)).toBe(true);
    expect(s.state).toBe("overPivot");
    expect(s.ringsOpen).toBe(true);
    expect(s.look().ringsOpen).toBe(true);
    const f = handleFrame(iso, lens, rest)!;
    const r = px(iso, ringPoints(f, 2, 8)[1]!);
    s.hoverAt(iso, lens, c.x + 30, c.y + 3);
    expect(s.state).toBe("overPivot");
    s.hoverAt(iso, lens, r.x, r.y);
    expect(s.state).toBe("overRing");
    expect(s.ringsOpen).toBe(true);
    expect(s.hoverAt(iso, lens, c.x + 400, c.y + 250)).toBe(true);
    expect(s.state).toBe("rest");
    expect(s.ringsOpen).toBe(false);
  });

  it("keeps the rings closed under the pointer of the click that brought the handles up, until it was beside the pivot", () => {
    const s = new MoveHandleSession();
    s.setData({ ...rest, calm: true });
    const c = px(iso, centre);
    s.hoverAt(iso, lens, c.x, c.y);
    s.hoverAt(iso, lens, c.x + 2, c.y);
    expect(s.ringsOpen).toBe(false);
    s.hoverAt(iso, lens, c.x + 400, c.y + 250);
    s.hoverAt(iso, lens, c.x, c.y);
    expect(s.ringsOpen).toBe(true);
  });

  it("counts a drag from the offset the host gives between the press and the first motion", () => {
    const s = fresh();
    const press = onShaft(iso, rest, 0, 0.5);
    s.press(iso, lens, press.x, press.y);
    s.setData({ ...rest, offset: [0, 0, 0] });
    expect(s.release()).toMatchObject({ kind: "translate", offset: [0, 0, 0] });
  });

  it("closes the rings when the pointer leaves the view", () => {
    const s = fresh();
    const c = px(iso, centre);
    s.hoverAt(iso, lens, c.x, c.y);
    expect(s.ringsOpen).toBe(true);
    expect(s.leave()).toBe(true);
    expect(s.state).toBe("rest");
  });

  it("drags an arrow: the offset along its axis follows the pointer, the others stay, the handles follow at once", () => {
    const s = fresh();
    const press = onShaft(iso, rest, 0, 0.5);
    expect(s.press(iso, lens, press.x, press.y)).toEqual({ kind: "arrow", axis: 0 });
    expect(s.state).toBe("draggingArrow");
    expect(cursorOf(s.state)).toBe("grabbing");
    // The pointer travels along the X axis through the grab point: 20 mm further.
    const f = handleFrame(iso, lens, rest)!;
    const a = arrowShape(f, 0);
    const grabWorld = add(a.from, scale(sub(a.tip, a.from), 0.5));
    const target = px(iso, add(grabWorld, [20, 0, 0]));
    const change = s.dragTo(iso, lens, target.x, target.y)!;
    expect(change.kind).toBe("translate");
    if (change.kind !== "translate") return;
    expect(change.axis).toBe(0);
    expect(change.offset[0]).toBeCloseTo(20, 4);
    expect(change.offset[1]).toBe(0);
    expect(change.offset[2]).toBe(0);
    expect(s.data!.offset[0]).toBeCloseTo(20, 4);
    // The same position again is no change.
    expect(s.dragTo(iso, lens, target.x, target.y)).toBeNull();
    const end = s.release()!;
    expect(end).toEqual(change);
    expect(s.state).not.toBe("draggingArrow");
    expect(s.dragging).toBe(false);
  });

  it("starts the next drag from the offset the host has now, and keeps measuring on the axis the drag started on", () => {
    const s = new MoveHandleSession();
    const moved: MoveHandlesData = { ...rest, offset: [12, 7, 0] };
    s.setData(moved);
    const press = onShaft(iso, moved, 1, 0.5);
    expect(s.press(iso, lens, press.x, press.y)).toEqual({ kind: "arrow", axis: 1 });
    const f = handleFrame(iso, lens, moved)!;
    const a = arrowShape(f, 1);
    const grabWorld = add(a.from, scale(sub(a.tip, a.from), 0.5));
    const change = s.dragTo(iso, lens, px(iso, add(grabWorld, [0, -9, 0])).x, px(iso, add(grabWorld, [0, -9, 0])).y)!;
    if (change.kind !== "translate") throw new Error("expected a translation");
    expect(change.offset[0]).toBe(12);
    expect(change.offset[1]).toBeCloseTo(-2, 4);
    expect(change.offset[2]).toBe(0);
  });

  it("puts the handles back when a drag is cancelled (Esc, right button) and reports no value", () => {
    const s = fresh();
    const press = onShaft(iso, rest, 0, 0.5);
    s.press(iso, lens, press.x, press.y);
    const f = handleFrame(iso, lens, rest)!;
    const a = arrowShape(f, 0);
    const t = px(iso, add(add(a.from, scale(sub(a.tip, a.from), 0.5)), [33, 0, 0]));
    s.dragTo(iso, lens, t.x, t.y);
    expect(s.data!.offset[0]).toBeGreaterThan(30);
    expect(s.cancel()).toBe(true);
    expect(s.data!.offset).toEqual([0, 0, 0]);
    expect(s.dragging).toBe(false);
    expect(s.release()).toBeNull();
    expect(s.cancel()).toBe(false);
  });

  it("drags a ring: the angle since the press, counter-clockwise, carried on through 180 degrees", () => {
    const s = fresh();
    s.hoverAt(iso, lens, px(iso, centre).x, px(iso, centre).y);
    const f = handleFrame(iso, lens, rest)!;
    const on = (angle: number, r: number = MOVE_HANDLE_PX.ringRadius) => px(iso, ringPoints(f, 2, 360, angle, 0, r)[0]!);
    const press = on(0.5);
    expect(s.press(iso, lens, press.x, press.y)).toEqual({ kind: "ring", axis: 2 });
    expect(s.state).toBe("draggingRing");
    const angleAt = (a: number) => {
      const p = on(a, MOVE_HANDLE_PX.ringRadius + 5);
      const c = s.dragTo(iso, lens, p.x, p.y);
      if (!c) return null;
      if (c.kind !== "rotate") throw new Error("expected a turn");
      expect(c.axis).toBe(2);
      return c.angleDeg;
    };
    expect(angleAt(0.5 + 0.5)).toBeCloseTo((0.5 * 180) / Math.PI, 3);
    expect(angleAt(0.5 + 2.0)).toBeCloseTo((2.0 * 180) / Math.PI, 3);
    expect(angleAt(0.5 + 3.0)).toBeCloseTo((3.0 * 180) / Math.PI, 3);
    // Past 180 degrees the angle goes on to 200 and more, not to -160.
    expect(angleAt(0.5 + 3.5)).toBeCloseTo((3.5 * 180) / Math.PI, 3);
    expect(angleAt(0.5 + 5.0)).toBeCloseTo((5.0 * 180) / Math.PI, 3);
    // And back the other way, step by step, through the press angle, to a negative turn.
    for (const a of [4.5, 3.5, 2.5, 1.5, 0.8, 0.3]) angleAt(a);
    expect(angleAt(0.5 - 0.4)).toBeCloseTo((-0.4 * 180) / Math.PI, 3);
    const look = s.look();
    expect(look.sweep).toEqual({ axis: 2, from: expect.any(Number), angle: expect.any(Number) });
    // The rings other than the dragged one are not drawn while it runs.
    const drawing = drawMoveHandles(iso, lens, rest, look)!;
    expect(drawing.rings[0]).toEqual([]);
    expect(drawing.rings[2].length).toBeGreaterThan(0);
  });

  it("gives the label of the angle a point on the ring under the pointer, a little outside it", () => {
    const s = fresh();
    s.hoverAt(iso, lens, px(iso, centre).x, px(iso, centre).y);
    const f = handleFrame(iso, lens, rest)!;
    const press = px(iso, ringPoints(f, 2, 360, 1, 0)[0]!);
    s.press(iso, lens, press.x, press.y);
    const p = px(iso, ringPoints(f, 2, 360, 1.7, 0)[0]!);
    const change = s.dragTo(iso, lens, p.x, p.y)!;
    if (change.kind !== "rotate") throw new Error("expected a turn");
    const out = Math.hypot(...sub(change.anchor, centre)) / f.wpp;
    expect(out).toBeCloseTo(MOVE_HANDLE_PX.ringRadius * 1.2, 4);
  });

  it("does not start a drag where the ring cannot be read (seen edge-on) or on the pivot or on nothing", () => {
    // Nearly edge-on (the cosine between the line of sight and the axis is 0.1, under the limit): a point of the ring that no arrow covers is found as the ring
    // and still cannot be dragged.
    const edgeOn = viewOf(0.7, 0.1);
    const s = new MoveHandleSession();
    s.setData(rest);
    const c = px(edgeOn, centre);
    s.hoverAt(edgeOn, lens, c.x, c.y);
    const f = handleFrame(edgeOn, lens, rest)!;
    let tried = 0;
    for (let a = 0; a < 360; a += 5) {
      const p = px(edgeOn, ringPoints(f, 2, 360, (a * Math.PI) / 180, 0)[0]!);
      const hit = hitMoveHandles(edgeOn, lens, rest, true, p.x, p.y);
      if (hit?.kind !== "ring" || hit.axis !== 2) continue;
      tried++;
      expect(s.press(edgeOn, lens, p.x, p.y), `angle ${a}`).toBeNull();
    }
    expect(tried).toBeGreaterThan(5);
    expect(s.press(iso, lens, px(iso, centre).x, px(iso, centre).y)).toBeNull();
    expect(s.press(iso, lens, 5, 5)).toBeNull();
    expect(s.dragging).toBe(false);
  });

  it("does not start a drag of an arrow that points at the eye", () => {
    // Looking down the Z axis exactly: the Z arrow is a dot, nothing to read a length from.
    const down = viewOf(0, Math.PI / 2);
    const s = new MoveHandleSession();
    s.setData(rest);
    const tip = px(down, arrowTip(down, rest, 2));
    expect(s.press(down, lens, tip.x, tip.y)).toBeNull();
  });

  it("drops a drag and the hover when the host takes the handles away, and ignores data that is not valid", () => {
    const s = fresh();
    const press = onShaft(iso, rest, 0, 0.5);
    s.press(iso, lens, press.x, press.y);
    s.setData(null);
    expect(s.dragging).toBe(false);
    expect(s.state).toBe("rest");
    expect(s.data).toBeNull();
    s.setData({ ...rest, offset: [Number.NaN, 0, 0] });
    expect(s.data).toBeNull();
    expect(s.hoverAt(iso, lens, 100, 100)).toBe(false);
  });

  it("keeps a drag that runs when the host hands in new data", () => {
    const s = fresh();
    const press = onShaft(iso, rest, 0, 0.5);
    s.press(iso, lens, press.x, press.y);
    s.setData({ ...rest, offset: [5, 0, 0], dimension: 0 });
    expect(s.dragging).toBe(true);
  });
});
