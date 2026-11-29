// Orthographic projection, the free orbit with its roll, levelling, and camera poses (roadmap 1.2, camera package).
import { describe, expect, it } from "vitest";
import {
  cameraBasis, DEFAULT_FOV_Y, distanceForOrthoHeight, fitBounds, focalPlanePoint, HALF_PI, homeView, interpolateView, levelView, orbitByAngles,
  orbitByPixels, orbitFreeByAngles, orbitFreeByPixels, orthographicDepthRange, orthoHeightOf, panByPixels, pixelsPerWorldAt, poseOfView, screenRay, standardViewOf,
  viewAfterAxisClick, viewFromAxis, viewFromOrientation, viewOfPose, viewsAreEqual, withProjection, withRoll, worldPerPixelAt, worldToScreen, zoomAbout,
  type Lens, type ViewState,
} from "../../../app/src/viewport/camera.ts";
import { add, boundsCorners, cross, dot, length, scale, sub, type Bounds, type Vec3 } from "../../../app/src/viewport/math.ts";
import { gridCamera, gridLayout, pixelFootprint } from "../../../app/src/viewport/grid-math.ts";
import { originPlaneEdge } from "../../../app/src/viewport/origin-planes.ts";
import { axisParameterAtPointer, handleGeometry } from "../../../app/src/viewport/extrude-handle.ts";
import { nearestSegment } from "../../../app/src/viewport/picking.ts";
import { buildSegments } from "../../../app/src/viewport/geometry.ts";
import type { CameraPose } from "../../../app/src/viewport/types.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const close = (a: Vec3, b: Vec3, digits = 6) => {
  for (let i = 0; i < 3; i++) expect(a[i]!).toBeCloseTo(b[i]!, digits);
};
const iso: ViewState = { target: [5, -3, 8], azimuth: 0.7, elevation: 0.45, distance: 220 };
const isoOrtho = withProjection(iso, "orthographic");
const views: [string, ViewState][] = [["perspective", iso], ["orthographic", isoOrtho]];

function expectOrthonormal(view: ViewState): void {
  const b = cameraBasis(view);
  expect(length(b.right)).toBeCloseTo(1, 9);
  expect(length(b.up)).toBeCloseTo(1, 9);
  expect(length(b.forward)).toBeCloseTo(1, 9);
  expect(dot(b.right, b.up)).toBeCloseTo(0, 9);
  expect(dot(b.right, b.forward)).toBeCloseTo(0, 9);
  expect(dot(b.up, b.forward)).toBeCloseTo(0, 9);
  close(cross(b.right, b.up), scale(b.forward, -1), 9);
}

