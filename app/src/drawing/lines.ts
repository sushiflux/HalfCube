// The lines of one view on the paper: what the view shows of the engine's curves, marks for edges that are seen later, and the arrow for the grain. Curves stay exact
// (circles and ellipses stay circles and ellipses). Pure functions.
import type { DrawingBodyRef, DrawingView } from "../document/types.ts";
import type { FlatCurve, FlatPoint, ViewLine, ViewLines } from "./curves.ts";
import type { PaperView } from "./dimension.ts";
import { SIGHT_DASH, doubleArrow, stroke } from "./marks.ts";
import { entryOf } from "./requests.ts";
import { LINE_WIDTHS, type SceneBox, type SceneStroke, type ShownBody } from "./types.ts";

/**
 * A curve of a view as it lies on the sheet, or null for a point. Turning the y coordinate over does not turn the picture, so an arc keeps the sense it has for the eye:
 * an arc of a view still runs counter-clockwise and gets no `clockwise`.
 */
export function paperCurve(view: PaperView, curve: FlatCurve): FlatCurve | null {
  const p = (q: FlatPoint) => view.at(q.x, q.y);
  const f = view.factor;
  switch (curve.kind) {
    case "point":
      return null;
    case "line":
      return { kind: "line", start: p(curve.start), end: p(curve.end) };
    case "circle":
      return { kind: "circle", center: p(curve.center), radius: curve.radius * f };
    case "arc":
      return { ...curve, center: p(curve.center), radius: curve.radius * f, start: p(curve.start), end: p(curve.end) };
    case "ellipse":
      return { ...curve, center: p(curve.center), major: { x: curve.major.x, y: -curve.major.y }, longRadius: curve.longRadius * f, shortRadius: curve.shortRadius * f };
    case "ellipseArc":
      return { ...curve, center: p(curve.center), major: { x: curve.major.x, y: -curve.major.y }, longRadius: curve.longRadius * f, shortRadius: curve.shortRadius * f, start: p(curve.start), end: p(curve.end) };
    case "spline":
      return { ...curve, poles: curve.poles.map(p) };
  }
}

const q = (n: number): number => Math.round(n * 1000);
const pointKey = (p: FlatPoint): string => `${q(p.x)} ${q(p.y)}`;

function curveKey(c: FlatCurve): string {
  switch (c.kind) {
    case "point":
      return pointKey(c.at);
    case "line": {
      const [a, b] = [pointKey(c.start), pointKey(c.end)];
      return a < b ? `${a} ${b}` : `${b} ${a}`;
    }
    case "circle":
      return `o ${pointKey(c.center)} ${q(c.radius)}`;
    case "arc":
      return `a ${pointKey(c.center)} ${q(c.radius)} ${pointKey(c.start)} ${pointKey(c.end)} ${c.clockwise ? 1 : 0}`;
    case "ellipse":
      return `e ${pointKey(c.center)} ${pointKey(c.major)} ${q(c.longRadius)} ${q(c.shortRadius)}`;
    case "ellipseArc":
      return `f ${pointKey(c.center)} ${pointKey(c.major)} ${q(c.longRadius)} ${q(c.shortRadius)} ${pointKey(c.start)} ${pointKey(c.end)} ${c.clockwise ? 1 : 0}`;
    case "spline":
      return `s ${c.degree} ${c.poles.map(pointKey).join(" ")} ${c.weights.map(q).join(" ")} ${c.knots.map(q).join(" ")}`;
  }
}

/** Dashed straight lines that lie along each other would blur into one full line: each later one keeps only what is not covered yet. */
function clipDashes(strokes: readonly SceneStroke[]): SceneStroke[] {
  const groups = new Map<string, { s: SceneStroke; from: number; to: number; d: FlatPoint; base: FlatPoint; index: number }[]>();
  const out: (SceneStroke | null)[] = [...strokes];
  strokes.forEach((s, index) => {
    const c = s.curves[0];
    if (!s.dash || c?.kind !== "line") return;
    const length = Math.hypot(c.end.x - c.start.x, c.end.y - c.start.y);
    if (length < 1e-9) return;
    let d = { x: (c.end.x - c.start.x) / length, y: (c.end.y - c.start.y) / length };
    if (d.x < -1e-9 || (Math.abs(d.x) <= 1e-9 && d.y < 0)) d = { x: -d.x, y: -d.y };
    const across = -c.start.x * d.y + c.start.y * d.x;
    const key = `${q(d.x)} ${q(d.y)} ${q(across)}`;
    const a = c.start.x * d.x + c.start.y * d.y, b = c.end.x * d.x + c.end.y * d.y;
    const base = { x: c.start.x - a * d.x, y: c.start.y - a * d.y };
    (groups.get(key) ?? groups.set(key, []).get(key)!).push({ s, from: Math.min(a, b), to: Math.max(a, b), d, base, index });
  });
  for (const group of groups.values()) {
    group.sort((a, b) => a.from - b.from || a.index - b.index);
    let covered = -Infinity;
    for (const g of group) {
      const from = Math.max(g.from, covered);
      if (g.to - from <= 1e-6) out[g.index] = null;
      else if (from > g.from + 1e-6) {
        const at = (t: number) => ({ x: g.base.x + g.d.x * t, y: g.base.y + g.d.y * t });
        out[g.index] = { ...g.s, curves: [{ kind: "line", start: at(from), end: at(g.to) }] };
      }
      covered = Math.max(covered, g.to);
    }
  }
  return out.filter((s): s is SceneStroke => s !== null);
}

