// What a sketch on a view is tied to: which edges and corners of the view it can hold on to, where each of them lies in the picture, and what has become of them since the
// sketch was solved last. An edge is the one that was chosen or it is lost: another one near it never takes its place. Pure functions.
import type { DrawingAnchor, DrawingSheetSketch, DrawingSketchAnchor, DrawingSketchPlace, DrawingSketchRef, DrawingView, DrawingViewPoint, SketchData } from "../../document/types.ts";
import { MAX_PROJECTED_REACH_MM, type BodyEdge, type DrawingAnchorResult, type DrawingShape } from "../../engine/generated/protocol.ts";
import type { BodyView } from "../../model/editors.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import type { FlatCurve, FlatPoint } from "../curves.ts";
import type { PaperView } from "../dimension.ts";
import { CHANGED_FROM_MM, type SceneMark, type ShownBody } from "../types.ts";
import { basisOfView, motherOf } from "../view-basis.ts";
import { toView, type ViewBasis } from "../viewspace.ts";
import { canCarrySketch } from "./sheet-sketch.ts";

/** A line or an arc shorter than this in the picture is seen as a point, and an axis that leans more than this makes an ellipse. */
const SAME = 1e-6;

/**
 * Where an edge or a corner lies in the picture of a view. Null for what a sketch cannot hold on to exactly: a line seen from its end, a circle that is not seen as one, any
 * other curve. An arc runs counter-clockwise in the picture, whichever way it is seen.
 */
export function placeOfShape(basis: ViewBasis, shape: DrawingShape): DrawingSketchPlace | null {
  const at = (p: Parameters<typeof toView>[1]): DrawingViewPoint => {
    const { u, v } = toView(basis, p);
    return { u, v };
  };
  const reachable = (...points: DrawingViewPoint[]): boolean => points.every((p) => Math.max(Math.abs(p.u), Math.abs(p.v)) <= MAX_PROJECTED_REACH_MM);
  if (shape.kind === "point") {
    const point = at(shape.at);
    return reachable(point) ? { kind: "point", at: point } : null;
  }
  if (shape.kind === "line") {
    const a = at(shape.start), b = at(shape.end);
    return reachable(a, b) && Math.hypot(b.u - a.u, b.v - a.v) > SAME ? { kind: "line", a, b } : null;
  }
  if (shape.kind !== "circle") return null;
  const centre = at(shape.center), towards = toView(basis, shape.axis).w;
  if (Math.abs(Math.abs(towards) - 1) > SAME || !(shape.radius > SAME) || shape.radius > MAX_PROJECTED_REACH_MM || !reachable(centre)) return null;
  if (!shape.start || !shape.end) return { kind: "circle", centre, radius: shape.radius };
  const [start, end] = towards > 0 ? [at(shape.start), at(shape.end)] : [at(shape.end), at(shape.start)];
  return reachable(start, end) ? { kind: "arc", centre, start, end } : null;
}

const apart = (a: DrawingViewPoint, b: DrawingViewPoint): number => Math.hypot(a.u - b.u, a.v - b.v);

/** The measured place with the ends of a line in the order they had: an angle to the line is counted from the direction it has. */
function inOrder(now: DrawingSketchPlace, was: DrawingSketchPlace): DrawingSketchPlace {
  if (now.kind !== "line" || was.kind !== "line") return now;
  const along = (now.b.u - now.a.u) * (was.b.u - was.a.u) + (now.b.v - now.a.v) * (was.b.v - was.a.v);
  return along < 0 ? { kind: "line", a: now.b, b: now.a } : now;
}

/** Whether a place is where it was, but for noise. Two of different forms never are. */
export function samePlace(a: DrawingSketchPlace, b: DrawingSketchPlace): boolean {
  const near = (...pairs: [DrawingViewPoint, DrawingViewPoint][]): boolean => pairs.every(([p, q]) => apart(p, q) <= CHANGED_FROM_MM);
  if (a.kind === "point" && b.kind === "point") return near([a.at, b.at]);
  if (a.kind === "line" && b.kind === "line") return near([a.a, b.a], [a.b, b.b]);
  if (a.kind === "circle" && b.kind === "circle") return near([a.centre, b.centre]) && Math.abs(a.radius - b.radius) <= CHANGED_FROM_MM;
  return a.kind === "arc" && b.kind === "arc" && near([a.centre, b.centre], [a.start, b.start], [a.end, b.end]);
}