describe("orthographic projection", () => {
  it("screenRay and worldToScreen are inverse, and every ray has the viewing direction", () => {
    const b = cameraBasis(isoOrtho);
    for (const p of [[12, 30, -7], [-80, 4, 60], [0, 0, 0]] as Vec3[]) {
      const s = worldToScreen(isoOrtho, lens, p)!;
      const ray = screenRay(isoOrtho, lens, s.x, s.y);
      close(ray.dir, b.forward, 12);
      const t = dot(sub(p, ray.origin), ray.dir);
      expect(t).toBeGreaterThan(0);
      close(add(ray.origin, scale(ray.dir, t)), p, 6);
    }
  });

  it("the size on the screen does not depend on the depth: a point moved along the view lands on the same pixel", () => {
    const b = cameraBasis(isoOrtho);
    const p: Vec3 = [20, 10, 5];
    const a = worldToScreen(isoOrtho, lens, p)!;
    const deeper = worldToScreen(isoOrtho, lens, add(p, scale(b.forward, 500)))!;
    const nearer = worldToScreen(isoOrtho, lens, add(p, scale(b.forward, -150)))!;
    for (const s of [deeper, nearer]) {
      expect(s.x).toBeCloseTo(a.x, 9);
      expect(s.y).toBeCloseTo(a.y, 9);
    }
    expect(deeper.depth - a.depth).toBeCloseTo(500, 6);
    expect(worldPerPixelAt(isoOrtho, lens, 10)).toBeCloseTo(worldPerPixelAt(isoOrtho, lens, 10000), 12);
    expect(worldPerPixelAt(isoOrtho, lens, 77) * pixelsPerWorldAt(isoOrtho, lens, 3)).toBeCloseTo(1, 12);
  });

  it("everything a model has is in front of the camera: also a point far behind the target on the eye's side", () => {
    const b = cameraBasis(isoOrtho);
    const near = add(iso.target, scale(b.forward, -iso.distance * 3));
    expect(worldToScreen(isoOrtho, lens, near)).not.toBeNull();
    expect(worldToScreen(iso, lens, near)).toBeNull();
  });

  it("the visible height is 2 * distance * tan(fov / 2); switching keeps the size of the target plane on the screen", () => {
    expect(orthoHeightOf(isoOrtho, lens)).toBeCloseTo(2 * iso.distance * Math.tan(DEFAULT_FOV_Y / 2), 12);
    expect(distanceForOrthoHeight(orthoHeightOf(isoOrtho, lens), lens)).toBeCloseTo(iso.distance, 12);
    // Two points 10 mm apart across the view, at the target's depth: the same pixel distance in both projections.
    const b = cameraBasis(iso);
    const a = add(iso.target, scale(b.right, -5)), c = add(iso.target, scale(b.right, 5));
    const px = (v: ViewState) => worldToScreen(v, lens, c)!.x - worldToScreen(v, lens, a)!.x;
    expect(px(isoOrtho)).toBeCloseTo(px(iso), 9);
    expect(withProjection(isoOrtho, "perspective")).toEqual(iso);
  });

  it("the focal plane point of a ray lies on the plane through the target across the view", () => {
    const b = cameraBasis(isoOrtho);
    const p = focalPlanePoint(isoOrtho, screenRay(isoOrtho, lens, 830, 120));
    expect(dot(sub(p, iso.target), b.forward)).toBeCloseTo(0, 6);
  });

  for (const [name, view] of views) {
    it(`zooming about the cursor keeps the anchor under the cursor (${name})`, () => {
      for (const [px, py] of [[700, 200], [10, 590], [500, 300]] as const) {
        // An anchor in front of the target plane (as a surface point under the pointer would be) and one on it.
        const ray = screenRay(view, lens, px, py);
        for (const anchor of [focalPlanePoint(view, ray), add(focalPlanePoint(view, ray), scale(ray.dir, -40))]) {
          for (const factor of [0.5, 0.93, 1.6]) {
            const s = worldToScreen(zoomAbout(view, anchor, factor), lens, anchor)!;
            expect(s.x).toBeCloseTo(px, 6);
            expect(s.y).toBeCloseTo(py, 6);
          }
        }
      }
    });

    it(`orbit and pan never change the zoom value or the orthographic height (${name})`, () => {
      const h = orthoHeightOf(view, lens);
      const pivot: Vec3 = [30, -20, 4];
      const moved = [
        orbitByPixels(view, 120, -40),
        orbitByPixels(view, -300, 700, pivot),
        orbitFreeByPixels(view, 230, 410),
        orbitFreeByPixels(view, -50, 900, pivot),
        panByPixels(view, lens, 80, -33),
      ];
      for (const v of moved) {
        expect(v.distance).toBe(view.distance);
        expect(orthoHeightOf(v, lens)).toBe(h);
        expect(v.projection).toBe(view.projection);
      }
    });

    it(`panning moves the point at the target's depth with the pointer (${name})`, () => {
      const b = cameraBasis(view);
      const p = add(view.target, add(scale(b.right, 3), scale(b.up, 2)));
      const before = worldToScreen(view, lens, p)!;
      const after = worldToScreen(panByPixels(view, lens, 40, -25), lens, p)!;
      expect(after.x - before.x).toBeCloseTo(40, 3);
      expect(after.y - before.y).toBeCloseTo(-25, 3);
    });

    it(`fitting a box puts all of it inside the view, touching the margin (${name})`, () => {
      const box: Bounds = { min: [-40, -10, 0], max: [60, 25, 35] };
      const fitted = fitBounds(view, lens, box);
      expect(fitted.projection).toBe(view.projection);
      let extreme = 0;
      for (const corner of boundsCorners(box)) {
        const s = worldToScreen(fitted, lens, corner)!;
        expect(s).not.toBeNull();
        expect(s.x).toBeGreaterThanOrEqual(-1e-6);
        expect(s.x).toBeLessThanOrEqual(lens.width + 1e-6);
        expect(s.y).toBeGreaterThanOrEqual(-1e-6);
        expect(s.y).toBeLessThanOrEqual(lens.height + 1e-6);
        extreme = Math.max(extreme, Math.abs(s.x - lens.width / 2) / (lens.width / 2), Math.abs(s.y - lens.height / 2) / (lens.height / 2));
      }
      // The margin is 12 %: the farthest corner reaches 1 / 1.12 of the half view.
      expect(extreme).toBeCloseTo(1 / 1.12, 3);
    });
  }

  it("a line segment is picked at the point under the pointer, linearly along it", () => {
    const a: Vec3 = [-50, 0, 0], b: Vec3 = [50, 0, 40];
    const buffers = buildSegments([{ owner: 7, points: [a, b] }]);
    const mid = add(a, scale(sub(b, a), 0.3));
    const s = worldToScreen(isoOrtho, lens, mid)!;
    const hit = nearestSegment(isoOrtho, lens, buffers, s.x, s.y, 3)!;
    expect(hit.owner).toBe(7);
    close(hit.point, mid, 6);
  });

  it("the extrude arrow keeps its size on the screen at every depth and reads the axis under the pointer", () => {
    const handle = { origin: [0, 0, 0] as Vec3, direction: [0, 0, 1] as Vec3, distance: 30 };
    const g = handleGeometry(isoOrtho, lens, handle, 18, 6);
    expect(g.length).toBeCloseTo(18 * worldPerPixelAt(isoOrtho, lens, 1), 9);
    const tip = worldToScreen(isoOrtho, lens, [0, 0, 22])!;
    expect(axisParameterAtPointer(isoOrtho, lens, handle.origin, handle.direction, tip.x, tip.y)).toBeCloseTo(22, 6);
  });

  it("the origin planes have the same size at every depth of the origin", () => {
    const far = { ...isoOrtho, target: [400, 400, 0] as Vec3 };
    expect(originPlaneEdge(isoOrtho, lens)).toBeCloseTo(originPlaneEdge(far, lens), 9);
    expect(originPlaneEdge(isoOrtho, lens)).toBeCloseTo(originPlaneEdge(iso, lens) * (iso.distance / Math.max(1e-9, dot(sub([0, 0, 0], cameraBasis(iso).eye), cameraBasis(iso).forward))), 6);
  });

  it("the grid: one pixel covers the same on the whole plane, from the zoom alone; seen from the top it is the pixel size", () => {
    const top: ViewState = withProjection({ target: [0, 0, 0], azimuth: 0, elevation: HALF_PI, distance: 300 }, "orthographic");
    const layout = gridLayout(top, lens, null);
    const cam = gridCamera(top, lens, null, layout, 1.5);
    const mmPerDevicePx = orthoHeightOf(top, lens) / (lens.height * 1.5);
    const f = pixelFootprint(cam, 0, 0);
    expect(f[0]).toBeCloseTo(mmPerDevicePx, 9);
    expect(f[1]).toBeCloseTo(mmPerDevicePx, 9);
    expect(pixelFootprint(cam, 5000, -3000)).toEqual(f);
    // Tilted: stretched along the direction that runs away from the viewer, the same everywhere.
    const tilted = gridCamera(isoOrtho, lens, null, gridLayout(isoOrtho, lens, null), 1);
    expect(pixelFootprint(tilted, 100, 100)).toEqual(pixelFootprint(tilted, -900, 40));
    // Edge-on the plane has no footprint (its lines fade out).
    const front = withProjection({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 300 }, "orthographic");
    expect(pixelFootprint(gridCamera(front, lens, null, gridLayout(front, lens, null), 1), 0, 0)[0]).toBe(Infinity);
  });

  it("the grid quad is centred where the viewing axis meets the plane, and reaches by the zoom alone", () => {
    const layout = gridLayout(isoOrtho, lens, null);
    const b = cameraBasis(isoOrtho);
    const s = -iso.target[2] / b.forward[2];
    const hit = add(iso.target, scale(b.forward, s));
    expect(Math.abs(layout.centerU - hit[0])).toBeLessThanOrEqual(layout.snap / 2 + 1e-9);
    expect(Math.abs(layout.centerV - hit[1])).toBeLessThanOrEqual(layout.snap / 2 + 1e-9);
    close(layout.fadeFrom, [hit[0], hit[1], 0], 6);
    expect(layout.reach).toBeCloseTo(60 * iso.distance, 9);
    // In perspective the fade is measured from the eye.
    close(gridLayout(iso, lens, null).fadeFrom, cameraBasis(iso).eye, 9);
  });
});

