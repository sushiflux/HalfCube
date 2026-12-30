// The finished sheet as a list of marks in mm of paper (types.ts, BuildScene): views, dimensions with their states, table, notes, legend and title block, and what
// has to be said before it is handed on. The screen and the PDF read this list and measure, place and word nothing themselves. Pure: the same input gives the same scene.
import { anchorsOfDimension, anchorsOfHoleTable, bendIssue, isPlainView, plainSheet, targetOfSheet, type PlainSheet } from "../document/drawings.ts";
import type { DrawingAnchor, DrawingDimension, DrawingFacing, DrawingHoleTable, DrawingScale, DrawingView, Vec3 } from "../document/types.ts";
import type { DrawingAnchorResult, DrawingBox, DrawingShape } from "../engine/generated/protocol.ts";
import { boxOf, planSheet, shapeOf, type PlanSource, type SheetPlan } from "./auto.ts";
import { acceptedText } from "./accepted-text.ts";
import { auxiliaryName, facePlaces, facingArrow, turnOf } from "./auxiliary.ts";
import { emptyBrokenOuts } from "./broken-out.ts";
import { armFrame, bentCentreRuns, bentSection, centreBeforeBend, curveInArm, withinArm } from "./bend.ts";
import { centreDrawing, centreMarks, readCentre, withoutHoleCrosses, type CentreState } from "./by-hand/centre-lines.ts";
import { ordinateZeros, type ShownOrdinate } from "./by-hand/ordinate.ts";
import { pictureMarks } from "./by-hand/picture.ts";
import { shapeStroke } from "./by-hand/shapes.ts";
import { canCarrySketch, onThePaper, placeOfSketch, sheetSketchMarks } from "./by-hand/sheet-sketch.ts";
import { balloonMarks, type BalloonDrawing } from "./balloons.ts";
import { calloutMarks, type CalloutDrawing } from "./callouts.ts";
import { centreRuns, centreStrokes, clearOf, trimToRuns, type Run } from "./centre.ts";
import { Taken, textBoxOf } from "./clear.ts";
import { chamferText, measureChamfer } from "./chamfer.ts";
import { cutFacesOf, type FlatCurve, type FlatPoint, type SectionLines } from "./curves.ts";
import { cutList, type ListWords } from "./cut-list.ts";
import { detailBorder, detailCircle, detailLabel, type LetterRoom } from "./detail.ts";
import { EDGE_CLEAR, arrowPoints, boxesOverlap, collides, dimensionLabel, drawAngle, drawLeader, drawLinear, drawOrdinate, firstArcPlace, isLinearPlace, orientationOf, touchPoint, type DrawnDimension, type PaperView, type Segment, type TextSpot } from "./dimension.ts";
import { guideStrokes } from "./exploded.ts";
import { AXES, depthPhrase, depthSuffix, openingsOf, viewAxes, type Opening } from "./features.ts";
import { boxOfPlain, breakHides, drawnCurve, frameAt, pictureOf, spotsInPicture, withinPicture, type Picture, type ViewFrame } from "./frames.ts";
import { fullHoleWords, saidWith, saysHoles, type FullHole, type HoleSource } from "./full-hole.ts";
import { clearSpot, makesWay, type NumberRoom } from "./give-way.ts";
import { isUneven, seamIssue, seamOf, seamStrokes, standsAlone } from "./half.ts";
import { HATCH_WIDTH, hatchAreas, hatchPattern, hatchRoom, unhatchedToSay, type Unhatched } from "./hatch.ts";
import { arrangeViews, nameRoom, placeBeside } from "./layout.ts";
import { grainStroke, hiddenDash, sightStrokes, viewStrokes } from "./lines.ts";
import { massFieldText } from "./mass.ts";
import { FRAME_OWNER, boxCurves, fill, lineCurve, stroke, text } from "./marks.ts";
import { holesOf, pointedAt, readHoleOf, type Holes } from "./hole-numbers.ts";
import { holeNumberMarks, holeTableDrawing, holeTableWarnings, printedRow, readHoleTable, type HoleTableDrawing, type HoleTableReading } from "./hole-table.ts";
import type { HoleHint } from "./hole-text.ts";
import { EXTENSION_GAP, LABEL_HEIGHT, TEXT_HEIGHT, factorOf, paperSize } from "./paper.ts";
import { scaleText } from "./scale-text.ts";
import { PathWriter } from "./pdf/path.ts";
import { PdfError } from "./pdf/syntax.ts";
import { entryOf } from "./requests.ts";
import { revisionMarkScene } from "./revision-marks.ts";
import { cutLine, sectionLabel, sectionRequest } from "./section.ts";
import { isSeen, linesLeft, onHatching, outlineLeft } from "./seen-anchors.ts";
import { rowsWithoutSheet } from "./parts.ts";
import { breakIssue, breakLines, isLeftOut, stretchesOf } from "./shorten.ts";
import { symbolDimensions, symbolViews, symbolsOnSheet } from "./symbols/sheet.ts";
import { onFace, readDimension, type DimensionReading } from "./state.ts";
import { dimensionFrame, estimateWidth, sheetNumber } from "./text.ts";
import { threadLines, threadStrokes } from "./threads.ts";
import { legend, noteTexts, openingTable, tableNumbers, titleBlock, type LegendRow, type SightSide } from "./title.ts";
import { dimensionWords, toleranceHint, toleranceOf } from "./tolerance.ts";
import { LINE_WIDTHS, type AnchorAnswers, type BuildScene, type DimensionWords, type HoleTableAnswers, type MeasureGeometry, type SceneBox, type SceneCut, type SceneMark, type SceneMeasure, type SceneOwner, type SceneStroke, type SheetInput, type SheetScene, type SheetWarning } from "./types.ts";
import { motherOf, takesDimensions } from "./view-basis.ts";
import { basisOf, measureDimension, toView, type MeasuredGeometry, type MeasuredView, type ViewBasis, type ViewKind, type ViewPoint } from "./viewspace.ts";
import { zoneMarks } from "./zones.ts";

/** More warnings of texts that lie on each other than this say nothing new. */
const MOST_OVERLAPS = 100;

/** What the scale and the places of a sheet follow from: its sections and details stand beside what is arranged without them. */
type PlainInput = Omit<SheetInput, "sheet"> & { readonly sheet: PlainSheet };

/** Farther from the sheet than this, in mm of paper, nothing is drawn: it is far beyond any paper, and larger numbers fit into no file (pdf/syntax.ts). */
const MOST_REACH = 100_000;

const within = (points: readonly FlatPoint[]): boolean => points.every((p) => Math.abs(p.x) <= MOST_REACH && Math.abs(p.y) <= MOST_REACH);

/** Whether a curve can be written. A very wide arc can still be a short piece near the paper, so there the writer itself is asked. */
function canBeWritten(c: FlatCurve): boolean {
  switch (c.kind) {
    case "point":
      return within([c.at]);
    case "line":
      return within([c.start, c.end]);
    case "circle":
      return within([c.center]) && c.radius <= MOST_REACH;
    case "ellipse":
      return within([c.center]) && c.longRadius <= MOST_REACH;
    case "spline":
      return within(c.poles);
    case "arc":
    case "ellipseArc": {
      if (!within([c.start, c.end])) return false;
      if ((c.kind === "arc" ? c.radius : c.longRadius) <= MOST_REACH) return true;
      try {
        new PathWriter([]).add(c);
        return true;
      } catch (error) {
        if (error instanceof PdfError) return false;
        throw error;
      }
    }
  }
}

function markCanBeWritten(m: SceneMark): boolean {
  if (m.kind === "stroke") return m.curves.every(canBeWritten);
  if (m.kind === "fill") return within(m.points);
  if (m.kind === "raster") return within([m, { x: m.x + m.width, y: m.y + m.height }]);
  return within([m.kind === "text" ? m.at : m]);
}

/** The size of the shown bodies: from the facts, else from what the views show of them. */
function extentOf(input: PlainInput): { low: Vec3; high: Vec3 } {
  const { facts, views } = input.answers;
  if (facts) return { low: facts.min, high: facts.max };
  const low = { x: Infinity, y: Infinity, z: Infinity }, high = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const view of input.sheet.views) {
    const box = views.get(view.id)?.box;
    if (!box || view.kind === "pictorial") continue;
    const axes = viewAxes(view.kind);
    for (const [{ axis, sign }, from, to] of [[axes.h, box.minU, box.maxU], [axes.v, box.minV, box.maxV]] as const) {
      low[axis] = Math.min(low[axis], sign * from, sign * to);
      high[axis] = Math.max(high[axis], sign * from, sign * to);
    }
  }
  for (const a of AXES) if (low[a] > high[a]) [low[a], high[a]] = [0, 100];
  return { low, high };
}

function planned(input: PlainInput, low: Vec3, high: Vec3, boxes: (kind: ViewKind, view?: Pick<DrawingView, "id" | "kind" | "explode">) => DrawingBox): SheetPlan {
  const { answers, sheet, drawing } = input;
  const body = answers.bodies.length === 1 ? answers.bodies[0] : undefined;
  const source: PlanSource = {
    facts: body ? answers.facts : undefined,
    low,
    high,
    way: drawing.way,
    body: body && { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) },
    number: input.words.number,
    words: input.words,
    ...(body && saysHoles(sheet.dimensions) ? { holes: holeSource(input) } : {}),
  };
  return planSheet(source, { ...shapeOf(sheet, drawing.revisions), labelOf: (kind) => input.measure(input.words.views[kind], TEXT_HEIGHT, false) }, boxes, input.projection);
}

/** The scale of a sheet, which is known before its scene: the own one, or the one its views fit at. */
export function sheetScale(whole: SheetInput): DrawingScale {
  const input: PlainInput = { ...whole, sheet: plainSheet(whole.sheet) }, { low, high } = extentOf(input);
  return planned(input, low, high, (kind, view) => boxOfPlain(view ?? { id: "", kind }, input.sheet.views, input.answers) ?? boxOf(kind, low, high)).scale;
}

/** What the texts of whole holes are read from. */
export const holeSource = ({ answers, timeline, words }: Pick<SheetInput, "answers" | "timeline" | "words">): HoleSource => ({
  bodies: answers.bodies,
  facts: answers.bodies.length === 1 ? answers.facts : undefined,
  timeline: timeline ?? [],
  threads: answers.threads ?? [],
  words,
});

/** The outline of the shown bodies in any direction, to go by until the lines are there. */
function boxIn(basis: ViewBasis, low: Vec3, high: Vec3): DrawingBox {
  const box = { minU: Infinity, minV: Infinity, maxU: -Infinity, maxV: -Infinity };
  for (const x of [low.x, high.x]) for (const y of [low.y, high.y]) for (const z of [low.z, high.z]) {
    const { u, v } = toView(basis, { x, y, z });
    box.minU = Math.min(box.minU, u);
    box.minV = Math.min(box.minV, v);
    box.maxU = Math.max(box.maxU, u);
    box.maxV = Math.max(box.maxV, v);
  }
  return box;
}

/** Two lines this near beside each other are one, in mm of paper. */
const SAME_PLACE = 0.05;

/** Between two dimensions of which only a spot is remembered, in mm of paper: they stand one below the other instead of on each other. */
const SPOT_STEP = 7;

/**
 * Where a dimension is shown of which nothing can be measured now: at the ends that are still known, the rest from the value last accepted, inside the view. Nothing
 * of the model is put in the place of what is gone. `spot`: how many spots of this view are remembered already, and how long a model millimetre is on paper.
 */
