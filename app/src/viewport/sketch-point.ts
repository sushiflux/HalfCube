// The points of finished sketches as things the 3D view can pick (EntityRef `sketchPoint`): where they lie in the world and which one is under the
// pointer. Pure functions (no three.js, no DOM), tested in Node. A dialog that asks for a point (a hole position, the start point of a loft
// section) takes them: line ends, centres of arcs and circles, and every other point of the sketch.
import { cameraBasis, type CameraBasis, type Lens, type ViewState } from "./camera.ts";
import { add, scale, type Vec3 } from "./math.ts";
import { nearPoints, type PickCandidate } from "./picking.ts";
import type { EntityRef, SketchData } from "./types.ts";

/** The place in the world of a point of a sketch: the sketch's plane carries the sketch coordinates. */
export function sketchPointWorld(sketch: Pick<SketchData, "plane">, at: readonly [number, number]): Vec3 {
  const { origin, xAxis, yAxis } = sketch.plane;
  return add(origin, add(scale(xAxis, at[0]), scale(yAxis, at[1])));
}

/** What the document stores for a pick of a sketch point (GeomRef `sketchPoint`), or null when the pick is something else. */
export function sketchPointOfRef(ref: EntityRef | null): { kind: "sketchPoint"; sketch: string; point: string } | null {
  return ref?.kind === "sketchPoint" ? { kind: "sketchPoint", sketch: ref.sketchId, point: ref.pointId } : null;
}

/** The pickable points of one sketch in the world, as the xyz buffer picking reads and the ids in the same order. */
export interface SketchPointBuffer {
  sketchId: string;
  xyz: Float32Array;
  ids: readonly string[];
}

export function sketchPointBuffer(sketch: SketchData): SketchPointBuffer | null {
  const points = sketch.points ?? [];
  if (points.length === 0) return null;
  const xyz = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    const w = sketchPointWorld(sketch, p.at);
    xyz.set(w, i * 3);
  });
  return { sketchId: sketch.id, xyz, ids: points.map((p) => p.id) };
}

/** The pixel distance within which a point of a sketch is picked (the same as a corner of a body). */
export const SKETCH_POINT_PICK_PX = 8;

/**
 * The nearest point of the sketches within SKETCH_POINT_PICK_PX of the pointer, as a pick candidate (the host decides whether it may be picked
 * at all). Where several points lie on one spot (a shared end of two lines that were not merged) the first one in the sketch's list wins.
 */
export function sketchPointCandidate(buffers: readonly SketchPointBuffer[], view: ViewState, lens: Lens, x: number, y: number, basis: CameraBasis = cameraBasis(view)): PickCandidate | null {
  let best: PickCandidate | null = null;
  for (const b of buffers) {
    const hit = nearPoints(view, lens, b.xyz, x, y, SKETCH_POINT_PICK_PX, basis)[0];
    if (!hit) continue;
    const id = b.ids[hit.index];
    if (id === undefined) continue;
    if (!best || hit.distancePx < best.distancePx) best = { ref: { kind: "sketchPoint", sketchId: b.sketchId, pointId: id }, point: hit.point, depth: hit.depth, distancePx: hit.distancePx };
  }
  return best;
}
