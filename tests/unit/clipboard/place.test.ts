// Where a pasted body goes (Ctrl+V): the anchor of a copy, the target on the plane of free space, the placement over a body surface for a
// face square to an axis, a tilted face and a curved one, and what the marking shows for it. Pure arithmetic, no document and no engine.
import { describe, expect, it } from "vitest";
import { anchorOfBox, boundsOfBox, halfOfBox, isNoMove, placeCentre, placeCopy, unionBox } from "../../../app/src/clipboard/place.ts";
import { baseOf, drawPasteTarget, restOffset, surfaceNormalAt } from "../../../app/src/viewport/paste-target.ts";
import { dot, normalize, sub, type Bounds, type Vec3 } from "../../../app/src/viewport/math.ts";

/** A box 40 x 20 x 10 mm: from (10, 10, 0) to (50, 30, 10); its centre (the anchor) is (30, 20, 5). */
const BOX: Bounds = { min: [10, 10, 0], max: [50, 30, 10] };

const corners = (centre: Vec3, half: Vec3): Vec3[] => {
  const out: Vec3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) out.push([centre[0] + sx * half[0], centre[1] + sy * half[1], centre[2] + sz * half[2]]);
  return out;
};

describe("the anchor", () => {
  it("is the centre of the bounding box of the copied bodies, as the model view's {x, y, z} corners give it", () => {
    expect(anchorOfBox(BOX)).toEqual([30, 20, 5]);
    expect(halfOfBox(BOX)).toEqual([20, 10, 5]);
    expect(boundsOfBox({ min: { x: 1, y: 2, z: 3 }, max: { x: 4, y: 5, z: 6 } })).toEqual({ min: [1, 2, 3], max: [4, 5, 6] });
  });

  it("is the centre of the box around several bodies", () => {
    const other: Bounds = { min: [-10, 0, 0], max: [0, 10, 40] };
    expect(unionBox([BOX, other])).toEqual({ min: [-10, 0, 0], max: [50, 30, 40] });
    expect(anchorOfBox(unionBox([BOX, other]))).toEqual([20, 15, 20]);
    expect(() => unionBox([])).toThrow("at least one body");
  });
});

describe("free space", () => {
  it("moves the anchor to the point of the plane parallel to the ground through the original's anchor: X and Y change, the height stays", () => {
    const p = placeCopy(BOX, { kind: "space", point: [100, 70, 5] });
    expect(p.vector).toEqual([70, 50, 0]);
    expect(p.centre).toEqual([100, 70, 5]);
    // The marking is the plane parallel to the ground, with the base of the copy (40 x 20) on it, and the cross at the anchor.
    expect(p.target).toMatchObject({ kind: "plane", at: [100, 70, 5], normal: [0, 0, 1], halfU: 20, halfV: 10 });
  });

  it("keeps the height of the original even when the hit point is not on its plane (the caller meets the plane; this is the safeguard)", () => {
    expect(placeCopy(BOX, { kind: "space", point: [30, 20, 99] }).vector).toEqual([0, 0, 0]);
    expect(isNoMove(placeCopy(BOX, { kind: "space", point: [30, 20, 99] }).vector)).toBe(true);
  });

  it("writes the move with at most six decimals, never the noise of the arithmetic", () => {
    const p = placeCopy(BOX, { kind: "space", point: [30.1 + 0.2, 20 + 1 / 3, 5] });
    expect(p.vector[0]).toBe(0.3);
    expect(p.vector[1]).toBe(0.333333);
  });

  it("an exact target puts the centre of the copy's box there, in all three directions", () => {
    const p = placeCentre(BOX, [0, 0, 100]);
    expect(p.vector).toEqual([-30, -20, 95]);
    expect(p.centre).toEqual([0, 0, 100]);
  });
});

