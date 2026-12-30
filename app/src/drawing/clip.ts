// Pieces of the exact curves of a view: what of a curve lies inside a circle or on one side of an upright or level line, and a curve as a line of points. A piece is a curve
// of the same kind on the very same line: a circle becomes an arc, an ellipse an elliptical arc, a spline a shorter spline, and nothing is turned into straight pieces.
//
// Straight lines, circles and arcs are cut with closed formulas. Ellipses and splines are taken as rational Bezier curves: put into the equation of the border such a curve
// gives a polynomial, and the signs of its coefficients say for certain where no crossing can be, so none is missed however close two of them lie. All in the coordinates
// of the view (x to the right, y up). Pure functions.
import type { FlatCurve, FlatPoint, SplineCurve } from "./curves.ts";
import { bezierPieces } from "./pdf/spline.ts";

/** What is kept of a curve: what lies in a circle, or below or above a place along one of the two directions. */
export type Region =
  | { readonly kind: "circle"; readonly center: FlatPoint; readonly radius: number }
  | { readonly kind: "side"; readonly axis: "x" | "y"; readonly at: number; readonly keep: "below" | "above" };

/** x and y multiplied by the weight, and the weight. */
type Pole = readonly [x: number, y: number, w: number];

const TURN = 2 * Math.PI;
/** Nearer to the border than this, in mm, is on it. */
const ON_BORDER = 1e-9;
/** A shorter piece, in mm, is none; a shorter gap between two pieces is no gap. */
const LEAST_PIECE = 1e-6;
/** An arc whose ends are nearer than this is a point, not a whole circle (pdf/path.ts). */
const NO_ARC = 1e-7;
/** An arc that leaves less than this of the whole turn open is given in two halves, or rounding could make it look like one without length. */
const OPEN_LEAST = 0.02;

/** How far a point lies outside of the region, in mm; below 0 inside. */
export function outsideBy(region: Region, p: FlatPoint): number {
  if (region.kind === "circle") return Math.hypot(p.x - region.center.x, p.y - region.center.y) - region.radius;
  return region.keep === "below" ? p[region.axis] - region.at : region.at - p[region.axis];
}

// ------------------------------------------------------------------------------------------------ Bezier curves

const mix = (a: Pole, b: Pole, t: number): Pole => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The two parts of a Bezier curve before and behind t. */
function split(poles: readonly Pole[], t: number): [Pole[], Pole[]] {
  const before: Pole[] = [], behind: Pole[] = [];
  let row = [...poles];
  for (;;) {
    before.push(row[0]!);
    behind.push(row[row.length - 1]!);
    if (row.length === 1) return [before, behind.reverse()];
    row = row.slice(1).map((b, i) => mix(row[i]!, b, t));
  }
}

function pointAt(poles: readonly Pole[], t: number): FlatPoint {
  const row = [...poles];
  for (let n = row.length - 1; n > 0; n--) for (let i = 0; i < n; i++) row[i] = mix(row[i]!, row[i + 1]!, t);
  const [x, y, w] = row[0]!;
  return { x: x / w, y: y / w };
}

const place = ([x, y, w]: Pole): FlatPoint => ({ x: x / w, y: y / w });

const choose = (n: number, k: number): number => {
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return out;
};

/** The coefficients (in the Bernstein basis) of a polynomial that is above 0 exactly where the curve is outside, and below which size they are only rounding. */
function equationOf(poles: readonly Pole[], region: Region): { coefficients: number[]; noise: number } {
  const least = Math.min(...poles.map((q) => q[2]));
  if (region.kind === "side") {
    const i = region.axis === "x" ? 0 : 1, sign = region.keep === "below" ? 1 : -1;
    const size = Math.max(...poles.map((q) => Math.abs(q[i]) + Math.abs(region.at * q[2])));
    return { coefficients: poles.map((q) => sign * (q[i] - region.at * q[2])), noise: Math.max(ON_BORDER * least, 1e-15 * size) };
  }
  const p = poles.length - 1, { center: c, radius: r } = region;
  const near = poles.map(([x, y, w]): Pole => [x - c.x * w, y - c.y * w, w]);
  const size = Math.max(...near.map(([x, y, w]) => x * x + y * y + r * r * w * w));
  const coefficients = Array.from({ length: 2 * p + 1 }, (_, k) => {
    let sum = 0;
    for (let i = Math.max(0, k - p); i <= Math.min(p, k); i++) {
      const [ax, ay, aw] = near[i]!, [bx, by, bw] = near[k - i]!;
      sum += choose(p, i) * choose(p, k - i) * (ax * bx + ay * by - r * r * aw * bw);
    }
    return sum / choose(2 * p, k);
  });
  return { coefficients, noise: Math.max(2 * r * ON_BORDER * least * least, 1e-15 * size) };
}