function remembered(d: DrawingDimension, kind: MeasuredView, box: DrawingBox, answers: AnchorAnswers | undefined, spot: { taken: number; factor: number }): MeasuredGeometry {
  const middle = { u: (box.minU + box.maxU) / 2, v: (box.minV + box.maxV) / 2 };
  const shapeOf = (result: AnchorAnswers["a"] | undefined): DrawingShape | undefined => (result?.state === "ok" ? result.shape : undefined);
  const a = shapeOf(answers?.a), b = shapeOf(answers?.b);
  if (d.kind !== "distance") {
    const whole = a ? measureDimension(d, kind, a, b) : null;
    return (whole && onFace(whole.geometry, answers)) ?? { kind: "spot", u: middle.u, v: middle.v - (spot.taken * SPOT_STEP) / spot.factor };
  }
  const horizontal = d.axis ? d.axis === "horizontal" : isLinearPlace(d.place) && (d.place.side === "above" || d.place.side === "below");
  const axis = horizontal ? "horizontal" : "vertical";
  const [low, high] = horizontal ? [box.minU, box.maxU] : [box.minV, box.maxV];
  const at = (shape: DrawingShape | undefined, anchor: DrawingDimension["a"] | undefined): number | undefined => {
    const one = shape && anchor ? measureDimension({ kind: "distance", axis, a: anchor, b: anchor }, kind, shape, shape) : null;
    return one?.geometry.kind === "linear" ? (horizontal ? one.geometry.a.u : one.geometry.a.v) : undefined;
  };
  const inside = (n: number) => Math.min(high, Math.max(low, n));
  const beside = (known: number) => inside(known + d.was <= high + 1e-6 ? known + d.was : known - d.was);
  let from = at(a, d.a), to = at(b, d.b);
  if (from === undefined && to === undefined) [from, to] = [low, inside(low + d.was)];
  from ??= beside(to!);
  to ??= beside(from);
  const end = (n: number) => (horizontal ? { u: n, v: middle.v } : { u: middle.u, v: n });
  return { kind: "linear", direction: horizontal ? { u: 1, v: 0 } : { u: 0, v: 1 }, a: end(from), b: end(to) };
}

interface Shown {
  readonly id: string;
  readonly drawn: DrawnDimension;
  readonly onPaper: boolean;
}

/**
 * What a diameter says about the depth of its holes. They were grouped as equally deep when the dimension was made; where the part has changed since and they are not,
 * the sheet says that the depth is open. Undefined: there is no word for what has to be said.
 */
function depthOfDimension(input: PlainInput, d: DrawingDimension, holes: Holes): string | undefined {
  const found = pointedAt(d, holes);
  if (!found.length || holes.allThrough) return "";
  const said = new Set(found.map((o) => depthSuffix(o, input.words, input.words.number, false)));
  if (said.size === 1) return [...said][0];
  return undefined;
}

/** Whether the number of a dimension takes more room than the plain one: with a tolerance or in a frame. */
const isWide = (d: DrawingDimension): boolean => !!(d.tolerance || d.exact);

interface OnView {
  readonly frame: ViewFrame;
  readonly measurable: boolean;
  readonly holes: Holes;
  /** The straight lines of the view as they lie on the paper. */
  readonly outline: () => Segment[];
  /** What a number with a tolerance looks out for; without it every number stands at its usual spot. */
  readonly room?: NumberRoom;
}

/** All of it in one line, as it is read out. */
const plainWords = ({ text: line, stack, tail }: DimensionWords): string => `${line}${stack ? ` ${stack.upper} / ${stack.lower}` : ""}${tail ?? ""}`;

interface Said {
  readonly words: DimensionWords;
  /** The openings whose depth it says; none where there is no word for it. */
  readonly depths: readonly Opening[];
  /** Other openings it speaks of as well: the counterbore of a hole. */
  readonly with: readonly Opening[];
  readonly hints: readonly HoleHint[];
}

/** What a dimension says at the value that is measured now, or at the one last accepted. `full`: the whole text of its hole, for one that says it. */
function sayDimension(input: PlainInput, d: DrawingDimension, reading: DimensionReading, holes: Holes, full: FullHole | undefined): Said {
  const known = reading.state === "ok" || reading.state === "changed";
  const nothing = { depths: [], with: [], hints: [] };
  if (d.kind === "chamfer") {
    const { lead, after } = dimensionFrame(d), { settings, decimalComma } = input.format;
    const own = d.decimals === undefined ? settings : { ...settings, lengthDecimals: d.decimals };
    const line = `${lead}${chamferText({ length: reading.value, angle: reading.angle ?? 45 }, (mm) => sheetNumber(mm, own, decimalComma))}${after}`;
    // A tolerance and a frame are about the length, so the angle stands behind them, with its own decimals.
    if (d.tolerance || d.exact) {
      const angle = dimensionWords({ kind: "angle" }, reading.angle ?? 45, input.format).text;
      return { ...nothing, words: dimensionWords({ ...d, kind: "distance", after: undefined }, reading.value, input.format, ` × ${angle}${after}`) };
    }
    return { ...nothing, words: { text: d.bracket ? `(${line})` : line } };
  }
  const found = known ? pointedAt(d, holes) : [];
  let hints: readonly HoleHint[] = [];
  if (d.full && full) {
    const { hole } = full;
    const said = full.callout && fullHoleWords(d, reading.value, full.callout, input.format);
    if (said && hole) return { words: said, depths: found, with: found.flatMap((o) => holes.all.filter((other) => other !== o && saidWith(hole, o, other))), hints: full.hints };
    ({ hints } = full);
  }
  const suffix = known ? depthOfDimension(input, d, holes) : "";
  const open = input.words.depthOpen ? `, ${input.words.depthOpen}` : "";
  return { words: dimensionWords(d, reading.value, input.format, suffix ?? open), depths: suffix === undefined ? [] : found, with: [], hints };
}

/** Where a dimension measures on the paper, for a file that keeps it as a dimension; null for one that only points. `geometry`: what it was drawn from. */
function measureOf(d: DrawingDimension, geometry: MeasuredGeometry, paper: PaperView, drawn: DrawnDimension): { geometry: MeasureGeometry; length?: number } | null {
  if (geometry.kind === "spot") return null;
  const at = (p: { u: number; v: number }): FlatPoint => paper.at(p.u, p.v);
  if (geometry.kind === "round") {
    const centre = at(geometry), radius = geometry.r * paper.factor, touch = drawn.lines[0]![0];
    // An arrow on the narrower outline of a hole that is cut beside its middle says nothing about where the circle runs.
    if ((d.kind !== "diameter" && d.kind !== "radius") || (geometry.drawn && Math.abs(Math.hypot(touch.x - centre.x, touch.y - centre.y) - radius) > 1e-6)) return null;
    return { geometry: { kind: "round", of: d.kind, centre, radius, touch } };
  }
  if (geometry.kind === "angle") {
    const [arc] = drawn.curves ?? [], apex = at(geometry);
    if (arc?.kind !== "arc") return null;
    const leg = (g: { du: number; dv: number }): FlatPoint => ({ x: apex.x + g.du * arc.radius, y: apex.y - g.dv * arc.radius });
    const middle = { x: drawn.textBox.x + drawn.textBox.width / 2, y: drawn.textBox.y + drawn.textBox.height / 2 }, far = Math.hypot(middle.x - apex.x, middle.y - apex.y) || 1;
    return { geometry: { kind: "angle", apex, a: leg(geometry.legs[0]), b: leg(geometry.legs[1]), arc: { x: apex.x + ((middle.x - apex.x) * arc.radius) / far, y: apex.y + ((middle.y - apex.y) * arc.radius) / far } } };
  }
  const [line] = drawn.lines, way = orientationOf(geometry);
  // Where a face is seen from its edge its place across the measured direction is not known: there the extension line says where it begins.
  const end = (e: { u: number; v: number }): FlatPoint => {
    const p = at(e);
    if (way === "slanted") return p;
    const level = way === "horizontal", on = drawn.extensions.find(([q]) => Math.abs(level ? q.x - p.x : q.y - p.y) < 1e-6);
    if (!on) return level ? { x: p.x, y: line![0].y } : { x: line![0].x, y: p.y };
    const [q, r] = on, back = EXTENSION_GAP * Math.sign(level ? r.y - q.y : r.x - q.x);
    return level ? { x: p.x, y: q.y - back } : { x: q.x - back, y: p.y };
  };
  const a = end(geometry.a), b = end(geometry.b), direction = { x: geometry.direction.u, y: 0 - geometry.direction.v };
  return { geometry: { kind: "linear", a, b, direction, line: line![0] }, length: Math.abs((b.x - a.x) * direction.x + (b.y - a.y) * direction.y) };
}

/** A view as a dimension on it is measured and drawn: of a section with a bend the part it belongs to (DrawingDimension.arm). */
export function frameFor(frame: ViewFrame, d: Pick<DrawingDimension, "arm">, { bends }: Pick<SheetInput["answers"], "bends">): ViewFrame {
  const join = bends?.get(frame.view.id);
  return join ? armFrame(frame, join, d.arm ?? "first") : frame;
}

/**
 * What a view measures for a dimension on it now. A view that takes no dimensions never shows a number, not even the one last accepted. `frame`: that of frameFor. A
 * dimension that would reach over the bend of a section is lost: the picture shows another place of the part there than the one that is measured. So is one on a hole or
 * an edge that a view which is cut open does not show: it would point at the hatching, or at something else of the same size.
 */
export function readOnSheet(input: Pick<SheetInput, "answers" | "format">, d: DrawingDimension, frame: OnFrame, measurable = true): DimensionReading {
  const reading = readAlone(input, d, frame, measurable), join = input.answers.bends?.get(frame.view.id);
  if (!reading.geometry || (reading.state !== "ok" && reading.state !== "changed")) return reading;
  const geometry = join ? withinArm(join, d.arm ?? "first", reading.geometry) : reading.geometry;
  const { geometry: _gone, ...rest } = reading;
  if (!geometry) return { ...rest, state: "lost", value: d.was, overBend: true };
  if (!showsPlaces(input, d, frame, geometry)) return { ...rest, state: "lost", value: d.was, notShown: reading.value };
  if (geometry.kind !== "round") return { ...reading, geometry };
  const drawn = outlineLeft(frame, d.a.kind === "extent" ? undefined : entryOf(d.a.at, input.answers.bodies), input.answers.anchors.get(d.id)?.lines?.[0], geometry);
  return { ...reading, geometry: drawn ? { ...geometry, drawn } : geometry };
}

type OnFrame = Pick<ViewFrame, "view" | "basis" | "whole" | "circle" | "broken" | "opened">;

/** Whether a view that is cut open still shows what a dimension is attached to; also true where that cannot be told. */
function showsPlaces({ answers }: Pick<SheetInput, "answers">, d: DrawingDimension, frame: OnFrame, geometry: MeasuredGeometry): boolean {
  const found = answers.anchors.get(d.id), names = found?.lines;
  if (!names || !found) return true;
  const linear = geometry.kind === "linear", at = linear || geometry.kind === "angle" ? undefined : geometry;
  const places = [
    { anchor: d.a, answer: found.a, own: names[0], at: linear ? geometry.a : at },
    ...(d.b ? [{ anchor: d.b, answer: found.b, own: names[1], at: linear ? geometry.b : at }] : []),
  ].flatMap(({ anchor, answer, ...rest }) => (answer?.state === "ok" && anchor.kind !== "extent" ? [{ anchor, shape: answer.shape, ...rest }] : []));
  const seen = ({ anchor, shape, own, at: place }: (typeof places)[number]): boolean => isSeen(frame, entryOf(anchor.at, answers.bodies), anchor, shape, own, place);
  if (d.kind !== "thickness") return places.every(seen);
  // Of the two faces of a thickness the one behind is never seen; its line points at the one in front.
  const depth = ({ shape }: (typeof places)[number]): number => (shape.kind === "plane" ? toView(frame.basis, shape.at).w : -Infinity);
  const [front] = [...places].sort((p, q) => depth(q) - depth(p));
  const areas = cutFacesOf(frame.whole) ?? [];
  return (!front || seen(front)) && !(geometry.kind === "spot" && areas.length && onHatching(areas)(geometry));
}

/** What the engine said to the anchors of a table of holes; one that a view which is cut open does not show any more counts as lost. */
export function holeTableAnswers({ answers }: Pick<SheetInput, "answers">, table: DrawingHoleTable, frame: OnFrame): HoleTableAnswers | undefined {
  const found = answers.holeTables?.get(table.id), names = found?.lines;
  if (!names) return found;
  const anchors = anchorsOfHoleTable(table), from = anchors.length - table.holes.length;
  const shown = (result: DrawingAnchorResult, i: number): DrawingAnchorResult => {
    const anchor = anchors[i]!;
    return result.state !== "ok" || anchor.kind === "extent" || isSeen(frame, entryOf(anchor.at, answers.bodies), anchor, result.shape, names[i]) ? result : { state: "lost" };
  };
  return { originX: shown(found.originX, 0), ...(found.originY ? { originY: shown(found.originY, 1) } : {}), holes: found.holes.map((hole, i) => shown(hole, from + i)) };
}

