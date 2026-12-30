// Centre marks: a chain-line cross on every full circle that is seen face-on, and a centre line along every hole and round pin that is seen from the side. Both follow
// from the exact curves the view draws, so nothing is marked that is not there. Pure functions.
import type { DrawingFactsResult } from "../engine/generated/protocol.ts";
import type { FlatPoint } from "./curves.ts";
import type { PaperView, Segment } from "./dimension.ts";
import { lineCurve, stroke } from "./marks.ts";
import { EXTENSION_GAP } from "./paper.ts";
import { LINE_WIDTHS, type SceneBox, type SceneOwner, type SceneStroke } from "./types.ts";
import { axisInView, toView, type ViewBasis } from "./viewspace.ts";

/** A straight piece of a centre line on the paper: horizontal at the height `at`, or upright at that distance from the left. */
export interface Run {
  readonly horizontal: boolean;
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

type Span = readonly [number, number];

/** A circle with a smaller radius on the paper than this gets no mark: it would only be a blot. */
const LEAST_RADIUS = 0.75;
/** The lines end this far outside the circle, where an extension line to the centre would start. */
const OVER = EXTENSION_GAP;
/** Below this length a line is drawn full: there is no room for a chain. */
const LEAST_CHAIN = 11;
const GAP = 0.7;
const DOT = 0.4;
const LONG = 7;
/** A centre line stops this far before a text. */
const TEXT_CLEAR = 0.6;
const LEAST_PIECE = 1;

/** The two lines of a cross around a circle on the paper. */
export function crossRuns(centre: FlatPoint, radius: number): Run[] {
  if (radius < LEAST_RADIUS) return [];
  const reach = radius + OVER;
  return [
    { horizontal: true, at: centre.y, from: centre.x - reach, to: centre.x + reach },
    { horizontal: false, at: centre.x, from: centre.y - reach, to: centre.y + reach },
  ];
}

export const runSegment = (r: Run): Segment =>
  r.horizontal ? [{ x: r.from, y: r.at }, { x: r.to, y: r.at }] : [{ x: r.at, y: r.from }, { x: r.at, y: r.to }];

function union(spans: readonly Span[]): Span[] {
  const out: [number, number][] = [];
  for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1e-6) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** What is left of a span after the holes are taken out of it. */
function without(span: Span, holes: readonly Span[]): Span[] {
  const out: Span[] = [];
  let from = span[0];
  for (const [a, b] of union(holes)) {
    if (b <= from || a >= span[1]) continue;
    if (a > from) out.push([from, a]);
    from = b;
  }
  if (span[1] > from) out.push([from, span[1]]);
  return out;
}

/** The angle of a point around a centre as the eye sees it: counter-clockwise from the right. */
const angle = (centre: FlatPoint, p: FlatPoint): number => Math.atan2(centre.y - p.y, p.x - centre.x);
const TURN = 2 * Math.PI;

/** The circles of which the drawn curves show the whole round, in one piece or in several; of circles around one centre the largest. */
function fullCircles(strokes: readonly SceneStroke[]): { centre: FlatPoint; radius: number }[] {
  const circles = new Map<string, { centre: FlatPoint; radius: number; spans: Span[] }>();
  const q = (n: number) => Math.round(n * 100);
  for (const s of strokes) {
    for (const c of s.curves) {
      if (c.kind !== "circle" && c.kind !== "arc") continue;
      const key = `${q(c.center.x)} ${q(c.center.y)} ${q(c.radius)}`;
      let found = circles.get(key);
      if (!found) circles.set(key, (found = { centre: c.center, radius: c.radius, spans: [] }));
      if (c.kind === "circle") {
        found.spans.push([0, TURN]);
        continue;
      }
      // An arc is taken counter-clockwise from its first end; a clockwise one from its other end.
      const [first, last] = c.clockwise ? [c.end, c.start] : [c.start, c.end];
      const from = (angle(c.center, first) + TURN) % TURN;
      const sweep = (angle(c.center, last) - angle(c.center, first) + 2 * TURN) % TURN || TURN;
      found.spans.push([from, Math.min(TURN, from + sweep)]);
      if (from + sweep > TURN) found.spans.push([0, from + sweep - TURN]);
    }
  }
  const largest = new Map<string, { centre: FlatPoint; radius: number }>();
  for (const { centre, radius, spans } of circles.values()) {
    const covered = union(spans).reduce((sum, [a, b]) => sum + b - a, 0);
    const key = `${q(centre.x)} ${q(centre.y)}`;
    if (covered < TURN - 0.02 || radius <= (largest.get(key)?.radius ?? 0)) continue;
    largest.set(key, { centre, radius });
  }
  return [...largest.values()];
}

/**
 * The centre lines of the holes and round pins whose axis lies in the view. One is drawn only where the view shows both straight sides of it, so a hole that is hidden
 * with the hidden edges switched off, or one that is cut open, gets none.
 */
function sideRuns(rounds: DrawingFactsResult["rounds"], basis: ViewBasis, paper: PaperView, strokes: readonly SceneStroke[]): Run[] {
  const sides = strokes.flatMap((s) =>
    s.curves.flatMap((c): Run[] => {
      if (c.kind !== "line") return [];
      const horizontal = Math.abs(c.start.y - c.end.y) < 0.02, upright = Math.abs(c.start.x - c.end.x) < 0.02;
      if (horizontal === upright) return [];
      const [a, b] = horizontal ? [c.start.x, c.end.x] : [c.start.y, c.end.y];
      return [{ horizontal, at: horizontal ? c.start.y : c.start.x, from: Math.min(a, b), to: Math.max(a, b) }];
    }),
  );
  return rounds.flatMap((round): Run[] => {
    const at = axisInView(basis, round.axis);
    const radius = round.radius * paper.factor;
    if (!at || at.dir === "w" || radius < LEAST_RADIUS) return [];
    const a = toView(basis, round.center), b = toView(basis, { ...round.center, [round.axis]: round.center[round.axis] + round.length });
    const p = paper.at(a.u, a.v), q = paper.at(b.u, b.v);
    const horizontal = at.dir === "u";
    const [from, to] = horizontal ? [Math.min(p.x, q.x), Math.max(p.x, q.x)] : [Math.min(p.y, q.y), Math.max(p.y, q.y)];
    const middle = horizontal ? p.y : p.x;
    if (to - from < 0.5) return [];
    const shows = (offset: number): boolean => {
      const spans = sides.filter((s) => s.horizontal === horizontal && Math.abs(s.at - middle - offset) < 0.05).map((s): Span => [s.from, s.to]);
      return without([from, to], spans).reduce((sum, [c, d]) => sum + d - c, 0) <= 0.15;
    };
    return shows(-radius) && shows(radius) ? [{ horizontal, at: middle, from: from - OVER, to: to + OVER }] : [];
  });
}

/** Pieces that lie along each other become one. */
function merge(runs: readonly Run[]): Run[] {
  const lines = new Map<string, Run[]>();
  for (const r of runs) {
    const key = `${r.horizontal ? "h" : "v"} ${Math.round(r.at * 20)}`;
    (lines.get(key) ?? lines.set(key, []).get(key)!).push(r);
  }
  return [...lines.values()].flatMap((line) => union(line.map((r): Span => [r.from, r.to])).map(([from, to]) => ({ horizontal: line[0]!.horizontal, at: line[0]!.at, from, to })));
}

/** The centre lines of one view from what it draws (`strokes`) and, for a drawing of one body, from its holes and pins. */
export function centreRuns(basis: ViewBasis, paper: PaperView, strokes: readonly SceneStroke[], rounds: DrawingFactsResult["rounds"]): Run[] {
  return merge([...fullCircles(strokes).flatMap((c) => crossRuns(c.centre, c.radius)), ...sideRuns(rounds, basis, paper, strokes)]);
}

/** The centre lines interrupted where a text (or the circle of a number) stands. */
export function clearOf(runs: readonly Run[], boxes: readonly SceneBox[]): Run[] {
  return runs.flatMap((r) => {
    const holes: Span[] = [];
    for (const b of boxes) {
      const [across, size, along, length] = r.horizontal ? [b.y, b.height, b.x, b.width] : [b.x, b.width, b.y, b.height];
      if (r.at > across - TEXT_CLEAR && r.at < across + size + TEXT_CLEAR) holes.push([along - TEXT_CLEAR, along + length + TEXT_CLEAR]);
    }
    return without([r.from, r.to], holes)
      .filter(([from, to]) => to - from >= LEAST_PIECE)
      .map(([from, to]) => ({ ...r, from, to }));
  });
}

/** An extension line starts where a centre line that lies on it ends: the two are one line, never one over the other. */
export function trimToRuns([p, q]: Segment, runs: readonly Run[]): Segment[] {
  const horizontal = Math.abs(p.y - q.y) < 1e-6;
  if (!horizontal && Math.abs(p.x - q.x) >= 1e-6) return [[p, q]];
  const at = horizontal ? p.y : p.x;
  const [a, b] = horizontal ? [p.x, q.x] : [p.y, q.y];
  const covered = runs.filter((r) => r.horizontal === horizontal && Math.abs(r.at - at) < 0.3).map((r): Span => [r.from, r.to]);
  if (!covered.length) return [[p, q]];
  return without([Math.min(a, b), Math.max(a, b)], covered)
    .filter(([from, to]) => to - from > 0.2)
    .map(([from, to]) => runSegment({ horizontal, at, from, to }));
}

/**
 * Long dash, gap, dot, gap, so that the line begins and ends with a long dash and has one in its middle, where the lines of a cross meet. Undefined: too short for a
 * chain.
 */
export function chainDash(length: number): number[] | undefined {
  if (length < LEAST_CHAIN) return undefined;
  const between = 2 * GAP + DOT;
  const periods = Math.max(2, 2 * Math.round((length - LONG) / (2 * (LONG + between))));
  const long = Math.round(((length - periods * between) / (periods + 1)) * 1000) / 1000;
  return [long, GAP, DOT, GAP];
}

export function centreStrokes(owner: SceneOwner, runs: readonly Run[]): SceneStroke[] {
  return runs.map((r) => {
    const [p, q] = runSegment(r);
    return stroke(owner, [lineCurve(p.x, p.y, q.x, q.y)], LINE_WIDTHS.thin, chainDash(r.to - r.from));
  });
}
