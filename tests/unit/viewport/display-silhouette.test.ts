// Display styles, silhouettes of curved faces and the zoom-dependent tessellation of arcs (roadmap 1.2, display package).
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, pixelsPerWorldAt, withProjection, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { DEFAULT_DISPLAY_STYLE, displayLook } from "../../../app/src/viewport/display-style.ts";
import {
  ARC_TOLERANCE_PX, MAX_ARC_STEPS_PER_TURN, MIN_ARC_STEPS_PER_TURN, arcChordErrorPx, arcLevelFor, arcScaleOfLevel, arcSteps, largestPixelScale,
  nextArcLevel, sketchArcBounds, sketchHasArcs, sketchSegments, tessellateArc,
} from "../../../app/src/viewport/geometry.ts";
import { isSilhouetteEdge, silhouetteCandidates, silhouetteDashPhase, silhouetteEdges, viewerOf, type SilhouetteViewer } from "../../../app/src/viewport/silhouette.ts";
import { displayStyles, type BodyData, type SketchData } from "../../../app/src/viewport/types.ts";
import { boxBody, cylinderBody, torusBody } from "../../../app/src/dev/viewport-sample.ts";
import { isEmptyBounds, type Vec3 } from "../../../app/src/viewport/math.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1200, height: 800 };

describe("display styles", () => {
  it("every style of the menu has a look, the start value is faces with visible edges", () => {
    for (const s of displayStyles) expect(displayLook(s)).toBeDefined();
    expect(DEFAULT_DISPLAY_STYLE).toBe("shadedEdges");
    expect(displayLook("shadedEdges")).toMatchObject({ faces: "shaded", edges: true, hiddenEdges: false });
  });

  it("maps each style to faces, edges and hidden edges as the menu describes it", () => {
    expect(displayLook("shaded")).toMatchObject({ faces: "shaded", edges: false, hiddenEdges: false });
    expect(displayLook("shadedHidden")).toMatchObject({ faces: "shaded", edges: true, hiddenEdges: true });
    expect(displayLook("wireframe")).toMatchObject({ faces: "none", edges: true, hiddenEdges: false });
    expect(displayLook("wireframeHidden")).toMatchObject({ faces: "depth", edges: true, hiddenEdges: true });
    expect(displayLook("wireframeVisible")).toMatchObject({ faces: "depth", edges: true, hiddenEdges: false });
  });

  it("silhouettes appear in every style that shows edges, and only there", () => {
    for (const s of displayStyles) expect(displayLook(s).silhouettes, `${s}`).toBe(displayLook(s).edges);
  });

  it("only the see-through wireframe lets lines behind a body be picked; hidden edges never come without visible ones", () => {
    for (const s of displayStyles) {
      const look = displayLook(s);
      expect(look.linesSeeThrough, `${s}`).toBe(s === "wireframe");
      expect(look.linesSeeThrough, `${s}`).toBe(look.faces === "none");
      expect(!look.hiddenEdges || look.edges, `${s}`).toBe(true);
    }
  });
});

/** Angle of a point around the cylinder's axis. */
const angleAround = (p: Vec3, c: readonly [number, number]) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const startOf = (pos: ArrayLike<number>, i: number): Vec3 => [pos[i * 6]!, pos[i * 6 + 1]!, pos[i * 6 + 2]!];
const endOf = (pos: ArrayLike<number>, i: number): Vec3 => [pos[i * 6 + 3]!, pos[i * 6 + 4]!, pos[i * 6 + 5]!];

