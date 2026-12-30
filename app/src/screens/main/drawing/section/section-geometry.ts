// Where a cutting line and the circle of a detail lie while they are drawn or dragged on the sheet: from a place on the paper to one in the view under it, which hole
// centres hold on to the pointer, and what a drag makes of a line. Only what is drawn or dragged snaps. Lengths in a view are mm of the model, u to the right and v
// up; places on the paper are mm with y down. Pure functions.
import { isPlainView, takesSections } from "../../../../document/drawings.ts";
import type { DrawingAnchor, DrawingBodyRef, DrawingCut, DrawingScale, DrawingView } from "../../../../document/types.ts";
import type { DrawingBox } from "../../../../engine/generated/protocol.ts";
import type { LetterRoom } from "../../../../drawing/detail.ts";
import type { PaperView } from "../../../../drawing/dimension.ts";
import type { ViewFrame } from "../../../../drawing/frames.ts";
import { SCALES, factorOf } from "../../../../drawing/paper.ts";
import { acrossOf, behindBend, cutLine, cutPoints, cutThrough, throughBox } from "../../../../drawing/section.ts";
import type { FlatPoint, MeasureText, SceneBox, SceneMark, SceneOwner, SheetScene, ShownBody } from "../../../../drawing/types.ts";
import type { ViewPoint } from "../../../../drawing/viewspace.ts";

const times = (a: ViewPoint, b: ViewPoint): number => a.u * b.u + a.v * b.v;
const SAME = 1e-6;

/** The centre of a hole, with the edge or face a line through it follows from then on. `only`: the hole is seen from the side, so this is a place on its axis, and the way across it. */
export interface HoleCentre extends ViewPoint {
  readonly anchor: DrawingAnchor;
  readonly only?: ViewPoint;
}

/** A point put down for the line. `held`: the hole centre it snapped to. */
export interface LinePoint extends ViewPoint {
  readonly held?: HoleCentre;
}

// ------------------------------------------------------------------------------------------------ from the paper into a view

/** The value `at` gives for a wanted result, where `at` never falls: also over the gap of a shortened view, where it jumps. */
function solve(at: (n: number) => number, wanted: number, around: number, factor: number): number {
  // The jump of a shortened view is never wider than its own size, so the first guess is off by at most that.
  let low = around, high = around;
  for (let step = 1 + Math.abs(at(around) - wanted) / factor; at(low) > wanted; step *= 2) low -= step;
  for (let step = 1 + Math.abs(at(around) - wanted) / factor; at(high) < wanted; step *= 2) high += step;
  for (let i = 0; i < 80; i++) {
    const middle = (low + high) / 2;
    if (at(middle) < wanted) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** The place in a view that is drawn at a place of the paper. */
export const viewPointAt = (paper: PaperView, p: FlatPoint): ViewPoint => ({
  u: solve((u) => paper.at(u, 0).x, p.x, 0, paper.factor),
  v: solve((v) => -paper.at(0, v).y, -p.y, 0, paper.factor),
});

/** The step lengths are rounded to, in mm of the model: a power of ten that is at most half a millimetre on the paper. */
export const gridOf = (factor: number): number => 10 ** Math.floor(Math.log10(0.5 / factor) + 1e-9);
export const roundTo = (n: number, grid: number): number => Number((Math.round(n / grid) * grid).toFixed(6)) + 0;

/** How far beside a view a line may begin, in mm of paper: there stand its dimensions. */
const BESIDE = 26;

const distanceTo = (box: SceneBox, p: FlatPoint): number =>
  Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.width), Math.max(box.y - p.y, 0, p.y - box.y - box.height));

/** The view a line or a circle that starts here belongs to; null: none that can have one is near enough. */
export function viewFor(what: "section" | "detail", scene: Pick<SheetScene, "views">, views: readonly DrawingView[], p: FlatPoint): string | null {
  let best: { id: string; away: number } | null = null;
  for (const view of views) {
    const box = scene.views.get(view.id);
    if (!box || view.off) continue;
    const away = distanceTo(box, p);
    if (away <= (what === "section" ? BESIDE : 2) && (!best || away < best.away)) best = { id: view.id, away };
  }
  const found = views.find((v) => v.id === best?.id);
  if (!found) return null;
  return (what === "section" ? takesSections(found.kind) : found.kind !== "detail") ? found.id : null;
}

