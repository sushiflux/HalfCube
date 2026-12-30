// A section whose line turns off once: each part of the line is a section of its own, asked for and seen straight, and only their pictures are laid beside each other at the
// bend. Nothing is drawn where they meet. What belongs to the part behind the bend is worked out as that part is seen and then moved to where the picture shows it.
// Coordinates of a view are mm of the model, u to the right and v up. Pure functions.
import { bendIssue, type PlainViewKind } from "../document/drawings.ts";
import type { DrawingCut, Vec3 } from "../document/types.ts";
import type { DrawingBox, DrawingDoubt, DrawingFactsResult } from "../engine/generated/protocol.ts";
import type { CentreGeometry } from "./by-hand/centre-lines.ts";
import { centreRuns, type Run } from "./centre.ts";
import { clipCurve, outsideBy, pointsAlong, type Region } from "./clip.ts";
import { placeCurve, type FlatArea, type FlatCurve, type SectionLines, type ViewLine, type ViewLines } from "./curves.ts";
import { changeLines } from "./detail.ts";
import type { PaperView } from "./dimension.ts";
import type { ViewFrame } from "./frames.ts";
import { lineCurve } from "./marks.ts";
import { PdfError } from "./pdf/syntax.ts";
import { BEHIND_ALL, behindBend, cutThrough, sectionBasis, sectionRequest, type SectionRequest } from "./section.ts";
import type { BentJoin, SceneStroke } from "./types.ts";
import { basisOf, toView, type DimensionEnd, type MeasuredGeometry, type ViewBasis, type ViewPoint } from "./viewspace.ts";

/** The part of the line before the bend, or the one behind it. */
export type Arm = "first" | "second";

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
/** Without a minus before a zero, which would make two equal requests look different. */
const sum = (a: Vec3, p: number, b: Vec3, q: number): Vec3 => ({ x: a.x * p + b.x * q + 0, y: a.y * p + b.y * q + 0, z: a.z * p + b.z * q + 0 });
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

// ------------------------------------------------------------------------------------------------ the line and what the engine is asked

/**
 * The line through three places put down one by one: it runs from the first one to the second one, turns off there and runs on through the third one. Further places say
 * nothing. Null: fewer than three. near, straight: it does not turn off there (bendIssue). `box`: the outline of the view, as for cutThrough.
 */
export function bentThrough(points: readonly ViewPoint[], box: DrawingBox): DrawingCut | "near" | "straight" | null {
  const [a, b, c] = points;
  const line = a && b && c ? cutThrough([a, b], box) : null;
  if (!line) return null;
  const { end: _end, ...first } = line;
  const bend = { at: b!.u * line.along.u + b!.v * line.along.v, to: { u: c!.u, v: c!.v } };
  return bendIssue(first, bend) ?? { ...first, bend };
}

export interface BentSection {
  readonly first: SectionRequest;
  readonly second: SectionRequest;
  readonly join: BentJoin;
  /** How far towards the eye each part is cut, as that part is seen. */
  readonly cutsAt: Readonly<Record<Arm, number>>;
}

/**
 * The two requests behind a section with a bend. Before the bend the first one cuts at the line and takes away everything beyond it; the second one does the same the other
 * way round. `cut`, `whole`: as for sectionRequest. Null: the line has no bend, or does not turn off where it lies now, which its references can bring about.
 */
export function bentSection(from: PlainViewKind, cut: DrawingCut, whole: readonly number[] = []): BentSection | null {
  const behind = behindBend(cut);
  if (!cut.bend || !behind || bendIssue(cut, cut.bend)) return null;
  const first = sectionRequest(from, cut, whole), before = sectionBasis(from, cut);
  const base = basisOf(from), { along } = cut, { at: corner, along: on, across } = behind;
  // Turned about the sight of the view the line lies on. Chosen anew, up could jump to another side view, and the two pictures would not fit together.
  const cos = along.u * on.u + along.v * on.v, sin = along.u * on.v - along.v * on.u;
  const turned = (p: Vec3): Vec3 => {
    const through = dot(p, base.towards), flat = sum(p, 1, base.towards, -through);
    return sum(sum(flat, cos, cross(base.towards, flat), sin), 1, base.towards, through);
  };
  const second: ViewBasis = { right: turned(before.right), up: turned(before.up), towards: turned(before.towards) };
  const at = (cut.flip ? 1 : -1) * (corner.u * across.u + corner.v * across.v) + 0;
  // Both parts run level or upright through their pictures, and the same way.
  const run = toView(before, first.along), axis = Math.abs(run.u) > Math.abs(run.v) ? "x" : "y", way = (axis === "x" ? run.u : run.v) > 0 ? 1 : -1;
  const begins = corner.u * on.u + corner.v * on.v;
  return {
    first,
    second: { ...first, view: { ...first.view, towards: second.towards, up: second.up }, along: sum(base.right, on.u, base.up, on.v), legs: [{ at: BEHIND_ALL, to: begins + 0 }, { at }] },
    join: { second, axis, border: way * cut.bend.at + 0, first: way > 0 ? "below" : "above", move: way * (cut.bend.at - begins) + 0 },
    cutsAt: { first: first.legs[0]!.at, second: at },
  };
}

