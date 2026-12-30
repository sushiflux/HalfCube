// The hatching of a sheet as areas with a pattern. The sheet itself holds only the finished lines; here the borders of the cut faces are laid on the paper, and an area is
// used only when its pattern gives the very lines of the sheet. Everything else stays lines. In mm of paper, y down. Pure functions.
import { textBoxOf } from "../../clear.ts";
import { pointsAlong } from "../../clip.ts";
import type { FlatCurve, FlatPoint } from "../../curves.ts";
import { unionBox, type Segment } from "../../dimension.ts";
import { frameOf } from "../../frames.ts";
import { hatchPattern, type HatchPattern } from "../../hatch.ts";
import { PdfError } from "../../pdf/syntax.ts";
import { stretchesOf } from "../../shorten.ts";
import type { SceneBox, SheetInput, SheetScene } from "../../types.ts";

/** A closed line, its last point not repeated. What lies inside several of them is told by the even-odd rule. */
export type Ring = readonly FlatPoint[];

export interface HatchPart {
  readonly rings: readonly Ring[];
  /** Where the origin of the model lies: the lines are counted from there. */
  readonly origin: FlatPoint;
}

/** A cut face as it lies on the sheet: in one part, or in one for each piece of a shortened view. */
export interface SheetHatch {
  readonly view: string;
  readonly entry: number;
  readonly parts: readonly HatchPart[];
  readonly pattern: HatchPattern;
}

/** The lines of a pattern: their direction in degrees counter-clockwise for the eye, and how far apart they lie. `base`: a point one of them runs through. */
export interface PatternLines {
  readonly angle: number;
  readonly spacing: number;
  readonly base: FlatPoint;
}

/** An area to be written; without `lines` it is filled. */
export interface HatchArea {
  readonly rings: readonly Ring[];
  readonly lines?: PatternLines;
}

/** How far a border may leave the true curve, and how near two ends of it have to be to be one, in mm of paper; as the lines of the hatching take them (../../hatch.ts). */
const TOLERANCE = 0.004;
const GAP = 0.05;
/** The room between a text and the lines, as there. */
const TEXT_CLEAR = 0.6;
/** Borders with more pieces or points than this stay lines: nobody edits them, and they would take long. */
const MOST_CURVES = 4000;
const MOST_POINTS = 50_000;
/** Less than this, in mm² of paper, is no area. */
const NO_AREA = 1e-4;

/** The closed lines of a border whose curves come in no order; null when one stays open. */
function ringsOf(border: readonly FlatCurve[], factor: number): Ring[] | null {
  if (border.length > MOST_CURVES) return null;
  const near = GAP / factor;
  const gap = (p: FlatPoint, q: FlatPoint): number => Math.hypot(p.x - q.x, p.y - q.y);
  let left: FlatPoint[][];
  try {
    left = border.filter((c) => c.kind !== "point").map((c) => pointsAlong(c, TOLERANCE / factor));
  } catch (error) {
    if (error instanceof PdfError) return null;
    throw error;
  }
  if (left.reduce((sum, points) => sum + points.length, 0) > MOST_POINTS) return null;
  const rings: Ring[] = [];
  while (left.length) {
    const ring = left.pop()!;
    for (;;) {
      const end = ring.at(-1)!;
      let best = ring.length > 2 ? gap(end, ring[0]!) : Infinity, next = -1, turned = false;
      left.forEach((points, i) => {
        for (const back of [false, true]) {
          const own = gap(end, back ? points.at(-1)! : points[0]!);
          if (own < best) [best, next, turned] = [own, i, back];
        }
      });
      if (best > near) return null;
      if (next < 0) break;
      const [points] = left.splice(next, 1) as [FlatPoint[]];
      if (turned) points.reverse();
      for (const p of points.slice(1)) ring.push(p);
    }
    rings.push(ring.slice(0, -1));
  }
  return rings;
}

const areaOf = (ring: Ring): number => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length]!.y - ring[(i + 1) % ring.length]!.x * p.y, 0) / 2;

