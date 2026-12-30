// Hits, snap points, places of the symbols and pictures of the dimensions of a sketch need no camera: from the place of a sheet on the screen alone they come out as from the
// 3D view that looks straight onto the plane.
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { frameOfView, makeProjector, viewLookingOnto, type SketchProjector } from "../../../app/src/viewport/sketch/frame.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";
import { FlatLayer, sheetProjector } from "../../fixtures/drawing/flat-layer.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };

function sketch(): SketchView {
  const v = rectangleView({ x0: 10, y0: 10, x1: 70, y1: 50 });
  v.circles = [...v.circles, { id: "c1", center: "p1", radius: 14, construction: false, state: "under" }];
  v.constraints = [
    { id: "g1", kind: "horizontal", refs: ["l1"], state: "ok" },
    { id: "g2", kind: "vertical", refs: ["l2"], state: "ok" },
    { id: "g3", kind: "perpendicular", refs: ["l1", "l2"], state: "ok" },
    { id: "g4", kind: "parallel", refs: ["l2", "l4"], state: "ok" },
  ] as SketchView["constraints"];
  return v;
}

/** The camera looking straight down, and the sheet that lies at the same place in the same size. */
function both(view: SketchView, distance: number): [SketchProjector, SketchProjector] {
  const frame = frameOfView(view);
  const camera = makeProjector(viewLookingOnto(frame, { target: [40, 30, 0], azimuth: 0, elevation: 0, distance, projection: "orthographic" }, [40, 30, 0]), lens, frame);
  const k = camera.pxPerMm, origin = camera.toScreen(0, 0)!;
  // A view drawn at 1:2 on paper of twice the zoom is the same picture.
  return [camera, sheetProjector({ k: 2 * k, x: 50, y: -30 }, { x: (origin.x - 50) / (2 * k), y: (origin.y + 30) / (2 * k), factor: 0.5 })];
}

const rounded = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" ? Math.round(v * 1e5) / 1e5 + 0 : v)));

describe.each([110, 160, 700])("a sketch without a camera (zoom %i)", (distance) => {
  const view = sketch();
  const [camera, flat] = both(view, distance);
  const layers = [camera, flat].map((p) => {
    const layer = new FlatLayer(p, lens);
    layer.setSketch(view, { highlight: "band", colour: "green", showConstraints: true, showDimensions: true });
    return layer;
  }) as [FlatLayer, FlatLayer];

  it("maps both ways as the camera does", () => {
    expect(flat.pxPerMm / camera.pxPerMm).toBeCloseTo(1, 9);
    for (const [u, v] of [[0, 0], [10, 50], [-33.3, 71.25]] as const) {
      expect(rounded(flat.toScreen(u, v))).toEqual(rounded(camera.toScreen(u, v)));
      const s = flat.toScreen(u, v)!;
      expect(flat.toSketch(s.x, s.y)).toEqual({ u: expect.closeTo(u, 9) as number, v: expect.closeTo(v, 9) as number });
    }
  });

  it("hits and snaps to the same", () => {
    const [a, b] = layers;
    const kinds = new Set<string>();
    let snapped = 0;
    for (let x = 3.37; x < lens.width; x += 7.13) {
      for (let y = 2.71; y < lens.height; y += 6.77) {
        // Beyond a corner of the rectangle the corner itself is the nearest place of both of its lines: which of the two is named there is chance.
        const { u, v } = camera.toSketch(x, y)!;
        if ((u < 10 || u > 70) && (v < 10 || v > 50)) continue;
        const hit = a.pick(x, y);
        expect(rounded(b.pick(x, y))).toEqual(rounded(hit));
        expect(rounded(b.snapFractions(x, y))).toEqual(rounded(a.snapFractions(x, y)));
        expect(rounded(b.snapCorner(x, y))).toEqual(rounded(a.snapCorner(x, y)));
        if (hit) kinds.add(hit.kind);
        if (a.snapFractions(x, y)?.active) snapped++;
      }
    }
    expect([...kinds]).toEqual(expect.arrayContaining(["line", "circle", "dimension"]));
    expect(snapped).toBeGreaterThan(0);
  });

  it("puts symbols and numbers at the same places", () => {
    const [a, b] = layers;
    expect(new Set(a.constraintAnchors().map((x) => x.id.replace(/[^a-z0-9].*$/, "")))).toEqual(new Set(["g1", "g2", "g3", "g4"]));
    expect(a.dimensionAnchors().length).toBeGreaterThan(0);
    expect(rounded(b.constraintAnchors())).toEqual(rounded(a.constraintAnchors()));
    expect(rounded(b.dimensionAnchors())).toEqual(rounded(a.dimensionAnchors()));
  });
});