// ------------------------------------------------------------------------------------------------ one picture out of two

/** What belongs to a part, in the picture of both. */
const regionOf = (join: BentJoin, arm: Arm): Extract<Region, { kind: "side" }> => ({ kind: "side", axis: join.axis, at: join.border, keep: (arm === "first") === (join.first === "below") ? "below" : "above" });

const movedCurve = (curve: FlatCurve, axis: "x" | "y", by: number): FlatCurve =>
  by === 0 ? curve : placeCurve(curve, ({ x, y }) => (axis === "x" ? { x: x + by, y } : { x, y: y + by }));

const movedBox = (box: DrawingBox, axis: "x" | "y", by: number): DrawingBox =>
  axis === "x" ? { ...box, minU: box.minU + by, maxU: box.maxU + by } : { ...box, minV: box.minV + by, maxV: box.maxV + by };

/** What of a box lies in a part; without a width when nothing does. */
function boxWithin(box: DrawingBox, join: BentJoin, arm: Arm): DrawingBox {
  const { keep, at } = regionOf(join, arm), inside = (n: number): number => (keep === "below" ? Math.min(n, at) : Math.max(n, at));
  return join.axis === "x" ? { ...box, minU: inside(box.minU), maxU: inside(box.maxU) } : { ...box, minV: inside(box.minV), maxV: inside(box.maxV) };
}

/** Ends of curves this near to the border lie on it, in mm of the model. */
const ON_BORDER = 1e-6;

/** What of an area lies in a part, closed along the border: every second stretch between the places where its outline meets the border lies inside. */
function areaWithin(area: FlatArea, join: BentJoin, arm: Arm): FlatArea[] {
  const region = regionOf(join, arm), { axis, border: at } = join, other = axis === "x" ? "y" : "x";
  let border: FlatCurve[];
  try {
    border = area.border.flatMap((curve) => clipCurve(curve, region));
  } catch (error) {
    // Whoever hatches says that it cannot be read.
    if (error instanceof PdfError) return [area];
    throw error;
  }
  const ends = border.flatMap((c) => ("start" in c ? [c.start, c.end] : [])).filter((p) => Math.abs(p[axis] - at) < ON_BORDER).map((p) => p[other]).sort((p, q) => p - q);
  for (let i = 1; i < ends.length; i += 2) {
    const [from, to] = [ends[i - 1]!, ends[i]!];
    if (to - from > ON_BORDER) border.push(axis === "x" ? lineCurve(at, from, at, to) : lineCurve(from, at, to, at));
  }
  return border.length ? [{ ...area, border }] : [];
}

const NOWHERE: DrawingBox = { minU: 0, minV: 0, maxU: 0, maxV: 0 };

function half(lines: SectionLines, join: BentJoin, arm: Arm, uncut: ReadonlySet<number>): SectionLines {
  const { axis } = join, by = arm === "first" ? 0 : join.move, region = regionOf(join, arm);
  // The cut ends at the bend. A body that is left whole goes on behind it and would stand there once more.
  const over = new Set(lines.lines.flatMap((l) => (uncut.has(l.entry) ? [l.curve] : [])));
  const drawn = changeLines(lines, NOWHERE, (curve) => {
    const moved = movedCurve(curve, axis, by);
    return over.has(curve) ? clipCurve(moved, region) : [moved];
  });
  const moved = (area: FlatArea): FlatArea => (by === 0 ? area : { ...area, border: area.border.map((c) => movedCurve(c, axis, by)) });
  const box = lines.box && drawn.lines.length ? movedBox(lines.box, axis, by) : undefined;
  return { ...drawn, box: box && over.size ? boxWithin(box, join, arm) : box, areas: lines.areas.map(moved), covers: lines.covers.flatMap((c) => areaWithin(moved(c), join, arm)) };
}