/** The place in [from, to] where the curve meets the border, given that its two ends lie on different sides. */
function meeting(poles: readonly Pole[], region: Region, from: number, to: number): number {
  let low = from, high = to;
  const start = outsideBy(region, pointAt(poles, low)), end = outsideBy(region, pointAt(poles, high));
  if (start > 0 === end > 0) return Math.abs(start) < Math.abs(end) ? low : high;
  for (let i = 0; i < 80 && high - low > 1e-16; i++) {
    const middle = (low + high) / 2, d = outsideBy(region, pointAt(poles, middle));
    if (d === 0) return middle;
    if (d > 0 === start > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Every place of a Bezier curve where it crosses the border, and perhaps some where it only touches it. */
function crossingsOf(poles: readonly Pole[], region: Region): number[] {
  const { coefficients, noise } = equationOf(poles, region);
  const out: number[] = [];
  const look = (c: readonly number[], from: number, to: number): void => {
    let changes = 0, sign = 0, most = 0;
    for (const n of c) {
      most = Math.max(most, Math.abs(n));
      const s = Math.sign(n);
      if (s === 0) continue;
      if (sign !== 0 && s !== sign) changes++;
      sign = s;
    }
    if (most > noise && changes === 0) {
      // No crossing inside, but the curve can begin or end exactly on the border.
      if (c[0] === 0) out.push(from);
      if (c[c.length - 1] === 0) out.push(to);
      return;
    }
    if (most > noise && changes === 1 && c[0] !== 0 && c[c.length - 1] !== 0) {
      out.push(meeting(poles, region, from, to));
      return;
    }
    if (most <= noise || to - from < 1e-12) {
      out.push((from + to) / 2);
      return;
    }
    const before: number[] = [], behind: number[] = [];
    let row = [...c];
    while (row.length > 0) {
      before.push(row[0]!);
      behind.push(row[row.length - 1]!);
      row = row.slice(1).map((b, i) => (row[i]! + b) / 2);
    }
    const middle = (from + to) / 2;
    look(before, from, middle);
    look(behind.reverse(), middle, to);
  };
  look(coefficients, 0, 1);
  return out;
}

// ------------------------------------------------------------------------------------------------ curves with a parameter

/** A curve that is run along by one number. `closed`: it comes back to where it began, so a piece may run over that place (up to one round beyond `to`). */
interface Track {
  readonly from: number;
  readonly to: number;
  readonly closed: boolean;
  readonly at: (t: number) => FlatPoint;
  readonly crossings: (region: Region) => number[];
  readonly piece: (from: number, to: number) => FlatCurve[];
}

const angleOf = (center: FlatPoint, p: FlatPoint): number => Math.atan2(p.y - center.y, p.x - center.x);
/** The way from one angle to another counter-clockwise, from 0 to one turn. */
const ccw = (from: number, to: number): number => {
  const way = (to - from) % TURN;
  return way < 0 ? way + TURN : way;
};
const near = (a: FlatPoint, b: FlatPoint): boolean => Math.hypot(b.x - a.x, b.y - a.y) <= NO_ARC;

function lineTrack(line: Extract<FlatCurve, { kind: "line" }>): Track {
  const { start: a, end: b } = line;
  const d = { x: b.x - a.x, y: b.y - a.y };
  const at = (t: number): FlatPoint => (t <= 0 ? a : t >= 1 ? b : { x: a.x + d.x * t, y: a.y + d.y * t });
  return {
    from: 0,
    to: 1,
    closed: false,
    at,
    crossings: (region) => {
      if (region.kind === "side") return d[region.axis] === 0 ? [] : [(region.at - a[region.axis]) / d[region.axis]];
      const length = Math.hypot(d.x, d.y);
      if (length === 0) return [];
      const f = { x: region.center.x - a.x, y: region.center.y - a.y };
      const beside = (d.x * f.y - d.y * f.x) / length, along = (d.x * f.x + d.y * f.y) / length;
      const half = (region.radius - beside) * (region.radius + beside);
      return half <= 0 ? [] : [(along - Math.sqrt(half)) / length, (along + Math.sqrt(half)) / length];
    },
    piece: (from, to) => [{ kind: "line", start: at(from), end: at(to) }],
  };
}

/** The angles, away from the direction to the border, at which a circle around it meets it: `gap` is how far the nearest point lies beyond, both in mm, `size` the span. */
const opening = (part: number): number | null => (part < 0 || part > 1 ? null : 2 * Math.asin(Math.sqrt(part)));

/** Where a circle meets the border, as angles. Written with half angles, which stay exact for a very large circle that is almost straight at the border. */
function circleMeets(center: FlatPoint, radius: number, region: Region): number[] {
  if (region.kind === "side") {
    const away = opening((radius - (region.at - center[region.axis])) / (2 * radius));
    const base = region.axis === "x" ? 0 : Math.PI / 2;
    return away === null ? [] : [base - away, base + away];
  }
  const distance = Math.hypot(region.center.x - center.x, region.center.y - center.y);
  if (distance === 0) return [];
  const nearest = radius - distance;
  const away = opening(((region.radius - nearest) * (region.radius + nearest)) / (4 * radius * distance));
  const base = angleOf(center, region.center);
  return away === null ? [] : [base - away, base + away];
}

type Round = Extract<FlatCurve, { kind: "circle" | "arc" | "ellipse" | "ellipseArc" }>;

/** Circles, ellipses and their arcs. The parameter is the angle, for an ellipse that of the circle it is stretched from. */
function roundTrack(curve: Round): Track {
  const { center } = curve;
  const flat = curve.kind === "ellipse" || curve.kind === "ellipseArc";
  const long = flat ? curve.longRadius : curve.radius, short = flat ? curve.shortRadius : curve.radius;
  const size = flat ? Math.hypot(curve.major.x, curve.major.y) || 1 : 1;
  const major = flat ? { x: curve.major.x / size, y: curve.major.y / size } : { x: 1, y: 0 };
  const on = (t: number): FlatPoint => {
    const u = long * Math.cos(t), v = short * Math.sin(t);
    return { x: center.x + u * major.x - v * major.y, y: center.y + u * major.y + v * major.x };
  };
  const angle = (p: FlatPoint): number => {
    const x = p.x - center.x, y = p.y - center.y;
    return Math.atan2((y * major.x - x * major.y) / short, (x * major.x + y * major.y) / long);
  };
  const open = curve.kind === "arc" || curve.kind === "ellipseArc" ? curve : null;
  const way = open?.clockwise ? -1 : 1;
  // Runs along the arc whichever way it goes; the angle of a place is `first` and the way from there.
  const first = open ? angle(open.start) : 0;
  const sweep = open ? (near(open.start, open.end) ? 0 : way > 0 ? ccw(first, angle(open.end)) : ccw(angle(open.end), first)) : TURN;
  const at = (t: number): FlatPoint => (open && t <= 0 ? open.start : open && t >= sweep ? open.end : on(first + way * t));
  const arc = (from: number, to: number): FlatCurve => {
    const ends = { center, start: at(from), end: at(to), ...(way < 0 ? { clockwise: true as const } : {}) };
    return flat ? { kind: "ellipseArc", ...ends, major: curve.major, longRadius: long, shortRadius: short } : { kind: "arc", ...ends, radius: long };
  };
  /** The quarters of the ellipse as Bezier curves. */
  const quarters = (): Pole[][] =>
    [0, 1, 2, 3].map((k) => {
      const [c, s] = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[k]!;
      const pole = (u: number, v: number, w: number): Pole => {
        const x = long * (u * c - v * s), y = short * (u * s + v * c);
        return [(center.x + x * major.x - y * major.y) * w, (center.y + x * major.y + y * major.x) * w, w];
      };
      return [pole(1, 0, 1), pole(1, 1, Math.SQRT1_2), pole(0, 1, 1)];
    });
  return {
    from: 0,
    to: sweep,
    closed: !open,
    at,
    crossings: (region) => {
      const angles = flat ? quarters().flatMap((q) => crossingsOf(q, region).map((u) => angle(pointAt(q, u)))) : circleMeets(center, long, region);
      return angles.map((a) => (way > 0 ? ccw(first, a) : ccw(a, first)));
    },
    piece: (from, to) => (to - from > TURN - OPEN_LEAST ? [arc(from, (from + to) / 2), arc((from + to) / 2, to)] : [arc(from, to)]),
  };
}

/** The parameter is the number of the Bezier piece and the place in it. */
function splineTrack(curve: SplineCurve): Track {
  const pieces: readonly Pole[][] = bezierPieces(curve);
  const count = pieces.length;
  const at = (t: number): FlatPoint => {
    const u = curve.periodic ? ((t % count) + count) % count : Math.min(count, Math.max(0, t));
    const i = Math.min(count - 1, Math.floor(u));
    return pointAt(pieces[i]!, u - i);
  };
  return {
    from: 0,
    to: count,
    closed: curve.periodic,
    at,
    crossings: (region) => pieces.flatMap((poles, i) => crossingsOf(poles, region).map((u) => i + u)),
    piece: (from, to) => {
      const parts: Pole[][] = [];
      for (let i = Math.floor(from); i < to; i++) {
        const low = Math.max(0, from - i), high = Math.min(1, to - i);
        if (high - low < 1e-13) continue;
        let poles: readonly Pole[] = pieces[i % count]!;
        if (high < 1) [poles] = split(poles, high);
        if (low > 0) [, poles] = split(poles, low / high);
        // The next piece goes on with the weight the last one ended with; all weights of a curve times one number are the same curve.
        const same = (parts.at(-1)?.at(-1)?.[2] ?? poles[0]![2]) / poles[0]![2];
        parts.push(poles.map(([x, y, w]): Pole => [x * same, y * same, w * same]));
      }
      return parts.length ? [splineOf(parts, curve.degree)] : [];
    },
  };
}

/** Bezier curves that follow each other as one spline. */
function splineOf(parts: readonly (readonly Pole[])[], degree: number): SplineCurve {
  const poles = parts.flatMap((p, i) => (i === 0 ? p : p.slice(1)));
  return {
    kind: "spline",
    degree,
    periodic: false,
    poles: poles.map(place),
    weights: poles.map((p) => p[2]),
    knots: Array.from({ length: parts.length + 1 }, (_, i) => i),
    multiplicities: Array.from({ length: parts.length + 1 }, (_, i) => (i === 0 || i === parts.length ? degree + 1 : degree)),
  };
}

function trackOf(curve: Exclude<FlatCurve, { kind: "point" }>): Track {
  switch (curve.kind) {
    case "line":
      return lineTrack(curve);
    case "spline":
      return splineTrack(curve);
    case "circle":
    case "arc":
    case "ellipse":
    case "ellipseArc":
      return roundTrack(curve);
  }
}

// ------------------------------------------------------------------------------------------------ clipping

/** Whether a curve certainly lies wholly inside or outside, from points it cannot leave the hull of or from its size; undefined: it has to be looked at. */
function whollyInside(curve: FlatCurve, region: Region): boolean | undefined {
  if (curve.kind === "point") return outsideBy(region, curve.at) <= ON_BORDER;
  if (curve.kind === "line" || curve.kind === "spline") {
    const hull = curve.kind === "line" ? [curve.start, curve.end] : curve.poles;
    // Both regions are convex: with all points inside, everything between them is.
    if (hull.every((p) => outsideBy(region, p) <= 0)) return true;
    if (region.kind === "side") return hull.every((p) => outsideBy(region, p) > ON_BORDER) ? false : undefined;
    const { center: c, radius: r } = region;
    return hull.every((p) => p.x > c.x + r) || hull.every((p) => p.x < c.x - r) || hull.every((p) => p.y > c.y + r) || hull.every((p) => p.y < c.y - r) ? false : undefined;
  }
  const size = curve.kind === "circle" || curve.kind === "arc" ? curve.radius : curve.longRadius;
  const middle = outsideBy(region, curve.center);
  return middle + size <= 0 ? true : middle - size > ON_BORDER ? false : undefined;
}

/** Places on a stretch that is not crossed, as parts of it. More than one: a stretch outside can touch the border at any single place. */
const WITHIN = [0.21, 0.5, 0.83] as const;

const lengthOf = (track: Track, from: number, to: number): number => {
  const a = track.at(from), m = track.at((from + to) / 2), b = track.at(to);
  return Math.hypot(m.x - a.x, m.y - a.y) + Math.hypot(b.x - m.x, b.y - m.y);
};

/**
 * What of a curve lies in the region: nothing, the curve itself when all of it does, or its pieces, which end on the border. A curve that runs along the border is inside.
 * Throws a PdfError for a spline whose numbers do not belong together.
 */
export function clipCurve(curve: FlatCurve, region: Region): FlatCurve[] {
  const whole = whollyInside(curve, region);
  if (whole !== undefined) return whole ? [curve] : [];
  if (curve.kind === "point") return [];
  const track = trackOf(curve);
  const { from, to } = track;
  if (to <= from) return outsideBy(region, track.at(from)) <= ON_BORDER ? [curve] : [];
  const places = [from, ...track.crossings(region).filter((t) => t > from && t < to).sort((a, b) => a - b), to];
  // Whether each stretch is inside follows from places on it, not from counting crossings: one that only touches the border changes nothing.
  const spans: { from: number; to: number; inside: boolean }[] = [];
  const add = (a: number, b: number, inside: boolean): void => {
    const last = spans.at(-1);
    if (last?.inside === inside) last.to = b;
    else spans.push({ from: a, to: b, inside });
  };
  for (let i = 1; i < places.length; i++) {
    const a = places[i - 1]!, b = places[i]!;
    if (b <= a) continue;
    // Too short to be anything: it goes with what came before it, or with what follows.
    if (lengthOf(track, a, b) < LEAST_PIECE && places.length > 2) {
      const last = spans.at(-1);
      if (last) last.to = b;
      else places[i] = a;
      continue;
    }
    add(a, b, WITHIN.every((t) => outsideBy(region, track.at(a + (b - a) * t)) <= ON_BORDER));
  }
  if (spans.every((s) => s.inside)) return spans.length ? [curve] : [];
  const kept = spans.filter((s) => s.inside);
  const [head, tail] = [kept[0], kept.at(-1)];
  // Around a closed curve the last piece goes on where the first one begins.
  if (track.closed && head && tail && head !== tail && head.from === from && tail.to === to) {
    kept.shift();
    tail.to = to + head.to - from;
  }
  return kept.flatMap((s) => track.piece(s.from, s.to));
}

// ------------------------------------------------------------------------------------------------ points along a curve

/** Halvings of a spline before it is taken as it is: more than any curve on paper needs. */
const MOST_HALVINGS = 14;
/** Points along one round curve, at most. */
const MOST_STEPS = 20_000;

/** Whether every pole lies nearer than `tolerance` to the straight way from the first to the last, so that the curve does too. */
function isFlat(poles: readonly Pole[], tolerance: number): boolean {
  const points = poles.map(place), a = points[0]!, b = points.at(-1)!;
  const d = { x: b.x - a.x, y: b.y - a.y }, square = d.x * d.x + d.y * d.y;
  return points.every((p) => {
    const t = square === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / square));
    return Math.hypot(p.x - a.x - d.x * t, p.y - a.y - d.y * t) <= tolerance;
  });
}

/** Points along a curve, its ends exactly; the straight way between two of them leaves the curve by no more than `tolerance`. Throws like clipCurve. */
export function pointsAlong(curve: FlatCurve, tolerance: number): FlatPoint[] {
  switch (curve.kind) {
    case "point":
      return [curve.at];
    case "line":
      return [curve.start, curve.end];
    case "spline": {
      const out: FlatPoint[] = [];
      const add = (poles: readonly Pole[], depth: number): void => {
        if (depth >= MOST_HALVINGS || isFlat(poles, tolerance)) out.push(place(poles.at(-1)!));
        else for (const half of split(poles, 0.5)) add(half, depth + 1);
      };
      const pieces: readonly Pole[][] = bezierPieces(curve);
      out.push(place(pieces[0]![0]!));
      for (const poles of pieces) add(poles, 0);
      return out;
    }
    case "circle":
    case "arc":
    case "ellipse":
    case "ellipseArc": {
      const track = roundTrack(curve);
      const size = curve.kind === "circle" || curve.kind === "arc" ? curve.radius : curve.longRadius;
      const step = 2 * Math.acos(Math.max(0, 1 - tolerance / size));
      const count = Math.min(MOST_STEPS, Math.max(1, Math.ceil(track.to / step)));
      const out = Array.from({ length: count + 1 }, (_, i) => track.at((track.to * i) / count));
      // A round line that closes ends exactly where it began.
      if (track.closed) out[count] = out[0]!;
      return out;
    }
  }
}
