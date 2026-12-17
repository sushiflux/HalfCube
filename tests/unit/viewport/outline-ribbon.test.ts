// The depth of the ribbon an outline of a curved face is drawn with (silhouette.ts, outlineRibbonDepth; the GPU does the same in
// three-lines.ts): it has to follow the surface towards the eye on the inner side of the outline, so that the body's own faces do not
// hide half of the line, and it must stay within limits, so that the line does not come through bodies that cover it.
import { describe, expect, it } from "vitest";
import { cameraBasis, withProjection, type ViewState } from "../../../app/src/viewport/camera.ts";
import { OUTLINE_PULL_FACET, OUTLINE_PULL_SHARE, OUTLINE_PUSH_SHARE } from "../../../app/src/viewport/depth.ts";
import { dot as dot3, normalize, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { NO_REACH_LIMIT, outlineRibbonDepth, silhouetteCandidates, silhouetteEdges, viewerOf, type RibbonCorner } from "../../../app/src/viewport/silhouette.ts";
import { cylinderBody, torusBody } from "../../../app/src/dev/viewport-sample.ts";
import { hollowShell } from "../../fixtures/meshes/hollow-shell.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";

describe("outline ribbon depth, one corner", () => {
  // Orthographic view, view space: the eye looks along -z; the outline is a vertical segment at depth 100 and x 0, the triangle that
  // faces the eye is tilted by `tilt` towards the eye (its normal has the lateral part cos(tilt) and the part towards the eye sin(tilt)).
  const limb: Vec3 = [0, 0, -100];
  const segment = { start: limb, end: [0, 10, -100] as Vec3 };
  const radius = 18, height = 1.77;
  const corner = (offset: number, tilt: number): RibbonCorner => ({
    limb, ...segment, front: [Math.cos(tilt), 0, Math.sin(tilt)], rayPoint: [offset, 0, -50], ray: [0, 0, -1], radius, height,
  });
  const pullLimit = (across: number) => Math.min(Math.sqrt(2 * radius * across) + OUTLINE_PULL_FACET * height, 100 * OUTLINE_PULL_SHARE);

  it("on the inner side it comes towards the eye by what the triangle's plane gains over the offset", () => {
    for (const tilt of [0.5, 0.8, 1.2]) {
      const offset = -0.085; // the inner side: the surface lies at negative x
      const gain = outlineRibbonDepth(corner(offset, tilt)) - limb[2];
      expect(gain, `tilt ${tilt}`).toBeCloseTo(0.085 / Math.tan(tilt), 6);
    }
  });

  it("on the outer side it moves away, by the plane's loss but at most OUTLINE_PUSH_SHARE of the distance", () => {
    expect(outlineRibbonDepth(corner(0.085, 1.2)) - limb[2]).toBeCloseTo(-0.085 / Math.tan(1.2), 6);
    expect(outlineRibbonDepth(corner(0.085, 0.1)) - limb[2]).toBeCloseTo(-100 * OUTLINE_PUSH_SHARE, 9);
  });

  it("a triangle seen almost edge-on pulls no further than the surface can gain (and never beyond the share of the distance), over the whole width", () => {
    for (const tilt of [0.01, 1e-3, 1e-6, 0]) {
      for (const offset of [-0.085, 0.085]) {
        const gain = outlineRibbonDepth(corner(offset, tilt)) - limb[2];
        expect(gain, `tilt ${tilt}, offset ${offset}`).toBeCloseTo(pullLimit(0.085), 9);
      }
    }
    // A huge radius lets the share of the distance decide.
    const flat: RibbonCorner = { ...corner(-0.085, 0), radius: 1e6 };
    expect(outlineRibbonDepth(flat) - limb[2]).toBeCloseTo(100 * OUTLINE_PULL_SHARE, 9);
  });

  it("on the line itself (no offset) it stays where the outline is", () => {
    for (const tilt of [0.01, 0.3, 1.2]) expect(outlineRibbonDepth(corner(0, tilt))).toBeCloseTo(limb[2], 9);
  });

  it("only the part of the offset across the segment counts: a corner beyond the segment's end is not pulled further", () => {
    // Along the segment (y) by the same distance as across it (x): the same limit as across alone.
    const across = outlineRibbonDepth({ ...corner(-0.085, 0), rayPoint: [-0.085, 5, -50] }) - limb[2];
    expect(across).toBeCloseTo(pullLimit(0.085), 9);
  });
});

// The ribbon against the real surface: for the cylinder seen from the side, the ribbon's inner corner has to be at least as near as the
// mesh surface at that pixel (otherwise the surface hides it), whatever the position of the outline on the mesh.
function cast(body: BodyData, origin: Vec3, direction: Vec3): number | null {
  let best: number | null = null;
  const p = body.positions, idx = body.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const v0: Vec3 = [p[a]!, p[a + 1]!, p[a + 2]!], e1: Vec3 = [p[b]! - v0[0], p[b + 1]! - v0[1], p[b + 2]! - v0[2]], e2: Vec3 = [p[c]! - v0[0], p[c + 1]! - v0[1], p[c + 2]! - v0[2]];
    const h: Vec3 = [direction[1] * e2[2] - direction[2] * e2[1], direction[2] * e2[0] - direction[0] * e2[2], direction[0] * e2[1] - direction[1] * e2[0]];
    const det = dot3(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(origin, v0);
    const u = dot3(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q: Vec3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = dot3(direction, q) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = dot3(e2, q) / det;
    if (tt > 0 && (best === null || tt < best)) best = tt;
  }
  return best;
}

describe("outline ribbon depth against the mesh", () => {
  const centre: [number, number] = [75, 0];
  for (const [radius, segments, distance, halfWidth] of [[18, 64, 150, 0.085], [18, 16, 150, 0.085], [18, 256, 150, 0.085], [100, 64, 450, 0.26], [100, 64, 250, 0.14], [5, 16, 100, 0.06]] as const) {
    for (const projection of ["perspective", "orthographic"] as const) {
      it(`cylinder r ${radius} with ${segments} segments, ${projection} at ${distance} mm: the inner half is as near as the surface all the way, the outer corner no nearer than the limit`, () => {
        const body = cylinderBody("c", centre, radius, 0, 30, segments);
        const c = silhouetteCandidates(body);
        let checked = 0, worst = Infinity;
        for (let k = 0; k < 360; k++) {
          const view: ViewState = withProjection({ target: [centre[0], centre[1], 15], azimuth: (k / 360) * 2 * Math.PI + 0.0137, elevation: 0.2, distance }, projection);
          const basis = cameraBasis(view);
          const toView = (w: Vec3): Vec3 => {
            const d = sub(w, basis.eye);
            return [dot3(d, basis.right), dot3(d, basis.up), -dot3(d, basis.forward)];
          };
          const fromView = (v: Vec3): Vec3 => [
            basis.eye[0] + basis.right[0] * v[0] + basis.up[0] * v[1] - basis.forward[0] * v[2],
            basis.eye[1] + basis.right[1] * v[0] + basis.up[1] * v[1] - basis.forward[1] * v[2],
            basis.eye[2] + basis.right[2] * v[0] + basis.up[2] * v[1] - basis.forward[2] * v[2],
          ];
          const viewer = viewerOf(view);
          for (const i of silhouetteEdges(c, viewer)) {
            const start = toView([c.positions[i * 6]!, c.positions[i * 6 + 1]!, c.positions[i * 6 + 2]!]);
            const end = toView([c.positions[i * 6 + 3]!, c.positions[i * 6 + 4]!, c.positions[i * 6 + 5]!]);
            // The triangle that faces the eye (view space: a normal is turned by the rotation only).
            const nA = toView([basis.eye[0] + c.normalsA[i * 3]!, basis.eye[1] + c.normalsA[i * 3 + 1]!, basis.eye[2] + c.normalsA[i * 3 + 2]!]);
            const nB = toView([basis.eye[0] + c.normalsB[i * 3]!, basis.eye[1] + c.normalsB[i * 3 + 1]!, basis.eye[2] + c.normalsB[i * 3 + 2]!]);
            const toEye = projection === "perspective" ? ([-start[0], -start[1], -start[2]] as Vec3) : ([0, 0, 1] as Vec3);
            const front = dot3(nA, toEye) >= 0 ? nA : nB;
            // The inner side is where the front triangle leans away from: against the lateral part of its normal.
            const inner = front[0] >= 0 ? -1 : 1;
            const make = (offset: number): { corner: RibbonCorner; origin: Vec3; direction: Vec3 } => {
              const target: Vec3 = [start[0] + offset, start[1], start[2]];
              const ray = projection === "perspective" ? normalize(target) : ([0, 0, -1] as Vec3);
              const originView: Vec3 = projection === "perspective" ? [0, 0, 0] : [target[0], target[1], 0];
              return { corner: { limb: start, start, end, front, rayPoint: target, ray, radius: c.radii[i]!, height: c.heights[i]! }, origin: fromView(originView), direction: normalize(sub(fromView([originView[0] + ray[0], originView[1] + ray[1], originView[2] + ray[2]]), fromView(originView))) };
            };
            // The pixel's size at this depth is the half width in mm, so the corner is that far from the line.
            const scale = projection === "perspective" ? -start[2] / distance : 1;
            const innerZ = outlineRibbonDepth(make(inner * halfWidth * scale).corner), outerZ = outlineRibbonDepth(make(-inner * halfWidth * scale).corner);
            for (const share of [0.1, 0.2, 0.35, 0.5, 0.75, 1]) {
              const inside = make(inner * halfWidth * scale * share);
              const hit = cast(body, inside.origin, inside.direction);
              if (hit === null) continue;
              const surfaceZ = toView([inside.origin[0] + inside.direction[0] * hit, inside.origin[1] + inside.direction[1] * hit, inside.origin[2] + inside.direction[2] * hit])[2];
              // The ribbon runs evenly from its outer corner to its inner one. z grows towards the eye: it must not be farther than the surface by more than a hair of the distance.
              const ribbonZ = outerZ + ((innerZ - outerZ) * (1 + share)) / 2;
              worst = Math.min(worst, (ribbonZ - surfaceZ) / -start[2]);
              checked++;
            }
            const limit = Math.sqrt(2 * c.radii[i]! * halfWidth * scale) + OUTLINE_PULL_FACET * c.heights[i]!;
            expect(outerZ, `azimuth step ${k}`).toBeLessThanOrEqual(start[2] + limit + 1e-6);
          }
        }
        expect(checked).toBeGreaterThan(300);
        // Never behind the surface in these cases, except for the coarsest mesh seen in perspective, where it is 0.25 % of the distance
        // at worst (the faces of such a mesh are pushed back by their own slope-scaled offset as well, which this does not count).
        expect(worst).toBeGreaterThan(-3e-3);
      });
    }
  }
});

describe("silhouette candidates carry the surface's curvature", () => {
  it("a cylinder's outline segments report its radius and the width of the strip between two of them", () => {
    const body = cylinderBody("c", [75, 0], 18, 0, 30, 64);
    const c = silhouetteCandidates(body);
    const chord = 2 * 18 * Math.sin(Math.PI / 64);
    for (let i = 0; i < c.count; i++) {
      expect(c.heights[i]).toBeCloseTo(chord, 3);
      expect(c.radii[i]! / 18).toBeGreaterThan(0.99);
      expect(c.radii[i]! / 18).toBeLessThan(1.01);
    }
  });
});

describe("an outline is pulled towards the eye only where it can be seen", () => {
  it("the inner wall of a shell never is, however flat its triangles are; the outer wall always is", () => {
    const c = silhouetteCandidates(hollowShell("shell", { outer: 50, inner: 47.5, height: 100, around: 96, along: 24, jitter: 0.6 }));
    let inner = 0, outer = 0;
    const wrong: string[] = [];
    for (let i = 0; i < c.count; i++) {
      const pull = `${c.heights[i]} ${c.radii[i]}`;
      if (Math.hypot(c.positions[i * 6]!, c.positions[i * 6 + 1]!) < 48.5) {
        inner++;
        if (c.heights[i] !== 0 || c.radii[i] !== 0) wrong.push(`inner ${i}: ${pull}`);
      } else {
        outer++;
        if (Math.abs(c.radii[i]! / 50 - 1) > 0.05 || !(c.heights[i]! > 0)) wrong.push(`outer ${i}: ${pull}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(inner).toBeGreaterThan(5000);
    expect(outer).toBeGreaterThan(1000);
  });

  it("on a torus the edges along the hole keep it (the surface bulges across them), those across the tube lose it at the hole", () => {
    const centre: Vec3 = [4, -3, 2], ring = 30, tube = 9;
    const c = silhouetteCandidates(torusBody("torus", centre, ring, tube, 48, 24));
    const pulled = { along: [] as boolean[], acrossOutside: [] as boolean[], acrossHole: [] as boolean[] };
    for (let i = 0; i < c.count; i++) {
      const at = (o: number): Vec3 => sub([c.positions[i * 6 + o]!, c.positions[i * 6 + o + 1]!, c.positions[i * 6 + o + 2]!], centre);
      const a = at(0), b = at(3);
      const ra = Math.hypot(a[0], a[1]), rb = Math.hypot(b[0], b[1]);
      const across = Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-2;
      if (Math.abs(ra - rb) < 1e-3 && Math.abs(a[2] - b[2]) < 1e-3) pulled.along.push(c.radii[i]! > 0);
      else if (across && Math.max(ra, rb) < ring - 2) pulled.acrossHole.push(c.radii[i]! > 0);
      else if (across && Math.min(ra, rb) > ring + 2) pulled.acrossOutside.push(c.radii[i]! > 0);
    }
    for (const kind of ["along", "acrossOutside", "acrossHole"] as const) {
      expect(pulled[kind].length, `${kind}: edges looked at`).toBeGreaterThan(200);
      expect(pulled[kind].every((p) => p === (kind !== "acrossHole")), `${kind}: pulled or not`).toBe(true);
    }
  });

  it("a candidate without a pull keeps its line at its own depth", () => {
    const corner: RibbonCorner = { limb: [0, 0, -100], start: [0, 0, -100], end: [0, 10, -100], front: [1, 0, 1e-6], rayPoint: [-0.1, 0, -50], ray: [0, 0, -1], radius: 0, height: 0 };
    expect(outlineRibbonDepth(corner)).toBe(-100);
  });
});

/**
 * The narrow side of a plate, `width` mm from sharp edge to sharp edge, twisting slowly along its length (so that its diagonals are ridges): the triangles on it are nearly coplanar. Beside it
 * the two large faces of the plate, at a right angle, or (`smooth`) turned by only 5 degrees, so that the surface runs on over the edges.
 */
function plateSide(width: number, smooth: boolean): BodyData {
  const rows = 12, positions: number[] = [], indices: number[] = [], faceIds: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const twist = -0.02 * j, y = j * 8, c = Math.cos(twist), s = Math.sin(twist);
    const at = (u: number, down: number) => positions.push(u * c - down * s, y, -u * s - down * c);
    const lean = smooth ? 60 * Math.tan(Math.PI / 36) : 60, out = smooth ? 60 : 0;
    at(-width / 2 - out, lean);
    at(-width / 2, 0);
    at(width / 2, 0);
    at(width / 2 + out, lean);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < 3; i++) {
      const a = j * 4 + i;
      indices.push(a, a + 1, a + 5, a, a + 5, a + 4);
      faceIds.push(i, i);
    }
  }
  return { id: "plate", positions: Float32Array.from(positions), normals: new Float32Array(positions.length), indices: Uint32Array.from(indices), faceIds: Uint32Array.from(faceIds) };
}

describe("an outline is pulled no further than its surface reaches", () => {
  /** The candidates across the narrow side (face 1), not those from one long edge straight to the other: square to these the side runs on along its length. */
  const onSide = (c: ReturnType<typeof silhouetteCandidates>, width: number) =>
    Array.from({ length: c.count }, (_, i) => i).filter((i) => Math.max(Math.hypot(c.positions[i * 6]!, c.positions[i * 6 + 2]!), Math.hypot(c.positions[i * 6 + 3]!, c.positions[i * 6 + 5]!)) < width / 2 + 0.01 && Math.abs(c.positions[i * 6 + 4]! - c.positions[i * 6 + 1]!) > 1);

  it("the narrow side of a plate reaches to its sharp edges", () => {
    const width = 4, c = silhouetteCandidates(plateSide(width, false));
    const flat = onSide(c, width).filter((i) => c.radii[i]! > 16 * c.heights[i]!);
    expect(flat.length).toBeGreaterThan(5);
    expect(Math.max(...flat.map((i) => c.reaches[i]!))).toBeLessThan(10);
    expect(Math.min(...flat.map((i) => c.reaches[i]!))).toBeGreaterThan(1);
  });

  it("an edge the surface runs over smoothly does not end it", () => {
    const width = 4, sharp = silhouetteCandidates(plateSide(width, false)), smooth = silhouetteCandidates(plateSide(width, true));
    const mean = (c: typeof sharp) => onSide(c, width).reduce((sum, i) => sum + Math.min(c.reaches[i]!, 1000), 0) / onSide(c, width).length;
    expect(mean(smooth)).toBeGreaterThan(5 * mean(sharp));
  });

  it("closed round bodies have no limit", () => {
    for (const body of [cylinderBody("c", [0, 0], 18, 0, 30, 64), torusBody("t", [0, 0, 0], 30, 9, 48, 24)]) {
      expect([...silhouetteCandidates(body).reaches].every((r) => r === NO_REACH_LIMIT), `${body.id}`).toBe(true);
    }
  });

  it("the ribbon of a nearly flat side stays within the reach, longer where the view runs along the segment", () => {
    const corner = (end: Vec3): RibbonCorner => ({ limb: [0, 0, -700], start: [0, 0, -700], end, front: [1, 0, 1e-6], rayPoint: [-0.25, 0, -50], ray: [0, 0, -1], radius: 200, height: 4, reach: 3.5 });
    expect(outlineRibbonDepth(corner([0, 10, -700]))).toBeCloseTo(-696.5, 6);
    expect(outlineRibbonDepth(corner([0, 10, -710]))).toBeCloseTo(-700 + 3.5 * Math.SQRT2, 6);
  });
});
