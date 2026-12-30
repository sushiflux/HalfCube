// A sketch on a sheet as marks of the finished sheet: its lines, circles and arcs, and, where the sketch says so, its dimensions with the arrows, the text and the numbers
// of the sheet. Construction geometry, single points, the signs of constraints and the colours of the solver's states belong to the editor and are never drawn here.
// Coordinates of the sketch have v up; everything that comes out is in mm of paper, y down. Pure functions.
import { angleRays, geometryOf, labelPosition, measuredSegment, type LabelGeometry, type UV } from "../../document/dimension-label.ts";
import { projectedOfRefs } from "../../document/drawing-sketch.ts";
import { isDimension, type Dimension, type DrawingSheetSketch, type DrawingView, type SketchData } from "../../document/types.ts";
import { MAX_DRAWING_PAPER_MM } from "../../engine/generated/protocol.ts";
import type { AngleLeg } from "../angle.ts";
import type { FlatCurve, FlatPoint } from "../curves.ts";
import { arrowPoints, drawAngle, drawLeader, paperView, type DrawnDimension, type PaperView } from "../dimension.ts";
import { fill, lineCurve, stroke, text } from "../marks.ts";
import { ARROW_LENGTH, DESCENT, EXTENSION_GAP, EXTENSION_OVER, TEXT_HEIGHT } from "../paper.ts";
import { estimateWidth } from "../text.ts";
import { dimensionWords, type DimensionFormat } from "../tolerance.ts";
import { LINE_WIDTHS, type MeasureText, type NoSketchReason, type SceneBox, type SceneMark, type SceneOwner } from "../types.ts";
import { motherOf } from "../view-basis.ts";
import { SHAPE_DASH } from "./shapes.ts";

/** How a sketch lies on the paper. */
export interface SketchPlace {
  /** Where a place of the sketch is on the paper (`at`), and how many mm of paper one mm of the sketch takes (`factor`). */
  readonly paper: PaperView;
  /** What the sketch is tied to cannot be trusted any more: it is seen on the screen and never on paper. */
  readonly lost?: true;
}

/** The place of a sketch on the paper itself: its origin is the lower left corner of the sheet. */
export const onThePaper = (paperHeight: number): SketchPlace => ({ paper: paperView({ minU: 0, minV: 0, maxU: 0, maxV: 0 }, 0, paperHeight, 1) });

/**
 * The place of a sketch on its sheet; undefined: it is not drawn, because its view is not on the sheet. `paperOf`: where the places of the model lie in a view
 * (ViewFrame.papers.model), so that the sketch moves and grows with it. `lost`: see SketchPlace.
 */
export function placeOfSketch(sketch: Pick<DrawingSheetSketch, "view">, paperHeight: number, paperOf?: (view: string) => PaperView | null | undefined, lost?: boolean): SketchPlace | undefined {
  if (sketch.view === undefined) return onThePaper(paperHeight);
  const paper = paperOf?.(sketch.view);
  return paper ? { paper, ...(lost ? { lost: true as const } : {}) } : undefined;
}

/**
 * Whether a sketch can lie on a view: one mm of it has to be one mm of the part everywhere in the picture. So not on a pictorial view or a detail of one, not on a view that
 * leaves a piece out, and not on a section whose line turns off. `views`: all of its sheet.
 */
export function canCarrySketch(view: DrawingView, views: readonly DrawingView[]): { readonly ok: true } | { readonly ok: false; readonly reason: NoSketchReason } {
  const seen = view.kind === "detail" ? (motherOf(view, views) ?? view) : view;
  const reason: NoSketchReason | null = seen.kind === "pictorial" ? (seen.explode ? "exploded" : "pictorial") : view.shorten ? "shortened" : seen.cut?.bend ? "bent" : null;
  return reason ? { ok: false, reason } : { ok: true };
}

