// What a click can take for the tools that count from an origin and for the pitch circle: corners of straight edges, round edges seen as circles, and upright or level
// edges, in the views that take dimensions. Pure functions; all places are in mm of paper.
import type { DrawingAnchor } from "../../../../document/types.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import { takesDimensions } from "../../../../drawing/view-basis.ts";
import { anchorOfEdge, bodyEdgeOf, cornersOf, edgeShape, measuredBy, type PaperEdge, type PickContext } from "../edit/sheet-geometry.ts";

export type TargetKind = "corner" | "circle" | "upright" | "level";

export interface Target extends FlatPoint {
  /** Says the same thing again after the sheet was drawn anew. */
  readonly key: string;
  readonly kind: TargetKind;
  readonly view: string;
  readonly anchor: DrawingAnchor;
  /** Of a circle: its radius on the paper. */
  readonly r?: number;
  /** Of an edge: its two ends. */
  readonly from?: FlatPoint;
  readonly to?: FlatPoint;
}

/** Two ends count as level or upright while they differ by less than this, in mm of paper. */
const STRAIGHT = 1e-3;

const round = (n: number): string => n.toFixed(2);

/** The targets of all views, a circle and a corner once each. */
export function pickTargets(context: PickContext): Target[] {
  const found = new Map<string, Target>();
  const add = (t: Omit<Target, "key">) => {
    const key = `${t.kind}:${t.view}:${round(t.x)}:${round(t.y)}${t.r === undefined ? "" : `:${round(t.r)}`}${t.to ? `:${round(t.to.x)}:${round(t.to.y)}` : ""}`;
    if (!found.has(key)) found.set(key, { ...t, key });
  };
  const usable = new Set(context.views.filter((v) => takesDimensions(v, context.views)).map((v) => v.id));
  for (const edge of context.edges) {
    if (!usable.has(edge.view) || edge.cut) continue;
    const shape = edgeShape(edge, bodyEdgeOf(edge, context)?.curve);
    const circle = edge.curves.find((c) => c.kind === "circle" || c.kind === "arc");
    if (shape === "circle" && circle && (circle.kind === "circle" || circle.kind === "arc")) {
      const anchor = anchorOfEdge(edge, context);
      if (anchor) add({ kind: "circle", view: edge.view, anchor, x: circle.center.x, y: circle.center.y, r: circle.radius });
      continue;
    }
    if (shape !== "straight") continue;
    addStraight(edge, context, add);
  }
  return [...found.values()];
}

function addStraight(edge: PaperEdge, context: PickContext, add: (t: Omit<Target, "key">) => void): void {
  const ends = edge.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])).sort((p, q) => (Math.abs(p.x - q.x) > 1e-6 ? p.x - q.x : p.y - q.y));
  if (ends.length < 2) return;
  const from = ends[0]!, to = ends.at(-1)!;
  const upright = Math.abs(from.x - to.x) < STRAIGHT, level = Math.abs(from.y - to.y) < STRAIGHT;
  const anchor = anchorOfEdge(edge, context);
  if (anchor && upright !== level) add({ kind: upright ? "upright" : "level", view: edge.view, anchor, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, from, to });
  if (edge.outline) return;
  // The corners the edge itself ends in, never one that only lies at the same place of the picture.
  const picked = measuredBy([edge], context), corners = cornersOf(edge, context);
  if (!("kind" in picked) || picked.a.kind !== "vertex" || picked.b?.kind !== "vertex" || !corners) return;
  add({ kind: "corner", view: edge.view, anchor: picked.a, x: from.x, y: from.y });
  add({ kind: "corner", view: edge.view, anchor: picked.b, x: to.x, y: to.y });
}

const toSegment = (p: FlatPoint, a: FlatPoint, b: FlatPoint): number => {
  const dx = b.x - a.x, dy = b.y - a.y, long = dx * dx + dy * dy;
  const share = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long));
  return Math.hypot(p.x - a.x - share * dx, p.y - a.y - share * dy);
};

/**
 * What a click at `p` takes among `targets`, or nothing: a corner within reach first, then the circle whose ring is nearest, then the smallest circle around the
 * point, last an edge within reach.
 */
export function targetAt(targets: readonly Target[], p: FlatPoint, reach: number): Target | undefined {
  const nearest = (list: readonly Target[], away: (t: Target) => number, most: number): Target | undefined => {
    let best: Target | undefined, at = most;
    for (const t of list) {
      const d = away(t);
      if (d <= at) [best, at] = [t, d];
    }
    return best;
  };
  const circles = targets.filter((t) => t.kind === "circle");
  return (
    nearest(targets.filter((t) => t.kind === "corner"), (t) => Math.hypot(t.x - p.x, t.y - p.y), reach) ??
    nearest(circles, (t) => Math.abs(Math.hypot(t.x - p.x, t.y - p.y) - t.r!), reach) ??
    nearest(circles.filter((t) => Math.hypot(t.x - p.x, t.y - p.y) <= t.r!), (t) => t.r!, Infinity) ??
    nearest(targets.filter((t) => t.from && t.to), (t) => toSegment(p, t.from!, t.to!), reach)
  );
}

/** What stands for the origin once it is complete: one place that has both directions, or an upright and a level edge. */
export const originDone = (origin: readonly Target[]): boolean => origin.length === 2 || (origin.length === 1 && (origin[0]!.kind === "corner" || origin[0]!.kind === "circle"));

/** The origin after a click on `target`: a corner or circle is the whole of it, an edge waits for one in the other direction. */
export function originWith(origin: readonly Target[], target: Target): readonly Target[] {
  if (target.kind === "corner" || target.kind === "circle") return [target];
  const first = origin[0];
  if (originDone(origin) || !first || first.kind === target.kind || first.view !== target.view) return [target];
  return [first, target];
}