export const refOf = (body: Pick<ShownBody, "body" | "path">): DrawingBodyRef => ({ body: body.body, ...(body.path.length > 0 ? { path: [...body.path] } : {}) });

const TURN = 2 * Math.PI;

/** Whether a hole says where a line has to run that is moved this way. */
const saysAcross = (c: HoleCentre, across: ViewPoint): boolean => !c.only || Math.abs(times(c.only, across)) > 1 - SAME;

/**
 * The centres of the holes and round parts a view shows: of a circle its centre, of one seen from the side the axis between its two outlines. A rounded corner has none,
 * nobody would look for its centre.
 */
export function holeCentres(frame: Pick<ViewFrame, "view" | "whole">, bodies: readonly ShownBody[]): HoleCentre[] {
  const found = new Map<string, HoleCentre>();
  const sides = new Map<string, { entry: number; name: string; n: ViewPoint; on: ViewPoint; low: number; high: number }>();
  for (const line of frame.whole?.lines ?? []) {
    const { curve, entry, name } = line;
    const body = bodies[entry];
    if (!body || (!line.visible && !frame.view.hidden)) continue;
    if (line.class === "outline" && curve.kind === "line") {
      const u = curve.end.x - curve.start.x, v = curve.end.y - curve.start.y, length = Math.hypot(u, v);
      if (length < SAME) continue;
      const known = sides.get(`${entry} ${name}`);
      const n = known?.n ?? { u: -v / length + 0, v: u / length + 0 };
      const at = curve.start.x * n.u + curve.start.y * n.v;
      sides.set(`${entry} ${name}`, { entry, name, n, on: { u: curve.start.x, v: curve.start.y }, low: Math.min(known?.low ?? at, at), high: Math.max(known?.high ?? at, at) });
    }
    if (line.class !== "sharp" || (curve.kind !== "circle" && curve.kind !== "arc")) continue;
    if (curve.kind === "arc") {
      const turned = Math.atan2(curve.end.y - curve.center.y, curve.end.x - curve.center.x) - Math.atan2(curve.start.y - curve.center.y, curve.start.x - curve.center.x);
      const sweep = (((curve.clockwise ? -turned : turned) % TURN) + TURN) % TURN;
      if (sweep < Math.PI + 0.01) continue;
    }
    const key = `${curve.center.x.toFixed(4)} ${curve.center.y.toFixed(4)}`;
    if (!found.has(key)) found.set(key, { u: curve.center.x, v: curve.center.y, anchor: { kind: "edge", at: refOf(body), edge: name } });
  }
  const axes = [...sides.values()].flatMap(({ entry, name, n, on, low, high }): HoleCentre[] => {
    if (high - low < SAME) return [];
    const by = (low + high) / 2 - times(on, n);
    return [{ u: on.u + n.u * by, v: on.v + n.v * by, only: n, anchor: { kind: "face", at: refOf(bodies[entry]!), face: name } }];
  });
  return [...found.values(), ...axes];
}

// ------------------------------------------------------------------------------------------------ drawing a line

/** What snaps, in mm of the model: `near` for hole centres, `level` for a line that is meant level or upright. */
export interface Reach {
  readonly near: number;
  readonly level: number;
  readonly grid: number;
}

const nearest = (centres: readonly HoleCentre[], away: (c: HoleCentre) => number, within: number): HoleCentre | undefined => {
  let best: HoleCentre | undefined, least = within;
  for (const c of centres) {
    const own = Math.abs(away(c));
    if (own <= least) [best, least] = [c, own];
  }
  return best;
};
/** The one a line that is moved across itself snaps to. */
const nearestAcross = (centres: readonly HoleCentre[], p: ViewPoint, across: ViewPoint, within: number): HoleCentre | undefined =>
  nearest(centres.filter((c) => saysAcross(c, across)), (c) => times({ u: c.u - p.u, v: c.v - p.v }, across), within);

