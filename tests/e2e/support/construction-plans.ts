// The twelve extended construction tools as data: what the user clicks in the scene's 3D view for each and what the engine must have made of it (worked out
// from the scene's lengths, tests/e2e/support/construction-more.ts). The spec and the review pictures use the same plans.
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import {
  across,
  acrossPoints,
  boxEdge,
  boxFace,
  boxVertex,
  circlePoints,
  clickThe,
  curveOf,
  CYL,
  cylinderRim,
  cylinderSide,
  type datumOf,
  dist,
  edgeOf,
  expectAt,
  expectParallel,
  faceOf,
  rimOf,
  sideOf,
  vertexOf,
  type Method,
  type Scene,
  type V3,
} from "./construction-more.ts";

export type Datum = Awaited<ReturnType<typeof datumOf>>;

/** One tool: what the user clicks in the view and what the engine must have made of it. */
export interface Plan {
  method: Method;
  /** The fields that read "chosen" after the clicks, by their key. */
  fields: string[];
  click(page: Page, s: Scene): Promise<void>;
  /** The datum the clicks make, worked out from the scene's lengths. */
  verify(d: Datum, s: Scene): void;
  /** A way to change the step in its dialog (editing): fill in another value. */
  change?: { text: string; field: string; verify(d: Datum, s: Scene): void };
}

/** The foot of (px, py) on the cylinder's side in the plane of the top view, and the radial direction there. */
function footOnCylinder(px: number, py: number): { foot: [number, number]; radial: [number, number] } {
  const dx = px - CYL.x;
  const dy = py - CYL.y;
  const len = Math.hypot(dx, dy);
  return { foot: [CYL.x + (CYL.r * dx) / len, CYL.y + (CYL.r * dy) / len], radial: [dx / len, dy / len] };
}