describe("roll and the free orbit", () => {
  it("the basis stays orthonormal and right-handed with any roll, also at the poles", () => {
    let n = 0;
    for (const roll of [-3, -1.2, 0.4, 2.9]) for (const elevation of [-HALF_PI, -0.3, 0, 1.1, HALF_PI]) {
      expectOrthonormal(withRoll({ ...iso, elevation }, roll));
      n++;
    }
    expect(n).toBe(20);
  });

  it("a roll turns the camera about its viewing direction: the eye stays, right and up turn", () => {
    const rolled = withRoll(iso, 0.5);
    const a = cameraBasis(iso), b = cameraBasis(rolled);
    close(b.eye, a.eye, 9);
    close(b.forward, a.forward, 12);
    expect(dot(a.right, b.right)).toBeCloseTo(Math.cos(0.5), 12);
    expect(dot(b.right, a.up)).toBeCloseTo(Math.sin(0.5), 12);
  });

  it("an orientation turns into angles and back to the same basis", () => {
    for (const [az, el, roll] of [[0.3, 0.2, 0.9], [-2.4, -0.7, -2.2], [1, 1.4, 3], [0, HALF_PI - 1e-7, 0.4], [2, -HALF_PI, 0]] as const) {
      const v = withRoll({ ...iso, azimuth: az, elevation: el }, roll);
      const b = cameraBasis(v);
      const back = viewFromOrientation(v, v.target, b.forward, b.up);
      const c = cameraBasis(back);
      expect(dot(c.forward, b.forward)).toBeCloseTo(1, 9);
      close(c.forward, b.forward, 7);
      close(c.up, b.up, 7);
      close(c.right, b.right, 7);
    }
  });

  it("a vertical free orbit from an upright view is the turntable orbit (it turns about the horizontal screen axis)", () => {
    const a = orbitFreeByPixels(iso, 0, -70), b = orbitByPixels(iso, 0, -70);
    expect(a.azimuth).toBeCloseTo(b.azimuth, 9);
    expect(a.elevation).toBeCloseTo(b.elevation, 9);
    expect(a.roll).toBeUndefined();
  });

  it("a horizontal free orbit turns about the screen's up direction: the eye moves along the screen's right by the angle", () => {
    const yaw = 0.01;
    const a = cameraBasis(iso), b = cameraBasis(orbitFreeByAngles(iso, yaw, 0));
    const toEye = (x: typeof a) => scale(x.forward, -1);
    const step = sub(toEye(b), toEye(a));
    expect(dot(step, a.right)).toBeCloseTo(Math.sin(yaw), 6);
    expect(dot(step, a.up)).toBeCloseTo(0, 6);
    close(b.up, a.up, 9);
  });

  it("a horizontal free orbit in the front view stays upright (it turns about Z)", () => {
    const front: ViewState = { target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 100 };
    const v = orbitFreeByPixels(front, 200, 0);
    expect(v.roll).toBeUndefined();
    expect(v.elevation).toBeCloseTo(0, 12);
    expect(v.azimuth).toBeCloseTo(orbitByPixels(front, 200, 0).azimuth, 12);
  });

  it("the free orbit goes over the top without stopping at the pole; the turntable stops there", () => {
    const front: ViewState = { target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 100 };
    const over = orbitFreeByAngles(front, 0, -(HALF_PI + 0.4));
    const b = cameraBasis(over);
    // The eye has gone past the top onto the back side, and the picture is upside down.
    expect(b.eye[1]).toBeGreaterThan(0);
    expect(b.eye[2]).toBeGreaterThan(0);
    expect(b.up[2]).toBeLessThan(0);
    expect(Math.abs(over.roll ?? 0)).toBeCloseTo(Math.PI, 9);
    expect(orbitByAngles(front, 0, HALF_PI + 0.4).elevation).toBe(HALF_PI);
  });

  it("the free orbit keeps its pivot where it is on the screen", () => {
    const pivot: Vec3 = [20, 10, 5];
    for (const [name, view] of views) {
      const before = worldToScreen(view, lens, pivot)!;
      const after = worldToScreen(orbitFreeByPixels(view, 140, -260, pivot), lens, pivot)!;
      expect([name, after.x]).toEqual([name, expect.closeTo(before.x, 6)]);
      expect(after.y).toBeCloseTo(before.y, 6);
      expect(after.depth).toBeCloseTo(before.depth, 6);
    }
  });

  it("levelling keeps the eye and turns the picture upright", () => {
    const rolled = orbitFreeByPixels(orbitFreeByPixels(iso, 0, 300), 250, 0);
    expect(Math.abs(rolled.roll ?? 0)).toBeGreaterThan(0.05);
    const level = levelView(rolled);
    expect(level.roll).toBeUndefined();
    close(cameraBasis(level).eye, cameraBasis(rolled).eye, 9);
    expect(cameraBasis(level).right[2]).toBeCloseTo(0, 12);
    expect(cameraBasis(level).up[2]).toBeGreaterThanOrEqual(0);
  });

  it("standard views and the start view are always upright; a rolled view is no standard view", () => {
    const rolled = withRoll(viewFromAxis(iso, "-y"), 0.3);
    expect(standardViewOf(rolled)).toBeNull();
    for (const v of [viewFromAxis(rolled, "+z"), viewAfterAxisClick(rolled, "+x"), homeView(rolled)]) expect(v.roll).toBeUndefined();
    expect(standardViewOf(viewFromAxis(rolled, "+x"))).toBe("+x");
  });

  it("a transition with a roll starts and ends at the two views and stays a proper camera between them", () => {
    const a = withRoll(iso, 1.1);
    const b = withRoll({ ...iso, azimuth: -0.4, elevation: 0.9, target: [0, 0, 0], distance: 90 }, -0.6);
    const start = interpolateView(a, b, 0), end = interpolateView(a, b, 1);
    close(cameraBasis(start).up, cameraBasis(a).up, 9);
    expect(viewsAreEqual(end, b)).toBe(true);
    for (const t of [0.25, 0.5, 0.75]) expectOrthonormal(interpolateView(a, b, t));
    // Levelling turns only about the viewing direction.
    const mid = interpolateView(a, levelView(a), 0.5);
    close(cameraBasis(mid).forward, cameraBasis(a).forward, 9);
    expect(Math.abs(mid.roll ?? 0)).toBeCloseTo(0.55, 6);
  });

  it("views differ by roll and by projection", () => {
    expect(viewsAreEqual(iso, withRoll(iso, 0.01))).toBe(false);
    expect(viewsAreEqual(iso, isoOrtho)).toBe(false);
    expect(viewsAreEqual(withRoll(iso, Math.PI), withRoll(iso, -Math.PI))).toBe(true);
  });
});