const LEVEL: ViewPoint = { u: 0, v: 1 };
const UPRIGHT: ViewPoint = { u: 1, v: 0 };

/** Where the next point of a line goes for a place in the view: to the centre of a hole near it or in one height with it, level or upright, or simply there. */
export function linePointAt(points: readonly LinePoint[], p: ViewPoint, box: DrawingBox, centres: readonly HoleCentre[], reach: Reach): LinePoint {
  const at = { u: roundTo(p.u, reach.grid), v: roundTo(p.v, reach.grid) };
  const last = points.at(-1);
  const on = nearest(centres.filter((c) => !c.only), (c) => Math.hypot(c.u - p.u, c.v - p.v), reach.near);
  if (on && (!last || Math.hypot(on.u - last.u, on.v - last.v) > SAME)) return { u: on.u, v: on.v, held: on };
  if (points.length === 0 || !last) {
    // Beside the part the line starts in one height with a hole, above or below it in one line with it.
    const beside = p.u < box.minU || p.u > box.maxU, over = p.v < box.minV || p.v > box.maxV;
    const way = beside === over ? null : beside ? LEVEL : UPRIGHT;
    const held = way ? nearestAcross(centres, p, way, reach.near) : nearest(centres.filter((c) => c.only), (c) => times({ u: c.u - p.u, v: c.v - p.v }, c.only!), reach.near);
    if (!held) return at;
    if (way) return way === LEVEL ? { u: at.u, v: held.v, held } : { u: held.u, v: at.v, held };
    const only = held.only!, by = times({ u: held.u - p.u, v: held.v - p.v }, only);
    return { u: p.u + only.u * by, v: p.v + only.v * by, held };
  }
  const du = p.u - last.u, dv = p.v - last.v;
  if (points.length === 1) return Math.abs(dv) <= Math.abs(du) && Math.abs(dv) < reach.level ? { u: at.u, v: last.v } : Math.abs(du) < reach.level && Math.abs(du) < Math.abs(dv) ? { u: last.u, v: at.v } : at;
  // The line has its direction: a step stops at the height of a hole.
  const line = cutThrough(points, box);
  if (!line) return at;
  const across = acrossOf(line), step = times({ u: du, v: dv }, across);
  if (Math.abs(step) <= Math.abs(times({ u: du, v: dv }, line.along))) return p;
  const held = nearestAcross(centres, p, across, reach.near);
  const by = held ? times({ u: held.u - p.u, v: held.v - p.v }, across) : roundTo(step, reach.grid) - step;
  return { u: p.u + across.u * by, v: p.v + across.v * by, ...(held ? { held } : {}) };
}

/**
 * Where the point goes that turns a line off (`from` null) or the one it runs on to behind the bend: onto the centre of a hole, level or upright from the bend, or
 * to a round number. Unlike the next point of a stepped line it may lie in any direction.
 */
export function bendPointAt(from: ViewPoint | null, p: ViewPoint, centres: readonly HoleCentre[], reach: Reach): LinePoint {
  const on = nearest(centres.filter((c) => !c.only), (c) => Math.hypot(c.u - p.u, c.v - p.v), reach.near);
  if (on) return { u: on.u, v: on.v, held: on };
  const at = { u: roundTo(p.u, reach.grid), v: roundTo(p.v, reach.grid) };
  if (!from) return at;
  const du = Math.abs(p.u - from.u), dv = Math.abs(p.v - from.v);
  return dv <= du && dv < reach.level ? { u: at.u, v: from.v } : du < reach.level ? { u: from.u, v: at.v } : at;
}

/** Whether a line with a bend still runs across the view on both sides of it. */
export function bentCrosses(cut: DrawingCut, box: DrawingBox): boolean {
  const behind = behindBend(cut);
  if (!behind) return false;
  return throughBox(box, behind.at, { u: -cut.along.u, v: -cut.along.v }) !== null && throughBox(box, behind.at, behind.along) !== null;
}