describe("over a body surface: a face square to an axis", () => {
  it("puts the copy on top of an upward face: the underside of its box on the face, the centre of that side at the hit point", () => {
    const hit: Vec3 = [200, 100, 30];
    const p = placeCopy(BOX, { kind: "surface", point: hit, normal: [0, 0, 1] });
    // The box is 10 high: its centre is 5 above the face, and over the hit point in X and Y.
    expect(p.centre).toEqual([200, 100, 35]);
    expect(p.vector).toEqual([170, 80, 30]);
    const moved: Bounds = { min: sub(BOX.min, [-170, -80, -30]), max: sub(BOX.max, [-170, -80, -30]) };
    expect(moved.min[2]).toBe(30);
    // The marking: the base of the box (40 x 20) tinted on the face at the hit point.
    expect(p.target).toMatchObject({ kind: "face", at: hit, normal: [0, 0, 1] });
    expect(Math.max(p.target.halfU, p.target.halfV)).toBe(20);
    expect(Math.min(p.target.halfU, p.target.halfV)).toBe(10);
  });

  it("hangs the copy below a downward face and leans it against a wall: the side that faces the surface is the side on it", () => {
    const below = placeCopy(BOX, { kind: "surface", point: [0, 0, 0], normal: [0, 0, -1] });
    expect(below.centre).toEqual([0, 0, -5]);
    const wall = placeCopy(BOX, { kind: "surface", point: [0, 0, 0], normal: [1, 0, 0] });
    // Half the box along X is 20: the centre is 20 in front of the wall.
    expect(wall.centre).toEqual([20, 0, 0]);
    expect(wall.target).toMatchObject({ kind: "face", at: [0, 0, 0], normal: [1, 0, 0] });
    // The base on a wall is the box's Y by Z side.
    expect([wall.target.halfU, wall.target.halfV].sort((a, b) => a - b)).toEqual([5, 10]);
  });

  it("only moves the copy: a vector, never a turn, and the move is the difference of the centres", () => {
    const p = placeCopy(BOX, { kind: "surface", point: [1, 2, 3], normal: [0, 1, 0] });
    expect(p.vector).toEqual([p.centre[0] - 30, p.centre[1] - 20, p.centre[2] - 5]);
  });
});

describe("over a tilted or curved surface", () => {
  const n = normalize([1, 0, 1]);
  const point: Vec3 = [0, 0, 0];

  it("rests the box on the tangent plane: no corner of the copy is behind the plane, and one touches it", () => {
    const half = halfOfBox(BOX);
    const p = placeCopy(BOX, { kind: "surface", point, normal: n });
    const depths = corners(p.centre, half).map((c) => dot(sub(c, point), n));
    expect(Math.min(...depths)).toBeCloseTo(0, 9);
    expect(depths.every((d) => d >= -1e-9)).toBe(true);
    // The centre lies on the normal through the hit point, as far out as the box reaches along it.
    expect(dot(sub(p.centre, point), n)).toBeCloseTo(restOffset(half, n), 9);
    const lateral = sub(sub(p.centre, point), [n[0] * restOffset(half, n), n[1] * restOffset(half, n), n[2] * restOffset(half, n)]);
    expect(Math.hypot(...lateral)).toBeCloseTo(0, 9);
  });

  it("does the same for the tangent plane of a curved face (a sphere seen from the +Y side): the box stands on the pole's tangent plane", () => {
    const p = placeCopy(BOX, { kind: "surface", point: [0, 30, 0], normal: [0, 1, 0] });
    expect(p.centre).toEqual([0, 40, 0]);
    expect(corners(p.centre, halfOfBox(BOX)).every((c) => c[1] >= 30 - 1e-9)).toBe(true);
  });

  it("gives a base that is a true rectangle in the surface: two unit directions perpendicular to each other and to the normal", () => {
    const base = baseOf(halfOfBox(BOX), n);
    expect(Math.hypot(...base.axisU)).toBeCloseTo(1, 9);
    expect(Math.hypot(...base.axisV)).toBeCloseTo(1, 9);
    expect(dot(base.axisU, base.axisV)).toBeCloseTo(0, 9);
    expect(dot(base.axisU, n)).toBeCloseTo(0, 9);
    expect(dot(base.axisV, n)).toBeCloseTo(0, 9);
  });
});

