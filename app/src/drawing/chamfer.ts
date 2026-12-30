// The size of a chamfer from the view that shows it from the side: there it is a short slanted line between two others, and its two legs lie along those. Measured in the
// lines of the view, so it works for bodies without steps too. Pure functions.
import { quatOf, tupleOf, xyzOf } from "../assembly/doc-vectors.ts";
import { applyDirection, applyPlacement } from "../assembly/placement.ts";
import type { BodyFace } from "../engine/generated/protocol.ts";
import type { BodyView } from "../model/editors.ts";
import type { FlatPoint, ViewLine } from "./curves.ts";
import type { ShownEntry } from "./shown.ts";
import { dimensionText, roundNoise } from "./text.ts";
import { toView, type ViewBasis, type ViewPoint } from "./viewspace.ts";

/** Below this two places of a view are the same, in mm of the model. */
const NEAR = 1e-3;
/** The part of a direction below which two lines run the same way or stand square on each other: about 0.006 degrees. */
const STRAIGHT = 1e-4;

/** notInView: the view does not show the chamfer from the side. notSquare: the faces beside it do not stand square on each other, or it cannot be told which they are, so it has no length and angle of this kind. */
export type ChamferRefusal = "notInView" | "notSquare";
/** Why a dimension of a chamfer says nothing. notAlike: it speaks for several, and they are not all alike any more, or that cannot be told. */
export type ChamferLoss = ChamferRefusal | "notAlike";

export interface Chamfer {
  /** Along one of the faces beside it, in mm: along the longer leg, of a round one along the axis it goes around. */
  readonly length: number;
  /** Between that leg and the chamfer, in degrees. */
  readonly angle: number;
  /** The ends of its line in the view, and its middle, where the leader points. */
  readonly ends: readonly [ViewPoint, ViewPoint];
  readonly middle: ViewPoint;
  /** Of a round one that is seen on both sides of its axis: the middle of its line over there. */
  readonly other?: ViewPoint;
}

/** A face of the body as the model has it, its plane in the space of the drawing. */
export type ChamferFace = Pick<BodyFace, "name" | "refName" | "surface" | "plane">;

/** The faces of a shown body where they lie in the drawing; undefined when the model has no such body. */
export function chamferFaces(entry: ShownEntry | undefined, bodies: readonly Pick<BodyView, "id" | "faces">[]): ChamferFace[] | undefined {
  const faces = entry && bodies.find((b) => b.id === entry.body)?.faces;
  if (!faces || !entry.place) return faces && [...faces];
  const { move, turn } = entry.place, placement = { move: tupleOf(move), turn: quatOf(turn) };
  return faces.map((f) => (f.plane ? { ...f, plane: { ...f.plane, point: xyzOf(applyPlacement(placement, tupleOf(f.plane.point))), normal: xyzOf(applyDirection(placement, tupleOf(f.plane.normal))) } } : f));
}

type Line = { readonly line: ViewLine; readonly a: FlatPoint; readonly b: FlatPoint };

const minus = (p: FlatPoint, q: FlatPoint): FlatPoint => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: FlatPoint, q: FlatPoint): number => p.x * q.x + p.y * q.y;
const cross = (p: FlatPoint, q: FlatPoint): number => p.x * q.y - p.y * q.x;
const lengthOf = (p: FlatPoint): number => Math.hypot(p.x, p.y);
const unit = (p: FlatPoint): FlatPoint => ({ x: p.x / lengthOf(p), y: p.y / lengthOf(p) });
const near = (p: FlatPoint, q: FlatPoint): boolean => lengthOf(minus(p, q)) < NEAR;

const straight = (lines: readonly ViewLine[], entry: number): Line[] =>
  lines.flatMap((line) => (line.entry === entry && line.curve.kind === "line" && !near(line.curve.start, line.curve.end) ? [{ line, a: line.curve.start, b: line.curve.end }] : []));