/** What the references of a sketch are now. `moved`: at least one lies elsewhere than when the sketch was stored. */
export interface FollowedSketch {
  readonly state: "same" | "moved" | "lost" | "unknown";
  readonly refs: readonly DrawingSketchRef[];
  readonly gone: ReadonlySet<string>;
}

/** The references of a sketch as the engine measures them now, seen in the direction of its view. `answers`: in the order of the refs. */
export function followRefs(refs: readonly DrawingSketchRef[], basis: ViewBasis, answers: readonly DrawingAnchorResult[]): FollowedSketch {
  const gone = new Set<string>();
  let state: FollowedSketch["state"] = "same";
  const now = refs.map((r, i): DrawingSketchRef => {
    const answer = answers[i]!, place = answer.state === "ok" ? placeOfShape(basis, answer.shape) : null;
    // A circle that became an arc is another thing to hold on to: its constraints may not go with it.
    if (!place || place.kind !== r.was.kind) {
      gone.add(r.id);
      if (state !== "lost") state = answer.state === "notBuilt" ? "unknown" : "lost";
      return r;
    }
    const was = inOrder(place, r.was);
    if (samePlace(was, r.was)) return r;
    if (state === "same") state = "moved";
    return { ...r, was };
  });
  return { state, refs: now, gone };
}

/** How a view looks at the model for the sketch on it. Null: the view is off, gone or cannot carry one. */
export function basisForSketch(x: Pick<DrawingSheetSketch, "view">, views: readonly DrawingView[]): { view: DrawingView; basis: ViewBasis } | null {
  const view = x.view === undefined ? undefined : views.find((v) => v.id === x.view);
  const basis = view && !view.off && canCarrySketch(view, views).ok ? basisOfView(view, views) : null;
  return view && basis ? { view, basis } : null;
}

/** The auxiliary view that gives a view its direction: itself, or the one a detail is taken from. */
export function facingViewOf(view: DrawingView, views: readonly DrawingView[]): DrawingView | undefined {
  const of = view.kind === "detail" ? motherOf(view, views) : view;
  return of?.facing ? of : undefined;
}

/** A short name for a sketch: the document never changes one in place. */
const names = new WeakMap<SketchData, number>();
let named = 0;

/** The key of a solved sketch: this sketch with its edges at these places, whatever else changed. */
export function solveKey(sketch: SketchData, refs: readonly DrawingSketchRef[]): string {
  let name = names.get(sketch);
  if (name === undefined) names.set(sketch, (name = ++named));
  return `sketch|${name}|${JSON.stringify(refs.map((r) => [r.id, r.was]))}`;
}

/** The solved sketch, or the stored one itself when solving moved nothing of it but for noise. */
export function unlessMoved(stored: SketchData, solved: SketchData): SketchData {
  const near = stored.points.every((p, i) => Math.hypot(p.x - solved.points[i]!.x, p.y - solved.points[i]!.y) <= CHANGED_FROM_MM) && stored.circles.every((c, i) => Math.abs(c.radius - solved.circles[i]!.radius) <= CHANGED_FROM_MM);
  return near ? stored : solved;
}

// ------------------------------------------------------------------------------------------------ what can be tied to

/** An edge the view draws, or a corner one ends in, with the drawn curves it belongs to. */
export interface OfferedRef {
  readonly anchor: DrawingSketchAnchor;
  readonly curves: readonly FlatCurve[];
}