describe("camera poses", () => {
  const cases: [string, ViewState][] = [
    ["perspective", iso],
    ["orthographic", isoOrtho],
    ["rolled", withRoll(iso, -1.9)],
    ["rolled orthographic over the top", orbitFreeByAngles(isoOrtho, 0.3, -2.2)],
    ["top view", viewFromAxis(iso, "+z")],
  ];
  for (const [name, view] of cases) {
    it(`get, set, get gives the same pose (${name})`, () => {
      const pose = poseOfView(view, lens);
      expect(length(pose.up)).toBeCloseTo(1, 12);
      expect(dot(pose.up, sub(pose.eye, pose.target))).toBeCloseTo(0, 9);
      const back = viewOfPose(pose, lens)!;
      const again = poseOfView(back, lens);
      close(again.target, pose.target, 9);
      close(again.eye, pose.eye, 6);
      close(again.up, pose.up, 9);
      expect(again.projection).toBe(pose.projection);
      expect(again.orthoHeight).toBeCloseTo(pose.orthoHeight, 9);
      expect(back.distance).toBeCloseTo(view.distance, 9);
    });
  }

  it("a pose carries the projection and the visible height; an orthographic pose takes its zoom from that height", () => {
    const pose = poseOfView(isoOrtho, lens);
    expect(pose.projection).toBe("orthographic");
    expect(pose.orthoHeight).toBeCloseTo(orthoHeightOf(isoOrtho, lens), 12);
    const taller: CameraPose = { ...pose, orthoHeight: pose.orthoHeight * 2 };
    expect(viewOfPose(taller, lens)!.distance).toBeCloseTo(iso.distance * 2, 9);
    expect(poseOfView(iso, lens).projection).toBe("perspective");
  });

  it("a pose without usable numbers is refused; an up vector along the view is replaced by the upright one", () => {
    const good = poseOfView(iso, lens);
    expect(viewOfPose({ ...good, eye: good.target }, lens)).toBeNull();
    expect(viewOfPose({ ...good, target: [Number.NaN, 0, 0] }, lens)).toBeNull();
    expect(viewOfPose({ ...good, projection: "orthographic", orthoHeight: 0 }, lens)).toBeNull();
    const along = viewOfPose({ ...good, up: sub(good.target, good.eye) }, lens)!;
    expect(along.roll).toBeUndefined();
    expectOrthonormal(along);
  });
});

