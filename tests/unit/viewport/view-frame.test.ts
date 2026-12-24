// The camera in other coordinates (viewport/view-frame.ts): every point of the model stays on the same pixel when the coordinates of the view change, upright
// and rolled, in perspective and orthographic, and back again nothing has moved.
import { describe, expect, it } from "vitest";
import { applyPlacement, invertPlacement, normalisePlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { DEFAULT_FOV_Y, poseOfView, worldToScreen, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { poseIn, viewIn } from "../../../app/src/viewport/view-frame.ts";

const LENS = { fovY: DEFAULT_FOV_Y, width: 1200, height: 800 };
const VIEWS: ViewState[] = [
  { target: [10, 20, 5], azimuth: 0.7, elevation: 0.6, distance: 240 },
  { target: [0, 0, 0], azimuth: -1.2, elevation: 1.2, distance: 90, projection: "orthographic" },
  { target: [3, -4, 8], azimuth: 2.5, elevation: -0.4, distance: 300, roll: 0.8 },
  // Straight down, where the angles are not the only ones.
  { target: [3, -4, 8], azimuth: 0.3, elevation: Math.PI / 2, distance: 300 },
];
const AT: Placement[] = [
  { move: [40, -12, 7], turn: [0, 0, 0, 1] },
  normalisePlacement({ move: [100, 30, -20], turn: [0, 0, 1, 1] }),
  normalisePlacement({ move: [-5, 60, 11], turn: [0.3, -0.5, 0.2, 0.7] }),
];
const POINTS: Vec3[] = [[0, 0, 0], [12, 3, -7], [-20, 15, 9]];

describe("the camera in other coordinates", () => {
  it.each(VIEWS.flatMap((view, v) => AT.map((at, a) => [v, a, view, at] as const)))("view %i, place %i: no point leaves its pixel", (_v, _a, view, at) => {
    const turned = viewIn(at, view);
    for (const p of POINTS) {
      const before = worldToScreen(view, LENS, p)!, after = worldToScreen(turned, LENS, applyPlacement(at, p))!;
      expect(after.x).toBeCloseTo(before.x, 6);
      expect(after.y).toBeCloseTo(before.y, 6);
    }
    const back = viewIn(invertPlacement(at), turned);
    for (const p of POINTS) expect(worldToScreen(back, LENS, p)!.x).toBeCloseTo(worldToScreen(view, LENS, p)!.x, 6);
    // A pose is the same camera said another way.
    const pose = poseIn(at, poseOfView(view, LENS)), same = poseOfView(turned, LENS);
    pose.eye.forEach((c, i) => expect(c).toBeCloseTo(same.eye[i]!, 4));
    pose.up.forEach((c, i) => expect(c).toBeCloseTo(same.up[i]!, 8));
  });

  it("only moved, the angles are the same numbers", () => {
    const { target: _t, ...angles } = VIEWS[0]!;
    expect(viewIn(AT[0]!, VIEWS[0]!)).toEqual({ ...angles, target: [50, 8, 12] });
  });
});
