// Tables of holes: each picked hole has a number of its own, written at the hole and in a table with its place, counted from an origin, and its size. Places and sizes
// are read from the model whenever the sheet is shown and held against what the user last accepted. A hole that is gone keeps its number and its last values, shown on
// the screen only. Pure functions.
import type { DrawingCoordinates, DrawingHoleNumbers, DrawingHoleRow, DrawingHoleTable, DrawingPoint, DrawingSheet } from "../document/types.ts";
import { MAX_DRAWING_HOLE_TABLES, type DrawingAnchorResult } from "../engine/generated/protocol.ts";
import { circleIn, endAlong } from "./by-hand/ordinate.ts";
import type { Taken } from "./clear.ts";
import { apart as segmentsApart, boxesOverlap, type PaperView, type Segment } from "./dimension.ts";
import type { Ref } from "./features.ts";
import { holeWordsOf, type HoleSource } from "./full-hole.ts";
import { acceptedHoleText } from "./hole-numbers.ts";
import { holeCallout, readHole, type Hole } from "./hole-text.ts";
import { boxCurves, lineCurve, stroke, text } from "./marks.ts";
import { CAPTION_HEIGHT, LABEL_HEIGHT, LABEL_WIDTH, TABLE_HEAD, TABLE_ROW, TEXT_HEIGHT, VIEW_GAP } from "./paper.ts";
import { anchorRequestOf, entryOf } from "./requests.ts";
import { DIAMETER, fitText, roundNoise } from "./text.ts";
import { sameNumber } from "./tolerance.ts";
import {
  CHANGED_FROM_MM, LINE_WIDTHS,
  type DimensionState, type HoleTableAnswers, type HoleTableWarning, type MeasureText, type SceneBox, type SceneMark, type SceneOwner, type SheetWords,
} from "./types.ts";
import type { MeasuredView, ViewPoint } from "./viewspace.ts";

export interface HoleTableContext {
  /** How the view of the table looks at the model. */
  readonly basis: MeasuredView;
  /** What the sizes are read from; `source.words.number` also writes the places. */
  readonly source: HoleSource;
}

export type OriginState = "pending" | "unknown" | "ok" | "lost";

export interface HoleRowReading {
  readonly number: number;
  readonly state: DimensionState;
  /** What stands in the columns X and Y, in mm of the model; of a row that cannot be measured what was accepted last. */
  readonly values: DrawingCoordinates;
  /** Where the hole lies in the picture of the view, or lay last; absent while nobody knows where the origin is. */
  readonly at?: ViewPoint;
  /** Of the circle that is seen there, in mm of the model. */
  readonly radius: number;
  /** The column for the size. */
  readonly size?: string;
  /** The same as numbers, as they are accepted; absent while only the diameter is known. */
  readonly numbers?: DrawingHoleNumbers;
}

export interface HoleTableReading {
  readonly originState: OriginState;
  /** Where the places are counted from, in the picture of the view. */
  readonly origin?: ViewPoint;
  /** In the order of the table. */
  readonly rows: readonly HoleRowReading[];
}

function anchorState(anchor: DrawingHoleRow["at"], result: DrawingAnchorResult | undefined, { basis, source }: HoleTableContext): OriginState {
  if (anchorRequestOf(anchor, source.bodies) === null) return "lost";
  if (basis === "pictorial") return "unknown";
  if (!result) return "pending";
  if (result.state === "lost" || result.state === "split") return "lost";
  return result.state === "notBuilt" ? "unknown" : "ok";
}

const WORST: readonly OriginState[] = ["lost", "unknown", "pending", "ok"];
const worse = (a: OriginState, b: OriginState): OriginState => (WORST.indexOf(a) <= WORST.indexOf(b) ? a : b);

function readOrigin(table: DrawingHoleTable, context: HoleTableContext, answers: HoleTableAnswers | undefined): Pick<HoleTableReading, "originState" | "origin"> {
  const x = { anchor: table.originX, result: answers?.originX };
  const y = table.originY ? { anchor: table.originY, result: answers?.originY } : x;
  const originState = worse(anchorState(x.anchor, x.result, context), anchorState(y.anchor, y.result, context));
  if (originState !== "ok") return { originState };
  const end = (axis: "horizontal" | "vertical", { anchor, result }: typeof x) => (result?.state === "ok" ? endAlong(context.basis, axis, { anchor, shape: result.shape }) : null);
  const u = end("horizontal", x), v = end("vertical", y);
  // The reference is there and has no single place in this view any more.
  return u && v ? { originState, origin: { u: u.u, v: v.v } } : { originState: "lost" };
}