describe("silhouette candidates", () => {
  const centre: [number, number] = [75, 0];
  const radius = 18;
  const segments = 64;
  const cylinder = cylinderBody("c", centre, radius, 0, 30, segments);
  const c = silhouetteCandidates(cylinder);

  it("a box has none: all its edges are B-rep edges or lie inside a flat face", () => {
    expect(silhouetteCandidates(boxBody("b", [0, 0, 0], [10, 20, 30])).count).toBe(0);
  });

  it("a cylinder has one candidate per side segment (the vertical mesh edges, the seam welded), none on its circles or in its caps", () => {
    expect(c.count).toBe(segments);
    for (let i = 0; i < c.count; i++) {
      const a = startOf(c.positions, i), b = endOf(c.positions, i);
      // Vertical: same place around the axis, from bottom to top.
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBeLessThan(1e-4);
      expect(Math.abs(a[2] - b[2])).toBeCloseTo(30, 4);
      expect(Math.hypot(a[0] - centre[0], a[1] - centre[1])).toBeCloseTo(radius, 3);
    }
  });

  it("never doubles a B-rep edge: a seam edge on the side takes its mesh edge out of the candidates", () => {
    const x = centre[0] + radius, y = centre[1];
    const e = cylinder.edges!;
    const seam = new Float32Array([...e.positions, x, y, 0, x, y, 30]);
    const withSeam: BodyData = { ...cylinder, edges: { positions: seam, offsets: new Uint32Array([...e.offsets, e.offsets[e.offsets.length - 1]! + 2]), ids: new Uint32Array([...e.ids, 2]) } };
    const s = silhouetteCandidates(withSeam);
    expect(s.count).toBe(segments - 1);
    for (let i = 0; i < s.count; i++) expect(Math.hypot(s.positions[i * 6]! - x, s.positions[i * 6 + 1]! - y)).toBeGreaterThan(1);
  });

  // Seen from the side (several directions, both projections), the outline of the cylinder is two vertical lines at the tangent points.
  const directions = [0.3, 1.2, 2.5, 3.9, 5.4];
  for (const azimuth of directions) {
    for (const projection of ["perspective", "orthographic"] as const) {
      it(`from azimuth ${azimuth} in ${projection}: exactly the two tangent lines`, () => {
        const view = withProjection({ target: [centre[0], centre[1], 15], azimuth, elevation: 0.25, distance: 160 }, projection);
        const viewer = viewerOf(view);
        const found = silhouetteEdges(c, viewer);
        expect(found.length).toBe(2);
        const basis = cameraBasis(view);
        let expected: number[];
        if (projection === "orthographic") {
          // Where the side's normal is perpendicular to the viewing direction (projected on the ground).
          const d = Math.atan2(basis.forward[1], basis.forward[0]);
          expected = [d + Math.PI / 2, d - Math.PI / 2];
        } else {
          // Where the line from the eye touches the circle: cos(phi - theta) = r / |eye - axis| on the ground.
          const theta = Math.atan2(basis.eye[1] - centre[1], basis.eye[0] - centre[0]);
          const off = Math.acos(radius / Math.hypot(basis.eye[0] - centre[0], basis.eye[1] - centre[1]));
          expected = [theta + off, theta - off];
        }
        const step = (2 * Math.PI) / segments;
        for (const i of found) {
          const a = angleAround(startOf(c.positions, i), centre);
          expect(Math.min(...expected.map((e) => angleDiff(a, e)))).toBeLessThanOrEqual(step);
        }
        // One on each side.
        const sides = found.map((i) => Math.min(...expected.map((e, k) => (angleDiff(angleAround(startOf(c.positions, i), centre), e) <= step ? k : 9))));
        expect(new Set(sides).size).toBe(2);
      });
    }
  }

  it("seen from above the side gives no visible outline: none in perspective, in orthographic at most a dot under the circle", () => {
    const view: ViewState = { target: [centre[0], centre[1], 15], azimuth: 0, elevation: Math.PI / 2 - 1e-6, distance: 160 };
    expect(silhouetteEdges(c, viewerOf(view))).toEqual([]);
    // Orthographic from straight above the side is seen exactly edge-on, so the test may find the two tangent segments; they
    // project to (almost) a point on the circle, which is drawn as a B-rep edge.
    const ortho = withProjection(view, "orthographic");
    for (const i of silhouetteEdges(c, viewerOf(ortho))) {
      const a = worldToScreen(ortho, lens, startOf(c.positions, i))!, b = worldToScreen(ortho, lens, endOf(c.positions, i))!;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5);
    }
  });

  it("the perspective test measures from the edge to the eye: the outline moves with a near eye, unlike in orthographic", () => {
    const near: SilhouetteViewer = { kind: "perspective", eye: [centre[0] + 30, centre[1], 15] };
    const far: SilhouetteViewer = { kind: "orthographic", forward: [-1, 0, 0] };
    const anglesOf = (v: SilhouetteViewer) => silhouetteEdges(c, v).map((i) => Math.abs(angleAround(startOf(c.positions, i), centre)));
    // Near eye at distance 30 from the axis: tangent at acos(18 / 30) = 53 degrees; orthographic: at 90 degrees.
    for (const a of anglesOf(near)) expect(Math.abs(a - Math.acos(radius / 30))).toBeLessThanOrEqual((2 * Math.PI) / segments);
    for (const a of anglesOf(far)) expect(Math.abs(a - Math.PI / 2)).toBeLessThanOrEqual((2 * Math.PI) / segments);
  });

  it("two triangles folded onto each other, with normals that point away from each other, give a radius that is a number", () => {
    for (let i = 0; i < 200; i++) {
      // A fold along a slanted edge: rounding makes the product of the two unit normals a trace less than -1 for some of them.
      const s = Math.sin(i * 1.7), c = Math.cos(i * 0.9), e = Math.sin(i * 2.3);
      const positions = Float32Array.from([0, 0, 0, s + 2, c, e, c - 3, e * 2, s + 1]);
      const found = silhouetteCandidates({ positions, indices: Uint32Array.from([0, 1, 2, 1, 0, 2]), faceIds: Uint32Array.from([0, 0]) });
      for (const r of found.radii) expect(Number.isFinite(r), `fold ${i}`).toBe(true);
      expect(found.count).toBeGreaterThan(0);
    }
  });

  it("the CPU test agrees with itself edge by edge (one triangle towards the eye, one away)", () => {
    const viewer: SilhouetteViewer = { kind: "orthographic", forward: [0, 1, 0] };
    for (let i = 0; i < c.count; i++) {
      const sa = c.normalsA[i * 3]! * 0 + c.normalsA[i * 3 + 1]! * -1;
      const sb = c.normalsB[i * 3]! * 0 + c.normalsB[i * 3 + 1]! * -1;
      expect(isSilhouetteEdge(c, i, viewer)).toBe(sa >= 0 !== sb >= 0);
    }
  });

  it("the dash phase runs on along the outline: neighbouring segments share the phase at their common point", () => {
    const phase = silhouetteDashPhase(c.positions);
    for (let i = 0; i < c.count; i++) expect(Math.abs(phase.distanceEnd[i]! - phase.distanceStart[i]!)).toBeCloseTo(30, 3);
    expect(Math.min(...phase.distanceStart, ...phase.distanceEnd)).toBeCloseTo(0, 6);
  });

  it("a torus (every outline is silhouette) has candidates on all its curved mesh edges and a closed-looking outline from any side", () => {
    const torus = torusBody("t", [0, 0, 0], 40, 15, 48, 24);
    const t = silhouetteCandidates(torus);
    // u and v edges of the quad grid (2 per quad), plus diagonals that rounding made slightly non-flat.
    expect(t.count).toBeGreaterThanOrEqual(2 * 48 * 24);
    expect(t.count).toBeLessThanOrEqual(3 * 48 * 24);
    const view: ViewState = { target: [0, 0, 0], azimuth: 0.4, elevation: 0.6, distance: 260 };
    for (const v of [view, withProjection(view, "orthographic")]) {
      const edges = silhouetteEdges(t, viewerOf(v));
      expect(edges.length).toBeGreaterThan(48);
    }
  });
});