const entryIn = (at: DrawingBodyRef, bodies: readonly ShownBody[]): number => entryOf(at, bodies) ?? -1;

/** The dashes of hidden edges: shorter on a view that is very low. */
export function hiddenDash(view: PaperView): number[] {
  const short = Math.round(Math.min(1.6, Math.max(0.6, Math.min(view.width, view.height) * 0.32)) * 100) / 100;
  return [short, Math.round(short * 56) / 100];
}

/** Tells of each line whether a view draws it: not when the user left it or its body out, a hidden or a smooth one only where the view shows them. */
export function drawnIn(view: DrawingView, bodies: readonly ShownBody[]): (line: ViewLine) => boolean {
  const shown = new Set(view.shown.map((l) => `${entryIn(l.at, bodies)} ${l.edge}`));
  const omittedBodies = new Set<number>();
  const omitted = new Set<string>();
  for (const l of view.omitted) {
    const entry = entryIn(l.at, bodies);
    if (l.kind === "body") omittedBodies.add(entry);
    else if (l.kind === "edge") omitted.add(`${entry} edge ${l.edge}`);
    else omitted.add(`${entry} outline ${l.face}`);
  }
  return (line) => {
    if (omittedBodies.has(line.entry) || omitted.has(`${line.entry} ${line.class === "outline" ? "outline" : "edge"} ${line.name}`)) return false;
    if (!line.visible && !view.hidden) return false;
    return line.class !== "smooth" || view.smooth === true || shown.has(`${line.entry} ${line.name}`);
  };
}

/** Every line the view shows, hidden ones first so that visible ones lie on top. */
export function viewStrokes(view: DrawingView, lines: ViewLines, paper: PaperView, bodies: readonly ShownBody[]): SceneStroke[] {
  const isDrawn = drawnIn(view, bodies);
  const dash = hiddenDash(paper);
  const seen = new Set<string>();
  const out: SceneStroke[] = [];
  const draw = (line: ViewLine) => {
    if (!isDrawn(line)) return;
    const outline = line.class === "outline", smooth = line.class === "smooth";
    const curve = paperCurve(paper, line.curve);
    if (!curve) return;
    const key = `${line.visible ? 1 : 0}${smooth ? 1 : 0}${line.class === "break" ? "b" : ""} ${curveKey(curve)}`;
    if (seen.has(key)) return;
    seen.add(key);
    // Where a face breaks off at a broken-out place there is no edge.
    const broken = line.class === "break";
    const width = line.visible && !smooth && !broken ? LINE_WIDTHS.edge : LINE_WIDTHS.thin;
    out.push(stroke({ kind: "line", view: view.id, entry: line.entry, name: line.name, outline, ...(line.class === "cut" ? { cut: true as const } : {}), ...(broken ? { broken: true as const } : {}) }, [curve], width, line.visible ? undefined : dash));
  };
  for (const line of lines.lines) if (!line.visible) draw(line);
  for (const line of lines.lines) if (line.visible) draw(line);
  return clipDashes(out);
}

/** How far the mark of a seen edge lies from it, towards the outside of the view. */
const SIGHT_GAP = 1.2;