/**
 * What of closed lines lies on the left of the way from a to b. A line that leaves and comes back runs along the border in between, there and back where nothing lies
 * between: that has no surface, so the even-odd rule still holds.
 */
function leftOf(rings: readonly Ring[], a: FlatPoint, b: FlatPoint): Ring[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const side = (p: FlatPoint): number => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length;
  return rings.flatMap((ring) => {
    const kept: FlatPoint[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!, sp = side(p), sq = side(q);
      if (sp >= 0) kept.push(p);
      if (sp >= 0 !== sq >= 0) kept.push({ x: p.x + ((q.x - p.x) * sp) / (sp - sq), y: p.y + ((q.y - p.y) * sp) / (sp - sq) });
    });
    return kept.length > 2 ? [kept] : [];
  });
}

/** What of closed lines lies inside a closed line that bulges everywhere. */
function within(rings: readonly Ring[], convex: Ring): Ring[] {
  const around = areaOf(convex) >= 0 ? convex : [...convex].reverse();
  return around.reduce<Ring[]>((left, a, i) => (left.length ? leftOf(left, a, around[(i + 1) % around.length]!) : left), [...rings]);
}

function isConvex(ring: Ring): boolean {
  const turn = Math.sign(areaOf(ring));
  return ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length]!, c = ring[(i + 2) % ring.length]!;
    return ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) * turn >= -1e-9;
  });
}

function contains(rings: readonly Ring[], p: FlatPoint): boolean {
  let inside = false;
  for (const ring of rings)
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      if (a.y <= p.y !== b.y <= p.y && a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) > p.x) inside = !inside;
    });
  return inside;
}

const boxOf = (rings: readonly Ring[]): SceneBox => unionBox(rings.flat().map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));
const apart = (a: SceneBox, b: SceneBox): boolean => a.x > b.x + b.width || b.x > a.x + a.width || a.y > b.y + b.height || b.y > a.y + a.height;

/** An area without a hole: the part of the area under the hole is added once more, and what is inside twice is outside. Null for a hole that cannot be taken out like that. */
function without(rings: readonly Ring[], hole: Ring): readonly Ring[] | null {
  if (apart(boxOf(rings), boxOf([hole]))) return rings;
  if (hole.every((p) => contains(rings, p))) return [...rings, hole];
  return isConvex(hole) ? [...rings, ...within(rings, hole).filter((r) => Math.abs(areaOf(r)) > NO_AREA)] : null;
}

const cornersOf = (b: SceneBox, by: number): Ring => {
  const [x0, y0, x1, y1] = [b.x - by, b.y - by, b.x + b.width + by, b.y + b.height + by];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
};

/** The texts the lines of a hatching make way for: letters of sections and details, notes, and the numbers of dimensions, each with all of its lines. */
function textsToClear(scene: SheetScene, measure: SheetInput["measure"]): SceneBox[] {
  const boxes = new Map<string, SceneBox[]>();
  scene.marks.forEach((m, i) => {
    if (m.kind !== "text" || m.screenOnly) return;
    const { owner } = m;
    const key = owner.kind === "dimension" ? owner.id : owner.kind === "cutLine" || owner.kind === "detailCircle" ? `${i}` : undefined;
    const box = textBoxOf(m, measure);
    // A capital on its own reaches down to the base line only.
    if (key !== undefined) boxes.set(key, [...(boxes.get(key) ?? []), owner.kind === "dimension" ? box : { ...box, height: m.height }]);
  });
  return [...[...boxes.values()].map(unionBox), ...[...(scene.callouts?.values() ?? [])].flatMap((c) => (c.box ? [c.box] : []))];
}