export interface SketchMarks {
  readonly marks: readonly SceneMark[];
  /** Where the numbers of its dimensions stand on the paper. */
  readonly numbers: readonly SceneBox[];
  /** A dimension that belongs on the paper stands so far beside it that it is not drawn at all. */
  readonly leftOut: boolean;
}

/** A line, a radius or a number below this is nothing: it would print as a dot. */
const NOTHING_MM = 1e-6;
/** A dimension any part of which lies farther than this from the corner of the paper, in mm, is left out whole: no sheet reaches there. */
const FAR_MM = 10 * MAX_DRAWING_PAPER_MM;
/** The smallest radius of the arc of an angle. */
const LEAST_ARC_MM = 5;
/** The least length of a leader: its arrow head and a little line. */
const LEAST_LEADER_MM = ARROW_LENGTH + 1;
const FULL = 2 * Math.PI;

const add = (a: FlatPoint, b: FlatPoint, times = 1): FlatPoint => ({ x: a.x + b.x * times, y: a.y + b.y * times });
const way = (from: FlatPoint, to: FlatPoint): FlatPoint => ({ x: to.x - from.x, y: to.y - from.y });
const long = (v: FlatPoint): number => Math.hypot(v.x, v.y);
const dot = (a: FlatPoint, b: FlatPoint): number => a.x * b.x + a.y * b.y;
const near = (p: FlatPoint): boolean => Math.abs(p.x) <= FAR_MM && Math.abs(p.y) <= FAR_MM;
const turned = (angle: number): number => ((angle % FULL) + FULL) % FULL;

/** The lines, circles and arcs that are drawn: all but the construction ones, each as a curve of its own. */
function sketchCurves(sketch: SketchData, { paper }: SketchPlace): FlatCurve[] {
  const points = new Map(sketch.points.map((p) => [p.id, p]));
  const place = (id: string): FlatPoint | undefined => {
    const p = points.get(id);
    return p && paper.at(p.x, p.y);
  };
  const out: FlatCurve[] = [];
  for (const l of sketch.lines) {
    const a = place(l.p1), b = place(l.p2);
    if (!l.construction && a && b && long(way(a, b)) > NOTHING_MM) out.push(lineCurve(a.x, a.y, b.x, b.y));
  }
  for (const c of sketch.circles) {
    const center = place(c.center), radius = c.radius * paper.factor;
    if (!c.construction && center && radius > NOTHING_MM) out.push({ kind: "circle", center, radius });
  }
  for (const a of sketch.arcs ?? []) {
    const center = place(a.center), start = place(a.start), end = place(a.end);
    if (a.construction || !center || !start || !end) continue;
    const radius = long(way(center, start)), toEnd = way(center, end);
    if (!(radius > NOTHING_MM)) continue;
    // The start gives the radius; the end only says where the arc stops, so it is brought onto the circle.
    const stop = long(toEnd) > 0 ? add(center, toEnd, radius / long(toEnd)) : start;
    // It runs counter-clockwise from start to end. Where both ends are one place it is the whole circle or nothing, whichever it is nearer to.
    if (long(way(start, stop)) > NOTHING_MM) out.push({ kind: "arc", center, radius, start, end: stop });
    else {
      const c = points.get(a.center)!, s = points.get(a.start)!, e = points.get(a.end)!;
      const sweep = turned(Math.atan2(e.y - c.y, e.x - c.x) - Math.atan2(s.y - c.y, s.x - c.x)) || FULL;
      if (sweep > Math.PI) out.push({ kind: "circle", center, radius });
    }
  }
  return out;
}

/** What is drawn of one dimension. */
type Figure = Pick<DrawnDimension, "lines" | "extensions" | "curves" | "arrows" | "text" | "textBox">;

interface Words {
  readonly label: string;
  readonly width: number;
}

/**
 * A dimension line from `p1` to `p2`, the places beside the measured points `a` and `b`, with the number where the user put it (`at`): on the line, above or left of it,
 * beside a slanted one. A number that does not fit between the arrows where it lies goes beyond the second one.
 */
