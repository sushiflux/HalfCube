// The start direction of the Home button (camera.ts): the standard isometric view without an own one, a direction the user set with it,
// that target, zoom and projection stay, and that the direction of a camera comes back the same.
import { describe, expect, it } from "vitest";
import { cameraBasis, defaultView, homeView, startDirectionOfView, startDirectionView, withProjection, withRoll, HOME_AZIMUTH, HOME_ELEVATION, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const base: ViewState = { target: [10, -5, 3], azimuth: 2.2, elevation: -0.3, distance: 420 };
const near = (a: Vec3, b: Vec3, eps = 1e-9) => a.every((x, i) => Math.abs(x - b[i]!) < eps);

describe("startDirectionView", () => {
  it("without an own start direction is the standard isometric view, upright, target and zoom kept", () => {
    const v = startDirectionView(withRoll(base, 0.4), null);
    expect(v).toEqual(homeView(withRoll(base, 0.4)));
    expect(v.azimuth).toBeCloseTo(HOME_AZIMUTH, 12);
    expect(v.elevation).toBeCloseTo(HOME_ELEVATION, 12);
    expect(v.roll).toBeUndefined();
    expect(v.target).toEqual(base.target);
    expect(v.distance).toBe(base.distance);
  });

  it("looks along the direction it is given, with its up vector; target and zoom stay", () => {
    const direction: Vec3 = [0.3, 0.8, 0.52];
    const v = startDirectionView(base, { direction, up: [0, 0, 1] });
    const b = cameraBasis(v);
    const len = Math.hypot(...direction);
    expect(near(b.forward, [-direction[0] / len, -direction[1] / len, -direction[2] / len], 1e-9)).toBe(true);
    expect(b.up[2]).toBeGreaterThan(0);
    expect(v.target).toEqual(base.target);
    expect(v.distance).toBe(base.distance);
  });

  it("keeps the projection of the view it turns (Home never switches it)", () => {
    const ortho = withProjection(base, "orthographic");
    expect(startDirectionView(ortho, { direction: [1, 0, 0], up: [0, 0, 1] }).projection).toBe("orthographic");
    expect(startDirectionView(base, { direction: [1, 0, 0], up: [0, 0, 1] }).projection).toBeUndefined();
    expect(startDirectionView(ortho, null).projection).toBe("orthographic");
  });

  it("brings a rolled view back as it was set: a tilted up vector comes back tilted, an upright one upright", () => {
    const rolled = withRoll({ target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 100 }, 0.6);
    const start = startDirectionOfView(rolled);
    const turned = startDirectionView(base, start);
    expect(turned.roll ?? 0).toBeCloseTo(0.6, 9);
    expect(turned.azimuth).toBeCloseTo(0.7, 9);
    expect(turned.elevation).toBeCloseTo(0.5, 9);
    const upright = startDirectionOfView({ target: [0, 0, 0], azimuth: 0.7, elevation: 0.5, distance: 100 });
    expect(startDirectionView(base, upright).roll).toBeUndefined();
  });

  it("the direction of every view comes back as the same view (a round trip), also straight above and below", () => {
    const views: ViewState[] = [
      defaultView(),
      { target: [0, 0, 0], azimuth: -1.1, elevation: 0.2, distance: 50 },
      { target: [0, 0, 0], azimuth: 0, elevation: Math.PI / 2, distance: 50 },
      { target: [0, 0, 0], azimuth: Math.PI, elevation: -Math.PI / 2, distance: 50 },
    ];
    for (const view of views) {
      const turned = startDirectionView(base, startDirectionOfView(view));
      expect(near(cameraBasis(turned).forward, cameraBasis(view).forward, 1e-9)).toBe(true);
      expect(near(cameraBasis(turned).up, cameraBasis(view).up, 1e-9)).toBe(true);
    }
  });

  it("falls back to the isometric view for a direction that cannot be turned to", () => {
    expect(startDirectionView(base, { direction: [0, 0, 0], up: [0, 0, 1] })).toEqual(homeView(base));
    expect(startDirectionView(base, { direction: [1, 0, 0], up: [Number.NaN, 0, 1] })).toEqual(homeView(base));
  });
});