/** What a hole says about its size, as the numbers that are accepted. */
function numbersOf({ diameter, through, depth, sink, thread }: Hole): DrawingHoleNumbers {
  // A thread all the way through has no length in the text.
  const all = through && thread?.whole;
  return {
    whole: true,
    ...(through ? { through: true as const } : depth === undefined ? {} : { depth: roundNoise(depth) }),
    diameter: roundNoise(diameter),
    ...(sink ? { sink: { diameter: roundNoise(sink.diameter), ...(sink.kind === "bore" ? { depth: roundNoise(sink.depth) } : { angle: roundNoise(sink.angle) }) } } : {}),
    ...(thread ? { thread: { size: thread.size, pitch: roundNoise(thread.pitch), ...(all ? {} : { length: roundNoise(thread.length), ...(thread.atMouth ? { fromFace: true as const } : {}) }) } } : {}),
  };
}

/** Accepted numbers as the sheet would write them today: what two sizes are compared by, so that another unit or language is no change. */
function acceptedSize(numbers: DrawingHoleNumbers, { words }: HoleSource): string {
  return acceptedHoleText(numbers, words.number(numbers.diameter ?? 0), words);
}

/** All there is to accept while nobody can tell more of a hole than its diameter. */
const diameterAlone = (radius: number): DrawingHoleNumbers => ({ whole: true, diameter: roundNoise(2 * radius) });

/** Whether a hole measures none of the diameters that were accepted: a row can hang on its counterbore or countersink as well. */
function otherDiameter({ diameter, sink }: DrawingHoleNumbers, now: number, { words }: HoleSource): boolean {
  return ![diameter, sink?.diameter].some((was) => was !== undefined && sameNumber(was, roundNoise(now), CHANGED_FROM_MM, words.number));
}

function sizeOf(row: DrawingHoleRow, value: number, { source }: HoleTableContext): Pick<HoleRowReading, "size" | "numbers"> {
  const { words, bodies, facts, timeline, threads } = source;
  const known = holeWordsOf(words);
  const single = bodies.length === 1;
  const plain = `${DIAMETER}${words.number(roundNoise(value))}`;
  // While the form of the only body is not there, nobody can say yet how deep a hole is.
  if (!known || (single && !facts) || row.at.kind === "extent") return { size: plain };
  const entry = entryOf(row.at.at, bodies);
  const hole = readHole({ anchor: row.at, value, ...(single && facts ? { facts } : {}), timeline, threads: threads.filter((t) => t.entry === entry) });
  // Of one of several bodies only its steps tell more than the diameter; where they say nothing, the diameter stands alone, as at a dimension.
  if (!single && !hole.through && hole.depth === undefined && !hole.thread) return { size: plain, numbers: numbersOf(hole) };
  const { head, diameter = value, suffix } = holeCallout([hole], known, words.number);
  return { size: `${head ?? `${DIAMETER}${words.number(roundNoise(diameter))}`}${suffix}`, numbers: numbersOf(hole) };
}

function readRow(row: DrawingHoleRow, result: DrawingAnchorResult | undefined, origin: Pick<HoleTableReading, "originState" | "origin">, context: HoleTableContext): HoleRowReading {
  const own = anchorState(row.at, result, context);
  const circle = own === "ok" && result?.state === "ok" ? circleIn(context.basis, { anchor: row.at, shape: result.shape }) : null;
  const state = own === "ok" && !circle ? "lost" : own;
  const { number, was, wasHole } = row;
  const last = { number, values: was, radius: (wasHole?.diameter ?? 0) / 2, ...(wasHole?.diameter === undefined ? {} : { size: acceptedSize(wasHole, context.source) }) };
  const where = origin.origin;
  const at = where ? { at: { u: where.u + was.x, v: where.v + was.y } } : {};
  if (state !== "ok" || !circle) return { ...last, ...at, state: worse(state, origin.originState) };
  const size = sizeOf(row, 2 * circle.r, context);
  const here = { u: circle.u, v: circle.v };
  if (!where) return { ...last, ...size, radius: circle.r, state: origin.originState };
  const values = { x: roundNoise(circle.u - where.u), y: roundNoise(circle.v - where.v) };
  const { number: print } = context.source.words;
  const moved = !sameNumber(was.x, values.x, CHANGED_FROM_MM, print) || !sameNumber(was.y, values.y, CHANGED_FROM_MM, print);
  const { numbers } = size, { source } = context;
  const resized = !!wasHole && (numbers ? acceptedSize(wasHole, source) !== acceptedSize(numbers, source) : otherDiameter(wasHole, 2 * circle.r, source));
  return { number, ...size, values, at: here, radius: circle.r, state: moved || resized ? "changed" : "ok" };
}