export function sightStrokes(view: DrawingView, lines: ViewLines, paper: PaperView, bodies: readonly ShownBody[]): SceneStroke[] {
  if (view.sight.length === 0) return [];
  const marked = new Set(view.sight.map((l) => `${entryIn(l.at, bodies)} ${l.edge}`));
  const centre = { x: paper.x + paper.width / 2, y: paper.y + paper.height / 2 };
  const seen = new Set<string>();
  const out: SceneStroke[] = [];
  for (const line of lines.lines) {
    if (!line.visible || line.class === "outline" || !marked.has(`${line.entry} ${line.name}`)) continue;
    const curve = paperCurve(paper, line.curve);
    let beside: FlatCurve | undefined;
    if (curve?.kind === "line") {
      const { start: a, end: b } = curve;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
      if (((a.x + b.x) / 2 - centre.x) * n.x + ((a.y + b.y) / 2 - centre.y) * n.y < 0) n = { x: -n.x, y: -n.y };
      const move = (p: FlatPoint) => ({ x: p.x + n.x * SIGHT_GAP, y: p.y + n.y * SIGHT_GAP });
      beside = { kind: "line", start: move(a), end: move(b) };
    } else if (curve?.kind === "circle") beside = { ...curve, radius: curve.radius + SIGHT_GAP };
    else if (curve?.kind === "arc") {
      const grow = (p: FlatPoint) => ({ x: curve.center.x + ((p.x - curve.center.x) * (curve.radius + SIGHT_GAP)) / curve.radius, y: curve.center.y + ((p.y - curve.center.y) * (curve.radius + SIGHT_GAP)) / curve.radius });
      beside = { ...curve, radius: curve.radius + SIGHT_GAP, start: grow(curve.start), end: grow(curve.end) };
    }
    if (!beside || seen.has(curveKey(beside))) continue;
    seen.add(curveKey(beside));
    out.push(stroke({ kind: "view", id: view.id, sign: { kind: "sight", entry: line.entry, name: line.name } }, [beside], LINE_WIDTHS.edge, SIGHT_DASH));
  }
  return out;
}

const ARROW_ROOM = 30;
/** Where the arrow is tried across the view, from its middle outwards. */
const ARROW_SHIFTS = [0, -4, 4, -8, 8, -12, 12, -18, 18, -24, 24];

/**
 * The arrow for the grain, along the view and clear of what lies there (`blocked`, on the paper: openings and the leaders inside the view), as near the middle as it can
 * be.
 */
export function grainStroke(view: DrawingView, paper: PaperView, blocked: readonly SceneBox[]): SceneStroke | null {
  if (!view.grain) return null;
  const horizontal = view.grain === "horizontal";
  const low = horizontal ? paper.x : paper.y;
  const high = low + (horizontal ? paper.width : paper.height);
  const near = horizontal ? paper.y : paper.x;
  const far = near + (horizontal ? paper.height : paper.width);
  const usual = horizontal ? paper.y + paper.height / 2 + 2 : paper.x + paper.width / 2;
  const length = (f: [number, number]) => f[1] - f[0];
  const off = (f: [number, number]) => Math.abs((f[0] + f[1]) / 2 - (low + high) / 2);
  /** The free stretches of the line at `across`. */
  const freeAt = (across: number): [number, number][] => {
    const taken = blocked
      .filter((h) => (horizontal ? h.y < across + 3 && h.y + h.height > across - 3 : h.x < across + 3 && h.x + h.width > across - 3))
      .map((h): [number, number] => (horizontal ? [h.x, h.x + h.width] : [h.y, h.y + h.height]))
      .sort((a, b) => a[0] - b[0]);
    const free: [number, number][] = [];
    let from = low;
    for (const [a, b] of [...taken, [high, high] satisfies [number, number]]) {
      if (Math.min(a, high) > from) free.push([from, Math.min(a, high)]);
      from = Math.max(from, b);
    }
    return free;
  };
  const places = ARROW_SHIFTS.map((shift) => usual + shift)
    .filter((across, i) => i === 0 || (across > near + 3 && across < far - 3))
    .map((across) => ({ across, free: freeAt(across) }));
  // The first line with room for the whole arrow, on it the stretch nearest the middle; else the widest stretch anywhere.
  const roomy = places.map(({ across, free }) => ({ across, stretch: free.filter((f) => length(f) >= ARROW_ROOM).sort((p, q) => off(p) - off(q))[0] })).find((p) => p.stretch);
  const widest = places
    .flatMap(({ across, free }) => free.map((stretch) => ({ across, stretch })))
    .sort((p, q) => length(q.stretch) - length(p.stretch))[0];
  const chosen = roomy ?? (widest && length(widest.stretch) >= 10 ? widest : undefined);
  const across = chosen?.across ?? usual;
  const [from, to] = chosen?.stretch ?? [low, high];
  const centre = (from + to) / 2;
  const half = Math.max(2, Math.min(24, to - from - 6)) / 2;
  const at = (s: number): FlatPoint => (horizontal ? { x: s, y: across } : { x: across, y: s });
  return stroke({ kind: "view", id: view.id, sign: { kind: "grain" } }, doubleArrow(at(centre - half), at(centre + half)));
}