/** The cut faces of a sheet whose border closes. `clear`: the texts the lines make way for, when the caller knows them better. */
export function sheetHatches(input: Pick<SheetInput, "sheet" | "answers" | "measure">, scene: SheetScene, clear: readonly SceneBox[] = textsToClear(scene, input.measure)): SheetHatch[] {
  const texts = clear.map((b) => cornersOf(b, TEXT_CLEAR));
  return input.sheet.views.flatMap((view): SheetHatch[] => {
    const frame = view.off ? null : frameOf(input, scene, view.id);
    if (!frame?.whole || !("areas" in frame.whole)) return [];
    const { areas, covers } = frame.whole;
    const { circle, factor, papers: { lines: paper } } = frame;
    const steps = circle ? Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - TOLERANCE / (circle.radius * factor))))) : 0;
    const cutAt = circle && Array.from({ length: steps }, (_, i): FlatPoint => {
      const angle = (2 * Math.PI * i) / steps;
      return { x: circle.u + circle.radius * Math.cos(angle), y: circle.v + circle.radius * Math.sin(angle) };
    });
    /** The parts of closed lines of the view as they are seen on the paper, one for each piece of a shortened view. */
    const onPaper = (rings: readonly Ring[]): HatchPart[] => {
      const seen = cutAt ? within(rings, cutAt) : rings;
      const pieces = frame.broken ? stretchesOf(frame.broken) : [{ axis: "x" as const, low: -Infinity, high: Infinity, move: 0 }];
      return pieces.map(({ axis, low, high, move }) => {
        const at = (n: number, way: number): [FlatPoint, FlatPoint] => (axis === "x" ? [{ x: n, y: 0 }, { x: n, y: way }] : [{ x: 0, y: n }, { x: -way, y: n }]);
        let kept = seen;
        if (low > -Infinity) kept = leftOf(kept, ...at(low, -1));
        if (high < Infinity) kept = leftOf(kept, ...at(high, 1));
        const place = (p: FlatPoint): FlatPoint => (axis === "x" ? paper.at(p.x + move, p.y) : paper.at(p.x, p.y + move));
        return { rings: kept.map((r) => r.map(place)).filter((r) => Math.abs(areaOf(r)) > NO_AREA), origin: place({ x: 0, y: 0 }) };
      });
    };
    const hiding = covers.map((c) => ({ entry: c.entry, rings: ringsOf(c.border, factor) }));
    return areas.flatMap((area): SheetHatch[] => {
      const rings = ringsOf(area.border, factor);
      const own = hiding.filter((h) => h.entry !== area.entry);
      if (!rings || own.some((h) => !h.rings)) return [];
      const holes = own.map((h) => onPaper(h.rings!));
      const parts = onPaper(rings).map((part, i): HatchPart | null => {
        let left: readonly Ring[] | null = part.rings;
        for (const hole of [...holes.flatMap((h) => h[i]!.rings), ...texts]) if (left?.length) left = without(left, hole);
        return left && { ...part, rings: left };
      });
      return parts.every((p) => p !== null) ? [{ view: view.id, entry: area.entry, parts: parts.filter((p) => p.rings.length > 0), pattern: hatchPattern(area.entry) }] : [];
    });
  });
}

type Span = readonly [number, number];

/** How far the lines may differ at each end, in mm of paper: nothing the eye could see. */
const SAME = 0.05;
const ON_ROW = 1e-3;

/** The length that only one of two lists of stretches covers. */
function difference(p: readonly Span[], q: readonly Span[]): number {
  const steps = [...p.map((s) => [s, 0] as const), ...q.map((s) => [s, 1] as const)].flatMap(([[from, to], which]) => [[from, which, 1], [to, which, -1]] as const);
  steps.sort((a, b) => a[0] - b[0]);
  const open = [0, 0];
  let sum = 0, at = 0;
  for (const [value, which, by] of steps) {
    if (open[0]! > 0 !== open[1]! > 0) sum += value - at;
    at = value;
    open[which]! += by;
  }
  return sum;
}

/**
 * Whether an area gives the lines of the sheet: on every line of the pattern the same stretches. `d`: the direction of the pattern, `phase`: how far across
 * from the origin one of its lines lies.
 */
