// The rectangle around the sketch elements that are copied, and its centre: the anchor of a pasted copy (E121). Read from the sketch as the editor shows
// it; which elements a selection stands for is the same question the copy tool asks (chooseElements), so the anchor and the copy never disagree.
//
// Exact for points, lines, circles, arcs and (full) ellipses. A curve that has no simple extent (elliptical arcs, splines, conics) counts with the points it is made
// of; a text with its baseline and the line one cap height above it. The anchor of such a selection is then a little off the true centre of the drawn curve; it is
// still a fixed, repeatable point of the selection.
import type { SketchData } from "../document/types.ts";
import type { SketchView } from "../model/editors.ts";
import { curveOf } from "../model/sketch-relations.ts";
import { chooseElements } from "../model/sketch-transform.ts";

export type P = readonly [number, number];

export interface SketchRect {
  min: P;
  max: P;
}

/** The sketch as the model reads it: the view's lists with the constraints and the dimensions in one list. */
const dataOf = (view: SketchView): SketchData => ({ ...view, constraints: [...view.constraints, ...view.dimensions] });

const TAU = Math.PI * 2;

/** The rectangle of an arc that runs counter-clockwise from `start` to `end` around `centre` (the points of the circle at the axes inside the sweep count too). */
function arcRect(centre: P, start: P, end: P): SketchRect {
  const r = Math.hypot(start[0] - centre[0], start[1] - centre[1]);
  const a0 = Math.atan2(start[1] - centre[1], start[0] - centre[0]);
  let sweep = Math.atan2(end[1] - centre[1], end[0] - centre[0]) - a0;
  while (sweep <= 0) sweep += TAU;
  const xs = [start[0], end[0]];
  const ys = [start[1], end[1]];
  for (let k = 0; k < 4; k++) {
    // The axis directions 0, 90, 180 and 270 degrees, as a counter-clockwise offset from the start.
    let d = (k * Math.PI) / 2 - a0;
    while (d < 0) d += TAU;
    if (d < sweep) {
      xs.push(centre[0] + r * Math.cos(k * (Math.PI / 2)));
      ys.push(centre[1] + r * Math.sin(k * (Math.PI / 2)));
    }
  }
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

class Rect {
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -Infinity;
  private y1 = -Infinity;

  add(p: P): void {
    this.x0 = Math.min(this.x0, p[0]);
    this.x1 = Math.max(this.x1, p[0]);
    this.y0 = Math.min(this.y0, p[1]);
    this.y1 = Math.max(this.y1, p[1]);
  }

  addRect(r: SketchRect): void {
    this.add(r.min);
    this.add(r.max);
  }

  get empty(): boolean {
    return this.x0 > this.x1 || this.y0 > this.y1;
  }

  result(): SketchRect {
    return { min: [this.x0, this.y0], max: [this.x1, this.y1] };
  }
}

/**
 * The rectangle around what `ids` copy, with the ids of the elements that are copied (the points and curves the selection stands for, in the order of the
 * copy) in `sources`. Null for a selection with no geometry the sketch can place (projected geometry only). Throws what chooseElements throws (nothing chosen).
 */
export function sketchSelectionRect(view: SketchView, ids: readonly string[]): { rect: SketchRect; sources: string[] } | null {
  const chosen = chooseElements(dataOf(view), ids, "copy");
  const at = new Map(view.points.map((p) => [p.id, [p.x, p.y] as P] as const));
  const where = (id: string): P => at.get(id) ?? [0, 0];
  const rect = new Rect();
  for (const id of chosen.sources) {
    if (at.has(id)) {
      rect.add(where(id));
      continue;
    }
    const curve = curveOf(view, id);
    if (!curve) continue;
    switch (curve.list) {
      case "lines": {
        const l = view.lines.find((x) => x.id === id)!;
        rect.add(where(l.p1));
        rect.add(where(l.p2));
        break;
      }
      case "circles": {
        const c = view.circles.find((x) => x.id === id)!;
        const m = where(c.center);
        rect.add([m[0] - c.radius, m[1] - c.radius]);
        rect.add([m[0] + c.radius, m[1] + c.radius]);
        break;
      }
      case "arcs": {
        const a = view.arcs.find((x) => x.id === id)!;
        rect.addRect(arcRect(where(a.center), where(a.start), where(a.end)));
        break;
      }
      case "ellipses": {
        const e = view.ellipses.find((x) => x.id === id)!;
        const m = where(e.center);
        const major = where(e.majorEnd);
        const minor = where(e.minorEnd);
        const a = Math.hypot(major[0] - m[0], major[1] - m[1]);
        const b = Math.hypot(minor[0] - m[0], minor[1] - m[1]);
        const t = Math.atan2(major[1] - m[1], major[0] - m[0]);
        const hx = Math.hypot(a * Math.cos(t), b * Math.sin(t));
        const hy = Math.hypot(a * Math.sin(t), b * Math.cos(t));
        rect.add([m[0] - hx, m[1] - hy]);
        rect.add([m[0] + hx, m[1] + hy]);
        break;
      }
      case "texts": {
        const t = view.texts.find((x) => x.id === id)!;
        const from = where(t.anchor);
        const to = where(t.direction);
        const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
        // The cap height stands on the left of the baseline direction.
        const up: P = [(-(to[1] - from[1]) / len) * t.height.value, ((to[0] - from[0]) / len) * t.height.value];
        for (const p of [from, to]) {
          rect.add(p);
          rect.add([p[0] + up[0], p[1] + up[1]]);
        }
        break;
      }
      case "ellipseArcs":
      case "splines":
      case "conics":
        // Elliptical arcs, splines, conics: the points they are made of.
        for (const p of curve.points) rect.add(where(p));
        break;
    }
  }
  return rect.empty ? null : { rect: rect.result(), sources: chosen.sources };
}

/** The centre of a rectangle. */
export const rectCentre = (r: SketchRect): P => [(r.min[0] + r.max[0]) / 2, (r.min[1] + r.max[1]) / 2];