/** Where the line turns off, in the view it lies on. */
export function cornerOf(cut: DrawingCut): ViewPoint {
  const across = acrossOf(cut), at = cut.legs[0]!.at, on = cut.bend?.at ?? 0;
  return { u: cut.along.u * on + across.u * at, v: cut.along.v * on + across.v * at };
}

/** Whether a line cuts anything of what the view shows. */
export function crosses(cut: DrawingCut, box: DrawingBox): boolean {
  const across = acrossOf(cut);
  const reach = [box.minU, box.maxU].flatMap((u) => [box.minV, box.maxV].map((v) => times({ u, v }, across)));
  return cut.legs.some((l) => l.at > Math.min(...reach) && l.at < Math.max(...reach));
}

/** The pieces that run through the centre of a hole a point snapped to: they follow it. */
export function holdsOfPoints(cut: DrawingCut, points: readonly LinePoint[]): { leg: number; to: DrawingAnchor }[] {
  const across = acrossOf(cut);
  return cut.legs.flatMap((leg, i) => {
    const held = points.find((p) => p.held && saysAcross(p.held, across) && Math.abs(times(p.held, across) - leg.at) < SAME)?.held;
    return held ? [{ leg: i, to: held.anchor }] : [];
  });
}

/** The line as it stands while it is drawn: its arrow and its letter only at the start, for the other end is still open. */
export function openLine(owner: SceneOwner, paper: PaperView, box: DrawingBox, cut: DrawingCut, letter: string, measure: MeasureText, room?: LetterRoom): { marks: readonly SceneMark[]; start: FlatPoint | undefined } {
  const { marks, points } = cutLine(owner, paper, box, cut, letter, measure, room);
  // cutLine gives the chain line, the wide first and last end, the corners, then arrow, tip and letter of the start and the same of the end.
  return { marks: marks.filter((_, i) => i !== 2 && i < marks.length - 3), start: points[0] };
}

// ------------------------------------------------------------------------------------------------ changing a line

/** The line where it lies now, hanging on nothing: what a preview draws. */
export const loose = ({ bend, ...cut }: DrawingCut): DrawingCut => ({
  ...cut,
  legs: cut.legs.map(({ at, to }) => ({ at, ...(to === undefined ? {} : { to }) })),
  ...(bend ? { bend: { at: bend.at, to: bend.to, ...(bend.end === undefined ? {} : { end: bend.end }) } } : {}),
});

export interface Moved {
  readonly at: number;
  readonly held?: HoleCentre;
}

/** Where a piece goes that is dragged by this much, in mm of paper: onto the centre of a hole, or to a round number. */
export function draggedPiece(cut: DrawingCut, piece: number, delta: FlatPoint, factor: number, centres: readonly HoleCentre[], reach: Reach): Moved {
  const across = acrossOf(cut), old = cut.legs[piece]!.at;
  const at = old + times({ u: delta.x / factor, v: -delta.y / factor }, across);
  const held = nearestAcross(centres, { u: across.u * at, v: across.v * at }, across, reach.near);
  return held ? { at: times(held, across), held } : { at: Math.abs(at - old) < SAME ? old : roundTo(at, reach.grid) };
}

export const withPiece = (cut: DrawingCut, piece: number, at: number): DrawingCut => ({ ...loose(cut), legs: loose(cut).legs.map((l, i) => (i === piece ? { ...l, at } : l)) });

/** The ends of the pieces when the step behind piece `step` is moved by this much; it stays between the steps beside it and inside of the part. */
export function draggedSteps(cut: DrawingCut, step: number, delta: FlatPoint, factor: number, box: DrawingBox): number[] {
  const { along, legs } = cut, grid = gridOf(factor), steps = legs.slice(0, -1).map((l) => l.to!);
  const corners = [box.minU, box.maxU].flatMap((u) => [box.minV, box.maxV].map((v) => times({ u, v }, along)));
  const low = (steps[step - 1] ?? cut.start ?? Math.min(...corners)) + grid, high = (steps[step + 1] ?? cut.end ?? Math.max(...corners)) - grid;
  const to = roundTo(steps[step]! + times({ u: delta.x / factor, v: -delta.y / factor }, along), grid);
  return low > high ? steps : steps.map((s, i) => (i === step ? Math.min(high, Math.max(low, to)) : s));
}