describe("the orthographic depth range of the renderer", () => {
  const box: Bounds = { min: [-40, -25, 0], max: [93, 25, 30] };
  const depthFrom = (eye: Vec3, p: Vec3, toEye: Vec3) => dot(sub(eye, p), toEye);
  for (const [name, view] of [
    ["zoomed into the middle of the box from the front", withProjection({ target: [0, 0, 10], azimuth: 0, elevation: 0, distance: 4 }, "orthographic")],
    ["from the right with the cylinder between eye and target", withProjection({ target: [0, 0, 10], azimuth: HALF_PI, elevation: 0, distance: 30 }, "orthographic")],
    ["tilted, far out", withProjection({ ...iso, distance: 5000 }, "orthographic")],
  ] as [string, ViewState][]) {
    it(`no corner of the content is clipped, and the eye is on the viewing axis behind the target (${name})`, () => {
      const grid = { center: [0, 0, 0] as Vec3, normal: [0, 0, 1] as Vec3, reach: 60 * view.distance };
      const r = orthographicDepthRange(view, box, grid);
      const toEye = scale(cameraBasis(view).forward, -1);
      const setback = dot(sub(r.eye, view.target), toEye);
      expect(setback).toBeGreaterThanOrEqual(view.distance - 1e-9);
      close(sub(r.eye, view.target), scale(toEye, setback), 6);
      expect(r.near).toBeGreaterThan(0);
      for (const corner of boundsCorners(box)) {
        const d = depthFrom(r.eye, corner, toEye);
        expect(d).toBeGreaterThan(r.near);
        expect(d).toBeLessThan(r.far);
      }
      // The grid patch's farthest points are inside the range too.
      const across = normalizeOrNull(sub(toEye, scale(grid.normal, dot(toEye, grid.normal)))) ?? ([1, 0, 0] as Vec3);
      for (const s of [1, -1]) {
        const d = depthFrom(r.eye, add(grid.center, scale(across, s * grid.reach)), toEye);
        expect(d).toBeLessThanOrEqual(r.far + 1e-6);
        expect(d).toBeGreaterThanOrEqual(r.near - 1e-6);
      }
    });
  }

  it("the range follows the content, never the visible height: the zoom value is not touched", () => {
    const view = withProjection({ target: [0, 0, 10], azimuth: 0, elevation: 0, distance: 4 }, "orthographic");
    orthographicDepthRange(view, box, null);
    expect(view.distance).toBe(4);
    expect(orthoHeightOf(view, lens)).toBeCloseTo(8 * Math.tan(DEFAULT_FOV_Y / 2), 12);
  });
});

function normalizeOrNull(v: Vec3): Vec3 | null {
  const l = length(v);
  return l < 1e-9 ? null : scale(v, 1 / l);
}