describe("the normal under the pointer", () => {
  // One triangle in the plane z = 1 (counter-clockwise seen from above) with vertex normals that tilt towards +X at the first corner.
  const positions = [0, 0, 1, 10, 0, 1, 0, 10, 1];
  const indices = [0, 1, 2];

  it("is the triangle's own normal on a flat face, turned to the side the viewer looks at", () => {
    const up = surfaceNormalAt(positions, null, indices, 0, [2, 2, 1], [0, 0, 100]);
    expect(up[2]).toBeCloseTo(1, 9);
    const fromBelow = surfaceNormalAt(positions, null, indices, 0, [2, 2, 1], [0, 0, -100]);
    expect(fromBelow[2]).toBeCloseTo(-1, 9);
  });

  it("blends the vertex normals by the point's place in the triangle on a curved face", () => {
    const normals = [1, 0, 0, 0, 0, 1, 0, 0, 1];
    const atFirst = surfaceNormalAt(positions, normals, indices, 0, [0, 0, 1], [0, 0, 100]);
    expect(atFirst[0]).toBeCloseTo(1, 6);
    const atSecond = surfaceNormalAt(positions, normals, indices, 0, [10, 0, 1], [0, 0, 100]);
    expect(atSecond[2]).toBeCloseTo(1, 6);
    const middle = surfaceNormalAt(positions, normals, indices, 0, [5, 0, 1], [0, 0, 100]);
    expect(middle[0]).toBeGreaterThan(0.3);
    expect(middle[2]).toBeGreaterThan(0.3);
  });
});

describe("what the marking draws", () => {
  const view = { target: [0, 0, 0] as const, azimuth: 0.6, elevation: 0.5, distance: 200, roll: 0, projection: "perspective" as const };
  const lens = { fovY: (35 * Math.PI) / 180, width: 800, height: 600 };

  it("draws the base as two triangles and four outline segments, the plane only in free space, and a cross of two segments", () => {
    const face = drawPasteTarget(view, lens, placeCopy(BOX, { kind: "surface", point: [0, 0, 0], normal: [0, 0, 1] }).target);
    expect(face.footprint).toHaveLength(18);
    expect(face.footprintOutline).toHaveLength(24);
    expect(face.plane).toEqual([]);
    expect(face.planeOutline).toEqual([]);
    expect(face.anchor).toHaveLength(12);
    const space = drawPasteTarget(view, lens, placeCopy(BOX, { kind: "space", point: [0, 0, 5] }).target);
    expect(space.plane).toHaveLength(18);
    expect(space.planeOutline).toHaveLength(24);
  });

  it("lays the base around the hit point at the size of the copy's base, and the plane larger than the base", () => {
    const target = placeCopy(BOX, { kind: "space", point: [100, 100, 5] }).target;
    const d = drawPasteTarget(view, lens, target);
    const xs = d.footprint.filter((_, i) => i % 3 === 0);
    const ys = d.footprint.filter((_, i) => i % 3 === 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(40, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(20, 6);
    const px = d.plane.filter((_, i) => i % 3 === 0);
    expect(Math.max(...px) - Math.min(...px)).toBeGreaterThan(40);
  });

  it("draws the dashed outline of a part that was put in a few pixels off its base, so the part's own edges do not cover it", () => {
    const target = placeCopy(BOX, { kind: "surface", point: [0, 0, 0], normal: [0, 0, 1] }).target;
    const width = (o: number[]) => Math.max(...o.filter((_, i) => i % 3 === 0)) - Math.min(...o.filter((_, i) => i % 3 === 0));
    expect(width(drawPasteTarget(view, lens, target).footprintOutline)).toBeCloseTo(40, 6);
    const dashed = drawPasteTarget(view, lens, { ...target, dashed: true });
    expect(width(dashed.footprint)).toBeCloseTo(40, 6);
    expect(width(dashed.footprintOutline)).toBeGreaterThan(40);
    // The gap is the same on the screen near and far: in mm it grows with the distance.
    const far = drawPasteTarget({ ...view, distance: view.distance * 2 }, lens, { ...target, dashed: true });
    expect(width(far.footprintOutline) - 40).toBeCloseTo((width(dashed.footprintOutline) - 40) * 2, 0);
  });

  it("keeps the cross the same size on the screen at every distance", () => {
    const target = placeCopy(BOX, { kind: "space", point: [0, 0, 5] }).target;
    const arm = (distance: number): number => {
      const d = drawPasteTarget({ ...view, distance }, lens, target);
      const a = d.anchor;
      const world = Math.hypot(a[3]! - a[0]!, a[4]! - a[1]!, a[5]! - a[2]!) / 2;
      // pixels = world * (height / (2 * tan(fov / 2) * distance to the point)); the distance to the point is read from the eye.
      return world;
    };
    // Farther away the same pixels are more millimetres: the arm grows with the distance.
    expect(arm(400)).toBeGreaterThan(arm(200) * 1.5);
  });
});
