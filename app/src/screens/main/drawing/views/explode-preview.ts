// The parts of an exploded view while its slider moves: only the edges of the bodies, at the places in between. The parts move evenly from where they belong to all the
// way out, so both ends are asked for once and nothing is calculated while the slider moves. Pure functions.
import { quatOf, tupleOf, xyzOf } from "../../../../assembly/doc-vectors.ts";
import { applyPlacement } from "../../../../assembly/placement.ts";
import type { Vec3 } from "../../../../document/types.ts";
import type { ShownEntry } from "../../../../drawing/shown.ts";
import { basisOf, toView } from "../../../../drawing/viewspace.ts";
import type { BodyView } from "../../../../model/editors.ts";
import type { FlatPoint } from "../../../../drawing/types.ts";

/** Above so many points in all, the frames of the bodies stand in for their edges: the slider has to stay smooth. */
export const MOST_POINTS = 60_000;

interface Part {
  /** The edges in the picture where the part belongs, as runs of u and v. */
  readonly runs: readonly Float64Array[];
  /** How far it moves in the picture from together to all the way out. */
  readonly way: { readonly u: number; readonly v: number };
}
export type ExplodeParts = readonly Part[];

const NOWHERE: Vec3 = { x: 0, y: 0, z: 0 };

/** The twelve edges of the box around a body. */
function boxRuns({ min, max }: BodyView["bbox"]): (readonly [number, number, number])[][] {
  const x = [min.x, max.x] as const, y = [min.y, max.y] as const, z = [min.z, max.z] as const;
  const ring = (k: 0 | 1): (readonly [number, number, number])[] => [[x[0], y[0], z[k]], [x[1], y[0], z[k]], [x[1], y[1], z[k]], [x[0], y[1], z[k]], [x[0], y[0], z[k]]];
  return [ring(0), ring(1), ...ring(0).slice(0, 4).map((p) => [p, [p[0], p[1], z[1]] as const])];
}

/** `together`, `apart`: the shown bodies at the two ends of the slider, in the same order. */
export function explodeParts(together: readonly ShownEntry[], apart: readonly ShownEntry[], bodies: readonly BodyView[]): ExplodeParts {
  const basis = basisOf("pictorial"), known = new Map(bodies.map((b) => [b.id, b]));
  const points = together.reduce((n, e) => n + (known.get(e.body)?.mesh.edgePoints.length ?? 0) / 3, 0);
  return together.flatMap((entry, i): Part[] => {
    const body = known.get(entry.body);
    if (!body) return [];
    const place = entry.place ? { move: tupleOf(entry.place.move), turn: quatOf(entry.place.turn) } : null;
    const at = (p: readonly [number, number, number]) => toView(basis, xyzOf(place ? applyPlacement(place, p) : p));
    const { edgePoints } = body.mesh;
    const lines = points > MOST_POINTS || body.edges.length === 0
      ? boxRuns(body.bbox)
      : body.edges.map((e) => Array.from({ length: e.pointCount }, (_, k) => 3 * (e.pointStart + k)).map((k) => [edgePoints[k]!, edgePoints[k + 1]!, edgePoints[k + 2]!] as const));
    const from = entry.place?.move ?? NOWHERE, to = apart[i]?.place?.move ?? NOWHERE, way = toView(basis, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
    return [{ runs: lines.map((run) => Float64Array.from(run.flatMap((p) => { const { u, v } = at(p); return [u, v]; }))), way: { u: way.u, v: way.v } }];
  });
}

/** The lines on the paper at a place of the slider, around `middle`, where the finished view will stand. */
export function explodedPath(parts: ExplodeParts, amount: number, middle: FlatPoint, factor: number): string {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (const { runs, way } of parts) {
    for (const run of runs) {
      for (let i = 0; i < run.length; i += 2) {
        const u = run[i]! + way.u * amount, v = run[i + 1]! + way.v * amount;
        [minU, minV, maxU, maxV] = [Math.min(minU, u), Math.min(minV, v), Math.max(maxU, u), Math.max(maxV, v)];
      }
    }
  }
  const midU = (minU + maxU) / 2, midV = (minV + maxV) / 2, short = (n: number): string => n.toFixed(2);
  const out: string[] = [];
  for (const { runs, way } of parts) {
    for (const run of runs) {
      for (let i = 0; i < run.length; i += 2) out.push(`${i === 0 ? "M" : "L"}${short(middle.x + (run[i]! + way.u * amount - midU) * factor)} ${short(middle.y - (run[i + 1]! + way.v * amount - midV) * factor)}`);
    }
  }
  return out.join("");
}