export const withSteps = (cut: DrawingCut, steps: readonly number[]): DrawingCut => ({ ...loose(cut), legs: loose(cut).legs.map((l, i) => (i < steps.length ? { ...l, to: steps[i]! } : l)) });

/** Which piece a new step is made in, and where along the line; null: too near to an end or a step. */
export function stepPlace(cut: DrawingCut, p: ViewPoint, box: DrawingBox, grid: number): { piece: number; on: number } | null {
  const on = roundTo(times(p, cut.along), grid);
  const found = cut.legs.findIndex((l) => l.to === undefined || on < l.to);
  const piece = found < 0 ? cut.legs.length - 1 : found;
  const corners = [box.minU, box.maxU].flatMap((u) => [box.minV, box.maxV].map((v) => times({ u, v }, cut.along)));
  const low = cut.legs[piece - 1]?.to ?? cut.start ?? Math.min(...corners), high = cut.legs[piece]!.to ?? cut.end ?? Math.max(...corners);
  return on > low + SAME && on < high - SAME ? { piece, on } : null;
}

/** The line with one more step: behind `on` this piece goes on at `at`. */
export function withStep(cut: DrawingCut, place: { readonly piece: number; readonly on: number }, at: number): DrawingCut {
  const free = loose(cut);
  return { ...free, legs: free.legs.flatMap((l, i) => (i === place.piece ? [{ at: l.at, to: place.on }, { ...l, at }] : [l])) };
}

/** The corners of a line, as points that draw it again. */
export const pointsOf = (cut: DrawingCut, box: DrawingBox, factor: number): ViewPoint[] => cutPoints(cut, box, factor);

// ------------------------------------------------------------------------------------------------ details

/** The smallest circle, in mm of paper on the view it lies on. */
export const LEAST_CIRCLE = 2;

/** The scales a detail can have: from that of the sheet on. */
export function detailScales(sheet: DrawingScale, now: DrawingScale): DrawingScale[] {
  const all = [{ paper: 50, model: 1 }, { paper: 20, model: 1 }, ...SCALES].filter((s) => factorOf(s) >= factorOf(sheet) - 1e-9);
  return all.some((s) => Math.abs(factorOf(s) - factorOf(now)) < 1e-9) ? all : [...all, now].sort((a, b) => factorOf(b) - factorOf(a));
}

/** A place for the middle of a view of this size inside of the frame of the sheet, as near to the pointer as it goes. */
export function placeInside(p: FlatPoint, size: { readonly width: number; readonly height: number }, frame: SceneBox): FlatPoint {
  const keep = (at: number, half: number, low: number, length: number): number => (2 * half >= length ? low + length / 2 : Math.min(low + length - half, Math.max(low + half, at)));
  const round = (n: number) => Math.round(n * 10) / 10;
  return { x: round(keep(p.x, size.width / 2, frame.x, frame.width)), y: round(keep(p.y, size.height / 2, frame.y, frame.height)) };
}

/** Where the keyboard starts: a little beside the view a line is drawn through most, or in the middle of the first view for a circle. */
export function firstPointer(what: "section" | "detail", scene: Pick<SheetScene, "views" | "width" | "height">, views: readonly DrawingView[]): FlatPoint {
  const usable = views.filter((v) => !v.off && isPlainView(v) && takesSections(v.kind) && scene.views.has(v.id));
  const box = scene.views.get((usable.find((v) => v.kind === "top") ?? usable[0])?.id ?? "");
  if (!box) return { x: scene.width / 2, y: scene.height / 2 };
  return { x: what === "section" ? box.x - 3 : box.x + box.width / 2, y: box.y + box.height / 2 };
}