/** A table as it stands now. `answers`: what the engine said to its anchors; absent while it has not. */
export function readHoleTable(table: DrawingHoleTable, context: HoleTableContext, answers: HoleTableAnswers | undefined): HoleTableReading {
  const origin = readOrigin(table, context, answers);
  return { ...origin, rows: table.holes.map((row, i) => readRow(row, answers?.holes[i], origin, context)) };
}

export function holeTableWarnings(table: string, { originState, rows }: HoleTableReading): HoleTableWarning[] {
  const out: HoleTableWarning[] = [];
  if (originState === "lost" || originState === "unknown") out.push({ kind: originState === "lost" ? "holeOriginLost" : "holeOriginUnknown", table });
  for (const { number, state, numbers } of rows) {
    // What a missing origin says for every row is said once.
    if (state === "lost" && originState !== "lost") out.push({ kind: "holeRowLost", table, number });
    else if (state === "unknown" && originState !== "unknown") out.push({ kind: "holeRowUnknown", table, number });
    else if (state === "changed") out.push({ kind: "holeRowChanged", table, number });
    if ((state === "ok" || state === "changed") && !numbers) out.push({ kind: "holeRowOpen", table, number });
  }
  return out;
}

/** Whether a row is written on paper: one that is lost, or of which nobody can say, is on the screen only. */
export const printedRow = ({ state }: Pick<HoleRowReading, "state">): boolean => state !== "lost" && state !== "unknown";

// ------------------------------------------------------------------------------------------------ the table

/** The least widths of number, X, Y and size. */
const COLUMNS = [10, 18, 18, 30] as const;
/** A column is not made wider than this for one long text; that one is written smaller. */
const WIDEST = 90;

type Heads = Pick<SheetWords, "holeTable" | "number">;

function layout({ rows }: HoleTableReading, { holeTable, number }: Heads, measure: MeasureText) {
  const heads = holeTable ? [holeTable.number, holeTable.x, holeTable.y, holeTable.size] : ["", "X", "Y", ""];
  const cells = rows.map((r) => [String(r.number), number(r.values.x), number(r.values.y), r.size ?? "?"]);
  const widths = COLUMNS.map((least, column) => {
    const need = Math.max(measure(heads[column]!, CAPTION_HEIGHT, false), ...cells.map((row) => measure(row[column]!, TEXT_HEIGHT, false))) + 2;
    return Math.max(least, Math.min(WIDEST, Math.ceil(need)));
  });
  return { heads, cells, widths, width: widths.reduce((a, b) => a + b, 0) };
}

export function holeTableSize(reading: HoleTableReading, words: Heads, measure: MeasureText): { readonly width: number; readonly height: number } {
  return { width: layout(reading, words, measure).width, height: TABLE_HEAD + TABLE_ROW * reading.rows.length };
}

export interface HoleTableDrawing {
  readonly marks: readonly SceneMark[];
  readonly box: SceneBox;
  /** In the order of the table of the document. */
  readonly rows: readonly { readonly number: number; readonly box: SceneBox }[];
}

/**
 * The table at its place, in the manner of the table of openings. The rows that are on paper stand under the head, one after the other; the others follow below them for
 * the screen alone, so that the paper has no gap.
 */
