// The camera turn when a body command (Extrude) starts from a sketch: the sketch view looks straight onto the plane and hides the
// height, so the camera goes back to the view from before the sketch when that shows the height, otherwise to an isometric view
// onto the plane's front side.
import { describe, expect, it } from "vitest";
import { cameraBasis, defaultView, eyeDirection, HOME_AZIMUTH, HOME_ELEVATION, type ViewState } from "../../../app/src/viewport/camera.ts";
import { dot, normalize, type Vec3 } from "../../../app/src/viewport/math.ts";
import { angleToNormalDeg, bodyCommandView, EDGE_ON_DEG, isometricOnto, showsHeight, STRAIGHT_ON_DEG, viewForBodyCommand } from "../../../app/src/viewport/sketch/body-command-view.ts";
import { viewLookingOnto, type Frame3 } from "../../../app/src/viewport/sketch/frame.ts";

const frame = (normal: Vec3, u: Vec3, origin: Vec3 = [0, 0, 0]): Frame3 => {
  const n = normalize(normal);
  const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { origin, u, v, normal: n };
};
const XY = frame([0, 0, 1], [1, 0, 0]);
const FRONT = frame([0, -1, 0], [1, 0, 0]);
const RIGHT = frame([1, 0, 0], [0, 1, 0]);
const BOTTOM = frame([0, 0, -1], [1, 0, 0]);
const TILTED = frame([1, 1, 1], [1, -1, 0]);

const eye = (view: ViewState): Vec3 => eyeDirection(view.azimuth, view.elevation);
const home = (): ViewState => defaultView();
const sketchView = (f: Frame3): ViewState => viewLookingOnto(f, { ...home(), distance: 120 });

describe("what shows the height", () => {
  it("a view straight onto the plane does not, from either side", () => {
    expect(angleToNormalDeg(XY, sketchView(XY))).toBeCloseTo(0, 6);
    expect(showsHeight(XY, sketchView(XY))).toBe(false);
    expect(showsHeight(XY, { ...sketchView(XY), elevation: -Math.PI / 2 })).toBe(false);
    expect(showsHeight(FRONT, sketchView(FRONT))).toBe(false);
  });

  it("a view within 20 degrees of the normal does not, one slightly more does", () => {
    const base = sketchView(XY);
    const tilt = (deg: number): ViewState => ({ ...base, elevation: Math.PI / 2 - (deg * Math.PI) / 180 });
    expect(showsHeight(XY, tilt(STRAIGHT_ON_DEG - 2))).toBe(false);
    expect(showsHeight(XY, tilt(STRAIGHT_ON_DEG + 2))).toBe(true);
  });

  it("a view that is nearly edge-on to the plane does not either: the profile is a line", () => {
    const flat: ViewState = { ...home(), azimuth: 0.4, elevation: (2 * Math.PI) / 180 };
    expect(showsHeight(XY, flat)).toBe(false);
    const ok: ViewState = { ...flat, elevation: ((EDGE_ON_DEG + 10) * Math.PI) / 180 };
    expect(showsHeight(XY, ok)).toBe(true);
  });

  it("the standard isometric view shows the height of every axis plane", () => {
    for (const f of [XY, FRONT, RIGHT]) expect(showsHeight(f, home())).toBe(true);
  });
});

describe("the isometric view onto a plane", () => {
  it("is the standard view (front, right, above) for the planes that face it", () => {
    for (const f of [XY, FRONT, RIGHT]) {
      const d = isometricOnto(f);
      const std = eyeDirection(HOME_AZIMUTH, HOME_ELEVATION);
      expect(d[0]).toBeCloseTo(std[0], 6);
      expect(d[1]).toBeCloseTo(std[1], 6);
      expect(d[2]).toBeCloseTo(std[2], 6);
    }
  });

  it("looks at the front side: for a plane facing down the eye goes below it", () => {
    const d = isometricOnto(BOTTOM);
    expect(d[2]).toBeLessThan(0);
    expect(dot(d, BOTTOM.normal)).toBeGreaterThan(0);
  });

  it("is never straight onto a tilted plane", () => {
    const d = isometricOnto(TILTED);
    expect((Math.acos(Math.abs(dot(d, TILTED.normal))) * 180) / Math.PI).toBeGreaterThan(STRAIGHT_ON_DEG);
  });
});

describe("the view the camera turns to", () => {
  it("is the view from before the sketch when it shows the height (its orientation and projection)", () => {
    const before: ViewState = { target: [5, 5, 0], azimuth: 2.2, elevation: 0.5, distance: 400, projection: "orthographic" };
    const turned = viewForBodyCommand(XY, before, sketchView(XY));
    expect(turned).toMatchObject({ azimuth: 2.2, elevation: 0.5, projection: "orthographic" });
  });

  it("is the isometric view onto the plane when the view from before looked straight onto it", () => {
    const turned = viewForBodyCommand(XY, sketchView(XY), sketchView(XY));
    expect(turned.azimuth).toBeCloseTo(HOME_AZIMUTH, 6);
    expect(turned.elevation).toBeCloseTo(HOME_ELEVATION, 6);
    expect(showsHeight(XY, turned)).toBe(true);
  });

  it("is the isometric view when no earlier view is known, and on the front side of a plane facing down", () => {
    const turned = viewForBodyCommand(BOTTOM, null, sketchView(BOTTOM));
    expect(turned.elevation).toBeLessThan(0);
    expect(showsHeight(BOTTOM, turned)).toBe(true);
    expect(dot(cameraBasis(turned).forward, BOTTOM.normal)).toBeLessThan(0);
  });

  it("the earlier view is also replaced when it is nearly edge-on", () => {
    const flat: ViewState = { ...home(), elevation: 0.02 };
    expect(showsHeight(XY, viewForBodyCommand(XY, flat, sketchView(XY)))).toBe(true);
    expect(viewForBodyCommand(XY, flat, sketchView(XY)).elevation).toBeCloseTo(HOME_ELEVATION, 6);
  });

  it("keeps the projection of the current view for the isometric case", () => {
    const ortho: ViewState = { ...sketchView(XY), projection: "orthographic" };
    expect(viewForBodyCommand(XY, null, ortho).projection).toBe("orthographic");
    expect(viewForBodyCommand(XY, null, sketchView(XY)).projection).toBeUndefined();
  });

  it("the viewport fits the content: the result is what fittedView returns for that orientation", () => {
    const fitted: ViewState = { target: [1, 2, 3], azimuth: 0, elevation: 0, distance: 9 };
    const seen: ViewState[] = [];
    const viewport = {
      getTargetView: () => sketchView(XY),
      fittedView: (v: ViewState) => {
        seen.push(v);
        return fitted;
      },
    };
    const sketch = { frame: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } } };
    expect(bodyCommandView(viewport, sketch, null)).toBe(fitted);
    expect(seen).toHaveLength(1);
    expect(eye(seen[0]!)[2]).toBeGreaterThan(0.5);
  });
});
