// The crossings of the construction dialog "Schnittpunkt k von n" in the 3D view: the chosen crossing is highlighted in the
// selection colour (a ring with a halo and its number), the others lie quietly in the colour of construction geometry (a small rhombus and their number).
// Pure functions (no three.js, no DOM), tested in Node; CrossingLabels.tsx draws the result over the view.
//
// The engine reports only HOW MANY crossings there are (Datum.crossings), not where they lie, so a host can today name only the chosen one (from the
// preview step's datum) and passes no others; the view takes both as soon as the positions exist.
import { worldToScreen } from "./camera.ts";
import type { DatumCamera } from "./construction.ts";
import type { Vec3 } from "./math.ts";

/** What the host says: the chosen crossing and the others, in world mm, each with its number counted from 1 along the first curve. */
export interface CrossingMarks {
  chosen: { point: Vec3; number: number; count?: number } | null;
  others: readonly { point: Vec3; number: number }[];
}

/** One crossing on the screen (CSS px inside the view). */
export interface CrossingScreenMark {
  number: number;
  chosen: boolean;
  x: number;
  y: number;
}

/** The crossings that are in front of the camera, the chosen one last (it is drawn over the others). */
export function crossingScreenMarks(marks: CrossingMarks | null, cam: DatumCamera): CrossingScreenMark[] {
  if (!marks) return [];
  const out: CrossingScreenMark[] = [];
  for (const o of marks.others) {
    const p = worldToScreen(cam.view, cam.lens, o.point, cam.basis);
    if (p) out.push({ number: o.number, chosen: false, x: p.x, y: p.y });
  }
  if (marks.chosen) {
    const p = worldToScreen(cam.view, cam.lens, marks.chosen.point, cam.basis);
    if (p) out.push({ number: marks.chosen.number, chosen: true, x: p.x, y: p.y });
  }
  return out;
}

/** Whether two lists look the same on the screen (rounded to a pixel). */
export function sameCrossingMarks(a: readonly CrossingScreenMark[], b: readonly CrossingScreenMark[]): boolean {
  return a.length === b.length && a.every((m, i) => m.number === b[i]!.number && m.chosen === b[i]!.chosen && Math.round(m.x) === Math.round(b[i]!.x) && Math.round(m.y) === Math.round(b[i]!.y));
}