export function holeTableDrawing(table: DrawingHoleTable, reading: HoleTableReading, words: Heads, measure: MeasureText): HoleTableDrawing {
  const { heads, cells, widths, width } = layout(reading, words, measure);
  const { x, y } = table.place;
  const whole: SceneOwner = { kind: "holeTable", id: table.id };
  const marks: SceneMark[] = [];
  const order = reading.rows.map((row, i) => ({ row, i }));
  const printed = order.filter(({ row }) => printedRow(row)), hidden = order.filter(({ row }) => !printedRow(row));
  const lefts = widths.map((_, column) => x + widths.slice(0, column).reduce((a, b) => a + b, 0));
  const put = (owner: SceneOwner, value: string, column: number, baseline: number, height: number, screenOnly: boolean): void => {
    const fitted = fitText(measure, value, height, false, widths[column]! - 2);
    if (!fitted.text) return;
    const mark = text(owner, fitted.text, lefts[column]! + widths[column]! / 2, baseline, { height: fitted.height, anchor: "middle" });
    marks.push(screenOnly ? { ...mark, screenOnly: true } : mark);
  };
  /** The grid from `top` down over `height`, with a rule above every row that begins at `first`. */
  const grid = (top: number, height: number, first: number, count: number, screenOnly: boolean): void => {
    const frame = stroke(whole, boxCurves({ x, y: top, width, height }), LINE_WIDTHS.edge);
    const rules = stroke(whole, [
      ...Array.from({ length: count }, (_, i) => lineCurve(x, first + i * TABLE_ROW, x + width, first + i * TABLE_ROW)),
      ...lefts.slice(1).map((left) => lineCurve(left, top, left, top + height)),
    ]);
    marks.push(...(screenOnly ? [{ ...frame, screenOnly: true as const }, { ...rules, screenOnly: true as const }] : [frame, rules]));
  };

  // A table without a single row for the paper is not on it at all.
  const bare = printed.length === 0;
  const paperHeight = TABLE_HEAD + TABLE_ROW * printed.length;
  grid(y, paperHeight, y + TABLE_HEAD, printed.length, bare);
  heads.forEach((head, column) => put(whole, head, column, y + 4.8, CAPTION_HEIGHT, bare));
  if (hidden.length) grid(y + paperHeight, TABLE_ROW * hidden.length, y + paperHeight + TABLE_ROW, hidden.length - 1, true);

  const boxes: { number: number; box: SceneBox }[] = new Array(reading.rows.length);
  [...printed, ...hidden].forEach(({ row, i }, place) => {
    const top = y + TABLE_HEAD + place * TABLE_ROW;
    const owner: SceneOwner = { kind: "holeTable", id: table.id, number: row.number };
    boxes[i] = { number: row.number, box: { x, y: top, width, height: TABLE_ROW } };
    cells[i]!.forEach((value, column) => put(owner, value, column, top + 4.7, TEXT_HEIGHT, !printedRow(row)));
  });
  return { marks, box: { x, y, width, height: TABLE_HEAD + TABLE_ROW * reading.rows.length }, rows: boxes };
}

// ------------------------------------------------------------------------------------------------ the numbers at the holes

/** The least radius of the circle around a number. */
const NUMBER_RADIUS = 4.5;
const NUMBER_DISTANCES = [2.5, 4, 6, 10, 15, 22, 30, 40, 55];
/** Diagonals first, then flatter and steeper, straight last. */
const NUMBER_WAYS = [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, -0.5], [-1, -0.5], [1, 0.5], [-1, 0.5], [0.5, -1], [-0.5, -1], [0.5, 1], [-0.5, 1], [1, 0], [-1, 0], [0, -1], [0, 1]] as const;
/** Where in a large hole the number goes, as parts of its diameter. */
const NUMBER_INSIDE = [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]] as const;

export interface HoleNumberRoom {
  /** The paper inside the frame. */
  readonly frame: SceneBox;
  /** Everything that is drawn there already; the numbers are added to it. */
  readonly taken: Taken;
  /** Texts of lost dimensions, which stay on the screen where they were: a number that comes to stand on one could not be read there. */
  readonly lost?: readonly SceneBox[];
}

