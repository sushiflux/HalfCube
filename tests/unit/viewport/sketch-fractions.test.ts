// The automatic snap points on sketch curves: 25, 50 and 75 % of a line and of an arc, the four quarter points of a circle. Which
// curve shows its marks, which mark would be taken (a fixed number of screen pixels, never worked out from the zoom), and that
// existing points and the origin win over them.
import { describe, expect, it } from "vitest";
import type { ProjectedGeometry } from "../../../app/src/document/types.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { DEFAULT_FOV_Y, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { FRACTION_REVEAL_PX, FRACTION_SNAP_PX, fractionMarks, snapFractions } from "../../../app/src/viewport/sketch/fractions.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };

function context(view: SketchView, cam?: Partial<ViewState>) {
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target: [40, 30, 0], azimuth: 0, elevation: 0, distance: 160 }, [40, 30, 0]);
  const projector = makeProjector({ ...looking, ...cam }, lens, frame);
  return { ctx: { scene: buildScene(view), projector }, screen: (u: number, v: number) => projector.toScreen(u, v)! };
}

/** One long line from (10, 10) to (90, 10) and nothing else but its two end points. */
function lineView(): SketchView {
  const base = rectangleView({ x0: 10, y0: 10, x1: 90, y1: 50, withDimensions: false });
  return { ...base, points: base.points.filter((p) => p.id === "p1" || p.id === "p2"), lines: base.lines.filter((l) => l.id === "l1"), constraints: [], profiles: [] };
}

/** A circle of radius 20 around (50, 30) (its centre is a point, so it is never under the pointer in these tests). */
function circleView(): SketchView {
  const base = rectangleView({ withDimensions: false });
  return {
    ...base,
    points: [{ id: "p1", x: 50, y: 30, state: "under" }],
    lines: [],
    circles: [{ id: "c1", center: "p1", radius: 20, construction: false, state: "under" }],
    constraints: [],
    profiles: [],
  };
}

const projected: ProjectedGeometry = {
  points: [
    { id: "@vertex:f:a", x: 0, y: 0 },
    { id: "@vertex:f:b", x: 100, y: 0 },
    { id: "@vertex:f:c", x: 100, y: 50 },
    { id: "@vertex:f:d", x: 90, y: 60 },
    { id: "@center:f:r", x: 90, y: 50 },
    { id: "@center:f:h", x: 40, y: 30 },
  ],
  lines: [{ id: "@edge:f:ab", p1: "@vertex:f:a", p2: "@vertex:f:b" }],
  circles: [{ id: "@edge:f:h", center: "@center:f:h", radius: 10 }],
  arcs: [{ id: "@edge:f:r", center: "@center:f:r", start: "@vertex:f:c", end: "@vertex:f:d", radius: 10 }],
};
const faceView = (): SketchView => ({ ...circleView(), points: [], circles: [], projected });

describe("the snap points of a curve", () => {
  it("a straight line has them at 25, 50 and 75 % of its length", () => {
    const scene = buildScene(lineView());
    const marks = fractionMarks(scene.curveById.get("l1")!);
    expect(marks).toEqual([{ u: 30, v: 10 }, { u: 50, v: 10 }, { u: 70, v: 10 }]);
  });

  it("a circle has the four quarter points in the sketch frame: +u, +v, -u, -v", () => {
    const scene = buildScene(circleView());
    expect(fractionMarks(scene.curveById.get("c1")!)).toEqual([
      { u: 70, v: 30 },
      { u: 50, v: 50 },
      { u: 30, v: 30 },
      { u: 50, v: 10 },
    ]);
  });

  it("an arc has them at 25, 50 and 75 % of its length, also when it runs through angle zero", () => {
    const scene = buildScene(faceView());
    const arc = scene.curveById.get("@edge:f:r")!;
    // From the point at 0 degrees (100, 50) to the point at 90 degrees (90, 60): a quarter circle of radius 10.
    const marks = fractionMarks(arc);
    marks.forEach((m, i) => {
      const angle = (Math.PI / 2) * [0.25, 0.5, 0.75][i]!;
      expect(m.u).toBeCloseTo(90 + 10 * Math.cos(angle), 9);
      expect(m.v).toBeCloseTo(50 + 10 * Math.sin(angle), 9);
    });
    const wrapping = { ...arc, start: (5 * Math.PI) / 3, end: Math.PI / 3 } as typeof arc;
    // 300 degrees to 60 degrees: 120 degrees of sweep, the middle mark is at 0 degrees.
    const mid = fractionMarks(wrapping)[1]!;
    expect(mid.u).toBeCloseTo(100, 9);
    expect(mid.v).toBeCloseTo(50, 9);
  });
});