const REASONS: readonly DrawingDoubt["reason"][] = ["bodyLeftOut", "freeformOutline", "lineLost", "timeLimit", "faceLimit", "curveLimit", "failed"];

/** One doubt per reason, as in the answer of the engine. */
function doubtsOf(all: readonly DrawingDoubt[]): DrawingDoubt[] {
  return REASONS.flatMap((reason): DrawingDoubt[] => {
    const own = all.filter((d) => d.reason === reason);
    if (own.length < 2) return own;
    const entries = [...new Set(own.flatMap((d) => d.entries))].sort((a, b) => a - b), counts = own.map((d) => d.count);
    // Outlines and pieces of both parts add up; a body is counted once, and of a limit the number that was reached counts.
    const count = reason === "bodyLeftOut" ? entries.length : reason === "freeformOutline" || reason === "lineLost" ? counts.reduce((a, b) => a + b, 0) : Math.max(...counts);
    return [{ reason, count, entries }];
  });
}

const boxAround = (a: DrawingBox | undefined, b: DrawingBox | undefined): DrawingBox | undefined =>
  a && b ? { minU: Math.min(a.minU, b.minU), minV: Math.min(a.minV, b.minV), maxU: Math.max(a.maxU, b.maxU), maxV: Math.max(a.maxV, b.maxV) } : (a ?? b);

/**
 * The picture of a section with a bend from the answers to its two requests. `whole`: the bodies that stay whole, by their places in the lists of these answers. The engine
 * gives up a part as a whole or not at all; then there is no picture, because one part alone would look like the section.
 */
export function joinBent(first: SectionLines, second: SectionLines, join: BentJoin, whole: readonly number[] = []): SectionLines {
  const doubts = doubtsOf([...first.doubts, ...second.doubts]);
  const leftOut = [...first.leftOut, ...second.leftOut.filter((l) => !first.leftOut.some((f) => f.entry === l.entry))].sort((a, b) => a.entry - b.entry);
  if (first.trust === "none" || second.trust === "none") return { trust: "none", doubts, leftOut, box: undefined, lines: [], areas: [], covers: [] };
  const uncut = new Set(whole), a = half(first, join, "first", uncut), b = half(second, join, "second", uncut);
  return {
    trust: a.trust === "exact" && b.trust === "exact" ? "exact" : "doubtful",
    doubts: doubtsOf([...a.doubts, ...b.doubts]),
    leftOut,
    box: boxAround(a.box, b.box),
    lines: [...a.lines, ...b.lines],
    areas: [...a.areas, ...b.areas],
    covers: [...a.covers, ...b.covers],
  };
}

// ------------------------------------------------------------------------------------------------ what belongs to one part

/** Places this near to the bend belong to both parts, in mm of the model. */
const SAME = 1e-4;

/** The part a place of the picture lies in; exactly at the bend the first one. */
export const armAt = (join: BentJoin, { u, v }: ViewPoint): Arm => (outsideBy(regionOf(join, "first"), { x: u, y: v }) <= SAME ? "first" : "second");

/** What of a curve that was worked out as a part is seen lies in that part. */
export function curveInArm(join: BentJoin, arm: Arm, curve: FlatCurve): FlatCurve[] {
  const by = arm === "first" ? 0 : join.move, region = regionOf(join, arm);
  try {
    return clipCurve(curve, { ...region, at: region.at - by });
  } catch (error) {
    if (error instanceof PdfError) return [];
    throw error;
  }
}

/** Whether a place that was worked out as a part is seen lies in that part. One beyond the bend is shown by the other part somewhere else. */
export function isInArm(join: BentJoin, arm: Arm, { u, v }: ViewPoint): boolean {
  const by = arm === "first" ? 0 : join.move;
  return outsideBy(regionOf(join, arm), join.axis === "x" ? { x: u + by, y: v } : { x: u, y: v + by }) <= SAME;
}

