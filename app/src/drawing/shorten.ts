// A shortened view: the middle of a long part is left out between two break lines and the ends are moved together. Pieces of the middle can stay, then something is left
// out at several places. Only the finished flat lines are cut and moved; the model stays whole, and every dimension is measured on it and keeps its true length. Pure
// functions.
import type { DrawingShorten } from "../document/types.ts";
import type { DrawingBox } from "../engine/generated/protocol.ts";
import { clipCurve, pointsAlong } from "./clip.ts";
import { placeCurve, type FlatCurve, type FlatPoint, type ViewLine, type ViewLines } from "./curves.ts";
import { changeLines } from "./detail.ts";
import { paperView, type PaperView } from "./dimension.ts";
import type { KeptStretch } from "./hatch.ts";
import { lineCurve, stroke } from "./marks.ts";
import { PdfError } from "./pdf/syntax.ts";
import type { SceneMark, SceneOwner } from "./types.ts";
import type { ViewPoint } from "./viewspace.ts";

/** Between the two break lines, in mm of paper. */
export const BREAK_GAP = 3;
/** How far a break line runs out over the view, in mm: it ends below the name of the view. */
const BREAK_OVER = 1;
/** Its zigzag: how long and how far to each side, in mm; `BREAK_ROOM`: with a little straight line before and behind it. */
const ZIGZAG_LONG = 3;
const ZIGZAG_WIDE = 1.1;
const BREAK_ROOM = ZIGZAG_LONG + 1;

/** A stretch of the part that is shown, in mm of the model, and how far it is moved towards the low end. */
export interface Piece {
  readonly low: number;
  readonly high: number;
  readonly move: number;
}

/** Where a view is broken, in mm of the model along the shortened direction of its picture. */
export interface Break {
  readonly axis: "x" | "y";
  /** The first and the last break line on the part: what lies between them is left out, but for the pieces `between`. */
  readonly low: number;
  readonly high: number;
  /** How far everything beyond `high` is moved towards `low`. */
  readonly move: number;
  /** What stays of the middle, from low to high; absent when nothing does. Two lines and a gap stand on both sides of each. */
  readonly between?: readonly Piece[];
}

/** Two places nearer than this, in mm of the model, are one. */
const SAME = 1e-6;

/**
 * Where a view with this outline is broken at this scale, or why it is shown whole. nothing: the picture would not get shorter. overlap: after a change of the part two of
 * the stretches that stay lie over each other, and nobody can say which of them was meant.
 */
function broken(shorten: DrawingShorten, box: DrawingBox, factor: number): Break | "nothing" | "overlap" {
  const axis = shorten.axis === "horizontal" ? "x" : "y";
  const [from, to] = axis === "x" ? [box.minU, box.maxU] : [box.minV, box.maxV];
  const low = from + shorten.low, high = to - shorten.high, gap = BREAK_GAP / factor;
  if (!(low < high)) return "nothing";
  const all = [{ low: -Infinity, high: low }, ...(shorten.keep ?? []).map((k) => ({ low: k.from, high: k.to })), { low: high, high: Infinity }];
  const pieces: Piece[] = [];
  let move = 0;
  for (const next of all) {
    const last = pieces.at(-1);
    if (last && next.low < last.high - SAME) return "overlap";
    const saves = last ? next.low - last.high - gap : 0;
    // What the gap would take as much room for as it leaves out is shown.
    if (last && !(saves > SAME)) pieces[pieces.length - 1] = { ...last, high: next.high };
    else pieces.push({ ...next, move: (move += saves) });
  }
  const between = pieces.slice(1, -1);
  return pieces.length < 2 ? "nothing" : { axis, low: pieces[0]!.high, high: pieces.at(-1)!.low, move, ...(between.length > 0 ? { between } : {}) };
}

/**
 * Where a view with this outline is broken at this scale; null when it is shown whole, for the reason breakIssue gives. The outline is that of the whole view, so the ends
 * keep their length when the part grows; the pieces between them stay where they are on the part.
 */
export function breakOf(shorten: DrawingShorten, box: DrawingBox, factor: number): Break | null {
  const b = broken(shorten, box, factor);
  return typeof b === "string" ? null : b;
}

/** Why a view that is to be shortened is shown whole; null when it is shortened. */
export function breakIssue(shorten: DrawingShorten, box: DrawingBox, factor: number): "nothing" | "overlap" | null {
  const b = broken(shorten, box, factor);
  return typeof b === "string" ? b : null;
}

/** Everything of the part that is shown, from low to high; the first and the last piece have no end. */
export const piecesOf = (b: Break): Piece[] => [{ low: -Infinity, high: b.low, move: 0 }, ...(b.between ?? []), { low: b.high, high: Infinity, move: b.move }];