/** The number at each hole, in a circle: beside the hole with a short line to its edge, or inside a large one, where it touches nothing. */
export function holeNumberMarks(table: DrawingHoleTable, reading: HoleTableReading, paper: PaperView, { frame, taken, lost = [] }: HoleNumberRoom, measure: MeasureText): SceneMark[] {
  const marks: SceneMark[] = [];
  const holes = reading.rows.flatMap((row) => (row.at ? [{ row, centre: paper.at(row.at.u, row.at.v), radius: row.radius * paper.factor }] : []));
  const numbers: { x: number; y: number; r: number }[] = [];
  // Those for the paper are placed first: what is only on the screen never moves them.
  for (const { row, centre, radius } of [...holes.filter((h) => printedRow(h.row)), ...holes.filter((h) => !printedRow(h.row))]) {
    const value = String(row.number);
    const r = Math.max(NUMBER_RADIUS, measure(value, TEXT_HEIGHT, false) / 2 + 1.2);
    const boxAt = (p: { x: number; y: number }): SceneBox => ({ x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r });
    const apart = (p: { x: number; y: number }): boolean => numbers.every((n) => Math.hypot(n.x - p.x, n.y - p.y) >= n.r + r + 1);
    const onSheet = (box: SceneBox): boolean => box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width && box.y + box.height <= frame.y + frame.height;
    const offOthers = (box: SceneBox): boolean => holes.every((h) => h.row === row || !boxesOverlap(box, { x: h.centre.x - h.radius, y: h.centre.y - h.radius, width: 2 * h.radius, height: 2 * h.radius }, 0));
    const offLost = (box: SceneBox): boolean => !lost.some((text) => boxesOverlap(box, text, 0));
    const fits = (p: { x: number; y: number }): boolean => apart(p) && onSheet(boxAt(p)) && taken.isFree(boxAt(p), 1) && offLost(boxAt(p));
    let place: { at: { x: number; y: number }; line?: Segment } | undefined;
    if (radius >= r + 1) {
      const inside = NUMBER_INSIDE.map(([dx, dy]) => ({ x: centre.x + 2 * radius * dx, y: centre.y + 2 * radius * dy })).find((p) => Math.hypot(p.x - centre.x, p.y - centre.y) + r + 0.5 <= radius && fits(p));
      if (inside) place = { at: inside };
    }
    // A line through another hole or number would seem to belong to that one.
    const pointsHere = (line: Segment): boolean => holes.every((h) => h.row === row || segmentsApart(line, [h.centre, h.centre]) > h.radius + 0.5) && numbers.every((n) => segmentsApart(line, [n, n]) > n.r + 0.5);
    // The digits alone: a line may run through the circle around them, but not through them.
    const readable = (p: { x: number; y: number }): boolean => taken.isFree({ x: p.x - r + 1.2, y: p.y - TEXT_HEIGHT / 2, width: 2 * r - 2.4, height: TEXT_HEIGHT });
    // First clear of everything, then with lines through the circle, then only clear of the other numbers: a number is never left out.
    for (const care of [2, 1, 0]) {
      if (place) break;
      search: for (const distance of NUMBER_DISTANCES) {
        for (const [x, y] of NUMBER_WAYS) {
          const length = Math.hypot(x, y), ux = x / length, uy = y / length;
          const edge = { x: centre.x + ux * radius, y: centre.y + uy * radius };
          const tip = { x: centre.x + ux * (radius + distance), y: centre.y + uy * (radius + distance) };
          const at = { x: tip.x + ux * r, y: tip.y + uy * r };
          const line: Segment = [edge, tip];
          if (!apart(at) || !onSheet(boxAt(at))) continue;
          if (care > 0 && (!(care === 2 ? fits(at) : readable(at)) || !offOthers(boxAt(at)) || !offLost(boxAt(at)) || taken.crossesWord(line) || !pointsHere(line))) continue;
          place = { at, line };
          break search;
        }
      }
    }
    const { at, line } = place ?? { at: centre };
    numbers.push({ ...at, r });
    const owner: SceneOwner = { kind: "holeTable", id: table.id, number: row.number };
    const own: SceneMark[] = [
      ...(line ? [stroke(owner, [lineCurve(line[0].x, line[0].y, line[1].x, line[1].y)])] : []),
      stroke(owner, [{ kind: "circle", center: at, radius: r }]),
      text(owner, value, at.x, at.y + TEXT_HEIGHT / 2, { anchor: "middle" }),
    ];
    for (const mark of own) {
      marks.push(printedRow(row) ? mark : { ...mark, screenOnly: true });
      if (printedRow(row)) taken.add(mark);
    }
  }
  return marks;
}

// ------------------------------------------------------------------------------------------------ a new table and what happens to it