describe("tessellation of arcs and circles by their size on the screen", () => {
  it("stays within the screen tolerance for every radius up to the cap, with a round minimum for tiny circles", () => {
    for (const r of [0.5, 2, 10, 50, 200, 1000, 10000, 100000]) {
      const steps = arcSteps(r, Math.PI * 2);
      expect(steps, `r = ${r}`).toBeGreaterThanOrEqual(MIN_ARC_STEPS_PER_TURN);
      expect(steps).toBeLessThanOrEqual(MAX_ARC_STEPS_PER_TURN);
      expect(arcChordErrorPx(r, Math.PI * 2, steps), `r = ${r}`).toBeLessThanOrEqual(ARC_TOLERANCE_PX + 1e-12);
      // Not wastefully fine: one step fewer would break the tolerance (unless the minimum holds).
      const fewer = arcChordErrorPx(r, Math.PI * 2, steps - 1);
      expect(steps === MIN_ARC_STEPS_PER_TURN || fewer > ARC_TOLERANCE_PX, `r = ${r}`).toBe(true);
    }
  });

  it("a partial arc gets its share of the steps", () => {
    const full = arcSteps(500, Math.PI * 2), quarter = arcSteps(500, Math.PI / 2);
    expect(quarter).toBeGreaterThanOrEqual(Math.floor(full / 4));
    expect(quarter).toBeLessThanOrEqual(Math.ceil(full / 4) + 1);
    expect(arcChordErrorPx(500, Math.PI / 2, arcSteps(500, Math.PI / 2))).toBeLessThanOrEqual(ARC_TOLERANCE_PX);
  });

  it("the points of a tessellated circle are never more than the tolerance off the circle on the screen", () => {
    for (const pxPerMm of [0.3, 1, 4.7, 32, 260]) {
      const radius = 15;
      const pts = tessellateArc([3, -2], radius, 0, Math.PI * 2, pxPerMm);
      let worst = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const mx = (pts[i]![0] + pts[i + 1]![0]) / 2 - 3, my = (pts[i]![1] + pts[i + 1]![1]) / 2 + 2;
        worst = Math.max(worst, (radius - Math.hypot(mx, my)) * pxPerMm);
      }
      expect(worst, `${pxPerMm} px/mm`).toBeLessThanOrEqual(ARC_TOLERANCE_PX + 1e-9);
    }
  });

  it("without a pixel scale a circle keeps its 128 segments (pure helpers and old callers)", () => {
    expect(tessellateArc([0, 0], 10, 0, Math.PI * 2).length).toBe(129);
  });

  it("the level is never coarser than the zoom it is seen at, so the tolerance holds at the level's scale too", () => {
    for (const px of [0.01, 0.4, 1, 1.0001, 3, 17, 900]) {
      const level = arcLevelFor(px);
      expect(arcScaleOfLevel(level)).toBeGreaterThanOrEqual(px * (1 - 1e-12));
      expect(arcScaleOfLevel(level - 1)).toBeLessThan(px);
    }
  });

  it("re-tessellates at once when zooming in past the level, but zooming out only after a factor of four or more (no flicker at a boundary)", () => {
    const start = nextArcLevel(null, 3); // level 2 (4 px/mm)
    expect(start).toBe(2);
    expect(nextArcLevel(start, 3.99)).toBe(2);
    expect(nextArcLevel(start, 4.01)).toBe(3);
    expect(nextArcLevel(start, 1.1)).toBe(2);
    expect(nextArcLevel(start, 0.6)).toBe(2);
    expect(nextArcLevel(start, 0.49)).toBe(-1);
    // Back and forth around one boundary: no change after the first step up.
    let level = nextArcLevel(start, 4.2);
    for (const px of [3.9, 4.1, 3.8, 4.3, 2.1, 4.0]) {
      const next = nextArcLevel(level, px);
      expect(next).toBe(level);
      level = next;
    }
  });

  it("orbiting at the same distance keeps the level; the scale in orthographic is the same everywhere", () => {
    const bounds = { min: [-20, -20, 0] as Vec3, max: [20, 20, 0] as Vec3 };
    const view: ViewState = { target: [0, 0, 0], azimuth: 0.3, elevation: 0.5, distance: 200 };
    const orbit: ViewState = { ...view, azimuth: 2.1, elevation: 0.9 };
    const level = nextArcLevel(null, largestPixelScale(view, lens, bounds));
    expect(nextArcLevel(level, largestPixelScale(orbit, lens, bounds))).toBe(level);
    const ortho = withProjection(view, "orthographic");
    expect(largestPixelScale(ortho, lens, bounds)).toBeCloseTo(pixelsPerWorldAt(ortho, lens, ortho.distance), 9);
    // Perspective: the nearest corner is seen larger than the target.
    expect(largestPixelScale(view, lens, bounds)).toBeGreaterThan(pixelsPerWorldAt(view, lens, view.distance));
  });

  it("a sketch is tessellated finer when it is seen larger; a sketch without arcs needs no level", () => {
    const sketch: SketchData = { id: "s", plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, entities: [{ id: 0, kind: "sketchFull", geometry: { type: "circle", center: [0, 0], radius: 20 } }] };
    const coarse = sketchSegments(sketch, arcScaleOfLevel(-1)).get("sketchFull")!.segmentCount;
    const fine = sketchSegments(sketch, arcScaleOfLevel(6)).get("sketchFull")!.segmentCount;
    expect(fine).toBeGreaterThan(coarse);
    expect(arcChordErrorPx(20 * 64, Math.PI * 2, fine)).toBeLessThanOrEqual(ARC_TOLERANCE_PX);
    expect(sketchHasArcs(sketch)).toBe(true);
    expect(sketchHasArcs({ ...sketch, entities: [{ id: 0, kind: "sketchFull", geometry: { type: "line", a: [0, 0], b: [1, 1] } }] })).toBe(false);
  });

  it("the level is taken over the circles and arcs only: a long line of the same sketch does not refine them", () => {
    const sketch: SketchData = {
      id: "s", plane: { origin: [0, 0, 5], xAxis: [1, 0, 0], yAxis: [0, 1, 0] },
      entities: [
        { id: 0, kind: "sketchFull", geometry: { type: "circle", center: [10, 0], radius: 4 } },
        { id: 1, kind: "construction", geometry: { type: "arc", center: [-3, 2], radius: 2, start: 0, end: 1 } },
        { id: 2, kind: "sketchUnder", geometry: { type: "line", a: [-500, 0], b: [500, 0] } },
      ],
    };
    expect(sketchArcBounds(sketch)).toEqual({ min: [-5, -4, 5], max: [14, 4, 5] });
    expect(isEmptyBounds(sketchArcBounds({ ...sketch, entities: [sketch.entities[2]!] }))).toBe(true);
  });
});
