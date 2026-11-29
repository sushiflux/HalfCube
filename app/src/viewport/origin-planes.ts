// The three origin planes (XY, XZ, YZ) as a small marker in the corner of the positive octant: each plane is the square from the origin
// out to one edge length in its own two axes, so together they form an open corner. They are
// not a floor under the model: their size on the screen is constant (a fraction of the view's shorter side), whatever the content is,
// whatever the grid does and however far the view is zoomed. The world size follows from the zoom and the depth of the origin only.
// Pure functions, tested in Node.
import { cameraBasis, worldPerPixelAt, type Lens, type ViewState } from "./camera.ts";
import { dot, sub } from "./math.ts";

/** One edge of an origin plane is this share of the view's shorter side (content-sized planes were far too large). */
export const PLANE_EDGE_FRACTION = 1 / 6;

/** The edge of an origin plane on the screen, CSS pixels. */
export const planeEdgePx = (lens: Lens): number => Math.min(lens.width, lens.height) * PLANE_EDGE_FRACTION;

/**
 * The edge of an origin plane in mm: what `planeEdgePx` pixels are worth at the origin's depth in front of the camera (a plane that is
 * not seen square-on looks a little smaller or larger, as every plane does). An origin behind the camera or right at its plane has no
 * depth to measure: the zoom distance stands in for it. In the orthographic projection the scale is the same at every depth.
 */
export function originPlaneEdge(view: ViewState, lens: Lens): number {
  const basis = cameraBasis(view);
  const depth = dot(sub([0, 0, 0], basis.eye), basis.forward);
  const usable = depth > view.distance * 0.05 ? depth : view.distance;
  return planeEdgePx(lens) * worldPerPixelAt(view, lens, usable);
}

/** True when the point (u, v) in the axes of an origin plane lies on the plane: the square from the origin to (edge, edge). */
export const onOriginPlane = (u: number, v: number, edge: number): boolean => u >= 0 && v >= 0 && u <= edge && v <= edge;

/** The four corners of an origin plane, as (u, v) in its own axes, counter-clockwise from the origin. */
export const originPlaneCorners = (edge: number): readonly [number, number][] => [[0, 0], [edge, 0], [edge, edge], [0, edge]];