/** Why a view gets no table. there: it has one. openings: it shows the table of openings, whose numbers begin at 1 as well. full: the sheet has as many as it takes. */
export type HoleTableIssue = "there" | "openings" | "full";

export function holeTableIssue(sheet: Pick<DrawingSheet, "holeTables">, view: string, openingsListed: boolean): HoleTableIssue | null {
  if (sheet.holeTables?.some((t) => t.view === view)) return "there";
  if (openingsListed) return "openings";
  return (sheet.holeTables?.length ?? 0) >= MAX_DRAWING_HOLE_TABLES ? "full" : null;
}

export interface NewHoleTableInput extends HoleTableContext {
  readonly view: string;
  readonly originX: Ref;
  readonly originY?: Ref | undefined;
  /** Each hole once, in the order they were clicked: they get the numbers 1, 2, 3 … */
  readonly holes: readonly Ref[];
}

/** A table with what is read now as accepted, and its reading for its size; null where a hole or the origin cannot be read. It still needs its id and its place. */
export function newHoleTable({ view, originX, originY, holes, basis, source }: NewHoleTableInput): { readonly table: Omit<DrawingHoleTable, "id" | "place">; readonly reading: HoleTableReading } | null {
  const draft: DrawingHoleTable = {
    id: "",
    view,
    originX: originX.anchor,
    ...(originY ? { originY: originY.anchor } : {}),
    holes: holes.map((h, i) => ({ number: i + 1, at: h.anchor, was: { x: 0, y: 0 } })),
    place: { x: 0, y: 0 },
  };
  const found = (ref: Ref): DrawingAnchorResult => ({ state: "ok", shape: ref.shape });
  const answers: HoleTableAnswers = { originX: found(originX), ...(originY ? { originY: found(originY) } : {}), holes: holes.map(found) };
  const first = readHoleTable(draft, { basis, source }, answers);
  if (!first.origin || first.rows.some((r) => r.state !== "ok" && r.state !== "changed")) return null;
  const rows = first.rows.map((r): HoleRowReading => ({ ...r, state: "ok" }));
  const table = {
    view,
    originX: draft.originX,
    ...(draft.originY ? { originY: draft.originY } : {}),
    holes: draft.holes.map((h, i): DrawingHoleRow => ({ ...h, was: rows[i]!.values, wasHole: rows[i]!.numbers ?? diameterAlone(rows[i]!.radius) })),
  };
  return { table, reading: { ...first, rows } };
}

/**
 * Where a new table goes: as far up and then as far left as there is room inside the frame; with no room at all in the upper left corner. It keeps as far off the `views` as a
 * section without a place of its own keeps off the table, or that one would move away from it. */
export function holeTablePlace(size: { readonly width: number; readonly height: number }, frame: SceneBox, taken: Taken, views: readonly SceneBox[]): DrawingPoint {
  const blocked = views.map((b): SceneBox => ({ x: b.x, y: b.y - LABEL_HEIGHT, width: Math.max(b.width, LABEL_WIDTH), height: b.height + LABEL_HEIGHT }));
  const margin = 5, step = 5;
  for (let y = frame.y + margin; y + size.height <= frame.y + frame.height - margin; y += step) {
    for (let x = frame.x + margin; x + size.width <= frame.x + frame.width - margin; x += step) {
      const box = { x, y, ...size };
      if (!blocked.some((b) => boxesOverlap(box, b, VIEW_GAP)) && taken.isFree(box, margin)) return { x: roundNoise(x), y: roundNoise(y) };
    }
  }
  return { x: roundNoise(frame.x + margin), y: roundNoise(frame.y + margin) };
}

/** The table with what its changed rows read now as accepted; numbers and rows stay as they are. */
export function confirmHoleTable(table: DrawingHoleTable, reading: HoleTableReading): DrawingHoleTable {
  return {
    ...table,
    holes: table.holes.map((row, i) => {
      const now = reading.rows[i];
      return now?.state === "changed" ? { ...row, was: now.values, wasHole: now.numbers ?? diameterAlone(now.radius) } : row;
    }),
  };
}

/** The table without one row; the others keep their numbers. Null: it was the last one, and the table goes with it. */
export function withoutHoleRow(table: DrawingHoleTable, number: number): DrawingHoleTable | null {
  const holes = table.holes.filter((h) => h.number !== number);
  return holes.length ? { ...table, holes } : null;
}
