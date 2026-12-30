// Lines and the numbers of other dimensions: a line that runs through a number is interrupted around it, like the hatching, and a number that a tolerance has made larger
// looks for a clear spot along its own line. No dimension is moved for another one. Pure functions.
import { MAX_DRAWING_PAPER_MM } from "../engine/generated/protocol.ts";
import type { FlatCurve, FlatPoint } from "./curves.ts";
import { boxesOverlap, crossesBox, type DrawnDimension, type Segment, type TextSpot } from "./dimension.ts";
import { ARROW_LENGTH } from "./paper.ts";
import type { SceneBox } from "./types.ts";

/** Free between a text and the end of a line that makes way for it. */
const CLEAR = 0.6;
/** So much of a dimension line or a leader stays at an arrow whatever stands there, from the tip, and so much of an extension line on both sides of it. */
const KEPT_AT_ARROW = ARROW_LENGTH + 2;
const KEPT_ACROSS = 1.5;
/** A shorter piece would only be a blot. */
const LEAST_PIECE = 1;
/** How fine an arc is followed, in mm. */
const ARC_STEP = 0.1;

const grown = (b: SceneBox, by: number): SceneBox => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });
const inside = (b: SceneBox, p: FlatPoint): boolean => p.x > b.x && p.x < b.x + b.width && p.y > b.y && p.y < b.y + b.height;