/** Where a place lies along the picture: the middle of its points, which lies in the same part as all of them. */
function middleOf(curve: FlatCurve, axis: "x" | "y"): number | null {
  if (curve.kind === "line") return (curve.start[axis] + curve.end[axis]) / 2;
  try {
    // Of a very large curve a few points tell its side as well as thousands.
    const size = curve.kind === "circle" || curve.kind === "arc" ? curve.radius : curve.kind === "ellipse" || curve.kind === "ellipseArc" ? curve.longRadius : 0;
    const points = pointsAlong(curve, Math.max(0.01, size / 1000));
    return points.reduce((n, p) => n + p[axis], 0) / points.length;
  } catch (error) {
    if (error instanceof PdfError) return null;
    throw error;
  }
}

/** The part a cut face was cut in. It ends at the bend, so all of its points lie on one side. */
function armOfArea(area: FlatArea, join: BentJoin): Arm {
  const middles = area.border.flatMap((curve) => middleOf(curve, join.axis) ?? []);
  const at = middles.length ? middles.reduce((n, m) => n + m, 0) / middles.length : join.border;
  return armAt(join, join.axis === "x" ? { u: at, v: 0 } : { u: 0, v: at });
}

/** The lines of each part as that part is seen, kept with those of the picture: the sheet is built again on every movement of the mouse. */
const apart = new WeakMap<ViewLines, { readonly join: BentJoin; readonly arms: Readonly<Record<Arm, ViewLines | SectionLines>> }>();

/** What is drawn of one part, cut faces included, where that part alone would show it. */
export function linesOfArm(lines: ViewLines | SectionLines, join: BentJoin, arm: Arm): ViewLines | SectionLines {
  const known = apart.get(lines);
  if (known && known.join.border === join.border && known.join.move === join.move && known.join.axis === join.axis && known.join.first === join.first) return known.arms[arm];
  const first: ViewLine[] = [], second: ViewLine[] = [];
  for (const line of lines.lines) {
    const at = middleOf(line.curve, join.axis);
    if (at === null || armAt(join, join.axis === "x" ? { u: at, v: 0 } : { u: 0, v: at }) === "first") first.push(line);
    else second.push({ ...line, curve: movedCurve(line.curve, join.axis, -join.move) });
  }
  const { trust, doubts, leftOut, box } = lines;
  const cutFaces = (own: Arm): Pick<SectionLines, "areas" | "covers"> | undefined => {
    if (!("areas" in lines)) return undefined;
    const of = (areas: readonly FlatArea[]): FlatArea[] =>
      areas.filter((a) => armOfArea(a, join) === own).map((a) => (own === "first" ? a : { ...a, border: a.border.map((c) => movedCurve(c, join.axis, -join.move)) }));
    return { areas: of(lines.areas), covers: of(lines.covers) };
  };
  const arms = {
    first: { trust, doubts, leftOut, box: box && boxWithin(box, join, "first"), lines: first, ...cutFaces("first") },
    second: { trust, doubts, leftOut, box: box && movedBox(boxWithin(box, join, "second"), join.axis, -join.move), lines: second, ...cutFaces("second") },
  };
  apart.set(lines, { join, arms });
  return arms[arm];
}

/** The picture on the sheet for places worked out as a part is seen. */
export function armPaper(paper: PaperView, join: BentJoin, arm: Arm): PaperView {
  if (arm === "first" || join.move === 0) return paper;
  const { axis, move } = join;
  const by = (u: number, v: number, n: number): [number, number] => (axis === "x" ? [u + n, v] : [u, v + n]);
  return {
    ...paper,
    at: (u, v) => paper.at(...by(u, v, move)),
    from: (p) => {
      const { u, v } = paper.from(p), [a, b] = by(u, v, -move);
      return { u: a, v: b };
    },
  };
}

/**
 * One part of a section with a bend as a view of its own: how it is seen, its lines alone, and a paper that puts them where the picture of both shows them. Whatever is
 * measured, marked or picked in a part is worked out with this (dimensions, centre lines, threads).
 */
export function armFrame(frame: ViewFrame, join: BentJoin, arm: Arm): ViewFrame {
  const paper = armPaper(frame.papers.model, join, arm), within = boxWithin(frame.box, join, arm), box = arm === "first" ? within : movedBox(within, join.axis, -join.move);
  return {
    ...frame,
    basis: arm === "first" ? frame.basis : join.second,
    whole: frame.whole && linesOfArm(frame.whole, join, arm),
    lines: frame.lines && linesOfArm(frame.lines, join, arm),
    box,
    drawn: box,
    papers: { lines: paper, model: paper },
  };
}