/** The places where something is left out, each with the pieces before and behind it. */
const gapsOf = (b: Break): (readonly [Piece, Piece])[] => {
  const pieces = piecesOf(b);
  return pieces.slice(1).map((next, i) => [pieces[i]!, next] as const);
};

/** Whether a place of the part, along the shortened direction, is left out; the break lines themselves are shown. */
export const isLeftOut = (b: Break, at: number): boolean => gapsOf(b).some(([before, behind]) => at > before.high && at < behind.low);

/**
 * Where a place of the part lies in the shortened picture, along the shortened direction. One in the part that is left out goes to the nearer break line: a dimension
 * to it ends there and keeps its true value.
 */
export function shortenedAt(b: Break, at: number): number {
  for (const [before, behind] of gapsOf(b)) {
    if (at <= before.high) return at - before.move;
    if (at < behind.low) return at - before.high <= behind.low - at ? before.high - before.move : behind.low - behind.move;
  }
  return at - b.move;
}

/** The other way round: which place of the part is drawn there. In a gap that is the end of the nearer piece. */
function wholeAt(b: Break, at: number): number {
  for (const [before, behind] of gapsOf(b)) {
    const low = before.high - before.move, high = behind.low - behind.move;
    if (at <= low) return at + before.move;
    if (at < high) return at - low <= high - at ? before.high : behind.low;
  }
  return at + b.move;
}

/** The outline of the shortened picture. */
export const shortenedBox = (b: Break, box: DrawingBox): DrawingBox => (b.axis === "x" ? { ...box, maxU: box.maxU - b.move } : { ...box, maxV: box.maxV - b.move });

/** The pieces of the picture for the hatching (HatchOptions.stretches), which is made on the whole faces and then cut like the lines. */
export const stretchesOf = (b: Break): KeptStretch[] => piecesOf(b).map(({ low, high, move }) => ({ axis: b.axis, low, high, move: 0 - move }));

/** The parts of a curve that stay, all but the lowest moved to where they are shown. */
export function shortenCurve(curve: FlatCurve, b: Break): FlatCurve[] {
  const { axis } = b;
  return piecesOf(b).flatMap(({ low, high, move }) => {
    const above = low === -Infinity ? [curve] : clipCurve(curve, { kind: "side", axis, at: low, keep: "above" });
    const inside = high === Infinity ? above : above.flatMap((c) => clipCurve(c, { kind: "side", axis, at: high, keep: "below" }));
    return move === 0 ? inside : inside.map((c) => placeCurve(c, ({ x, y }) => (axis === "x" ? { x: x - move, y } : { x, y: y - move })));
  });
}

/** The lines of a view with the middle left out, in the coordinates of the shortened picture; drawn with `lines` of shortenedPapers. */
export const shortenLines = (of: ViewLines, box: DrawingBox, b: Break): ViewLines => changeLines(of, shortenedBox(b, box), (curve) => shortenCurve(curve, b));

export interface ShortenedPapers {
  /** For what shortenLines gives, for the break lines and for the hatching. */
  readonly lines: PaperView;
  /** For places of the model as they are measured: dimensions, a cutting line, the circle of a detail, numbers of parts. */
  readonly model: PaperView;
}

/** A shortened view on the sheet, its upper left corner at x and y. */
export function shortenedPapers(b: Break, box: DrawingBox, x: number, y: number, factor: number): ShortenedPapers {
  const lines = paperView(shortenedBox(b, box), x, y, factor);
  const from = (p: FlatPoint): ViewPoint => {
    const { u, v } = lines.from(p);
    return b.axis === "x" ? { u: wholeAt(b, u), v } : { u, v: wholeAt(b, v) };
  };
  return { lines, model: { ...lines, at: (u, v) => (b.axis === "x" ? lines.at(shortenedAt(b, u), v) : lines.at(u, shortenedAt(b, v))), from } };
}

/** Where along a break line the zigzag goes: as near to the middle as a stretch without a line of the view allows, so that no line ends in the air beside it. */
function zigzagAt(ends: readonly number[], from: number, to: number): number {
  const middle = (from + to) / 2;
  const places = [from, ...ends.filter((e) => e > from && e < to).sort((p, q) => p - q), to];
  const free = places.slice(1).flatMap((high, i) => {
    const low = places[i]!;
    return high - low >= BREAK_ROOM ? [Math.min(high - BREAK_ROOM / 2, Math.max(low + BREAK_ROOM / 2, middle))] : [];
  });
  return free.sort((p, q) => Math.abs(p - middle) - Math.abs(q - middle))[0] ?? middle;
}

/** The two break lines at every gap: thin and straight, each with one zigzag, a little longer than the view. `lines`: those of the shortened view. `paper`: its papers.lines. */
export const breakLines = (owner: SceneOwner, b: Break, lines: ViewLines, paper: PaperView): SceneMark[] =>
  gapsOf(b).flatMap(([before, behind]) => gapLines(owner, b.axis === "x", before.high - before.move, behind.low - behind.move, lines, paper));