function readAlone({ answers, format }: Pick<SheetInput, "answers" | "format">, d: DrawingDimension, frame: OnFrame, measurable: boolean): DimensionReading {
  const found = answers.anchors.get(d.id);
  return readDimension(d, measurable ? frame.basis : "pictorial", answers.bodies, found, format, () => {
    const entry = d.a.kind === "face" ? entryOf(d.a.at, answers.bodies) : undefined;
    const { circle, broken } = frame;
    const drawn = ({ u, v }: ViewPoint): boolean => (circle ? Math.hypot(u - circle.u, v - circle.v) < circle.radius : !broken || !isLeftOut(broken, broken.axis === "x" ? u : v));
    return !frame.whole || frame.whole.trust === "none" || !found?.faces || entry === undefined || d.a.kind !== "face" ? undefined : measureChamfer(frame.opened ? linesLeft(frame, entry) : frame.whole.lines, entry, d.a.face, found.faces, frame.basis, drawn);
  });
}

function drawDimension(input: PlainInput, d: DrawingDimension, { frame, measurable, holes, outline, room }: OnView, spots: Map<string, number>): { reading: DimensionReading; label: string; drawn: DrawnDimension; said: Said; was?: string; measure?: SceneMeasure; counted?: ShownOrdinate["geometry"] } {
  const { view, box } = frame, paper = frame.papers.model;
  const answers = input.answers.anchors.get(d.id);
  const looks: MeasuredView = measurable ? frame.basis : "pictorial";
  const measuredNow = readOnSheet(input, d, frame, measurable);
  const hole = d.kind === "diameter" && (measuredNow.state === "ok" || measuredNow.state === "changed") ? readHoleOf(d, measuredNow.value, holeSource(input)) : undefined;
  const reading: DimensionReading = hole?.changed ? { ...measuredNow, state: "changed" } : measuredNow;
  const taken = spots.get(view.id) ?? 0;
  const known = reading.geometry;
  // The place of a thickness is a place of its face; while that is not known the line ends at the outline of the view at the latest, never beside the sheet.
  const near = d.kind === "thickness" && known?.kind === "spot" ? { ...known, u: Math.min(box.maxU, Math.max(box.minU, known.u)), v: Math.min(box.maxV, Math.max(box.minV, known.v)) } : known;
  const geometry: MeasuredGeometry = near ?? (measurable ? remembered(d, looks, box, answers, { taken, factor: paper.factor }) : { kind: "spot", u: (box.minU + box.maxU) / 2, v: (box.minV + box.maxV) / 2 - (taken * SPOT_STEP) / paper.factor });
  if (!reading.geometry && geometry.kind === "spot") spots.set(view.id, taken + 1);
  const said: Said = measurable ? sayDimension(input, d, reading, holes, hole?.full) : { words: { text: "?" }, depths: [], with: [], hints: [] };
  const label = dimensionLabel(said.words, (line) => input.measure(line, TEXT_HEIGHT, false));
  const width = typeof label === "string" ? Math.max(input.measure(label, TEXT_HEIGHT, false), estimateWidth(label, TEXT_HEIGHT)) : label.width;
  let drawn: DrawnDimension;
  let shown = geometry;
  if (geometry.kind === "linear" && d.ordinate) {
    const line = withinPicture(frame, geometry);
    shown = line;
    drawn = drawOrdinate(paper, line, isLinearPlace(d.place) ? d.place : { kind: "row", side: "below", row: 0 }, label, width);
  } else if (geometry.kind === "linear") {
    const place = isLinearPlace(d.place) ? d.place : { kind: "row" as const, side: "below" as const, row: 0 };
    const line = withinPicture(frame, geometry);
    shown = line;
    const draw = (spot?: TextSpot) => drawLinear(paper, line, place, d.textAt, label, width, spot);
    drawn = draw(room && isWide(d) ? clearSpot(draw, d.textAt, room) : undefined);
  } else if (geometry.kind === "angle") {
    drawn = drawAngle(paper, geometry, d.place.kind === "arc" ? d.place.radius : firstArcPlace.radius, label, width, outline());
  } else {
    const to = d.place.kind === "leader" ? d.place.to : { x: 7, y: -7 };
    drawn = drawLeader(touchPoint(paper, geometry, to), to, label, width, reading.state !== "lost", typeof label === "string" ? input.measure(label, TEXT_HEIGHT, false) : width);
  }
  const sure = measurable && !!reading.geometry && (reading.state === "ok" || reading.state === "changed") && d.kind !== "thickness" && d.kind !== "chamfer" && !d.ordinate;
  const measured = sure ? measureOf(d, shown, paper, drawn) : null;
  const tolerance = sure ? toleranceOf(d, reading.value, input.format) : undefined;
  const { textBox } = drawn;
  return {
    reading,
    label: plainWords(said.words),
    drawn,
    said,
    ...(d.ordinate && shown.kind === "linear" ? { counted: shown } : {}),
    ...(reading.state === "changed" ? { was: acceptedText(d, reading.value, input.format, hole?.changed ? { words: input.words } : undefined) } : {}),
    ...(measured
      ? {
          measure: {
            dimension: d.id,
            view: view.id,
            geometry: measured.geometry,
            value: reading.value,
            factor: paper.factor,
            ...(measured.length !== undefined && Math.abs(measured.length / paper.factor - reading.value) > 1e-6 * Math.max(1, reading.value) ? { shortened: true as const } : {}),
            ...(tolerance?.state === "ok" ? { tolerance: { upper: tolerance.upper, lower: tolerance.lower, show: d.tolerance!.kind } } : {}),
            words: said.words,
            textAt: { x: textBox.x + textBox.width / 2, y: textBox.y + textBox.height / 2 },
          },
        }
      : {}),
  };
}

/** `runs`: the centre lines of its view, which the extension lines of a distance go on from. */
function dimensionMarks(id: string, drawn: DrawnDimension, screenOnly: boolean, runs: readonly Run[]): SceneMark[] {
  const owner: SceneOwner = { kind: "dimension", id };
  const { text: label, block } = drawn;
  const extensions = drawn.arrows.length === 2 || drawn.trim ? drawn.extensions.flatMap((e) => trimToRuns(e, runs)) : drawn.extensions;
  const marks: SceneMark[] = [
    stroke(owner, [...[...extensions, ...drawn.lines].map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y)), ...(drawn.curves ?? [])]),
    ...drawn.arrows.map((a) => fill(owner, arrowPoints(a))),
    ...(block
      ? [
          ...block.texts.map((t) => text(owner, t.text, t.at.x, t.at.y, { upright: t.upright })),
          ...(block.lines.length || block.curves.length ? [stroke(owner, [...block.lines.map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y)), ...block.curves])] : []),
        ]
      : [text(owner, label.text, label.at.x, label.at.y, { anchor: label.anchor, upright: label.upright })]),
  ];
  return screenOnly ? marks.map((m) => ({ ...m, screenOnly: true as const })) : marks;
}

/** How far the text of a lost dimension looks for a free place, in mm, and in which directions. */
const LOST_AWAY = Array.from({ length: 30 }, (_, i) => 2 * (i + 1));
const LOST_WAYS = [[0, -1], [0, 1], [1, 0], [-1, 0], [0.7, -0.7], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]] as const;

/** Moves the texts of lost dimensions off the numbers in circles. They are on the screen only, so nothing on the paper changes for them. */
function clearLost(lost: readonly { readonly id: string; readonly box: SceneBox; readonly moved: (by: FlatPoint) => DrawnDimension }[], marks: SceneMark[], dimensions: Map<string, DimensionReading & { box: SceneBox; text: string }>, frame: SceneBox, measure: SheetInput["measure"]): void {
  if (!lost.length) return;
  const circles = marks.flatMap((m) => (m.kind === "stroke" && (m.owner.kind === "table" || m.owner.kind === "holeTable") ? m.curves : []))
    .flatMap((c): SceneBox[] => (c.kind === "circle" ? [{ x: c.center.x - c.radius, y: c.center.y - c.radius, width: 2 * c.radius, height: 2 * c.radius }] : []));
  for (const { id, box, moved } of lost) {
    if (!circles.some((c) => boxesOverlap(c, box, 0))) continue;
    const words = marks.flatMap((m) => (m.kind === "text" && !(m.owner.kind === "dimension" && m.owner.id === id) ? [textBoxOf(m, measure)] : []));
    const isFree = (b: SceneBox): boolean => b.x >= frame.x && b.y >= frame.y && b.x + b.width <= frame.x + frame.width && b.y + b.height <= frame.y + frame.height && ![...circles, ...words].some((o) => boxesOverlap(o, b, 0));
    let place: DrawnDimension | undefined;
    for (const away of LOST_AWAY) if ((place ??= LOST_WAYS.map(([x, y]) => moved({ x: x * away, y: y * away })).find((d) => isFree(d.textBox)))) break;
    if (!place) continue;
    const first = marks.findIndex((m) => m.owner.kind === "dimension" && m.owner.id === id), rest = marks.filter((m) => !(m.owner.kind === "dimension" && m.owner.id === id));
    rest.splice(first, 0, ...dimensionMarks(id, place, true, []));
    marks.splice(0, marks.length, ...rest);
    dimensions.set(id, { ...dimensions.get(id)!, box: place.textBox });
  }
}

/** Which sides of the view from above are marked as seen, in the order front, left, right, back. */
function sightSides(input: PlainInput): SightSide[] {
  const found = new Set<SightSide>();
  for (const view of input.sheet.views) {
    const lines = input.answers.views.get(view.id);
    const box = lines?.box;
    if (view.kind !== "top" || !box) continue;
    const marked = new Set(view.sight.map((l) => l.edge));
    for (const { curve, name } of lines.lines) {
      if (curve.kind !== "line" || !marked.has(name)) continue;
      const on = (a: number, b: number, at: number) => Math.abs(a - at) < 1e-3 && Math.abs(b - at) < 1e-3;
      const { start, end } = curve;
      if (on(start.y, end.y, box.minV)) found.add("front");
      if (on(start.y, end.y, box.maxV)) found.add("back");
      if (on(start.x, end.x, box.minU)) found.add("left");
      if (on(start.x, end.x, box.maxU)) found.add("right");
    }
  }
  return (["front", "left", "right", "back"] as const).filter((s) => found.has(s));
}

const warningOf = (o: Opening, missing?: "depth"): SheetWarning => ({ kind: "openingWithoutDimension", face: o.source.face, edges: o.source.edges.map((e) => e.edge), ...(missing ? { missing } : {}) });

/**
 * The openings no shown dimension of the sheet is attached to and the table does not list: a new cut-out must not go unnoticed. A round one needs its diameter, a
 * position alone does not say what to drill. `said`: those the text of another hole speaks of as well, such as its counterbore. `rowsOnPaper`: the holes in the tables of
 * holes, whose rows say their size.
 */
function withoutDimension(input: Pick<SheetInput, "sheet" | "answers">, openings: readonly Opening[], listed: readonly Opening[], said: ReadonlySet<Opening>, rowsOnPaper: readonly DrawingAnchor[]): SheetWarning[] {
  const shown = new Set(input.sheet.views.filter((v) => !v.off).map((v) => v.id));
  const edges = new Set<string>(), round = new Set<string>(), faces = new Set<string>();
  for (const d of input.sheet.dimensions) {
    if (!shown.has(d.view)) continue;
    for (const a of anchorsOfDimension(d)) {
      if (a.kind === "edge") (d.kind === "diameter" || d.kind === "radius" ? round : edges).add(a.edge);
      if (a.kind === "face") faces.add(a.face);
    }
  }
  for (const at of rowsOnPaper) {
    if (at.kind === "edge") round.add(at.edge);
    if (at.kind === "face") faces.add(at.face);
  }
  const rounds = input.answers.facts?.rounds ?? [];
  const tabled = new Set(listed.map((o) => o.source));
  return openings
    .filter((o) => !tabled.has(o.source) && !said.has(o) && !o.edges.some((e) => round.has(e) || (o.form !== "circle" && edges.has(e))))
    .filter((o) => !rounds.some((r) => r.edges.some((e) => o.edges.includes(e.edge)) && r.faces.some((f) => faces.has(f))))
    .map((o) => warningOf(o));
}