export const PLANS: Record<Method, Plan> = {
  tangent: {
    method: "tangent",
    fields: ["face", "point"],
    async click(page, s) {
      await clickThe(page, sideOf(s), cylinderSide());
      await clickThe(page, vertexOf(s, "top-front-right"), [boxVertex.topFrontRight]);
    },
    verify(d) {
      const { foot, radial } = footOnCylinder(20, 20);
      expect(d.kind).toBe("plane");
      expectAt(d.origin, [foot[0], foot[1], 20], "the plane touches the cylinder at the foot of the corner, level with it");
      expectParallel(d.direction, [radial[0], radial[1], 0], "the normal is the radial direction");
    },
  },
  tangentAngle: {
    method: "tangentAngle",
    fields: ["face", "plane"],
    async click(page, s) {
      await clickThe(page, sideOf(s), cylinderSide());
      await clickThe(page, faceOf(s, "front"), boxFace.front());
    },
    verify(d) {
      // The front face has the normal along Y; turned by 90 degrees about the axis, the contact line lies left or right of the axis, level with the middle of the side.
      expect(d.kind).toBe("plane");
      expectParallel(d.direction, [1, 0, 0], "the normal lies along X");
      expect(Math.abs(d.origin[0] - CYL.x)).toBeCloseTo(CYL.r, 6);
      expect(d.origin[1]).toBeCloseTo(CYL.y, 6);
      expect(d.origin[2]).toBeCloseTo(CYL.h / 2, 6);
    },
    change: {
      text: "0",
      field: "angle",
      verify(d) {
        // At 0 degrees the contact line lies in the direction of the reference normal: in front of or behind the axis.
        expectParallel(d.direction, [0, 1, 0], "the normal lies along Y");
        expect(Math.abs(d.origin[1] - CYL.y)).toBeCloseTo(CYL.r, 6);
      },
    },
  },
  normalToCurve: {
    method: "normalToCurve",
    fields: ["curve", "point"],
    async click(page, s) {
      await clickThe(page, edgeOf(s, "top-front"), boxEdge.topFront());
      // The origin point, clicked where it stands.
      await clickThe(page, { kind: "construction", step: "origin:point" }, [[0, 0, 0]]);
    },
    verify(d) {
      expect(d.kind).toBe("plane");
      expectAt(d.origin, [0, 20, 20], "the plane stands at the foot of the origin on the edge");
      expectParallel(d.direction, [1, 0, 0], "the normal is the edge's direction");
    },
  },
  twoLines: {
    method: "twoLines",
    fields: ["line1", "line2"],
    async click(page, s) {
      await clickThe(page, edgeOf(s, "top-front"), boxEdge.topFront());
      await clickThe(page, edgeOf(s, "top-left"), boxEdge.topLeft());
    },
    verify(d) {
      expect(d.kind).toBe("plane");
      expectParallel(d.direction, [0, 0, 1], "the plane of the top face has a vertical normal");
      expect(d.origin[2]).toBeCloseTo(20, 6);
    },
  },
  planeAlongPath: {
    method: "planeAlongPath",
    fields: ["path"],
    async click(page, s) {
      await clickThe(page, edgeOf(s, "top-front"), boxEdge.topFront());
    },
    verify(d) {
      expect(d.kind).toBe("plane");
      expectAt(d.origin, [0, 20, 20], "halfway along the top front edge");
      expectParallel(d.direction, [1, 0, 0], "the normal is the path's direction");
    },
    change: {
      text: "0.25",
      field: "fraction",
      verify(d) {
        // A quarter of the 40 mm edge from one end: 10 mm from either end.
        expect(Math.abs(d.origin[0])).toBeCloseTo(10, 6);
        expect(d.origin[1]).toBeCloseTo(20, 6);
      },
    },
  },
  normalToFace: {
    method: "normalToFace",
    fields: ["face", "point"],
    async click(page, s) {
      await clickThe(page, faceOf(s, "top"), boxFace.top());
      await clickThe(page, vertexOf(s, "bottom-front-right"), [boxVertex.bottomFrontRight]);
    },
    verify(d) {
      expect(d.kind).toBe("axis");
      expectAt(d.origin, [20, 20, 20], "the axis stands on the top face at the foot of the corner below it");
      expectParallel(d.direction, [0, 0, 1], "along the face's normal");
    },
  },
  twoPlanes: {
    method: "twoPlanes",
    fields: ["plane1", "plane2"],
    async click(page, s) {
      await clickThe(page, faceOf(s, "front"), boxFace.front());
      await clickThe(page, faceOf(s, "right"), boxFace.right());
    },
    verify(d) {
      expect(d.kind).toBe("axis");
      expectParallel(d.direction, [0, 0, 1], "the front and the right face meet along a vertical line");
      expect(d.origin[0]).toBeCloseTo(20, 6);
      expect(d.origin[1]).toBeCloseTo(20, 6);
    },
  },
  at: {
    method: "at",
    fields: ["point"],
    async click(page, s) {
      await clickThe(page, rimOf(s), cylinderRim());
    },
    verify(d) {
      expect(d.kind).toBe("point");
      expectAt(d.origin, [CYL.x, CYL.y, CYL.h], "the centre of the top rim");
    },
  },
  twoCurves: {
    method: "twoCurves",
    fields: ["curve1", "curve2"],
    async click(page, s) {
      await clickThe(page, curveOf(s, s.circle), circlePoints());
      await clickThe(page, curveOf(s, s.across), acrossPoints());
    },
    verify(d) {
      expect(d.kind).toBe("point");
      expect(d.crossings).toBe(2);
      expect(Math.abs(d.origin[0])).toBeCloseTo(15, 6);
      expect(d.origin[1]).toBeCloseTo(-30, 6);
      expect(d.origin[2]).toBeCloseTo(0, 6);
    },
  },
  threePlanes: {
    method: "threePlanes",
    fields: ["plane1", "plane2", "plane3"],
    async click(page, s) {
      await clickThe(page, faceOf(s, "top"), boxFace.top());
      await clickThe(page, faceOf(s, "front"), boxFace.front());
      await clickThe(page, faceOf(s, "right"), boxFace.right());
    },
    verify(d) {
      expect(d.kind).toBe("point");
      expectAt(d.origin, [20, 20, 20], "the corner where the three faces meet");
    },
  },
  curvePlane: {
    method: "curvePlane",
    fields: ["curve", "plane"],
    async click(page, s) {
      await clickThe(page, edgeOf(s, "top-left"), boxEdge.topLeft());
      await clickThe(page, { kind: "plane", plane: "xz" }, across([0, 0, 0], [12, 0, 0], [0, 0, 12], 3));
    },
    verify(d) {
      expect(d.kind).toBe("point");
      expect(d.crossings).toBe(1);
      // The edge ends at y = 20; the plane y = 0 meets the line it lies on beyond its end.
      expectAt(d.origin, [-20, 0, 20], "where the line of the top left edge crosses the XZ plane");
    },
  },
  pointAlongPath: {
    method: "pointAlongPath",
    fields: ["path"],
    async click(page, s) {
      await clickThe(page, edgeOf(s, "top-front"), boxEdge.topFront());
      await clickThe(page, edgeOf(s, "top-right"), boxEdge.topRight());
    },
    verify(d) {
      expect(d.kind).toBe("point");
      // Halfway along the two edges (80 mm) is the corner they share.
      expectAt(d.origin, [20, 20, 20], "halfway along the two top edges: their common corner");
    },
    change: {
      text: "0.25",
      field: "fraction",
      verify(d) {
        // A quarter of 80 mm is 20 mm from the start: the middle of the first edge, or of the last when the chain runs the other way.
        const first: V3 = [0, 20, 20];
        const last: V3 = [20, 40, 20];
        expect(Math.min(dist(d.origin, first), dist(d.origin, last)), JSON.stringify(d.origin)).toBeLessThan(1e-6);
      },
    },
  },
};