describe("which marks are shown and which one is taken", () => {
  it("the pointer within the tolerance of a mark takes it, whichever side of the line it is on", () => {
    const { ctx, screen } = context(lineView());
    const m = screen(30, 10);
    for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [5, 5]] as const) {
      const snap = snapFractions(ctx, m.x + dx, m.y + dy)!;
      expect(snap, `${dx},${dy}`).toMatchObject({ curve: "l1", kind: "line", active: { u: 30, v: 10 } });
      expect(snap.marks).toHaveLength(3);
    }
    const quarter = screen(70, 10);
    expect(snapFractions(ctx, quarter.x, quarter.y + 3)!.active).toEqual({ u: 70, v: 10 });
  });

  it("further than the tolerance from every mark nothing is taken, but the curve shows its marks", () => {
    const { ctx, screen } = context(lineView());
    const m = screen(30, 10);
    const snap = snapFractions(ctx, m.x + FRACTION_SNAP_PX + 2, m.y)!;
    expect(snap.active).toBeNull();
    expect(snap.marks).toHaveLength(3);
    // Not on the line either, but near it: the marks show before the pointer is on the curve.
    expect(snapFractions(ctx, m.x + FRACTION_SNAP_PX + 2, m.y + FRACTION_REVEAL_PX - 2)!.marks).toHaveLength(3);
  });

  it("only the curve the pointer is near shows its marks; far from every curve nothing shows", () => {
    const base = rectangleView({ x0: 10, y0: 10, x1: 90, y1: 50, withDimensions: false });
    const { ctx, screen } = context({ ...base, profiles: [] });
    const onBottom = screen(50, 10);
    expect(snapFractions(ctx, onBottom.x, onBottom.y + 3)).toMatchObject({ curve: "l1" });
    const onRight = screen(90, 30);
    expect(snapFractions(ctx, onRight.x - 3, onRight.y)).toMatchObject({ curve: "l2" });
    const inside = screen(50, 30);
    expect(snapFractions(ctx, inside.x, inside.y)).toBeNull();
  });

  it("the tolerance is a fixed number of pixels: the same at every zoom", () => {
    for (const distance of [60, 160, 600]) {
      const { ctx, screen } = context(lineView(), { distance });
      const m = screen(50, 10);
      expect(snapFractions(ctx, m.x + FRACTION_SNAP_PX - 1, m.y)!.active, `distance ${distance}, inside`).toEqual({ u: 50, v: 10 });
      expect(snapFractions(ctx, m.x + FRACTION_SNAP_PX + 1, m.y)!.active, `distance ${distance}, outside`).toBeNull();
    }
  });

  it("an existing point wins: near an end point nothing is offered, and a mark that close to a point is not shown", () => {
    const { ctx, screen } = context(lineView());
    const end = screen(10, 10);
    expect(snapFractions(ctx, end.x + 3, end.y + 2)).toBeNull();
    // A short line: its marks lie within the tolerance of its end points, so none can be taken and none is shown.
    const base = lineView();
    const short = { ...base, points: [{ id: "p1", x: 10, y: 10, state: "under" as const }, { id: "p2", x: 10.5, y: 10, state: "under" as const }] };
    const s = context(short);
    const m = s.screen(10.25, 10);
    expect(snapFractions(s.ctx, m.x, m.y + 8)).toBeNull();
  });

  it("the origin wins too", () => {
    const base = rectangleView({ x0: 0, y0: 0, x1: 80, y1: 40, withDimensions: false });
    const view: SketchView = { ...base, points: base.points.filter((p) => p.id === "p2"), lines: [], profiles: [], constraints: [] };
    const withLine: SketchView = { ...view, points: [{ id: "p2", x: 0.2, y: 0, state: "under" }, { id: "p3", x: 80, y: 0, state: "under" }], lines: [{ id: "l1", p1: "p2", p2: "p3", construction: false, state: "under" }] };
    const { ctx, screen } = context(withLine);
    const o = screen(0, 0);
    expect(snapFractions(ctx, o.x - 4, o.y + 3)).toBeNull();
  });

  it("a mark of a circle: the quarter point is taken, the rest of the rim only shows the marks", () => {
    const { ctx, screen } = context(circleView());
    const q = screen(50, 50);
    expect(snapFractions(ctx, q.x + 4, q.y - 3)).toMatchObject({ curve: "c1", kind: "circle", active: { u: 50, v: 50 } });
    const rim = screen(50 + 20 * Math.cos(0.5), 30 + 20 * Math.sin(0.5));
    const snap = snapFractions(ctx, rim.x, rim.y)!;
    expect(snap.curve).toBe("c1");
    expect(snap.marks).toHaveLength(4);
    expect(snap.active).toBeNull();
  });

  it("projected lines, circles and arcs have them too; the arc reports its kind", () => {
    const { ctx, screen } = context(faceView());
    const onLine = screen(25, 0);
    expect(snapFractions(ctx, onLine.x, onLine.y + 2)).toMatchObject({ curve: "@edge:f:ab", kind: "line", active: { u: 25, v: 0 } });
    const onCircle = screen(40, 40);
    expect(snapFractions(ctx, onCircle.x + 3, onCircle.y)).toMatchObject({ curve: "@edge:f:h", kind: "circle", active: { u: 40, v: 40 } });
    const angle = Math.PI / 4;
    const onArc = screen(90 + 10 * Math.cos(angle), 50 + 10 * Math.sin(angle));
    const snap = snapFractions(ctx, onArc.x + 2, onArc.y - 2)!;
    expect(snap).toMatchObject({ curve: "@edge:f:r", kind: "arc" });
    expect(snap.active!.u).toBeCloseTo(90 + 10 * Math.cos(angle), 9);
    expect(snap.active!.v).toBeCloseTo(50 + 10 * Math.sin(angle), 9);
  });
});