function straight(a: FlatPoint, b: FlatPoint, p1: FlatPoint, p2: FlatPoint, at: FlatPoint, { label, width }: Words): Figure {
  const span = long(way(p1, p2));
  const t = { x: (p2.x - p1.x) / span, y: (p2.y - p1.y) / span };
  const level = Math.abs(t.y) < 1e-6, upright = Math.abs(t.x) < 1e-6;
  // The room the number takes along the line: a slanted one stays level.
  const half = (level || upright ? width : Math.abs(t.x) * width + Math.abs(t.y) * TEXT_HEIGHT) / 2;
  const inside = span > 2 * ARROW_LENGTH + 0.4 - 1e-6;
  let along = dot(way(p1, at), t);
  if (along >= 0 && along <= span && !(2 * half + 1.6 < span + 1e-6)) along = span + ARROW_LENGTH + 1 + half;
  const tail = inside ? 0 : 2 * ARROW_LENGTH;
  let from = -tail, to = span + tail;
  if (along < 0) from = Math.min(from, along - half - 1);
  if (along > span) to = Math.max(to, along + half + 1);

  const extensions = [[a, p1], [b, p2]].flatMap(([point, foot]) => {
    const out = way(point!, foot!), length = long(out);
    if (!(length > EXTENSION_GAP)) return [];
    const unit = { x: out.x / length, y: out.y / length };
    return [[add(point!, unit, EXTENSION_GAP), add(foot!, unit, EXTENSION_OVER)] as const];
  });
  const sign = inside ? 1 : -1;
  const arrows = [{ tip: p1, direction: { x: -sign * t.x, y: -sign * t.y } }, { tip: p2, direction: { x: sign * t.x, y: sign * t.y } }];

  const on = add(p1, t, along);
  const deep = TEXT_HEIGHT * (1 + DESCENT);
  let text: Figure["text"], textBox: SceneBox;
  if (level) {
    const base = { x: on.x, y: p1.y - 1 };
    text = { text: label, at: base, anchor: "middle" };
    textBox = { x: base.x - width / 2, y: base.y - TEXT_HEIGHT, width, height: deep };
  } else if (upright) {
    const base = { x: p1.x - 1, y: on.y };
    text = { text: label, at: base, anchor: "middle", upright: true };
    textBox = { x: base.x - TEXT_HEIGHT, y: base.y - width / 2, width: deep, height: width };
  } else {
    // Away from the measured points; above the line where it runs through them.
    const off = way(a, p1);
    const up = t.x > 0 ? { x: t.y, y: -t.x } : { x: -t.y, y: t.x };
    const side = long(off) > NOTHING_MM && dot(off, up) < 0 ? { x: -up.x, y: -up.y } : up;
    const centre = add(on, side, 1.2 + (Math.abs(side.x) * width) / 2 + (Math.abs(side.y) * TEXT_HEIGHT) / 2);
    text = { text: label, at: { x: centre.x, y: centre.y + TEXT_HEIGHT / 2 }, anchor: "middle" };
    textBox = { x: centre.x - width / 2, y: centre.y - TEXT_HEIGHT / 2, width, height: deep };
  }
  return { lines: [[add(p1, t, from), add(p1, t, to)]], extensions, arrows, text, textBox };
}

/** The number of a dimension as the sheet writes it; a reference dimension stands in brackets. */
function wordsOf(d: Dimension, value: number, format: DimensionFormat, measure: MeasureText): Words {
  const kind = d.kind === "diameter" || d.kind === "radius" || d.kind === "angle" ? d.kind : "distance";
  const label = dimensionWords({ kind, ...(d.driving ? {} : { bracket: true }) }, value, format).text;
  return { label, width: Math.max(measure(label, TEXT_HEIGHT, false), estimateWidth(label, TEXT_HEIGHT)) };
}