/** The stretch of a line of this length inside a box, in mm from its first end. */
function stretchIn([p, q]: Segment, length: number, box: SceneBox): [number, number] {
  let from = 0, to = 1;
  for (const [start, delta, low, high] of [[p.x, q.x - p.x, box.x, box.x + box.width], [p.y, q.y - p.y, box.y, box.y + box.height]] as const) {
    if (Math.abs(delta) < 1e-12) continue;
    const a = (low - start) / delta, b = (high - start) / delta;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  return [from * length, to * length];
}

/** What is left of a line that makes way for the boxes it runs through. `tips`: of its arrows, `kept`: how much of the line stays around each of them. */
export function givesWay(line: Segment, boxes: readonly SceneBox[], tips: readonly FlatPoint[] = [], kept = 0): Segment[] {
  const crossed = boxes.filter((b) => crossesBox(line, b));
  if (!crossed.length) return [line];
  const [p, q] = line, length = Math.hypot(q.x - p.x, q.y - p.y);
  const way = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
  const stays = tips.flatMap((t): [number, number][] => {
    const on = (t.x - p.x) * way.x + (t.y - p.y) * way.y, off = Math.abs((t.x - p.x) * way.y - (t.y - p.y) * way.x);
    return off < 0.05 && on > -0.05 && on < length + 0.05 ? [[Math.max(0, on - kept), Math.min(length, on + kept)]] : [];
  });
  const gaps = crossed.map((b) => stretchIn(line, length, grown(b, CLEAR)));
  const open = (at: number): boolean => stays.some(([a, b]) => at >= a && at <= b) || !gaps.some(([a, b]) => at > a && at < b);
  const ends = [...new Set([0, length, ...[...gaps, ...stays].flat()])].filter((n) => n >= 0 && n <= length).sort((a, b) => a - b);
  const pieces: [number, number][] = [];
  ends.slice(1).forEach((to, i) => {
    const from = ends[i]!, last = pieces.at(-1);
    if (!open((from + to) / 2)) return;
    if (last && last[1] === from) last[1] = to;
    else pieces.push([from, to]);
  });
  const at = (n: number): FlatPoint => (n === 0 ? p : n === length ? q : { x: p.x + way.x * n, y: p.y + way.y * n });
  return pieces.filter(([from, to]) => to - from >= LEAST_PIECE || stays.some(([a, b]) => b > from && a < to)).map(([from, to]): Segment => [at(from), at(to)]);
}

/** The same for an arc that runs counter-clockwise for the eye, with its arrows at `tips`. */
function arcGivesWay(arc: Extract<FlatCurve, { kind: "arc" }>, boxes: readonly SceneBox[], tips: readonly FlatPoint[]): FlatCurve[] {
  const { center, radius } = arc, full = 2 * Math.PI;
  const near = boxes.filter((b) => boxesOverlap(b, { x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius }, 0));
  if (!near.length) return [arc];
  const angle = (p: FlatPoint) => Math.atan2(center.y - p.y, p.x - center.x);
  const start = angle(arc.start), sweep = (angle(arc.end) - start + 2 * full) % full || full;
  const count = Math.max(1, Math.ceil((sweep * radius) / ARC_STEP));
  const point = (i: number): FlatPoint => (i === 0 ? arc.start : i === count ? arc.end : { x: center.x + radius * Math.cos(start + (sweep * i) / count), y: center.y - radius * Math.sin(start + (sweep * i) / count) });
  const points = Array.from({ length: count + 1 }, (_, i) => point(i));
  const crossed = near.filter((b) => points.some((p) => inside(b, p))).map((b) => grown(b, CLEAR));
  if (!crossed.length) return [arc];
  const open = points.map((p) => tips.some((t) => Math.hypot(t.x - p.x, t.y - p.y) <= KEPT_AT_ARROW) || !crossed.some((b) => inside(b, p)));
  const pieces: FlatCurve[] = [];
  for (let i = 0; i <= count; i++) {
    if (!open[i]) continue;
    const from = i;
    while (i < count && open[i + 1]) i++;
    if (((i - from) * sweep * radius) / count >= LEAST_PIECE) pieces.push({ ...arc, start: points[from]!, end: points[i]! });
  }
  return pieces;
}

/** A dimension whose lines make way for the texts of others; the same one where none is in the way. Its number and its arrows stay as they are. */
export function makesWay(d: DrawnDimension, texts: readonly SceneBox[]): DrawnDimension {
  const near = texts.filter((b) => b !== d.textBox && boxesOverlap(b, d.bounds, 0));
  if (!near.length) return d;
  const tips = d.arrows.map((a) => a.tip);
  return {
    ...d,
    lines: d.lines.flatMap((l) => givesWay(l, near, tips, KEPT_AT_ARROW)),
    extensions: d.extensions.flatMap((l) => givesWay(l, near, tips, KEPT_ACROSS)),
    ...(d.curves ? { curves: d.curves.flatMap((c) => (c.kind === "arc" ? arcGivesWay(c, near, tips) : [c])) } : {}),
  };
}

// ------------------------------------------------------------------------------------------------ the spot of a number along its own line

/** What a number has to look out for. `others`: the other dimensions as they are without a tolerance, so that the tolerance of one never moves the number of another. */
export interface NumberRoom {
  readonly others: readonly DrawnDimension[];
  /** Whether no edge and no word is in the way. */
  readonly isFree: (box: SceneBox) => boolean;
  /** The views and the title block. */
  readonly blocked: readonly SceneBox[];
  readonly frame: SceneBox;
}

/** Which lines of other dimensions may run where the number goes and then make way for it. */
type Crossed = "none" | "extensions" | "lines";

/** What is asked of a spot one after the other, and how far beyond an end of the line it is looked for, in mm: the first spot that will do is taken. */
const ASKED: readonly (readonly [Crossed, number])[] = [["none", 10], ["extensions", 40], ["lines", 40]];

/** Whether a number may stand here: on no text, arrow, edge or view and on the sheet, with no more lines crossed than allowed. */
function mayStand(own: DrawnDimension, crossed: Crossed, { others, isFree, blocked, frame }: NumberRoom): boolean {
  const box = own.textBox;
  if (box.x < frame.x || box.y < frame.y || box.x + box.width > frame.x + frame.width || box.y + box.height > frame.y + frame.height) return false;
  if (!isFree(box) || blocked.some((b) => boxesOverlap(box, b, 0))) return false;
  return others.every((d) => {
    // Its own line, which reaches as far as its number, makes way for the others as well.
    if (own.lines.some((l) => crossesBox(l, d.textBox)) && (crossed !== "lines" || makesWay(own, [d.textBox]).lines.some((l) => crossesBox(l, d.textBox)))) return false;
    if (!boxesOverlap(d.bounds, box, CLEAR)) return true;
    if (boxesOverlap(d.textBox, box, CLEAR)) return false;
    if (crossed !== "lines" && d.lines.some((l) => crossesBox(l, box))) return false;
    if (crossed === "none" && d.extensions.some((l) => crossesBox(l, box))) return false;
    const given = makesWay(d, [box]);
    return ![...given.lines, ...given.extensions].some((l) => crossesBox(l, box));
  });
}

/**
 * The spot of a number along its own line where it stands clear, tried in a fixed order: the usual one, then between the arrows from the middle outwards, then beyond the ends.
 * `draw`: the dimension with its number at a spot, `end`: the end the user wants it at where it does not fit between the arrows. Undefined: the usual spot, also when
 * there is no clear one.
 */
export function clearSpot(draw: (spot?: TextSpot) => DrawnDimension, end: "a" | "b" | undefined, room: NumberRoom): TextSpot | undefined {
  const usual = draw(), { row, textBox } = usual, [a, b] = usual.arrows;
  if (!row || !a || !b) return undefined;
  const along = (p: FlatPoint) => (row.horizontal ? p.x : p.y);
  const [low, high] = [along(a.tip), along(b.tip)].sort((p, q) => p - q) as [number, number];
  const [from, size] = row.horizontal ? [textBox.x, textBox.width] : [textBox.y, textBox.height];
  const between = from >= low && from + size <= high;
  const play = between ? (high - low - size) / 2 - ARROW_LENGTH - 1 : 0;
  const ends = (["b", "a"] as const).filter((at) => between || !end || at === end);
  const steps = (reach: number): number[] => Array.from({ length: Math.max(0, Math.floor(reach)) }, (_, i) => i + 1);
  const beyond = (reach: number): TextSpot[] => [0, ...steps(reach)].flatMap((shift) => ends.map((at) => ({ end: at, shift })));
  // At a large scale the arrows can lie kilometres apart. Only the shifts that bring the number onto the sheet are tried, and never more than the largest paper is long.
  const [edge, length] = row.horizontal ? [room.frame.x, room.frame.width] : [room.frame.y, room.frame.height];
  const before = from - edge, behind = edge + length - from - size;
  const first = Math.max(1, Math.ceil(-Math.min(before, behind))), last = Math.min(play, Math.max(before, behind), first - 1 + MAX_DRAWING_PAPER_MM);
  const inside = steps(last - first + 1).flatMap((n): TextSpot[] => [{ shift: first - 1 + n }, { shift: 1 - first - n }]);
  for (const [crossed, reach] of ASKED) {
    if (mayStand(usual, crossed, room)) return undefined;
    const spot = [...inside, ...beyond(reach)].find((s) => mayStand(draw(s), crossed, room));
    if (spot) return spot;
  }
  return undefined;
}
