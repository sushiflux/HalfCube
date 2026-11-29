// What of the origin is drawn, from the eyes of the browser tree, the grid, the choice of a sketch plane and an open sketch.
// Pure functions, tested in Node; three-viewport.ts asks them before it draws or picks anything of the origin.
//
// The rules (decisions of 2026-11-28):
// - The node's eye hides its point, its planes and its axes (the grid stays); a plane or an axis is drawn only while its own eye is on too.
// - The axes go with the grid ("Raster ausblenden" hides them; the planes and the point stay).
// - In a sketch plane nothing of the origin is drawn: the sketch layer draws its own origin cross there.
// - While a sketch plane is being chosen the three planes are drawn whatever the eyes say (a document with its origin hidden could not
//   start a sketch otherwise), and they go again when the choice ends. The point and the axes keep following their eyes.
import type { AxisIndex } from "./axis-style.ts";
import type { PlaneId } from "./types.ts";

export interface OriginState {
  /** The eye of the node "Ursprung". */
  originVisible: boolean;
  /** The own eye of each plane and axis (X, Y, Z). */
  planes: Readonly<Record<PlaneId, boolean>>;
  axes: readonly [boolean, boolean, boolean];
  gridVisible: boolean;
  /** A sketch plane is being chosen. */
  planeChoice: boolean;
  /** A sketch plane is shown (a sketch is open). */
  inSketchPlane: boolean;
}

export const planeDrawn = (s: OriginState, plane: PlaneId): boolean => !s.inSketchPlane && (s.planeChoice || (s.originVisible && s.planes[plane]));

export const axisDrawn = (s: OriginState, axis: AxisIndex): boolean => !s.inSketchPlane && s.gridVisible && s.originVisible && s.axes[axis];

export const pointDrawn = (s: OriginState): boolean => !s.inSketchPlane && s.originVisible;