/** `far`: it has a place, but beyond any sheet. Null: there is nothing to draw, as in the editor. */
type Drawn = Figure | "far" | null;

function angleFigure(d: Dimension, g: LabelGeometry, { paper }: SketchPlace, at: FlatPoint, format: DimensionFormat, measure: MeasureText): Drawn {
  const rays = angleRays(d.refs, d.reverse, g);
  const lines = [g.line(d.refs[0] ?? ""), g.line(d.refs[1] ?? "")];
  if (!rays) return null;
  let { start, sweep } = rays;
  // The arc is the one between the two rays that is at most half a turn.
  const swapped = sweep > Math.PI + 1e-9;
  if (swapped) {
    start += sweep;
    sweep = FULL - sweep;
    lines.reverse();
  }
  if (!(sweep > 1e-6)) return null;
  const [u, v] = rays.vertex;
  const centre = paper.at(u, v);
  if (!near(centre)) return "far";
  const leg = (angle: number, line: { a: UV; b: UV }): AngleLeg => {
    const du = Math.cos(angle), dv = Math.sin(angle);
    const [p, q] = [line.a, line.b].map((e) => (e[0] - u) * du + (e[1] - v) * dv) as [number, number];
    return { du, dv, reach: [Math.min(p, q), Math.max(p, q)] };
  };
  const value = d.driving && d.reverse && !swapped ? d.value.value : (sweep * 180) / Math.PI;
  const words = wordsOf(d, value, format, measure);
  const radius = Math.min(MAX_DRAWING_PAPER_MM, Math.max(LEAST_ARC_MM, long(way(centre, at))));
  return drawAngle(paper, { kind: "angle", u, v, sector: 0, legs: [leg(start, lines[0]!), leg(start + sweep, lines[1]!)] }, radius, words.label, words.width, []);
}

/** A leader from the rim of a circle or arc to where the number was put. */
function roundFigure(d: Dimension, g: LabelGeometry, { paper }: SketchPlace, put: UV, at: FlatPoint, format: DimensionFormat, measure: MeasureText): Drawn {
  const circle = g.circle(d.refs[0] ?? "");
  if (!circle) return null;
  const { c, r } = circle;
  const out = Math.hypot(put[0] - c[0], put[1] - c[1]);
  let angle = out > NOTHING_MM ? Math.atan2(put[1] - c[1], put[0] - c[0]) : Math.PI / 4;
  // Of an arc the leader touches what is there of it: towards the number, else its middle.
  const arc = g.arc?.(d.refs[0] ?? "");
  if (arc && turned(angle - arc.start) > arc.sweep + 1e-9) angle = arc.start + arc.sweep / 2;
  const touch = paper.at(c[0] + r * Math.cos(angle), c[1] + r * Math.sin(angle));
  if (!near(touch)) return "far";
  const words = wordsOf(d, d.driving ? d.value.value : d.kind === "diameter" ? 2 * r : r, format, measure);
  let to = way(touch, at);
  if (long(to) < LEAST_LEADER_MM) to = { x: Math.cos(angle) * 2 * LEAST_LEADER_MM, y: -Math.sin(angle) * 2 * LEAST_LEADER_MM };
  return drawLeader(touch, to, words.label, words.width);
}

