// The hatching of cut faces: parallel lines on the paper, for every body always at the same angle and distance, whichever section or detail shows it. The lines are cut at the
// borders of the face, at what bodies that were left whole hide of it, at the circle of a detail or the break of a shortened view, and around texts. A face too narrow for
// lines is filled. Pure functions.
import { pointsAlong } from "./clip.ts";
import type { FlatArea, FlatPoint } from "./curves.ts";
import type { PaperView, Segment } from "./dimension.ts";
import { PdfError } from "./pdf/syntax.ts";
import type { SceneBox } from "./types.ts";

export interface HatchPattern {
  /** In degrees from the right, counter-clockwise for who looks at the sheet. */
  readonly angle: number;
  /** Between two lines, in mm of paper. */
  readonly spacing: number;
  /** How far the lines are moved across themselves, as a part of the distance, so that two bodies with the same lines do not run into each other. */
  readonly shift: number;
}

/** The width of a hatching line in mm: thinner than the lines of dimensions, so that numbers stay easy to read beside it. */
export const HATCH_WIDTH = 0.18;
/** A face narrower than this on the paper, in mm, is filled. */
export const FILLED_BELOW = 1.5;

const ANGLES = [45, 135, 30, 60] as const;
const SPACINGS = [3, 2, 4, 2.5, 3.5] as const;

/** The lines of a body, from its place among the shown bodies alone: the same on every section of the sheet, and unchanged when one is added. */
export function hatchPattern(order: number): HatchPattern {
  const round = Math.floor(order / ANGLES.length);
  return { angle: ANGLES[order % ANGLES.length]!, spacing: SPACINGS[round % SPACINGS.length]!, shift: Math.floor(round / SPACINGS.length) % 2 === 0 ? 0 : 0.5 };
}

/** What of the lines is kept along one direction of the picture, and how far it is moved; in mm of the model (shorten.ts). */
export interface KeptStretch {
  readonly axis: "x" | "y";
  readonly low: number;
  readonly high: number;
  readonly move: number;
}

export interface HatchOptions {
  /** The circle of a detail, in the coordinates of the view: only what lies inside it. */
  readonly within?: { readonly u: number; readonly v: number; readonly radius: number };
  /** The pieces of a shortened view. */
  readonly stretches?: readonly KeptStretch[];
  /** Texts on the sheet the lines make way for. */
  readonly clear?: readonly SceneBox[];
  /** What the views of a sheet share (hatchRoom). Without it the view has all of it for itself. */
  readonly room?: HatchRoom;
}

/** How much hatching a sheet still takes: the points of the borders, the lines and the places where they meet a border, each counted as one. */
export interface HatchRoom {
  left: number;
}

export interface Hatching {
  /** The body, by its place among the shown ones. */
  readonly entry: number;
  /** On the paper, to be drawn HATCH_WIDTH wide. */
  readonly lines: readonly Segment[];
  /** Too narrow for a pattern: the lines lie so close that they fill the face. */
  readonly filled: boolean;
}

export interface HatchResult {
  /** One per area, in their order. */
  readonly hatchings: readonly Hatching[];
  /** The bodies of which a cut face could not be hatched, or not everywhere: its border does not close, it is far larger than
   *  any paper, or the faces of the sheet need more lines than one sheet gets. */
  readonly failed: readonly number[];
}

/** The lines of a filled face overlap by a sixth of their width. */
const FILL_SPACING = HATCH_WIDTH * (5 / 6);
/** How far the border the lines end at may leave the true one, in mm of paper: nothing the eye could see. */
const TOLERANCE = 0.004;
/** Shorter lines than this, in mm of paper, are left out. */
const LEAST_LINE = 0.02;
/** More lines than this for one face are more than any paper has room for. */
const MOST_ROWS = 20_000;
/** For all faces of a sheet together (HatchRoom): a file can hold thousands of faces, or one with thousands of teeth, each just within the limit above. */
const MOST_OF_SHEET = 600_000;
/** Ends of a border that lie this near to each other, in mm of paper, belong together: the gap is closed. */
const GAP = 0.05;
/** A line that meets a border an odd number of times ran through a wider gap in it: its neighbours this far beside it, in mm of paper, are asked instead. */
const BESIDE = [0.1, -0.1, 0.4, -0.4];
/** Between a text and the lines, in mm. */
const TEXT_CLEAR = 0.6;
/** Lines the size of a face is measured with. */
const SAMPLES = 96;

export const hatchRoom = (): HatchRoom => ({ left: MOST_OF_SHEET });

type Span = readonly [from: number, to: number];
/** A straight piece of a border: the coordinates along and across the lines of its two ends. */
type Edge = readonly [a0: number, b0: number, a1: number, b1: number];

