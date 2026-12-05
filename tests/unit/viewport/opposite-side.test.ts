// The button "Gegenseite" (camera.ts, viewFromOppositeSide): the viewing direction is negated about the target, distance, projection and up
// stay, from any view, and a second flip returns.
import { describe, expect, it } from "vitest";
import { alignedAxis, cameraBasis, defaultView, HALF_PI, HOME_AZIMUTH, HOME_ELEVATION, interpolateView, viewFromAxis, viewFromOppositeSide, withProjection, withRoll, type ViewState } from "../../../app/src/viewport/camera.ts";
import { dot, length, scale, type Vec3 } from "../../../app/src/viewport/math.ts";

const close = (a: Vec3, b: Vec3, digits = 9) => {
  for (let i = 0; i < 3; i++) expect(a[i]!).toBeCloseTo(b[i]!, digits);
};
const base: ViewState = { target: [12, -7, 30], azimuth: 0, elevation: 0, distance: 240 };

/** The two views show the same target from opposite sides: negated direction, the same up, distance, target and projection. */
function expectOpposite(before: ViewState, after: ViewState): void {
  const a = cameraBasis(before), b = cameraBasis(after);
  close(b.forward, scale(a.forward, -1));
  close(b.up, a.up);
  // The eye is on the other side of the target, at the same distance.
  close(b.eye, [2 * before.target[0] - a.eye[0], 2 * before.target[1] - a.eye[1], 2 * before.target[2] - a.eye[2]], 6);
  expect(after.distance).toBe(before.distance);
  expect(after.target).toEqual(before.target);
  expect(after.projection ?? "perspective").toBe(before.projection ?? "perspective");
  expect(length(b.right)).toBeCloseTo(1, 9);
  expect(dot(b.right, b.forward)).toBeCloseTo(0, 9);
}

describe("the view from the opposite side", () => {
  it("Front becomes Back, and Back becomes Front again", () => {
    const back = viewFromOppositeSide(base);
    expect(alignedAxis(back)).toBe("+y");
    expect(Math.cos(back.azimuth)).toBeCloseTo(-1, 9);
    expect(back.elevation).toBeCloseTo(0, 9);
    expectOpposite(base, back);
    expect(alignedAxis(viewFromOppositeSide(back))).toBe("-y");
  });

  it("Right becomes Left, Left becomes Right", () => {
    const right = viewFromAxis(base, "+x");
    expect(alignedAxis(viewFromOppositeSide(right))).toBe("-x");
    expect(alignedAxis(viewFromOppositeSide(viewFromAxis(base, "-x")))).toBe("+x");
  });

  it("Top becomes Bottom with the same up on the screen, and a second flip returns", () => {
    const top = viewFromAxis(base, "+z");
    const bottom = viewFromOppositeSide(top);
    expect(alignedAxis(bottom)).toBe("-z");
    expect(bottom.elevation).toBeCloseTo(-HALF_PI, 9);
    // Top has +Y up on the screen; the bottom view of this flip keeps it (the navigator's own bottom view has -Y up).
    close(cameraBasis(top).up, [0, 1, 0]);
    close(cameraBasis(bottom).up, [0, 1, 0]);
    expectOpposite(top, bottom);
    const again = viewFromOppositeSide(bottom);
    expect(alignedAxis(again)).toBe("+z");
    close(cameraBasis(again).up, cameraBasis(top).up);
    close(cameraBasis(again).right, cameraBasis(top).right);
    expectOpposite(bottom, again);
  });

  it("works from a view that is no standard view: the isometric start view, in both projections", () => {
    for (const projection of ["perspective", "orthographic"] as const) {
      const iso = withProjection({ ...base, azimuth: HOME_AZIMUTH, elevation: HOME_ELEVATION }, projection);
      const flipped = viewFromOppositeSide(iso);
      expectOpposite(iso, flipped);
      expect(alignedAxis(flipped)).toBeNull();
      // Seen from the back, left and below; Z still points up on the screen (the roll stays 0).
      expect(flipped.elevation).toBeCloseTo(-HOME_ELEVATION, 9);
      expect(flipped.roll ?? 0).toBe(0);
      expect(cameraBasis(flipped).up[2]).toBeGreaterThan(0);
      const back = viewFromOppositeSide(flipped);
      close(cameraBasis(back).forward, cameraBasis(iso).forward);
      close(cameraBasis(back).up, cameraBasis(iso).up);
      expect(back.projection ?? "perspective").toBe(projection);
    }
  });

  it("works from a free view that is rolled or has gone over the top: the up direction stays as it is on the screen", () => {
    const rolled = withRoll({ ...base, azimuth: 0.7, elevation: 0.4 }, 0.9);
    const over = { ...base, azimuth: -2.2, elevation: -0.3, roll: Math.PI * 0.9 } satisfies ViewState;
    for (const view of [rolled, over]) {
      const flipped = viewFromOppositeSide(view);
      expectOpposite(view, flipped);
      expect(flipped.distance).toBe(view.distance);
      const again = viewFromOppositeSide(flipped);
      close(cameraBasis(again).forward, cameraBasis(view).forward);
      close(cameraBasis(again).up, cameraBasis(view).up);
      close(cameraBasis(again).right, cameraBasis(view).right);
    }
  });

  it("keeps target, distance and projection exactly, for views at any distance", () => {
    for (const distance of [0.05, 1, 300, 1e6]) {
      const v: ViewState = { target: [5, 6, 7], azimuth: 1.1, elevation: -0.8, distance, projection: "orthographic" };
      const f = viewFromOppositeSide(v);
      expect(f.distance).toBe(distance);
      expect(f.target).toEqual([5, 6, 7]);
      expect(f.projection).toBe("orthographic");
    }
  });

  it("leaves the view it was given alone and returns a view of its own", () => {
    const v = defaultView();
    const copy = structuredClone(v);
    const f = viewFromOppositeSide(v);
    expect(v).toEqual(copy);
    expect(f.target).not.toBe(v.target);
  });

  it("the move to the opposite side turns by half a turn at the horizon level and stays upright on the way", () => {
    const iso = { ...base, azimuth: HOME_AZIMUTH, elevation: HOME_ELEVATION };
    const flipped = viewFromOppositeSide(iso);
    // Halfway the eye is at the horizon level (the elevation passes through 0) and the picture is still upright.
    const mid = interpolateView(iso, flipped, 0.5);
    expect(mid.elevation).toBeCloseTo(0, 9);
    expect(mid.roll ?? 0).toBe(0);
    expect(cameraBasis(mid).up[2]).toBeGreaterThan(0.99);
  });
});