/** A flat face as the view shows it from its edge: a point of it and the way its line runs; null when it is seen otherwise. */
function traceOf(face: ChamferFace, basis: ViewBasis): { readonly at: FlatPoint; readonly along: FlatPoint; readonly w: number } | null {
  if (!face.plane) return null;
  const normal = toView(basis, face.plane.normal), at = toView(basis, face.plane.point);
  return Math.abs(normal.w) > STRAIGHT ? null : { at: { x: at.u, y: at.v }, along: unit({ x: -normal.v, y: normal.u }), w: at.w };
}

const onLine = (p: FlatPoint, at: FlatPoint, along: FlatPoint): boolean => Math.abs(cross(along, minus(p, at))) < NEAR;

/** The face a clicked line of a view shows from the side, the nearest to the eye of several; undefined when there is none. `faces`: those of the body, in the space of the drawing. */
export function chamferFaceAt(line: ViewLine, faces: readonly ChamferFace[], basis: ViewBasis): string | undefined {
  if (line.curve.kind !== "line") return undefined;
  // The outline of a round chamfer and the line of a cut carry the name of the face itself.
  if (line.class === "outline" || line.class === "cut") return line.name;
  const { start, end } = line.curve, way = minus(end, start);
  const found = faces.flatMap((face) => {
    const trace = traceOf(face, basis);
    if (!trace || !onLine(start, trace.at, trace.along) || !onLine(end, trace.at, trace.along)) return [];
    const on = dot(minus(trace.at, start), way) / dot(way, way);
    return on > 0 && on < 1 ? [{ name: face.name, w: trace.w }] : [];
  });
  return found.sort((p, q) => q.w - p.w)[0]?.name;
}

type Stroke = readonly [FlatPoint, FlatPoint];

/** The lines of the chamfer in the view, each with every piece of it that hangs together: of a flat face the one around its point, of a round one those on both sides of its axis. */
function strokesOf(lines: readonly Line[], face: ChamferFace, basis: ViewBasis): Stroke[] {
  const own = lines.filter(({ line }) => (line.class === "outline" || line.class === "cut") && line.name === face.name);
  const trace = traceOf(face, basis);
  if (face.plane && !trace) return [];
  let pieces = own;
  if (trace) {
    const on = lines.filter(({ a, b }) => onLine(a, trace.at, trace.along) && onLine(b, trace.at, trace.along));
    // The borders of the face carry its name; without such names every line in its place counts.
    const named = on.filter(({ line }) => `|${line.name}|`.split(face.name).slice(0, -1).some((before) => /[|:]$/.test(before)));
    pieces = own.length ? own : named.length ? named : on;
  }
  if (trace) return spansOn(pieces, trace.at, trace.along).filter(([from, to]) => from < NEAR && to > -NEAR).slice(0, 1).map((span) => strokeAt(trace.at, trace.along, span));
  const found: Stroke[] = [];
  for (let left = pieces; left[0]; ) {
    const { a: at, b } = left[0], along = unit(minus(b, at));
    found.push(...spansOn(left, at, along).map((span) => strokeAt(at, along, span)));
    left = left.slice(1).filter((l) => !onLine(l.a, at, along) || !onLine(l.b, at, along));
  }
  return found;
}

const strokeAt = (at: FlatPoint, along: FlatPoint, [from, to]: readonly [number, number]): Stroke => [{ x: at.x + along.x * from, y: at.y + along.y * from }, { x: at.x + along.x * to, y: at.y + along.y * to }];

/** From where to where the pieces on one straight line reach, those that touch each other as one. */
function spansOn(pieces: readonly Line[], at: FlatPoint, along: FlatPoint): [number, number][] {
  const spans = pieces
    .filter(({ a, b }) => onLine(a, at, along) && onLine(b, at, along))
    .map(({ a, b }) => [dot(minus(a, at), along), dot(minus(b, at), along)].sort((p, q) => p - q) as [number, number])
    .sort((p, q) => p[0] - q[0]);
  const joined: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = joined.at(-1);
    if (last && from < last[1] + NEAR) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined;
}

