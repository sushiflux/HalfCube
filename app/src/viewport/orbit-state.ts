// What the view shows while it is turned, and the choice of the point it turns around. Pure, tested in Node; OrbitHint.tsx draws it.
import { worldToScreen, type Lens, type ViewState } from "./camera.ts";
import type { Bounds, Vec3 } from "./math.ts";
import type { StraightName } from "./orbit-drag.ts";

/** The running orbit: where its pivot is in the view (CSS px) and the straight view a release leads to. */
export interface OrbitMark {
  at: { x: number; y: number } | null;
  goal: StraightName | null;
}

export const sameOrbitMark = (a: OrbitMark | null, b: OrbitMark | null): boolean => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** The middle of the content when all of it lies inside the view, else null. */
export function centreInSight(bounds: Bounds, view: ViewState, lens: Lens): Vec3 | null {
  if (!(bounds.min[0] <= bounds.max[0])) return null;
  for (const x of [bounds.min[0], bounds.max[0]])
    for (const y of [bounds.min[1], bounds.max[1]])
      for (const z of [bounds.min[2], bounds.max[2]]) {
        const p = worldToScreen(view, lens, [x, y, z]);
        if (!p || p.x < 0 || p.y < 0 || p.x > lens.width || p.y > lens.height) return null;
      }
  return [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
}