/** The two corners of the body an edge ends in. */
function cornersOf(body: Pick<BodyView, "vertices" | "mesh">, edge: BodyEdge | undefined): string[] {
  const points = body.mesh.edgePoints;
  if (!edge || !body.vertices || edge.pointCount < 2) return [];
  return [edge.pointStart, edge.pointStart + edge.pointCount - 1].flatMap((i) => {
    const [x, y, z] = [points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!];
    // The points of the edges are single precision: as close as that allows.
    const near = Math.max(1e-3, Math.hypot(x, y, z) * 1e-6);
    const corner = body.vertices!.find((v) => Math.hypot(v.point.x - x, v.point.y - y, v.point.z - z) <= near);
    return corner ? [corner.refName ?? corner.name] : [];
  });
}

/**
 * The edges of the model that a view draws in full lines, and the corners they end in, each once. Outlines of round faces, the borders of cut faces and dashed lines are
 * nothing a sketch can hold on to.
 */
export function offeredRefs(marks: readonly SceneMark[], view: string, shown: readonly ShownBody[], bodies: readonly BodyView[]): OfferedRef[] {
  const found = new Map<string, { anchor: DrawingSketchAnchor; curves: FlatCurve[] }>();
  const add = (anchor: DrawingSketchAnchor, curves: readonly FlatCurve[]): void => {
    const key = JSON.stringify(anchor), own = found.get(key);
    if (own) own.curves.push(...curves);
    else found.set(key, { anchor, curves: [...curves] });
  };
  const byId = new Map(bodies.map((b) => [b.id, b]));
  for (const mark of marks) {
    const { owner } = mark;
    if (mark.kind !== "stroke" || mark.dash !== undefined || owner.kind !== "line" || owner.view !== view || owner.outline || owner.cut || owner.broken) continue;
    const at = shown[owner.entry];
    if (!at) continue;
    const edge = byId.get(at.body)?.edges.find((e) => isNamedBy(e, owner.name));
    add({ kind: "edge", at: { body: at.body, ...(at.path.length ? { path: [...at.path] } : {}) }, edge: edge?.refName ?? owner.name }, mark.curves);
  }
  for (const { anchor, curves } of [...found.values()]) {
    const body = byId.get(anchor.at.body);
    if (anchor.kind === "edge" && body) for (const vertex of cornersOf(body, body.edges.find((e) => isNamedBy(e, anchor.edge)))) add({ kind: "vertex", at: anchor.at, vertex }, curves);
  }
  return [...found.values()];
}

/** How far the drawn end of a line may lie from a corner that is seen, in mm of paper. */
const AT_END = 0.05;

/**
 * The offered edges and corners with their places in the picture and names no reference of the sketch has yet. What cannot be held on to exactly is left out, and so is a
 * corner no drawn line ends in: something hides it, or a section cut it away.
 */
export function namedRefs(offered: readonly OfferedRef[], answers: readonly DrawingAnchorResult[], basis: ViewBasis, paper: PaperView, stored: readonly DrawingSketchRef[]): DrawingSketchRef[] {
  const known = new Set(stored.map((r) => JSON.stringify(r.anchor)));
  let n = stored.reduce((most, r) => Math.max(most, Number(/([0-9]+)$/.exec(r.id)?.[1] ?? 0)), 0);
  return offered.flatMap(({ anchor, curves }, i): DrawingSketchRef[] => {
    const answer = answers[i]!, was = answer.state === "ok" ? placeOfShape(basis, answer.shape) : null;
    if (!was || known.has(JSON.stringify(anchor))) return [];
    if (was.kind === "point") {
      const at = paper.at(was.at.u, was.at.v), near = (p: FlatPoint): boolean => Math.hypot(p.x - at.x, p.y - at.y) <= AT_END;
      if (!curves.some((c) => "start" in c && (near(c.start) || near(c.end)))) return [];
    }
    if ((was.kind === "point") !== (anchor.kind === "vertex")) return [];
    return [{ id: `@${anchor.kind}:r${++n}`, anchor, was }];
  });
}

/** The anchors of the sketches of a sheet that are drawn on a view: only those are asked for. */
export const sketchAnchors = (sketches: readonly DrawingSheetSketch[] | undefined, views: readonly DrawingView[]): DrawingAnchor[] =>
  (sketches ?? []).flatMap((x) => (x.refs && basisForSketch(x, views) ? x.refs.map((r) => r.anchor) : []));