function overlaps(shown: readonly Shown[]): SheetWarning[] {
  const sorted = shown.filter((s) => s.onPaper).sort((a, b) => a.drawn.bounds.x - b.drawn.bounds.x);
  const out: SheetWarning[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!;
    for (let k = i + 1; k < sorted.length; k++) {
      const q = sorted[k]!;
      if (q.drawn.bounds.x > p.drawn.bounds.x + p.drawn.bounds.width + 0.5) break;
      if (!collides(p.drawn, q.drawn)) continue;
      out.push({ kind: "overlap", dimensions: p.id === q.id ? [p.id] : [p.id, q.id] });
      if (out.length >= MOST_OVERLAPS) return out;
    }
  }
  return out;
}

/** More names than this in one view could not be read; the rest stand in no view. */
const MOST_NAMES = 60;

/** Room kept between a name and the edge of its opening. */
const NAME_INSET = 1;

/** The names of the openings, each in the middle of its own, where it lies inside it and touches nothing. */
function nameMarks(input: PlainInput, openings: readonly Opening[], listed: readonly Opening[], views: readonly PaperView[], taken: Taken): SceneMark[] {
  const tabled = new Set(listed.map((o) => o.source));
  const marks: SceneMark[] = [];
  for (const o of openings) {
    if (tabled.has(o.source) || marks.length >= MOST_NAMES) continue;
    const i = input.sheet.views.findIndex((v) => v.kind === o.view && !v.off);
    const name = i < 0 ? undefined : input.openingName?.({ face: o.source.face, edges: o.edges });
    if (!name) continue;
    const view = input.sheet.views[i]!;
    const hole = openingBox(o, view.kind, views[i]!);
    const centre = { x: hole.x + hole.width / 2, y: hole.y + hole.height / 2 };
    const mark = text({ kind: "view", id: view.id }, name, centre.x, centre.y + TEXT_HEIGHT / 2, { anchor: "middle", bold: true });
    const box = textBoxOf(mark, input.measure);
    const inside =
      o.form === "circle"
        ? Math.hypot(box.width / 2, box.height / 2) <= hole.width / 2 - NAME_INSET
        : box.width <= hole.width - 2 * NAME_INSET && box.height <= hole.height - 2 * NAME_INSET;
    if (!inside || !taken.isFree(box)) continue;
    marks.push(mark);
    taken.add(mark);
  }
  return marks;
}

/** From the base line of the name of a view up from what lies under it: letters hang below the line. */
const NAME_GAP = 2;

/** What stands above a section, a detail or an auxiliary view. `from`: the kind of the view it is taken from. `alone`: half sections that need no cutting line. */
function nameMarksOf({ view, basis, scale }: Pick<Picture, "view" | "basis" | "scale">, from: ViewKind | undefined, alone: ReadonlySet<string>, x: number, y: number, { words, measure, format }: Pick<SheetInput, "words" | "measure" | "format">): { marks: readonly SceneMark[]; width: number } {
  const owner: SceneOwner = { kind: "view", id: view.id }, letter = view.letter ?? "";
  if (view.kind === "auxiliary") {
    const name = auxiliaryName(owner, x, y, letter, from ? turnOf(from, basis) : 0, words, measure);
    if (!view.scale) return name;
    const own = text(owner, `(${scaleText(scale, format.decimalComma)})`, x + name.width + SCALE_APART, y);
    return { marks: [...name.marks, own], width: name.width + SCALE_APART + measure(own.text, TEXT_HEIGHT, false) };
  }
  const name = view.kind === "detail" ? detailLabel(words, letter, scale) : sectionLabel(words, alone.has(view.id) ? null : letter, view.cut?.half !== undefined);
  return { marks: [text(owner, name, x, y)], width: measure(name, TEXT_HEIGHT, false) };
}

/** Between the edge of the sheet and a name that has no other place, in mm. */
const NAME_FROM_EDGE = 1;

/** Where the name of a view may stand above it, the usual row first and in it the left end, in steps of 2 mm. */
const placesAbove = (from: number, to: number, usual: number, highest: number): FlatPoint[] => {
  const steps = (length: number): number[] => Array.from({ length: Math.max(0, Math.floor(length / 2)) + 1 }, (_, i) => 2 * i);
  return steps(Math.max(0, usual - highest)).flatMap((up) => steps(to - from).map((right) => ({ x: from + right, y: usual - up })));
};

/** Between the name of a view and its scale, when that is not the one of the sheet. */
const SCALE_APART = 2;

/** Between the arrow for the grain and its word. */
const WORD_GAP = 1.8;

/** The word at the arrow for the grain: on one side of it or the other, on the material and inside the view; nowhere when neither has room. */
function grainWord(word: string, view: DrawingView, paper: PaperView, arrow: SceneStroke, holes: readonly SceneBox[], measure: SheetInput["measure"], taken: Taken): SceneMark | null {
  const line = arrow.curves[0];
  if (line?.kind !== "line") return null;
  const upright = view.grain === "vertical";
  const middle = { x: (line.start.x + line.end.x) / 2, y: (line.start.y + line.end.y) / 2 };
  const before = WORD_GAP, after = WORD_GAP + TEXT_HEIGHT;
  for (const off of [-before, after]) {
    const mark = text({ kind: "view", id: view.id, sign: { kind: "grain" } }, word, middle.x + (upright ? off : 0), middle.y + (upright ? 0 : off), { anchor: "middle", upright: upright ? true : undefined });
    const box = textBoxOf(mark, measure);
    const within =
      box.x >= paper.x + EDGE_CLEAR && box.y >= paper.y + EDGE_CLEAR && box.x + box.width <= paper.x + paper.width - EDGE_CLEAR && box.y + box.height <= paper.y + paper.height - EDGE_CLEAR;
    if (within && !holes.some((h) => boxesOverlap(h, box, 0)) && taken.isFree(box)) return mark;
  }
  return null;
}

/** More depths than this are not looked for a place: they could not be read, and are named by a warning instead. */
const MOST_DEPTHS = 60;

/** Between two lines of words inside one opening. */
const LINE_STEP = 5;

/** How long the leader to a depth is that does not fit inside its pocket, and the ways it goes. */
const DEPTH_LEADERS = [6, 9, 12, 18, 26, 36, 48, 62, 80];
/** Diagonals first, then flatter and steeper. */
const DEPTH_WAYS = [[1, -1], [-1, -1], [1, 1], [-1, 1], [1.3, -0.6], [-1.3, -0.6], [1.3, 0.6], [-1.3, 0.6], [0.6, -1.3], [-0.6, -1.3], [0.6, 1.3], [-0.6, 1.3]] as const;
/** Where in the pocket the leader may point, as parts of its width and height from the middle. */
const DEPTH_TOUCHES = [[0, 0], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]] as const;

/**
 * The depth of every pocket, slot and other cut-out that is not listed in the table, at the opening in the view that looks at it: inside it, else with a leader that
 * points into it. A round hole has it behind its diameter. `unsaid`: those for which there is no word or no free place.
 */
function depthMarks(input: PlainInput, openings: readonly Opening[], listed: readonly Opening[], views: readonly PaperView[], frame: SceneBox, taken: Taken): { marks: SceneMark[]; unsaid: Opening[] } {
  const marks: SceneMark[] = [];
  const unsaid: Opening[] = [];
  if (openings.every((o) => o.through)) return { marks, unsaid };
  const tabled = new Set(listed.map((o) => o.source));
  let tried = 0;
  const put = (mark: SceneMark): void => {
    marks.push(mark);
    taken.add(mark);
  };
  for (const o of openings) {
    if (o.form === "circle" || tabled.has(o.source)) continue;
    const i = input.sheet.views.findIndex((v) => v.kind === o.view && !v.off);
    const phrase = depthPhrase(o, input.words, input.words.number);
    if (i < 0 || phrase === undefined || tried++ >= MOST_DEPTHS) {
      unsaid.push(o);
      continue;
    }
    const view = input.sheet.views[i]!;
    const owner: SceneOwner = { kind: "view", id: view.id };
    const hole = openingBox(o, view.kind, views[i]!);
    const centre = { x: hole.x + hole.width / 2, y: hole.y + hole.height / 2 };
    const holds = (box: SceneBox, inside: SceneBox): boolean =>
      box.x >= inside.x + NAME_INSET && box.y >= inside.y + NAME_INSET && box.x + box.width <= inside.x + inside.width - NAME_INSET && box.y + box.height <= inside.y + inside.height - NAME_INSET;
    const spots = [0, LINE_STEP, -LINE_STEP, 2 * LINE_STEP, -2 * LINE_STEP].flatMap((dy) => [0, -hole.width / 4, hole.width / 4].map((dx) => ({ x: centre.x + dx, y: centre.y + dy })));
    const inner = spots
      .map((p) => text(owner, phrase, p.x, p.y + TEXT_HEIGHT / 2, { anchor: "middle" }))
      .find((mark) => holds(textBoxOf(mark, input.measure), hole) && taken.isFree(textBoxOf(mark, input.measure)));
    if (inner) {
      put(inner);
      continue;
    }
    const width = Math.max(input.measure(phrase, TEXT_HEIGHT, false), estimateWidth(phrase, TEXT_HEIGHT));
    const free = (drawn: DrawnDimension) => holds(drawn.textBox, frame) && taken.isFree(drawn.textBox) && !drawn.lines.some((line: Segment) => taken.crossesWord(line)) && !taken.runsOn(drawn.lines[1]!);
    let leader: DrawnDimension | undefined;
    search: for (const length of DEPTH_LEADERS) {
      for (const [x, y] of DEPTH_WAYS) {
        for (const [dx, dy] of DEPTH_TOUCHES) {
          const drawn = drawLeader({ x: centre.x + dx * hole.width, y: centre.y + dy * hole.height }, { x: x * length, y: y * length }, phrase, width);
          if (!free(drawn)) continue;
          leader = drawn;
          break search;
        }
      }
    }
    if (!leader) {
      unsaid.push(o);
      continue;
    }
    put(stroke(owner, leader.lines.map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y))));
    for (const arrow of leader.arrows) put(fill(owner, arrowPoints(arrow)));
    put(text(owner, leader.text.text, leader.text.at.x, leader.text.at.y, { anchor: leader.text.anchor }));
  }
  return { marks, unsaid };
}

function openingBox(o: Opening, kind: ViewKind, paper: PaperView): SceneBox {
  const a = toView(basisOf(kind), o.min), b = toView(basisOf(kind), o.max);
  const p = paper.at(a.u, a.v), q = paper.at(b.u, b.v);
  return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) };
}

/** A detail's circle in the form of a cutting line, so that both are placed the same way. */
function circleOn(owner: SceneOwner, paper: PaperView, circle: NonNullable<Picture["circle"]>, letter: string, measure: SheetInput["measure"], room: LetterRoom) {
  const { marks, letterBox, crowded, box } = detailCircle(owner, paper, circle, letter, measure, room);
  return { marks, points: [paper.at(circle.u, circle.v)], letterBoxes: [letterBox], crowded, box };
}

/** The arrow of an auxiliary view in the same form. Of a face that is gone nobody knows the place: then it points at the middle of the view. */
function arrowOn(owner: SceneOwner, on: ViewFrame, { facing, basis, shape }: { readonly facing: DrawingFacing; readonly basis: ViewBasis; readonly shape: DrawingShape | undefined }, letter: string, { answers, measure }: PlainInput, room: LetterRoom) {
  const entry = facing.face.kind === "face" ? entryOf(facing.face.at, answers.bodies) : undefined;
  const places = shape?.kind === "plane" && on.whole && entry !== undefined ? facePlaces(on.basis, shape, on.whole, entry) : [{ u: (on.box.minU + on.box.maxU) / 2, v: (on.box.minV + on.box.maxV) / 2 }];
  const arrow = facingArrow(owner, on.papers.model, on.basis, basis.towards, places, letter, measure, room);
  return arrow && { marks: arrow.marks, points: [on.papers.model.at(arrow.at.u, arrow.at.v)], letterBoxes: [arrow.letterBox], crowded: arrow.crowded, box: arrow.box };
}

