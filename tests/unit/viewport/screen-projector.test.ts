// screenProjector gives exactly what worldToScreen gives, without allocating per point (camera.ts), and the dash phases of an outline
// measured with it are the screen lengths of its edges (silhouette.ts, SilhouetteDashPhases).
import { describe, expect, it } from "vitest";
import { cameraBasis, screenProjector, worldToScreen } from "../../../app/src/viewport/camera.ts";
import type { Lens, ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { SilhouetteDashPhases, silhouetteCandidates, silhouetteEdges, viewerOf } from "../../../app/src/viewport/silhouette.ts";
import { torusBody } from "../../../app/src/dev/viewport-sample.ts";

const lens: Lens = { width: 1424, height: 861, fovY: Math.PI / 4 };
const views: ViewState[] = [
  { target: [0, 0, 0], azimuth: -Math.PI / 4, elevation: 0.55, distance: 500 },
  { target: [120, -40, 30], azimuth: 2.1, elevation: -0.3, roll: 0.2, distance: 80 },
  { target: [0, 0, 0], azimuth: 0.4, elevation: 1.2, distance: 300, projection: "orthographic" },
  { target: [5_000_000, 0, 0], azimuth: 1, elevation: 0.2, distance: 50 },
];

describe("screenProjector", () => {
  it("matches worldToScreen point for point, behind the camera included", () => {
    const out = new Float64Array(2);
    for (const view of views) {
      const basis = cameraBasis(view);
      const project = screenProjector(view, lens, basis);
      for (let i = 0; i < 400; i++) {
        const p: Vec3 = [view.target[0] + Math.sin(i * 1.3) * 900, view.target[1] + Math.cos(i * 0.7) * 900, view.target[2] + Math.sin(i * 0.37) * 900];
        const expected = worldToScreen(view, lens, p, basis);
        out.fill(Number.NaN);
        const seen = project(p[0], p[1], p[2], out);
        expect(seen).toBe(expected !== null);
        expect(seen ? [out[0], out[1]] : null).toEqual(expected ? [expected.x, expected.y] : null);
      }
    }
  });
});

describe("dash phases of an outline in pixels (SilhouetteDashPhases with screenProjector)", () => {
  it("give every outline edge its length on the screen, each chain point projected once", () => {
    const body = torusBody("t", [0, 0, 0], 40, 12, 64, 32);
    const c = silhouetteCandidates(body);
    const view = views[0]!;
    const basis = cameraBasis(view);
    const project = screenProjector(view, lens, basis);
    let calls = 0;
    const counting = (x: number, y: number, z: number, out: Float64Array) => {
      calls++;
      return project(x, y, z, out);
    };
    const phases = new SilhouetteDashPhases(c);
    const viewer = viewerOf(view);
    phases.update(viewer, counting);
    const outline = silhouetteEdges(c, viewer);
    expect(outline.length).toBeGreaterThan(20);
    const a = new Float64Array(2), b = new Float64Array(2);
    const worst = outline.reduce((w, i) => {
      project(c.positions[i * 6]!, c.positions[i * 6 + 1]!, c.positions[i * 6 + 2]!, a);
      project(c.positions[i * 6 + 3]!, c.positions[i * 6 + 4]!, c.positions[i * 6 + 5]!, b);
      const onScreen = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!);
      return Math.max(w, Math.abs(Math.abs(phases.distanceEnd[i]! - phases.distanceStart[i]!) - onScreen));
    }, 0);
    expect(worst, "largest difference to the edge's own screen length, px").toBeLessThan(1e-3);
    // Closed outlines of a torus: one projection per point of each chain, never two per edge.
    expect(calls).toBeLessThanOrEqual(outline.length + 8);
  });
});