/** The two lines at the places `below` and `above` of the shortened picture. */
function gapLines(owner: SceneOwner, upright: boolean, below: number, above: number, lines: ViewLines, paper: PaperView): SceneMark[] {
  const [from, to] = upright ? [paper.y, paper.y + paper.height] : [paper.x, paper.x + paper.width];
  const low = upright ? paper.at(below, 0).x : paper.at(0, below).y;
  const high = upright ? paper.at(above, 0).x : paper.at(0, above).y;
  const ends: number[] = [];
  for (const { curve, visible } of lines.lines) {
    if (!visible || !("start" in curve)) continue;
    for (const end of [curve.start, curve.end]) {
      const p = paper.at(end.x, end.y), [across, along] = upright ? [p.x, p.y] : [p.y, p.x];
      if (Math.min(Math.abs(across - low), Math.abs(across - high)) < 0.01) ends.push(along);
    }
  }
  // Both at the same height, so that the two lines read as one cut.
  const at = zigzagAt(ends, from, to);
  const line = (across: number): SceneMark => {
    const points = ([[0, from - BREAK_OVER], [0, at - ZIGZAG_LONG / 2], [ZIGZAG_WIDE, at - ZIGZAG_LONG / 4], [-ZIGZAG_WIDE, at + ZIGZAG_LONG / 4], [0, at + ZIGZAG_LONG / 2], [0, to + BREAK_OVER]] as const).map(([side, along]) =>
      upright ? { x: across + side, y: along } : { x: along, y: across + side },
    );
    return stroke(owner, points.slice(1).map((q, i) => lineCurve(points[i]!.x, points[i]!.y, q.x, q.y)));
  };
  return [line(low), line(high)];
}

// ------------------------------------------------------------------------------------------------ what the button suggests

/** The places along one direction where something of the view begins, ends or is round: between two of them the part looks the same everywhere. */
function featuresAlong(lines: ViewLines, axis: "x" | "y", drawn: (line: ViewLine) => boolean): number[] {
  const out: number[] = [];
  for (const line of lines.lines) {
    if (!drawn(line)) continue;
    const { curve } = line;
    if (curve.kind === "line") out.push(curve.start[axis], curve.end[axis]);
    else {
      try {
        const along = pointsAlong(curve, 0.1).map((p) => p[axis]);
        // Every point of a round line counts, so that no stretch across it looks empty.
        for (const n of along) out.push(n);
      } catch (error) {
        if (!(error instanceof PdfError)) throw error;
      }
    }
  }
  return out;
}

/** A suggestion that saves less than this part of the length is none. */
const WORTH = 0.1;

/**
 * What the button shortens: so much of the longer direction that the view fits into `room` mm of paper at the scale the others have. It is taken only out of a stretch
 * where the part does not change, or a hole could vanish and two openings look like one; where no stretch is long enough it is the longest one, and the view stays longer
 * than the room. Null: it fits as it is, there is no room for two ends, or the part changes everywhere. The break lines can be put anywhere by hand.
 * `drawn`: the lines the view draws (lines.ts, drawnIn); a dashed hole must not vanish either.
 */
export function suggestShorten(lines: ViewLines, box: DrawingBox, factor: number, room: number, drawn: (line: ViewLine) => boolean = (line) => line.visible): DrawingShorten | null {
  const axis = box.maxU - box.minU >= box.maxV - box.minV ? "x" : "y";
  const [from, to] = axis === "x" ? [box.minU, box.maxU] : [box.minV, box.maxV];
  const length = to - from, stays = (room - BREAK_GAP) / factor;
  if (length * factor <= room || stays <= 0) return null;
  const wanted = length - stays, centre = (from + to) / 2;
  const places = [from, ...featuresAlong(lines, axis, drawn).filter((n) => n > from && n < to).sort((p, q) => p - q), to];
  let begin = 0, out = 0, best = Infinity;
  for (let i = 1; i < places.length; i++) {
    const low = places[i - 1]!, high = places[i]!;
    // A little of the stretch stays on both sides, so the break does not look like an edge of the part.
    const edge = Math.max(1, 1 / factor, Math.min((high - low - wanted) / 2, 5 / factor)), takes = Math.min(wanted, high - low - 2 * edge);
    const at = Math.min(high - edge - takes, Math.max(low + edge, centre - takes / 2)), off = Math.abs(at + takes / 2 - centre);
    if (takes > out + 1e-9 || (takes > out - 1e-9 && off < best)) [begin, out, best] = [at, takes, off];
  }
  if (out < length * WORTH) return null;
  // Whole millimetres where there are enough of them, never longer than the room.
  const round = (n: number): number => (n >= 10 ? Math.floor(n + 1e-6) : n);
  return { axis: axis === "x" ? "horizontal" : "vertical", low: round(begin - from), high: round(to - begin - out) };
}