/**
 * What a dimension of a part is drawn from: extension lines begin before the bend at the latest. Null: it would reach over the bend, where the picture shows another place of
 * the part than the one that is measured. A hole or pin whose axis is the bend itself stands there in both parts, so its diameter may be shown.
 */
export function withinArm(join: BentJoin, arm: Arm, geometry: MeasuredGeometry): MeasuredGeometry | null {
  const dir = join.axis === "x" ? "u" : "v";
  const inside = (p: ViewPoint): boolean => isInArm(join, arm, p);
  const on = (n: number): boolean => inside(dir === "u" ? { u: n, v: 0 } : { u: 0, v: n });
  switch (geometry.kind) {
    case "linear": {
      const { a, b, direction } = geometry;
      if (Math.abs(direction[dir]) > 1e-9) return inside(a) && inside(b) ? geometry : null;
      // Measured along the bend: only the extension lines reach across the picture.
      const border = join.border - (arm === "first" ? 0 : join.move);
      const ends = [a, b].map((e): DimensionEnd | null => {
        if (!e.span) return e;
        const [low, high] = e.span, [lowIn, highIn] = [on(low), on(high)];
        if (lowIn && highIn) return e;
        return lowIn ? { ...e, span: [low, border] } : highIn ? { ...e, span: [border, high] } : null;
      });
      return ends[0] && ends[1] ? { ...geometry, a: ends[0], b: ends[1] } : null;
    }
    case "round": {
      const { middle, r, along } = geometry, at = geometry[dir];
      if (middle) return inside(middle) ? geometry : null;
      // Seen from the side it reaches as far as its radius across its axis, along which nobody knows how long it is.
      const reach = along ? r * Math.abs(dir === "u" ? along.v : along.u) : r;
      const border = join.border - (arm === "first" ? 0 : join.move);
      return (on(at - reach) && on(at + reach)) || Math.abs(at - border) <= SAME ? geometry : null;
    }
    case "angle": {
      const reaches = geometry.legs.every((leg) => !leg.reach || leg.reach.some((n) => inside({ u: geometry.u + leg.du * n, v: geometry.v + leg.dv * n })));
      return inside(geometry) && reaches ? geometry : null;
    }
    case "spot": {
      const { other, ...spot } = geometry;
      if (inside(geometry)) return other && inside(other) ? geometry : spot;
      return other && inside(other) ? { ...spot, ...other } : null;
    }
  }
}

/**
 * Whether a centre line the user sets, worked out as the part before the bend is seen, lies in that part. It does not say which part it belongs to, so it may stand there
 * alone: in the part behind the bend, or over both, it would be drawn where nothing of it lies.
 */
export function centreBeforeBend(join: BentJoin, geometry: CentreGeometry): boolean {
  if (geometry.kind === "line") return isInArm(join, "first", geometry.a) && isInArm(join, "first", geometry.b);
  const { u, v, r } = geometry;
  return [-r, r].every((by) => isInArm(join, "first", join.axis === "x" ? { u: u + by, v } : { u, v: v + by }));
}

/** Two centre lines this near are the same one, in mm of paper. */
const SAME_LINE = 0.05;

/**
 * The centre lines of both parts, like centreRuns: a hole has one where the picture shows its two sides, as the one or the other part sees it. A hole whose axis is the bend
 * shows one side in each part. `basis`, `paper`: of the picture; `strokes`: all of its lines on the paper.
 */
export function bentCentreRuns(basis: ViewBasis, join: BentJoin, paper: PaperView, strokes: readonly SceneStroke[], rounds: DrawingFactsResult["rounds"]): Run[] {
  const first = centreRuns(basis, paper, strokes, rounds);
  const same = (p: Run, q: Run): boolean => p.horizontal === q.horizontal && Math.abs(p.at - q.at) < SAME_LINE && Math.abs(p.from - q.from) < SAME_LINE && Math.abs(p.to - q.to) < SAME_LINE;
  return [...first, ...centreRuns(join.second, armPaper(paper, join, "second"), strokes, rounds).filter((r) => !first.some((f) => same(f, r)))];
}