/** What the lines at both ends of a chamfer say of its size: nothing where they do not stand square on each other. */
function sizesOf([p, q]: Stroke, lines: readonly Line[], alongAxis: (line: Line) => boolean): Pick<Chamfer, "length" | "angle">[] {
  const way = minus(q, p), whole = lengthOf(way);
  /** The ways of the lines that begin at an end of the chamfer and do not go on along it. */
  const beside = (end: FlatPoint): { readonly on: FlatPoint; readonly axial: boolean }[] =>
    lines.flatMap((l) => {
      const { a, b } = l, on = near(a, end) ? unit(minus(b, a)) : near(b, end) ? unit(minus(a, b)) : undefined;
      return on && Math.abs(cross(on, way)) > STRAIGHT * whole ? [{ on, axial: alongAxis(l) }] : [];
    });
  return beside(p).flatMap((g) =>
    beside(q).flatMap((h) => {
      if (Math.abs(dot(g.on, h.on)) > STRAIGHT) return [];
      // The two legs: how far the chamfer goes along the one and along the other face.
      const [along, across] = [Math.abs(dot(way, g.on)), Math.abs(dot(way, h.on))];
      const first = g.axial === h.axial ? along >= across : g.axial;
      const [length, other] = first ? [along, across] : [across, along];
      return [{ length, angle: (180 / Math.PI) * Math.atan2(other, length) }];
    }),
  );
}

/**
 * The length and angle of a chamfer as a view shows it. `lines`: those of the whole view, before anything is shortened or cut out of it; `entry`: the body, and
 * `faces`: all of its faces. `drawn`: whether the view draws this place; a round chamfer is pointed at where it does.
 */
export function measureChamfer(lines: readonly ViewLine[], entry: number, name: string, faces: readonly ChamferFace[], basis: ViewBasis, drawn: (place: ViewPoint) => boolean = () => true): Chamfer | ChamferRefusal {
  const face = faces.find((f) => f.name === name) ?? faces.find((f) => f.refName === name);
  if (!face) return "notInView";
  const all = straight(lines, entry);
  /** The line of a round wall runs along its axis. */
  const alongAxis = ({ line }: Line): boolean => !face.plane && (line.class === "outline" || line.class === "cut") && faces.some((f) => f.name === line.name && f.surface === "cylinder");
  // Hidden lines only count where the chamfer itself is hidden.
  for (const seen of [all.filter((l) => l.line.visible), all]) {
    const strokes = strokesOf(seen, face, basis);
    if (!strokes.length) continue;
    const measured = strokes.map((stroke) => ({ stroke, sizes: sizesOf(stroke, seen, alongAxis) })), [size, ...more] = measured.flatMap((m) => m.sizes);
    if (!size || more.some((s) => Math.abs(s.length - size.length) > NEAR || Math.abs(s.angle - size.angle) > 0.01)) return "notSquare";
    // What is cut into or covered on one side is only known on the other one.
    const known = measured
      .filter((m) => m.sizes.length)
      .map(({ stroke: [p, q] }) => ({ ends: [{ u: p.x, v: p.y }, { u: q.x, v: q.y }] as const, middle: { u: (p.x + q.x) / 2, v: (p.y + q.y) / 2 } }))
      .sort((p, q) => (Math.abs(p.middle.u - q.middle.u) > NEAR ? p.middle.u - q.middle.u : p.middle.v - q.middle.v));
    const shown = known.filter((k) => drawn(k.middle)), [first, ...rest] = shown.length ? shown : known, last = rest.at(-1);
    return { ...size, ...first!, ...(last ? { other: last.middle } : {}) };
  }
  return "notInView";
}

/** "2 × 45°" */
export const chamferText = ({ length, angle }: Pick<Chamfer, "length" | "angle">, number: (mm: number) => string): string => `${number(roundNoise(length))} × ${dimensionText({ kind: "angle" }, angle, number)}`;