interface Direction {
  readonly x: number;
  readonly y: number;
}

/** A border as points around the origin of the view, in mm of paper with y down. */
type Ring = readonly (readonly FlatPoint[])[];

/** The short ways between ends that belong together. Without them a line that runs through two such gaps at once would take the inside for the outside. */
function joints(lines: Ring): FlatPoint[][] {
  const ends = lines.flatMap((points) => [points[0]!, points.at(-1)!]).sort((p, q) => p.x - q.x);
  const joined = new Set<number>();
  return ends.flatMap((p, i): FlatPoint[][] => {
    if (joined.has(i)) return [];
    let best = -1, distance = GAP;
    for (let k = i + 1; k < ends.length && ends[k]!.x - p.x <= GAP && distance > 0; k++) {
      const own = Math.hypot(ends[k]!.x - p.x, ends[k]!.y - p.y);
      if (!joined.has(k) && (own < distance || (best < 0 && own === distance))) [best, distance] = [k, own];
    }
    if (best < 0) return [];
    joined.add(best);
    return distance > 0 ? [[p, ends[best]!]] : [];
  });
}

/** Null for a border whose curves are broken, and when the sheet has no room left. */
function ringOf(area: FlatArea, factor: number, room: HatchRoom): Ring | null {
  try {
    const lines: FlatPoint[][] = [];
    for (const curve of area.border) {
      if (room.left <= 0) return null;
      const points = pointsAlong(curve, TOLERANCE / factor);
      room.left -= points.length;
      lines.push(points.map((p) => ({ x: p.x * factor, y: -p.y * factor })));
    }
    return [...lines, ...joints(lines)];
  } catch (error) {
    if (error instanceof PdfError) return null;
    throw error;
  }
}

const edgesOf = (ring: Ring, d: Direction): Edge[] =>
  ring.flatMap((points) => {
    const turned = points.map((p): Span => [p.x * d.x + p.y * d.y, p.y * d.x - p.x * d.y]);
    return turned.slice(1).map((q, i): Edge => [...turned[i]!, ...q]);
  });

/** An end exactly on the line counts to one side, so a line through a corner meets the border there once or twice as it has to. */
const meets = ([, b0, , b1]: Edge, at: number): boolean => b0 <= at !== b1 <= at;
const placeOf = ([a0, b0, a1, b1]: Edge, at: number): number => a0 + ((a1 - a0) * (at - b0)) / (b1 - b0);

const pairs = (hits: number[]): Span[] => {
  hits.sort((p, q) => p - q);
  return Array.from({ length: hits.length / 2 }, (_, i): Span => [hits[2 * i]!, hits[2 * i + 1]!]);
};

/**
 * Where lines across the edges run inside, by the even-odd rule. `rows`: the first one and how many, `spacing` apart. Null for a line that met an odd number everywhere.
 * Stops when `room` is used up, which the caller has to look at: what comes back then says nothing.
 */
function inside(edges: readonly Edge[], first: number, count: number, spacing: number, room: HatchRoom): (Span[] | null)[] {
  room.left -= count;
  const hits: number[][] = Array.from({ length: count }, () => []);
  for (const e of edges) {
    if (room.left <= 0) return [];
    const low = Math.min(e[1], e[3]), high = Math.max(e[1], e[3]);
    const from = Math.max(0, Math.ceil((low - first) / spacing) - 1), to = Math.min(count - 1, Math.floor((high - first) / spacing) + 1);
    room.left -= Math.max(0, to - from + 1);
    for (let k = from; k <= to; k++) if (meets(e, first + k * spacing)) hits[k]!.push(placeOf(e, first + k * spacing));
  }
  return hits.map((own, k) => {
    if (own.length % 2 === 0) return pairs(own);
    for (const beside of BESIDE) {
      const at = first + k * spacing + beside;
      const other = edges.filter((e) => meets(e, at)).map((e) => placeOf(e, at));
      if (other.length % 2 === 0) return pairs(other);
    }
    return null;
  });
}

/** What is left of spans without others, which may overlap each other. */
function without(spans: readonly Span[], holes: readonly Span[]): Span[] {
  const sorted = [...holes].sort((p, q) => p[0] - q[0]);
  return spans.flatMap(([from, to]) => {
    const out: Span[] = [];
    let at = from;
    for (const [a, b] of sorted) {
      if (b <= at || a >= to) continue;
      if (a > at) out.push([at, a]);
      at = b;
    }
    if (at < to) out.push([at, to]);
    return out;
  });
}

const reach = (edges: readonly Edge[]): Span => {
  let low = Infinity, high = -Infinity;
  for (const [, b0, , b1] of edges) {
    low = Math.min(low, b0, b1);
    high = Math.max(high, b0, b1);
  }
  return [low, high];
};

interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function boundsOf(ring: Ring): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const points of ring) {
    for (const p of points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

/** Whether two may have something in common; a millimetre more than they reach, for the lines that are asked beside their place. */
const touch = (a: Bounds, b: Bounds): boolean => a.minX <= b.maxX + 1 && b.minX <= a.maxX + 1 && a.minY <= b.maxY + 1 && b.minY <= a.maxY + 1;

/** How wide a face is on the paper: the width of the strip that has as much surface and as much border. Of a square that is its side, of a ring its thickness. */
function widthOf(ring: Ring): number {
  let around = 0;
  for (const points of ring) for (let i = 1; i < points.length; i++) around += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  const edges = edgesOf(ring, { x: 1, y: 0 }), [low, high] = reach(edges);
  const step = (high - low) / SAMPLES;
  if (!(step > 0)) return 0;
  let surface = 0;
  for (const spans of inside(edges, low + step / 2, SAMPLES, step, { left: Infinity })) for (const [a, b] of spans ?? []) surface += (b - a) * step;
  const half = around / 2;
  return (half - Math.sqrt(Math.max(0, half * half - 4 * surface))) / 2;
}

const directionOf = (angle: number): Direction => ({ x: Math.cos((angle * Math.PI) / 180), y: -Math.sin((angle * Math.PI) / 180) });

/** The part of a line where `value`, which grows evenly from its start to its end, lies between two numbers; as parts of its length. */
function between(start: number, end: number, low: number, high: number): Span | null {
  if (start === end) return start >= low && start <= high ? [0, 1] : null;
  const t = (low - start) / (end - start), u = (high - start) / (end - start);
  const from = Math.max(0, Math.min(t, u)), to = Math.min(1, Math.max(t, u));
  return from < to ? [from, to] : null;
}

const part = ([p, q]: Segment, [from, to]: Span): Segment => {
  const at = (t: number): FlatPoint => (t <= 0 ? p : t >= 1 ? q : { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  return [at(from), at(to)];
};

function inCircle(line: Segment, center: FlatPoint, radius: number): Segment[] {
  const [p, q] = line, length = Math.hypot(q.x - p.x, q.y - p.y);
  const d = { x: (q.x - p.x) / length, y: (q.y - p.y) / length }, f = { x: center.x - p.x, y: center.y - p.y };
  const beside = d.x * f.y - d.y * f.x, along = d.x * f.x + d.y * f.y;
  if (Math.abs(beside) >= radius) return [];
  const half = Math.sqrt((radius - beside) * (radius + beside));
  const kept = between(0, length, along - half, along + half);
  return kept ? [part(line, kept)] : [];
}

/** A line without its parts inside boxes. */
function clearOf(line: Segment, boxes: readonly SceneBox[]): Segment[] {
  const [p, q] = line;
  const holes = boxes.flatMap((b): Span[] => {
    const x = between(p.x, q.x, b.x - TEXT_CLEAR, b.x + b.width + TEXT_CLEAR), y = between(p.y, q.y, b.y - TEXT_CLEAR, b.y + b.height + TEXT_CLEAR);
    return x && y && Math.max(x[0], y[0]) < Math.min(x[1], y[1]) ? [[Math.max(x[0], y[0]), Math.min(x[1], y[1])]] : [];
  });
  return holes.length ? without([[0, 1]], holes).map((span) => part(line, span)) : [line];
}

/** The direction the lines of a filled face take: the way it reaches farther, so that they are few. */
function fillDirection(ring: Ring): Direction {
  const level = reach(edgesOf(ring, { x: 1, y: 0 })), upright = reach(edgesOf(ring, { x: 0, y: 1 }));
  return level[1] - level[0] <= upright[1] - upright[0] ? { x: 1, y: 0 } : { x: 0, y: 1 };
}

/**
 * The hatching of the cut faces of one view. `areas` and `covers` are those of the whole section (SectionLines), also for a detail or a shortened view; `paper` is the
 * view on the sheet with its scale. The lines are counted from the origin of the model, so they stay where they are on the part when the view is moved, and the pieces of
 * one body fit together.
 */
export function hatchAreas(areas: readonly FlatArea[], covers: readonly FlatArea[], paper: PaperView, patternOf: (entry: number) => HatchPattern, options: HatchOptions = {}): HatchResult {
  const { factor } = paper, origin = paper.at(0, 0);
  const circle = options.within && { center: { x: options.within.u * factor, y: -options.within.v * factor }, radius: options.within.radius * factor };
  const room = options.room ?? hatchRoom();
  const failed = new Set<number>();
  const hidden = covers.flatMap((c) => {
    const ring = ringOf(c, factor, room);
    // A cover that cannot be read hides nothing; better a line too many than a face that looks like none.
    if (!ring) failed.add(c.entry);
    return ring ? [{ entry: c.entry, ring, bounds: boundsOf(ring) }] : [];
  });

  /** A line around the origin of the view as it is seen on the sheet. */
  const shown = (line: Segment): Segment[] => {
    const cut = circle ? inCircle(line, circle.center, circle.radius) : [line];
    const stretched = options.stretches
      ? cut.flatMap((l) =>
          options.stretches!.flatMap((s): Segment[] => {
            const [low, high] = s.axis === "x" ? [s.low * factor, s.high * factor] : [-s.high * factor, -s.low * factor];
            const kept = between(l[0][s.axis], l[1][s.axis], low, high);
            if (!kept) return [];
            const [p, q] = part(l, kept), move = s.axis === "x" ? s.move * factor : -s.move * factor;
            const moved = (r: FlatPoint): FlatPoint => (s.axis === "x" ? { x: r.x + move, y: r.y } : { x: r.x, y: r.y + move });
            return [[moved(p), moved(q)]];
          }),
        )
      : cut;
    return stretched
      .map(([p, q]): Segment => [{ x: p.x + origin.x, y: p.y + origin.y }, { x: q.x + origin.x, y: q.y + origin.y }])
      .flatMap((l) => clearOf(l, options.clear ?? []))
      .filter(([p, q]) => Math.hypot(q.x - p.x, q.y - p.y) >= LEAST_LINE);
  };

  const hatchings = areas.map((area): Hatching => {
    const nothing: Hatching = { entry: area.entry, lines: [], filled: false };
    const fail = (): Hatching => {
      failed.add(area.entry);
      return nothing;
    };
    const ring = ringOf(area, factor, room);
    if (!ring) return fail();
    const pattern = patternOf(area.entry);
    const filled = widthOf(ring) < FILLED_BELOW;
    const d = filled ? fillDirection(ring) : directionOf(pattern.angle);
    const edges = edgesOf(ring, d), [low, high] = reach(edges);
    if (!(high > low)) return fail();
    let spacing = filled ? FILL_SPACING : pattern.spacing;
    let first: number, count: number, rows: (Span[] | null)[];
    for (;;) {
      const phase = filled ? low + Math.min(FILL_SPACING, high - low) / 2 : pattern.shift * pattern.spacing;
      let begin = Math.ceil((low - phase) / spacing), end = Math.floor((high - phase) / spacing);
      if (circle) {
        const across = circle.center.y * d.x - circle.center.x * d.y;
        begin = Math.max(begin, Math.ceil((across - circle.radius - phase) / spacing));
        end = Math.min(end, Math.floor((across + circle.radius - phase) / spacing));
      }
      count = Math.max(0, end - begin + 1);
      if (count > MOST_ROWS) return fail();
      first = phase + begin * spacing;
      rows = inside(edges, first, count, spacing, room);
      // A small face between two lines would stay empty and look like none: it gets lines in between.
      if (filled || spacing < 1 || rows.filter((r) => r === null || r.length > 0).length >= 2) break;
      spacing /= 2;
    }
    if (rows.some((r) => r === null)) failed.add(area.entry);
    const bounds = boundsOf(ring);
    const covering = hidden.filter((h) => h.entry !== area.entry && touch(h.bounds, bounds));
    const holes = covering.map((h) => inside(edgesOf(h.ring, d), first, count, spacing, room));
    if (room.left <= 0) return fail();
    const lines = rows.flatMap((spans, k) => {
      const at = first + k * spacing;
      return without(spans ?? [], holes.flatMap((h) => h[k] ?? [])).flatMap(([a, b]) => shown([{ x: a * d.x - at * d.y, y: a * d.y + at * d.x }, { x: b * d.x - at * d.y, y: b * d.y + at * d.x }]));
    });
    return { entry: area.entry, lines, filled };
  });
  return { hatchings, failed: [...failed].sort((a, b) => a - b) };
}

/** The cut faces of a view that got no hatching; `of`: the view a detail is taken from. */
export interface Unhatched {
  readonly view: string;
  readonly of?: string | undefined;
  readonly entries: readonly number[];
}

/** What the user is told of them: a detail says nothing its own view says already, but names a face that is empty in the detail alone (the lines of a sheet have one limit). */
export function unhatchedToSay(all: readonly Unhatched[]): Unhatched[] {
  const said = new Map(all.map((u) => [u.view, new Set(u.entries)]));
  return all.flatMap((u) => {
    const own = u.of === undefined ? undefined : said.get(u.of);
    const entries = own ? u.entries.filter((entry) => !own.has(entry)) : u.entries;
    return entries.length ? [{ ...u, entries }] : [];
  });
}