/** The entries of the shown bodies one view leaves out. */
export function omittedEntries(view: DrawingView, bodies: SheetInput["answers"]["bodies"]): ReadonlySet<number> {
  return new Set(view.omitted.flatMap((o) => {
    const entry = entryOf(o.at, bodies);
    return entry === undefined ? [] : [entry];
  }));
}

/** The row of the parts list a sheet shows the part of. */
function partOf({ drawing, sheet, parts }: SheetInput): NonNullable<SheetInput["parts"]>["rows"][number] | undefined {
  const target = targetOfSheet(drawing, sheet);
  return !parts || parts.pending || target.kind !== "body" ? undefined : parts.rows.find((r) => r.bodies.includes(target.body) && !r.off);
}

export const buildScene: BuildScene = (whole) => {
  const input: PlainInput = { ...whole, sheet: plainSheet(whole.sheet) };
  const { sheet, answers, words, measure } = input;
  const { low, high } = extentOf(input);
  const boxes = (kind: ViewKind, view?: Pick<DrawingView, "id" | "kind" | "explode">): DrawingBox => boxOfPlain(view ?? { id: "", kind }, sheet.views, answers) ?? boxOf(kind, low, high);
  const result = planned(input, low, high, boxes);
  const factor = factorOf(result.scale);
  const arrangement = arrangeViews(result.specs, factor, result.room.views, input.projection);

  const kindOfMother = (view: DrawingView): ViewKind | undefined => {
    const mother = motherOf(view, whole.sheet.views);
    return mother && isPlainView(mother) ? mother.kind : undefined;
  };

  // First the plain views in their arrangement, then the sections and details beside them.
  const everyView = whole.sheet.views;
  const pictures = everyView.filter((v) => !isPlainView(v) && !v.off).map((view) => ({ view, picture: pictureOf(view, everyView, answers, result.scale, (basis) => boxIn(basis, low, high)) }));
  const derived = pictures.flatMap((p): Picture[] => (p.picture ? [p.picture] : []));
  const alone = new Set(derived.flatMap(({ view, cut, box, holds }): string[] => {
    const mother = motherOf(view, everyView);
    if (!cut || !mother || !isPlainView(mother) || holds.includes("lost") || holds.includes("unknown")) return [];
    const seam = seamOf(mother.kind, cut);
    return seam && standsAlone(cut, seam, boxes(mother.kind, mother), box) ? [view.id] : [];
  }));
  const sides = sheet.views.map((view) => pictureOf(view, everyView, answers, result.scale, () => boxes(view.kind, view))!);
  // Read before anything is placed: a section without a place of its own keeps off the tables, which stay where they are.
  const tables = (whole.sheet.holeTables ?? []).flatMap((table) => {
    const on = [...sides, ...derived].find(({ view }) => view.id === table.view);
    if (!on || on.view.off) return [];
    const reading = readHoleTable(table, { basis: takesDimensions(on.view, everyView) ? on.basis : "pictorial", source: holeSource(input) }, holeTableAnswers(input, table, on));
    return [{ table, reading, drawing: holeTableDrawing(table, reading, words, measure) }];
  });
  const beside = placeBeside(
    derived.map((p) => ({ width: (p.drawn.maxU - p.drawn.minU) * p.factor, height: (p.drawn.maxV - p.drawn.minV) * p.factor, place: p.view.place, label: nameMarksOf(p, kindOfMother(p.view), alone, 0, 0, input).width })),
    [...tables.map(({ drawing }) => drawing.box), ...sheet.views.flatMap((v, i) => {
      if (v.off) return [];
      const { x, y, width, height } = arrangement.views[i]!, { strip, label } = result.specs[i]!;
      return [...(label === undefined ? [] : [nameRoom(x, y - strip.top, label)]), { x: x - strip.left, y: y - strip.top - LABEL_HEIGHT, width: width + strip.left + strip.right, height: height + strip.top + strip.bottom + LABEL_HEIGHT }];
    })],
    result.room,
  );
  const frames: ViewFrame[] = [
    ...sides.map((p, i) => frameAt(p, arrangement.views[i]!.x, arrangement.views[i]!.y)),
    ...derived.map((p, i) => frameAt(p, beside.places[i]!.x, beside.places[i]!.y)),
  ];
  const papers = frames.map((f) => f.papers.model);
  const measurable = frames.map((f) => takesDimensions(f.view, everyView));
  const joinOf = (view: DrawingView) => answers.bends?.get(view.id);
  const facts = answers.bodies.length === 1 ? answers.facts : undefined;
  const openings = facts ? openingsOf(facts) : [];

  const marks: SceneMark[] = [stroke(FRAME_OWNER, boxCurves(result.room.frame), LINE_WIDTHS.frame), ...(sheet.zones ? zoneMarks(sheet.paper, sheet.landscape, sheet.size) : [])];
  const viewBoxes = new Map<string, SceneBox>();
  const warnings: SheetWarning[] = pictures.filter((p) => !p.picture).map((p) => ({ kind: "viewEmpty", view: p.view.id, doubts: [], leftOut: [] }));
  let pending = false;
  let doubtful = false;

  // Under a view lie the threads of its holes, so that an edge at the same place is seen, and the ways of the parts of an exploded one.
  const threads = answers.threads ?? [];
  const threadsUnder = (frame: ViewFrame): SceneMark[] => {
    const { view, whole: lines, basis } = frame;
    const of = view.kind === "detail" ? motherOf(view, everyView) : view;
    if (!lines || !of || !threads.length || view.noThreads) return [];
    const from = of.cut && kindOfMother(of), join = view === of ? joinOf(view) : undefined;
    if (join && from && frame.cut) {
      // Each part of a section with a bend is seen its own way, and shows a thread as far as that part reaches.
      const cutsAt = bentSection(from, frame.cut)?.cutsAt, slantedIn = new Map<string, number>();
      const own = (["first", "second"] as const).flatMap((arm): SceneMark[] => {
        const on = armFrame(frame, join, arm), { lines: found, slanted } = threadLines({ threads, lines: on.whole!, basis: on.basis, view, bodies: answers.bodies, ...(cutsAt ? { cutsAt: [cutsAt[arm]] } : {}) });
        for (const step of new Set(slanted.map((t) => t.source.step))) slantedIn.set(step, (slantedIn.get(step) ?? 0) + 1);
        return threadStrokes(view.id, found.flatMap((line) => curveInArm(join, arm, line.curve).map((curve) => ({ ...line, curve }))), on.papers.lines, hiddenDash(on.papers.lines));
      });
      for (const [step, parts] of slantedIn) if (parts === 2) sayThread(step, "slanted", view.id);
      return own;
    }
    const cut = view === of ? frame.cut : (frames.find((f) => f.view.id === of.id)?.cut ?? of.cut);
    const cutsAt = from && cut ? sectionRequest(from, cut).legs.map((leg) => leg.at) : undefined;
    const { lines: found, slanted } = threadLines({ threads, lines, basis, view: of, bodies: answers.bodies, ...(cutsAt ? { cutsAt } : {}) });
    // A detail says no more about it than the view it is taken from.
    if (view === of || of.off) for (const { source } of slanted) sayThread(source.step, "slanted", view.id);
    const drawn = found.flatMap((line) => drawnCurve(frame, line.curve).map((curve) => ({ ...line, curve })));
    return threadStrokes(view.id, drawn, frame.papers.lines, hiddenDash(frame.papers.lines));
  };
  const saidThreads = new Set<string>();
  const sayThread = (step: string, problem: Extract<SheetWarning, { kind: "threadOpen" }>["problem"], view?: string): void => {
    const key = `${step} ${view ?? ""}`;
    if (saidThreads.has(key)) return;
    saidThreads.add(key);
    warnings.push({ kind: "threadOpen", step, name: input.timeline?.find((f) => f.id === step)?.name ?? step, problem, ...(view ? { view } : {}) });
  };
  const waysUnder = ({ view, papers: { lines: paper } }: ViewFrame): SceneMark[] => {
    const own = answers.exploded?.get(view.id);
    return own ? guideStrokes(own.pieces, paper, (way) => ({ kind: "guide", view: view.id, bodies: own.ways[way]!.bodies })) : [];
  };

  const centres: Run[][] = frames.map(() => []);
  const strokes: SceneStroke[][] = frames.map(() => []);
  const outlineOf = (i: number): Segment[] => strokes[i]!.flatMap((s) => s.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])));

  /** The names of the views from fixed sides: a line that leads up to an ordinate makes way for them. */
  const viewNames: SceneBox[] = [];
  const seams: ((inTheWay: readonly SceneBox[]) => SceneMark[])[] = [];
  frames.forEach((frame, i) => {
    const { view } = frame;
    // A view taken off the sheet keeps its place in the arrangement, so nothing else moves; neither it nor its dimensions are drawn.
    if (view.off) return;
    const paper = frame.papers.lines;
    viewBoxes.set(view.id, { x: paper.x, y: paper.y, width: paper.width, height: paper.height });
    const { lines } = frame;
    const plain = isPlainView(view);
    const owner: SceneOwner = { kind: "view", id: view.id };
    if (!lines) pending = true;
    else {
      const shade = view.shaded ? answers.shades?.get(view.id) : undefined, filled = frame.whole?.box;
      if (shade?.state === "pending") pending = true;
      if (shade?.state === "none") warnings.push({ kind: "notShaded", view: view.id, reason: shade.reason });
      if (shade?.state === "ok" && filled) {
        // Under every line of its view, in the outline of its lines.
        const { x, y } = paper.at(filled.minU, filled.maxV);
        marks.push({ kind: "raster", owner, key: shade.key, columns: shade.columns, rows: shade.rows, x, y, width: (filled.maxU - filled.minU) * frame.factor, height: (filled.maxV - filled.minV) * frame.factor });
      }
      marks.push(...waysUnder(frame), ...threadsUnder(frame));
      const all = viewStrokes(view, lines, paper, answers.bodies);
      const drawn = all.filter(markCanBeWritten);
      // One by one: a view can have more lines than a call takes arguments.
      for (const mark of drawn) marks.push(mark);
      for (const mark of sightStrokes(view, lines, paper, answers.bodies)) marks.push(mark);
      strokes[i] = drawn;
      const join = joinOf(view);
      if (measurable[i]) centres[i] = join ? bentCentreRuns(frame.basis, join, frame.papers.model, drawn, facts?.rounds ?? []) : centreRuns(frame.basis, frame.papers.model, drawn, facts?.rounds ?? []);
      const from = view.kind === "section" ? kindOfMother(view) : undefined, seam = from && frame.cut ? seamOf(from, frame.cut) : null;
      if (seam) {
        const middle = seam.axis === "x" ? frame.papers.model.at(seam.at, 0).x : frame.papers.model.at(0, seam.at).y;
        seams.push((inTheWay) => seamStrokes({ kind: "seam", id: view.id }, seam, frame.papers.model, inTheWay));
        // One line there, not two chains over each other.
        centres[i] = centres[i]!.filter((r) => r.horizontal !== (seam.axis === "y") || Math.abs(r.at - middle) > SAME_PLACE);
        const mother = frames.find((f) => f.view.id === view.from), problem = (mother && seamIssue(frame.cut!, mother.box)) ?? (isUneven(seam, frame.box) ? ("uneven" as const) : null);
        if (problem) warnings.push({ kind: "halfOff", view: view.id, letter: view.letter ?? "", problem });
      }
      if (frame.broken) marks.push(...breakLines({ kind: "break", id: view.id }, frame.broken, lines, paper));
      if (breakHides(frame, answers.bodies)) warnings.push({ kind: "breakHides", view: view.id });
      const unbroken = view.shorten && breakIssue(view.shorten, frame.box, frame.factor);
      if (unbroken) warnings.push({ kind: unbroken === "overlap" ? "breakOverlap" : "breakNothing", view: view.id });
      const tooFar = all.length - drawn.length;
      // A cutting line beside the part, or a circle around nothing: the empty place on the sheet is no picture of the part.
      const nothing = !plain && lines.trust === "exact" && lines.lines.length === 0;
      if (lines.trust !== "exact" || tooFar > 0 || nothing) {
        doubtful = true;
        if (frame.cut?.bend && bendIssue(frame.cut, frame.cut.bend)) warnings.push({ kind: "bendFlat", view: view.id, letter: view.letter ?? "" });
        else warnings.push({
          kind: lines.trust === "none" || nothing ? "viewEmpty" : "viewDoubtful",
          view: view.id,
          doubts: tooFar > 0 ? [...lines.doubts, { reason: "lineLost", count: tooFar, entries: [] }] : lines.doubts,
          leftOut: lines.leftOut.map((l) => ({ body: answers.bodies[l.entry]?.body ?? "", name: answers.bodies[l.entry]?.name ?? "", reason: l.reason })),
        });
        if (lines.trust === "none" || nothing) marks.push(text(owner, words.noLines, paper.x + paper.width / 2, paper.y + paper.height / 2 + TEXT_HEIGHT / 2, { anchor: "middle" }));
      }
    }
    if (view.explode && answers.exploded?.get(view.id)?.moved === false) warnings.push({ kind: "notExploded", view: view.id });
    const opened = (frame.brokenOuts ?? []).map((b, index) => ({ b, index }));
    for (const { b, index } of opened) {
      const states = [b.outline, b.depth], say = (problem: Extract<SheetWarning, { kind: "brokenOutOff" }>["problem"]) => warnings.push({ kind: "brokenOutOff", view: view.id, index, problem });
      if (states.includes("pending")) pending = true;
      if (states.includes("lost")) say("lost");
      else if (states.includes("unknown")) say("unknown");
      if (b.issue) say(b.issue);
    }
    if (opened.length && lines && "areas" in lines) {
      const open = opened.filter(({ b }) => !b.issue);
      for (const at of emptyBrokenOuts(open.map(({ b }) => b.brokenOut), frame.whole as SectionLines, answers.bodies.length - omittedEntries(view, answers.bodies).size)) warnings.push({ kind: "brokenOutOff", view: view.id, index: open[at]!.index, problem: "empty" });
    }
    if (view.kind === "detail") marks.push(detailBorder(owner, paper, frame.circle!));
    // The name of a section or detail stands above its dimensions, which are drawn below.
    if (plain) {
      const plain = view.explode ? words.exploded : words.views[view.kind];
      const name = view.scale ? `${plain} (${scaleText(view.scale, input.format.decimalComma)})` : plain;
      const mark = text(owner, name, paper.x, paper.y - result.specs[i]!.strip.top - NAME_GAP);
      marks.push(mark);
      viewNames.push(textBoxOf(mark, measure));
    }
  });

  // The table numbers its openings in the view from above.
  const { table } = result.plan;
  const above = sheet.views.findIndex((v) => v.kind === "top" && !v.off);
  const index = new Map(frames.map((f, i) => [f.view.id, i]));
  const dimensions = new Map<string, DimensionReading & { box: SceneBox; text: string; was?: string }>();
  const shown: Shown[] = [];
  const drawnDimensions: { id: string; view: number; drawn: DrawnDimension; onPaper: boolean }[] = [];
  const spots = new Map<string, number>();
  const holes = holesOf(openings);
  const saidDeep = new Set<Opening>(), saidWhole = new Set<Opening>();
  const measures: SceneMeasure[] = [];
  const onView = (i: number, d: Pick<DrawingDimension, "arm">): OnView => ({ frame: frameFor(frames[i]!, d, answers), measurable: measurable[i]!, holes, outline: () => outlineOf(i) });
  const plain = new Map<string, DrawnDimension>();
  if (whole.sheet.dimensions.some(isWide)) {
    const plainSpots = new Map<string, number>();
    for (const { tolerance: _tolerance, exact: _exact, ...d } of whole.sheet.dimensions) {
      const i = index.get(d.view);
      if (i === undefined || frames[i]!.view.off) continue;
      const { reading, drawn } = drawDimension(input, d, onView(i, d), plainSpots);
      if (reading.state !== "lost" && reading.state !== "unknown") plain.set(d.id, drawn);
    }
  }
  const drawnAlready = plain.size ? new Taken(measure, marks) : null;
  const roomFor = (d: DrawingDimension): NumberRoom | undefined =>
    drawnAlready && isWide(d)
      ? { others: [...plain].flatMap(([id, drawn]) => (id === d.id ? [] : [drawn])), isFree: (box) => drawnAlready.isFree(box), blocked: [...viewBoxes.values(), result.room.title], frame: result.room.frame }
      : undefined;
  /** The texts of lost dimensions at the end of a leader; `known`: whether what they point at is still there, and with it the place they had. */
  const leftLeaders: { readonly id: string; readonly box: SceneBox; readonly known: boolean; readonly moved: (by: FlatPoint) => DrawnDimension }[] = [];
  const ordinates: ShownOrdinate[] = [], ordinatePapers = new Map<string, PaperView>();
  for (const d of whole.sheet.dimensions) {
    const i = index.get(d.view);
    if (i === undefined || frames[i]!.view.off) continue;
    const before = spots.get(d.view) ?? 0, at = onView(i, d), { reading, label, drawn, said, was, measure: measured, counted } = drawDimension(input, d, { ...at, ...pick("room", roomFor(d)) }, spots);
    for (const o of [...said.depths, ...said.with]) saidDeep.add(o);
    for (const o of said.with) saidWhole.add(o);
    if (measured) measures.push(measured);
    const onPaper = reading.state !== "lost" && reading.state !== "unknown";
    drawnDimensions.push({ id: d.id, view: i, drawn, onPaper });
    if (!onPaper && d.place.kind === "leader") {
      const known = answers.anchors.get(d.id)?.a.state === "ok", { to } = d.place;
      leftLeaders.push({ id: d.id, box: drawn.textBox, known, moved: (by) => drawDimension(input, { ...d, place: { kind: "leader", to: { x: to.x + by.x, y: to.y + by.y } } }, at, new Map([[d.view, before]])).drawn });
    }
    shown.push({ id: d.id, drawn, onPaper });
    if (counted) {
      // The two parts of a section with a bend count each for itself.
      const view = JSON.stringify([d.view, d.arm ?? ""]);
      ordinates.push({ dimension: { ...d, view }, geometry: counted, onPaper });
      ordinatePapers.set(view, at.frame.papers.model);
    }
    dimensions.set(d.id, { state: reading.state, value: reading.value, box: drawn.textBox, text: label, ...pick("was", was) });
    if (reading.state === "pending") pending = true;
    if (reading.state === "lost") warnings.push({ kind: "dimensionLost", dimension: d.id, ...pick("reason", reading.refusal), ...(reading.notShown === undefined && !reading.overBend ? {} : { notShown: true as const }) });
    if (reading.state === "unknown") warnings.push({ kind: "dimensionUnknown", dimension: d.id });
    if (reading.state === "changed") warnings.push({ kind: "dimensionChanged", dimension: d.id });
    if (reading.state !== "ok" && reading.state !== "changed") continue;
    const tolerance = toleranceOf(d, reading.value, input.format), hint = toleranceHint(d, reading.value, input.format);
    if (tolerance && tolerance.state !== "ok") warnings.push({ kind: "toleranceOpen", dimension: d.id, reason: tolerance.state, code: tolerance.code });
    if (hint) warnings.push({ kind: "toleranceRounded", dimension: d.id, ...hint });
    for (const open of said.hints) warnings.push({ kind: "holeOpen", dimension: d.id, hint: open });
  }
  if (ordinates.length) {
    const nought = words.number(0);
    for (const { id, view, onPaper, drawn } of ordinateZeros(ordinates, ordinatePapers, nought, measure(nought, TEXT_HEIGHT, false))) {
      drawnDimensions.push({ id, view: index.get((JSON.parse(view) as [string])[0])!, drawn, onPaper });
      shown.push({ id, drawn, onPaper });
    }
  }
  if (sheet.views.some((v) => v.kind !== "pictorial" && !v.off && !v.noThreads)) for (const t of threads) if (t.problem) sayThread(t.source.step, t.problem);

  let nameInTheWay = false;
  for (let i = sheet.views.length; i < frames.length; i++) {
    const frame = frames[i]!, { view, papers: { lines: paper } } = frame;
    const over = drawnDimensions.filter((d) => d.view === i && d.drawn.bounds.x < paper.x + paper.width && d.drawn.bounds.y < paper.y).map((d) => d.drawn.bounds.y);
    const nameAt = (x: number, y: number) => nameMarksOf(frame, kindOfMother(view), alone, x, y, input);
    const usual = paper.y - NAME_GAP, wanted = Math.min(paper.y, ...over) - NAME_GAP, { frame: edge } = result.room, onSheet = (y: number): boolean => y - TEXT_HEIGHT >= edge.y;
    let at = { x: paper.x, y: wanted };
    // Above dimensions that reach the edge of the sheet there is no room left: then it stands between or beside them.
    if (onSheet(usual) && !onSheet(wanted)) {
      const { width } = nameAt(paper.x, usual), highest = edge.y + TEXT_HEIGHT + NAME_FROM_EDGE, { height } = textBoxOf(text(FRAME_OWNER, "A", 0, 0), measure);
      const taken = new Taken(measure, [...marks, ...drawnDimensions.flatMap((d) => dimensionMarks(d.id, d.drawn, false, []))]);
      const free = placesAbove(paper.x, Math.min(paper.x + paper.width, edge.x + edge.width) - width, usual, highest).find(({ x, y }) => taken.isFree({ x, y: y - TEXT_HEIGHT, width, height }));
      if (!free) nameInTheWay = true;
      at = free ?? { x: paper.x, y: Math.min(usual, highest) };
    }
    marks.push(...nameAt(at.x, at.y).marks);
  }

  let callouts: CalloutDrawing | undefined;
  if (whole.sheet.callouts?.length) {
    const onSheet = frames.filter((f) => !f.view.off).map((f) => [f.view.id, { view: f.view, lines: f.lines, paper: f.papers.lines }] as const);
    callouts = calloutMarks({ callouts: whole.sheet.callouts, views: new Map(onSheet), bodies: answers.bodies, frame: result.room.frame, measure });
    for (const [callout, state] of callouts.states) if (state === "lost") warnings.push({ kind: "calloutLost", callout });
  }

  let balloons: BalloonDrawing | undefined;
  const { parts } = whole;
  if (whole.sheet.balloons?.length) {
    const views = frames
      .filter((f) => !f.view.off)
      .map((f) => {
        const spots = spotsInPicture(f, answers.spots?.get(f.view.id));
        return { id: f.view.id, paper: f.papers.lines, lines: f.lines, ...(spots ? { spots } : {}), omitted: omittedEntries(f.view, answers.bodies) };
      });
    // A sheet that shows a component of the drawing says nothing about parts that are not in it.
    const own = new Set(answers.bodies.map((b) => b.body)), used = new Set(whole.sheet.balloons.map((b) => b.part));
    const rows = (parts?.rows ?? []).filter((r) => (r.part !== undefined && used.has(r.part)) || r.bodies.some((b) => own.has(b)));
    balloons = balloonMarks({ balloons: whole.sheet.balloons, rows, bodies: answers.bodies, views, room: result.room, measure });
    if (!parts || parts.pending || [...balloons.states.values()].includes("pending")) pending = true;
    else if (balloons.unnumbered.length) warnings.push({ kind: "notNumbered", parts: balloons.unnumbered });
    if (balloons.crowded.length) warnings.push({ kind: "balloonsCrowded", balloons: balloons.crowded });
  }

  // Tolerance frames, datum letters and surface signs. One about an axis sits at a dimension, so they come after all dimensions.
  const symbols = whole.sheet.symbols?.length
    ? symbolsOnSheet({ symbols: whole.sheet.symbols, views: symbolViews(frames), bodies: answers.bodies, dimensions: symbolDimensions(whole.sheet.dimensions, drawnDimensions, measures, symbolViews(frames), answers.bodies), frame: result.room.frame, measure, format: input.format })
    : undefined;
  warnings.push(...(symbols?.warnings ?? []));
  if (symbols?.pending) pending = true;

  // The signs at changed places stand where the user put them; everything written later keeps off them.
  const changes = revisionMarkScene(sheet.revisionMarks ?? [], input.drawing.revisions, viewBoxes, measure), changeBoxes = [...changes.boxes.values()].map((c) => c.box);

  // The cutting lines and circles on the views they are taken from. Their letters look for a free place beside all that has one already: edges, dimensions, notes
  // with a line, numbers. None of these moves for a letter; everything written later makes way for the letters.
  const cuts = new Map<string, SceneCut>();
  const letters: SceneBox[] = [];
  const cutMarks: SceneMark[] = [];
  let drawnThere: Taken | undefined;
  const straight = (list: readonly SceneMark[]): Segment[] => list.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []));
  const signs = [...drawnDimensions.filter((d) => d.onPaper).flatMap((d) => [...d.drawn.lines, ...d.drawn.extensions]), ...straight([...(callouts?.marks ?? []), ...(balloons?.marks ?? []), ...(symbols?.marks ?? [])])];
  for (const { view, basis, cut, circle, holds } of frames) {
    const letter = view.letter ?? "";
    const mother = motherOf(view, everyView);
    const on = mother && !mother.off ? frames[index.get(mother.id) ?? -1] : undefined;
    const { facing } = view;
    if (view.off || (!cut && !circle && !facing)) continue;
    const gone = holds.includes("lost"), open = holds.includes("unknown");
    if (gone || open) warnings.push({ kind: facing ? (gone ? "facingLost" : "facingUnknown") : gone ? "holdLost" : "holdUnknown", view: view.id, letter });
    if (facing && !holds.length) pending = true;
    if (holds.includes("pending")) pending = true;
    // The picture says itself where it is cut.
    if (alone.has(view.id)) continue;
    if (mother?.off) warnings.push({ kind: "motherOff", view: view.id, of: facing ? "auxiliary" : cut ? "section" : "detail", letter });
    if (!mother || !on) continue;
    drawnThere ??= new Taken(measure, [
      ...marks,
      // The title block and the table are written later, but nothing else stands there.
      ...[result.room.title, ...(result.room.revisions ? [result.room.revisions] : []), ...(result.room.table ? [result.room.table] : [])].map((b) => fill(FRAME_OWNER, [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }])),
      ...drawnDimensions.filter((d) => d.onPaper).flatMap((d) => dimensionMarks(d.id, d.drawn, false, [])),
      ...(callouts?.marks ?? []),
      ...(balloons?.marks ?? []),
      ...(symbols?.marks ?? []),
      ...changes.marks,
    ]);
    const made = facing
      ? arrowOn({ kind: "facing", id: view.id, view: mother.id }, on, { facing, basis, shape: answers.facings?.get(view.id)?.shape }, letter, input, { taken: drawnThere, frame: result.room.frame, signs: [...signs, ...straight(cutMarks)] })
      : cut
      ? cutLine({ kind: "cutLine", id: view.id, view: mother.id }, on.papers.model, on.box, cut, letter, measure, { taken: drawnThere, frame: result.room.frame })
      : circleOn({ kind: "detailCircle", id: view.id, view: mother.id }, on.papers.model, circle!, letter, measure, { taken: drawnThere, frame: result.room.frame });
    // Seen straight on there is no arrow that could show it.
    if (!made) continue;
    for (const mark of made.marks) {
      cutMarks.push(mark);
      drawnThere.add(mark);
    }
    letters.push(...made.letterBoxes);
    cuts.set(view.id, { view: mother.id, points: made.points, box: made.box, states: holds });
    if (made.crowded) warnings.push({ kind: "letterCrowded", view: view.id, letter });
  }

  // Under everything else, so that no line of the hatching runs over an edge.
  const underneath: SceneMark[] = [];
  const room = hatchRoom();
  // The sketches on the sheet. The numbers of their dimensions are words of the sheet like all others: hatching and lines make way for them.
  const sheetPaper = paperSize(sheet.paper, sheet.landscape, sheet.size);
  const sketched = (sheet.sketches ?? []).flatMap((x) => {
    const i = x.view === undefined ? undefined : index.get(x.view), frame = i === undefined ? undefined : frames[i];
    if (x.view === undefined || !frame) return x.view === undefined ? [sheetSketchMarks(x, onThePaper(sheetPaper.height), input.format, measure)] : [];
    if (frame.view.off) return [];
    const carries = canCarrySketch(frame.view, everyView);
    if (!carries.ok) {
      warnings.push({ kind: "sketchNoView", sketch: x.id, view: x.view, reason: carries.reason });
      return [];
    }
    const found = answers.sketches?.get(x.id), lost = found !== undefined && found.state !== "ok";
    if (!frame.whole || !found) pending = true;
    if (lost) warnings.push({ kind: found.state === "lost" ? "sketchLost" : found.state === "unknown" ? "sketchUnknown" : "sketchUnsolved", sketch: x.id, view: x.view });
    // Without its lines a view has no outline, and so no place where anything of the part would lie.
    const place = placeOfSketch(x, sheetPaper.height, () => (frame.whole?.box ? frame.papers.model : undefined), lost);
    return place ? [sheetSketchMarks(found?.state === "ok" ? { ...x, sketch: found.sketch, refs: [...found.refs] } : x, place, input.format, measure)] : [];
  });
  const sketchNumbers = sketched.flatMap((s) => s.numbers);
  const makeWay = [...letters, ...(callouts?.boxes.values() ?? []), ...(symbols?.boxes ?? []), ...changeBoxes, ...drawnDimensions.filter((d) => d.onPaper).map((d) => d.drawn.textBox), ...sketchNumbers];
  // The lines of the dimensions make way for the same texts, each except for its own.
  const counting = new Set(ordinates.map((o) => o.dimension.id)), withNames = counting.size ? [...makeWay, ...viewNames] : makeWay;
  const given = drawnDimensions.map((d) => makesWay(d.drawn, counting.has(d.id) ? withNames : makeWay));
  const unhatched: Unhatched[] = [];
  for (const frame of frames) {
    const { whole: lines, view, circle, broken } = frame;
    if (view.off || !lines || !("areas" in lines)) continue;
    const { hatchings, failed } = hatchAreas(lines.areas, lines.covers, frame.papers.lines, hatchPattern, {
      ...(circle ? { within: circle } : {}),
      ...(broken ? { stretches: stretchesOf(broken) } : {}),
      clear: makeWay,
      room,
    });
    for (const h of hatchings) {
      if (h.lines.length) underneath.push(stroke({ kind: "hatch", view: view.id, entry: h.entry }, h.lines.map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y)), HATCH_WIDTH));
    }
    if (failed.length) doubtful = true;
    if (failed.length) unhatched.push({ view: view.id, ...(circle ? { of: motherOf(view, everyView)?.id } : {}), entries: failed });
  }
  for (const { view, entries } of unhatchedToSay(unhatched)) warnings.push({ kind: "notHatched", view, names: entries.map((entry) => answers.bodies[entry]?.name ?? "") });
  const pictureNote = (day: string): string => words.pictureMade?.(day) ?? day;
  marks.splice(1, 0, ...(sheet.pictures ?? []).flatMap((p) => pictureMarks({ kind: "picture", id: p.id }, p, pictureNote, result.room.frame, measure)), ...underneath);
  marks.push(...cutMarks);

  const keptBoxes = leftLeaders.flatMap((l) => (l.known ? [l.box] : []));
  let numbers: SceneMark[] = [];
  if (above >= 0 && table.length) {
    const edges = new Taken(measure, marks.filter((m) => m.owner.kind === "line"));
    const blocked = [...drawnDimensions.filter((d) => d.onPaper).map((d) => d.drawn.textBox), ...keptBoxes, ...changeBoxes, ...marks.flatMap((m) => (m.kind === "text" ? [textBoxOf(m, measure)] : []))];
    numbers = tableNumbers(papers[above]!, table, { frame: result.room.frame, blocked, clear: (word) => edges.isFree(textBoxOf(word, measure)) });
  }
  const numberCircles = numbers.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "circle" ? [{ x: c.center.x - c.radius, y: c.center.y - c.radius, width: 2 * c.radius, height: 2 * c.radius }] : [])) : []));

  // The arrow for the grain keeps clear of the openings and of the leaders that lie inside its view.
  const grains = frames.flatMap(({ view, papers: own }, i) => {
    if (view.off) return [];
    const paper = own.lines;
    const holes = openings.flatMap((o) => (o.view !== undefined && o.view === view.kind ? [openingBox(o, o.view, own.model)] : []));
    const leaders = drawnDimensions.filter((d) => d.view === i && d.onPaper && d.drawn.arrows.length === 1).map((d) => d.drawn.bounds);
    const arrow = grainStroke(view, paper, [...holes, ...leaders, ...(i === above ? numberCircles : [])]);
    return arrow ? [{ view, paper, arrow, holes }] : [];
  });
  marks.push(...grains.map((g) => g.arrow));

  // Centre lines make way for every text and number. What is only for the screen never changes the paper.
  const inTheWay: SceneBox[] = [
    ...drawnDimensions.filter((d) => d.onPaper).map((d) => d.drawn.textBox),
    ...marks.flatMap((m) => (m.kind === "text" ? [textBoxOf(m, measure)] : [])),
    ...numberCircles,
    ...letters,
    ...(callouts?.boxes.values() ?? []),
    ...(symbols?.boxes ?? []),
    ...changeBoxes,
    ...sketchNumbers,
  ];
  // The centre lines the user set as they are now. In a section with a bend they belong to the part before it.
  const own = (sheet.centres ?? []).map((c) => {
    const i = index.get(c.view), frame = i === undefined ? undefined : frames[i];
    if (i === undefined || !frame || frame.view.off || !frame.whole || !measurable[i]) return { c, frame };
    const join = joinOf(frame.view), on = join ? armFrame(frame, join, "first") : frame;
    const found = readCentre(c, { basis: on.basis, lines: on.whole!.lines, bodies: answers.bodies, rounds: facts?.rounds }, answers.centres?.get(c.id));
    const { geometry, ...rest } = found;
    const reading = join && geometry && !centreBeforeBend(join, geometry) ? { ...rest, state: "lost" as const, refusal: "behindBend" as const } : found;
    // At the holes of a pitch circle its own strokes take the place of the crosses.
    if (c.more && reading.geometry) centres[i] = withoutHoleCrosses(centres[i]!, centreDrawing(reading.geometry, frame.papers.model).holes ?? []);
    return { c, frame, i, reading };
  });
  for (const seam of seams) marks.push(...seam(inTheWay));
  const runs = centres.map((own) => clearOf(own, inTheWay));
  frames.forEach(({ view }, i) => marks.push(...centreStrokes({ kind: "view", id: view.id }, runs[i]!)));
  // Those the user set, each without what is drawn there already.
  const centreStates = new Map<string, CentreState>();
  for (const { c, frame, i, reading } of own) {
    if (!frame || i === undefined || !reading) {
      if (frame && !frame.view.off) pending ||= !frame.whole;
      continue;
    }
    const { state, geometry, refusal, stray } = reading;
    centreStates.set(c.id, state);
    if (state === "pending") pending = true;
    if (state === "lost" || state === "unknown") warnings.push({ kind: state === "lost" ? "centreLost" : "centreUnknown", centre: c.id, ...pick("refusal", refusal) });
    if (stray) marks.push(...centreMarks({ kind: "centre", id: c.id }, centreDrawing(stray, frame.papers.model), inTheWay, [], true));
    if (!geometry) continue;
    const drawing = centreDrawing(geometry, frame.papers.model);
    marks.push(...centreMarks({ kind: "centre", id: c.id }, drawing, inTheWay, runs[i]!));
    runs[i] = [...runs[i]!, ...clearOf(drawing.runs, inTheWay)];
  }
  marks.push(...numbers);
  drawnDimensions.forEach((d, i) => marks.push(...dimensionMarks(d.id, given[i]!, !d.onPaper, runs[d.view]!)));
  if (callouts) marks.push(...callouts.marks);
  if (balloons) marks.push(...balloons.marks);
  if (symbols) marks.push(...symbols.marks);
  marks.push(...changes.marks);

  const names = table.map((o) => input.openingName?.({ face: o.source.face, edges: o.edges }));
  if (result.room.table && table.length) marks.push(...openingTable(result.room.table, table, low, words, measure, names));

  const holeTables: { readonly table: DrawingHoleTable; readonly paper: PaperView; readonly reading: HoleTableReading; readonly drawing: HoleTableDrawing }[] = [];
  for (const { table, reading, drawing } of tables) {
    if (reading.originState === "pending" || reading.rows.some((r) => r.state === "pending")) pending = true;
    // While the sheet is still being calculated, the rest of a size may be on its way.
    warnings.push(...holeTableWarnings(table.id, reading).filter((w) => w.kind !== "holeRowOpen" || !pending));
    marks.push(...drawing.marks);
    holeTables.push({ table, paper: papers[index.get(table.view)!]!, reading, drawing });
  }

  const tooFine = !!facts && (result.plan.tooFine || result.outerOnly);
  // One note where everything goes through and something is not in the table, which says it in its own column.
  const through = openings.length > table.length && openings.every((o) => o.through);
  const rows: LegendRow[] = [];
  // First, and on paper too: what the sheet shows is not the part as it is meant.
  const failed = input.failedSteps ?? [];
  if (failed.length && words.stepFailed) rows.push({ text: words.stepFailed([...failed.slice(0, 3).map((s) => s.name), ...(failed.length > 3 ? ["…"] : [])].join(", ")) });
  const part = partOf(whole);
  if (part?.number !== undefined && part.state !== "lost" && words.partCount) rows.push({ text: words.partCount(part.number, part.count) });
  if (frames.some(({ view: v }) => v.grain && !v.off)) rows.push({ sign: "grain", text: words.grain });
  if (sheet.views.some((v) => v.sight.length && !v.off)) rows.push({ sign: "sight", text: words.sightEdge });
  if (through) rows.push({ text: words.openingsThrough });
  if (doubtful) rows.push({ text: words.doubtful });
  if (tooFine && words.tooFine) rows.push({ text: words.tooFine, screenOnly: true });
  // A chamfer that has its dimension is explained by it.
  const chamfered = new Set(sheet.dimensions.flatMap((d) => (d.kind === "chamfer" ? anchorsOfDimension(d).flatMap((a) => (a.kind === "face" ? [a.face] : [])) : [])));
  const unexplained = facts?.unexplained.reduce((n, u) => n + u.count - (chamfered.size ? u.faces.filter((f) => chamfered.has(f)).length : 0), 0) ?? 0;
  if (unexplained && words.unexplained) rows.push({ text: words.unexplained, screenOnly: true });
  marks.push(...(sheet.shapes ?? []).map((s) => shapeStroke({ kind: "shape", id: s.id }, s)));
  marks.push(...sketched.flatMap((s) => s.marks));
  marks.push(...legend(result.room, rows, measure), ...noteTexts(result.room, sheet.notes, measure));

  const number = input.drawing.sheets.findIndex((s) => s.id === sheet.id);
  const title = titleBlock({
    room: result.room,
    sheet,
    scale: result.scale,
    projection: input.projection,
    sheetNumber: whole.pages?.first ?? Math.max(0, number) + 1,
    sheetCount: whole.pages?.count ?? Math.max(1, input.drawing.sheets.length),
    sides: sightSides(input),
    defaults: input.defaults,
    words,
    measure,
    format: input.format,
    ...(words.stamp ? { stamp: { words: words.stamp, revisions: input.drawing.revisions, ...(input.mass ? { mass: massFieldText(input.mass, input.format) } : {}) } } : {}),
  });
  marks.push(...title.marks);
  if (sheet.title.mass && input.mass?.grams === null) warnings.push({ kind: "massOpen", withoutMaterial: input.mass.withoutMaterial, withoutVolume: input.mass.withoutVolume });

  // Last the words that are written only where there is room left.
  const taken = new Taken(measure, marks.filter((m) => !m.screenOnly));
  for (const { table, reading, paper } of holeTables) marks.push(...holeNumberMarks(table, reading, paper, { frame: result.room.frame, taken, lost: keptBoxes }, measure));
  clearLost(leftLeaders, marks, dimensions, result.room.frame, measure);
  const depths = depthMarks(input, openings, table, papers, result.room.frame, taken);
  marks.push(...depths.marks);
  marks.push(...nameMarks(input, openings, table, papers, taken));
  for (const { view, paper, arrow, holes } of grains) {
    const word = words.grainArrow ? grainWord(words.grainArrow, view, paper, arrow, holes, measure, taken) : null;
    if (word) {
      marks.push(word);
      taken.add(word);
    }
  }

  // With its size, a row of a table says the depth as well.
  const rowsOnPaper = holeTables.flatMap(({ table: t, reading }) => t.holes.filter((_, k) => printedRow(reading.rows[k]!)).map((h) => h.at));
  const inRow = (o: Opening): boolean => rowsOnPaper.some((at) => at.kind === "edge" && o.edges.includes(at.edge)) || (facts?.rounds ?? []).some((r) => r.edges.some((e) => o.edges.includes(e.edge)) && r.faces.some((f) => rowsOnPaper.some((at) => at.kind === "face" && at.face === f)));
  const bare = withoutDimension(whole, openings, table, saidWhole, rowsOnPaper);
  const tabled = new Set(table.map((o) => o.source));
  // A hole with a diameter whose depth is said nowhere is as dangerous as one without: it would be drilled through.
  const allThrough = openings.every((o) => o.through);
  const named = new Set(bare.flatMap((w) => (w.kind === "openingWithoutDimension" ? [w.face + w.edges.join()] : [])));
  const unsaid = allThrough
    ? []
    : openings
        .filter((o) => !named.has(o.source.face + o.source.edges.map((e) => e.edge).join()))
        // "Depth open" on the sheet is no depth either: it is named here as well.
        .filter((o) => (!o.through && o.depth === undefined) || (!tabled.has(o.source) && !inRow(o) && (o.form === "circle" ? !saidDeep.has(o) : depths.unsaid.includes(o))))
        .map((o) => warningOf(o, "depth"));
  warnings.push(...bare, ...unsaid, ...overlaps(shown.map((s, i) => ({ ...s, drawn: given[i]! }))));
  const written = marks.filter(markCanBeWritten);
  // What the user placed is not moved for the paper: the sheet says that it reaches over the frame.
  const beyond = (b: SceneBox): boolean => {
    const { x, y, width, height } = result.room.frame;
    return b.x < x || b.y < y || b.x + b.width > x + width || b.y + b.height > y + height;
  };
  const printedRows = tables.map(({ reading, drawing }) => ({ printed: drawing.rows.flatMap(({ box }, k) => (printedRow(reading.rows[k]!) ? [box] : [])) }));
  const tooFar = drawnDimensions.some((d) => d.onPaper && beyond(d.drawn.textBox)) || printedRows.some((t) => t.printed.some(beyond));
  // The table of changes grows upwards, and views move with the scale: a table that lies on one of them now is told of as well.
  const fixed = [result.room.title, result.room.revisions, result.room.table, ...viewBoxes.values()].filter((b) => b !== undefined);
  const covered = printedRows.some((t, i) => t.printed.some((b) => [...fixed, ...printedRows.slice(i + 1).flatMap((o) => o.printed)].some((o) => boxesOverlap(b, o, 0))));
  // A sketch may lie in the margin like a free shape; a number that the edge of the paper cuts off would read as another one.
  const sketchCut = sketched.some((s) => s.leftOut) || sketchNumbers.some((b) => b.x < 0 || b.y < 0 || b.x + b.width > sheetPaper.width || b.y + b.height > sheetPaper.height);
  if (!arrangement.fits || !beside.fits || !title.fits || tooFar || covered || nameInTheWay || sketchCut || written.length < marks.length) warnings.push({ kind: "doesNotFit" });
  if (tooFine) warnings.push({ kind: "tooFine" });
  if (unexplained) warnings.push({ kind: "unexplained", faces: unexplained });
  for (const step of input.failedSteps ?? []) warnings.push({ kind: "stepFailed", step: step.step, name: step.name });

  const outlines = new Map(frames.flatMap(({ view, brokenOuts, papers: { model } }) => (view.off || !brokenOuts ? [] : [[view.id, brokenOuts.map(({ brokenOut }) => brokenOut.outline.map(({ u, v }) => model.at(u, v)))] as const])));
  const scene: SheetScene = {
    ...sheetPaper,
    scale: result.scale,
    marks: written,
    views: viewBoxes,
    dimensions: new Map([...dimensions].map(([id, { state, value, box, text: label, was }]) => [id, { state, value, box, text: label, ...pick("was", was) }])),
    fields: title.fields,
    warnings,
    pending,
    ...(measures.length ? { measures } : {}),
    ...(makeWay.length ? { clear: makeWay } : {}),
    ...(centreStates.size ? { centres: centreStates } : {}),
    ...(holeTables.length
      ? {
          holeTables: new Map(holeTables.map(({ table, paper, reading, drawing }) => [table.id, {
            box: drawing.box,
            ...(reading.origin ? { origin: paper.at(reading.origin.u, reading.origin.v) } : {}),
            rows: reading.rows.map(({ state, values, size }, k) => ({ ...drawing.rows[k]!, state, values, ...pick("size", size) })),
          }])),
        }
      : {}),
    ...(changes.boxes.size ? { revisionMarks: changes.boxes } : {}),
    ...(outlines.size ? { brokenOuts: outlines } : {}),
    ...(cuts.size ? { cuts } : {}),
    ...(symbols ? { symbols: symbols.symbols } : {}),
    ...(balloons ? { balloons: new Map([...balloons.circles].map(([id, circle]) => [id, { ...circle, state: balloons.states.get(id) ?? "pending" }])) } : {}),
    ...(callouts ? { callouts: new Map([...callouts.states].map(([id, state]) => [id, { state, ...pick("box", callouts.boxes.get(id)), ...pick("touch", callouts.touches.get(id)) }])) } : {}),
  };
  return scene;
};