function gives(rings: readonly Ring[], lines: readonly Segment[], d: FlatPoint, origin: FlatPoint, spacing: number, phase: number): boolean {
  const along = (p: FlatPoint): number => (p.x - origin.x) * d.x + (p.y - origin.y) * d.y;
  const across = (p: FlatPoint): number => (p.y - origin.y) * d.x - (p.x - origin.x) * d.y;
  const drawn = new Map<number, Span[]>();
  for (const [p, q] of lines) {
    const at = across(p), row = Math.round((at - phase) / spacing);
    if (Math.abs(across(q) - at) > ON_ROW || Math.abs(at - phase - row * spacing) > ON_ROW) return false;
    const [a, b] = [along(p), along(q)];
    (drawn.get(row) ?? drawn.set(row, []).get(row)!).push([Math.min(a, b), Math.max(a, b)]);
  }
  const hits = new Map<number, number[]>();
  for (const ring of rings)
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!, bp = across(p), bq = across(q);
      for (let row = Math.ceil((Math.min(bp, bq) - phase) / spacing); row <= Math.floor((Math.max(bp, bq) - phase) / spacing); row++) {
        const at = phase + row * spacing;
        if (bp <= at !== bq <= at) (hits.get(row) ?? hits.set(row, []).get(row)!).push(along(p) + ((along(q) - along(p)) * (at - bp)) / (bq - bp));
      }
    });
  let off = 0, count = 0;
  for (const row of new Set([...drawn.keys(), ...hits.keys()])) {
    const ends = (hits.get(row) ?? []).sort((a, b) => a - b);
    const spans = Array.from({ length: Math.floor(ends.length / 2) }, (_, i): Span => [ends[2 * i]!, ends[2 * i + 1]!]);
    const own = drawn.get(row) ?? [];
    count += Math.max(spans.length, own.length);
    off += difference(spans, own);
  }
  return off <= SAME * count;
}

/** The pattern of a small face is halved until it shows, at most this often. */
const HALVED = [1, 2, 4];

/** The areas to write for the lines of one hatching; null when they would show anything else than the lines. */
export function areasFor(hatch: SheetHatch, lines: readonly Segment[]): HatchArea[] | null {
  const own = hatch.parts.map((part) => ({ part, lines: [] as Segment[] }));
  for (const line of lines) {
    const middle = { x: (line[0].x + line[1].x) / 2, y: (line[0].y + line[1].y) / 2 };
    const home = own.find((o) => contains(o.part.rings, middle));
    if (!home) return null;
    home.lines.push(line);
  }
  const [first] = lines;
  if (!first) return null;
  // The usual patterns are slanted; a face too narrow for them is filled with level or upright lines.
  const level = Math.abs(first[0].y - first[1].y) < 1e-6;
  if (level || Math.abs(first[0].x - first[1].x) < 1e-6) {
    const d = level ? { x: 1, y: 0 } : { x: 0, y: 1 };
    const same = own.every(({ part, lines: some }) => {
      const at = [...new Set(some.map(([p]) => Math.round((level ? p.y - part.origin.y : part.origin.x - p.x) * 1e6) / 1e6))].sort((a, b) => a - b);
      if (!at.length) return part.rings.length === 0;
      const least = at.slice(1).reduce((m, n, i) => Math.min(m, n - at[i]!), Infinity), reach = at.at(-1)! - at[0]!;
      if (least < Infinity) return gives(part.rings, some, d, part.origin, reach / Math.round(reach / least), at[0]!);
      // One line stands for all of it: twice the height of the area, so that no other row meets it.
      const box = boxOf(part.rings);
      return gives(part.rings, some, d, part.origin, 2 * (box.width + box.height + 1), at[0]!);
    });
    return same ? own.map((o) => ({ rings: o.part.rings })) : null;
  }
  const { angle, spacing, shift } = hatch.pattern;
  const turn = (angle * Math.PI) / 180, d = { x: Math.cos(turn), y: -Math.sin(turn) }, phase = shift * spacing;
  for (const by of HALVED) {
    const step = spacing / by;
    if (own.every((o) => gives(o.part.rings, o.lines, d, o.part.origin, step, phase)))
      return own.map(({ part: { rings, origin } }) => ({ rings, lines: { angle, spacing: step, base: { x: origin.x - d.y * phase, y: origin.y + d.x * phase } } }));
  }
  return null;
}
