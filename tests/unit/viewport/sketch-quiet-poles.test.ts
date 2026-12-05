// The poles of a spline whose poles are all fixed (the approximated offset of an ellipse) stay out of the view at rest; they appear while
// the spline is hovered or selected, or one of its poles is. Splines with a movable pole are unchanged. Picking follows what is shown.
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { pickSketch } from "../../../app/src/viewport/sketch/pick.ts";
import { buildScene, pointsToShow, type SketchScene } from "../../../app/src/viewport/sketch/scene.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };
const ids = (s: SketchScene, active: string[] = []) => pointsToShow(s, new Set(active)).map((p) => p.id);

/** A cubic spline n1 with poles q1..q4 and a second one n2 with poles r1..r4; `fixed` lists the points that carry a fix constraint. */
function splineView(fixed: string[]): SketchView {
  const base = rectangleView({ x0: 0, y0: 0, x1: 1, y1: 1, withDimensions: false });
  const pole = (id: string, x: number, y: number) => ({ id, x, y, state: "under" as const });
  return {
    ...base,
    points: [pole("q1", 0, 0), pole("q2", 10, 20), pole("q3", 30, 20), pole("q4", 40, 0), pole("r1", 0, 50), pole("r2", 10, 70), pole("r3", 30, 70), pole("r4", 40, 50)],
    lines: [], circles: [], profiles: [], dimensions: [],
    splines: [
      { id: "n1", degree: 3, poles: ["q1", "q2", "q3", "q4"], knots: [0, 1], mults: [4, 4], construction: false, state: "over" },
      { id: "n2", degree: 3, poles: ["r1", "r2", "r3", "r4"], knots: [0, 1], mults: [4, 4], construction: false, state: "under" },
    ],
    constraints: fixed.map((p, i) => ({ id: `c${i}`, kind: "fix", refs: [p], state: "full" })),
  } as unknown as SketchView;
}

describe("the poles of a spline whose poles are all fixed", () => {
  const allFixed = splineView(["q1", "q2", "q3", "q4"]);

  it("are hidden at rest", () => {
    expect(ids(buildScene(allFixed))).toEqual(["r1", "r2", "r3", "r4"]);
  });

  it("show while the spline is hovered or selected (its id is active)", () => {
    expect(ids(buildScene(allFixed), ["n1"])).toEqual(["q1", "q2", "q3", "q4", "r1", "r2", "r3", "r4"]);
  });

  it("show while one of its poles is active, and only for that spline", () => {
    const scene = buildScene(splineView(["q1", "q2", "q3", "q4", "r1", "r2", "r3", "r4"]));
    expect(ids(scene)).toEqual([]);
    expect(ids(scene, ["q2"])).toEqual(["q1", "q2", "q3", "q4"]);
  });

  it("are hidden as well when the fix constraint sits on the spline itself (what the offset tool writes)", () => {
    expect(ids(buildScene(splineView(["n1"])))).toEqual(["r1", "r2", "r3", "r4"]);
  });

  it("stay as they are when only some poles are fixed (a movable pole keeps the spline as before)", () => {
    const scene = buildScene(splineView(["q1", "q2", "q3"]));
    expect(ids(scene)).toEqual(["q1", "q2", "q3", "q4", "r1", "r2", "r3", "r4"]);
  });

  it("leave a sketch without fixed splines untouched (the same array)", () => {
    const scene = buildScene(splineView([]));
    expect(pointsToShow(scene, new Set())).toBe(scene.points);
  });
});

describe("picking the poles of a fixed spline", () => {
  const view = splineView(["q1", "q2", "q3", "q4"]);
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target: [20, 30, 0], azimuth: 0, elevation: 0, distance: 160 }, [20, 30, 0]);
  const projector = makeProjector(looking, lens, frame);
  const scene = buildScene(view);
  const at = projector.toScreen(10, 20)!;
  const pickWith = (active: string[]) => pickSketch({ scene: { ...scene, points: pointsToShow(scene, new Set(active)) }, dimensions: [], profiles: [], projector }, at.x, at.y);

  it("does not hit a hidden pole, but the curve stays pickable", () => {
    expect(pickWith([])?.kind).not.toBe("point");
    const onCurve = projector.toScreen(20, 15)!; // the middle of the cubic with these poles
    const hit = pickSketch({ scene: { ...scene, points: pointsToShow(scene, new Set()) }, dimensions: [], profiles: [], projector }, onCurve.x, onCurve.y);
    expect(hit).toMatchObject({ kind: "spline", id: "n1" });
  });

  it("hits the pole once the spline is shown", () => {
    expect(pickWith(["n1"])).toEqual({ kind: "point", id: "q2" });
  });
});