function figureOf(d: Dimension, g: LabelGeometry, place: SketchPlace, format: DimensionFormat, measure: MeasureText): Drawn {
  const label = labelPosition(d.kind, d.refs, d.label, g, d.reverse);
  if (!label) return null;
  const at = place.paper.at(label.x, label.y);
  if (!near(at)) return "far";
  if (d.kind === "angle") return angleFigure(d, g, place, at, format, measure);
  if (d.kind === "diameter" || d.kind === "radius") return roundFigure(d, g, place, [label.x, label.y], at, format, measure);

  let from: UV, to: UV;
  if (d.kind === "distance") {
    const segment = measuredSegment(d.refs, g);
    if (!segment) return null;
    ({ a: from, b: to } = segment);
  } else {
    const a = g.point(d.refs[0] ?? ""), b = g.point(d.refs[1] ?? "");
    if (!a || !b) return null;
    [from, to] = [a, b];
  }
  const a = place.paper.at(from[0], from[1]), b = place.paper.at(to[0], to[1]);
  let p1: FlatPoint, p2: FlatPoint;
  if (d.kind === "distanceX") [p1, p2] = [{ x: a.x, y: at.y }, { x: b.x, y: at.y }];
  else if (d.kind === "distanceY") [p1, p2] = [{ x: at.x, y: a.y }, { x: at.x, y: b.y }];
  else {
    const length = long(way(a, b));
    if (!(length > NOTHING_MM)) return null;
    const n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    const off = dot(way(a, at), n);
    [p1, p2] = [add(a, n, off), add(b, n, off)];
  }
  if (!(long(way(p1, p2)) > NOTHING_MM)) return null;
  // A reference dimension is measured on the sketch as it is: what is stored of its value is what it had when it was made.
  const measured = d.kind === "distanceX" ? Math.abs(to[0] - from[0]) : d.kind === "distanceY" ? Math.abs(to[1] - from[1]) : Math.hypot(to[0] - from[0], to[1] - from[1]);
  return straight(a, b, p1, p2, at, wordsOf(d, d.driving ? d.value.value : measured, format, measure));
}

/** Everything of a figure lies where a sheet could be. */
function reachable({ lines, extensions, curves = [], arrows, textBox }: Figure): boolean {
  const points = [...lines, ...extensions].flat();
  points.push(...arrows.map((a) => a.tip), { x: textBox.x, y: textBox.y }, { x: textBox.x + textBox.width, y: textBox.y + textBox.height });
  for (const c of curves) if (c.kind === "arc") points.push(c.center, c.start, c.end);
  return points.every(near);
}

function figureMarks(owner: SceneOwner, { lines, extensions, curves = [], arrows, text: words }: Figure): SceneMark[] {
  return [
    stroke(owner, [...[...extensions, ...lines].map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y)), ...curves]),
    ...arrows.map((a) => fill(owner, arrowPoints(a))),
    text(owner, words.text, words.at.x, words.at.y, { anchor: words.anchor, upright: words.upright }),
  ];
}

/** `format` and `measure`: those of the sheet the sketch lies on. What the sketch is tied to lies where its refs say it was last. */
export function sheetSketchMarks(x: DrawingSheetSketch, place: SketchPlace, format: DimensionFormat, measure: MeasureText): SketchMarks {
  const own: SceneOwner = { kind: "sheetSketch", id: x.id, ...(place.lost ? { lost: true as const } : {}) };
  const marks: SceneMark[] = sketchCurves(x.sketch, place).map((curve) => stroke(own, [curve], x.wide ? LINE_WIDTHS.edge : LINE_WIDTHS.thin, x.dashed ? SHAPE_DASH : undefined));
  const numbers: SceneBox[] = [];
  let leftOut = false;
  if (x.showDimensions) {
    const g = geometryOf({ ...x.sketch, projected: x.refs ? projectedOfRefs(x.refs) : null });
    for (const d of x.sketch.constraints) {
      if (!isDimension(d)) continue;
      const figure = figureOf(d, g, place, format, measure);
      if (figure === null) continue;
      if (figure === "far" || !reachable(figure)) {
        leftOut = true;
        continue;
      }
      marks.push(...figureMarks({ ...own, dimension: d.id }, figure));
      numbers.push(figure.textBox);
    }
  }
  if (!place.lost) return { marks, numbers, leftOut };
  return { marks: marks.map((m) => ({ ...m, screenOnly: true as const })), numbers: [], leftOut: false };
}