const pick = <K extends string, T>(key: K, value: T | undefined): { [P in K]?: T } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: T }));

const NO_LIST_WORDS: ListWords = {
  heading: (title) => title,
  columns: { number: "", part: "", count: "", material: "", length: "", width: "", thickness: "", done: "" },
  footnote: "",
  noScale: "",
  fresh: "",
  noSize: "",
  unchecked: "",
  empty: "",
};

/** The pages of a sheet: the parts list takes as many as it needs, every other sheet is one. */
export function buildPages(input: SheetInput): SheetScene[] {
  if (!input.sheet.list) return [buildScene(input)];
  const { parts, sheet, projection, defaults, words, measure } = input;
  // Without the rows nothing can be said, not even that there are none.
  const list = cutList({
    sheet,
    rows: parts?.rows ?? [],
    projection,
    defaults,
    words,
    list: parts?.words ?? NO_LIST_WORDS,
    measure,
    firstPage: input.pages?.first ?? input.drawing.sheets.findIndex((s) => s.id === sheet.id) + 1,
    ...(input.pages ? { pageCount: input.pages.count } : {}),
    pending: !parts || parts.pending,
    format: input.format,
    ...(words.stamp ? { stamp: { words: words.stamp, revisions: input.drawing.revisions } } : {}),
  });
  const bare = !parts || parts.pending ? [] : rowsWithoutSheet(input.drawing, parts.rows);
  const own: SheetWarning[] = [
    ...list.warnings,
    ...(parts?.unread.length ? [{ kind: "partsUnread" as const, names: parts.unread }] : []),
    ...(bare.length ? [{ kind: "partsWithoutSheet" as const, parts: bare.map((r) => ({ part: r.part!, number: r.number!, name: r.name })) }] : []),
  ];
  // Every page carries all warnings of the list: they are about the list, not about the paper.
  return list.pages.map(({ scene, rows }) => ({ ...scene, warnings: [...scene.warnings, ...own], rows }));
}

