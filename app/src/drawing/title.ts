// What stands around the views: the title block with the symbol of the projection method, the table of openings, the notes and the legend. Pure functions.
import type { ProjectionMethod } from "../document/drawings.ts";
import { lengthUnitOf, mmToUnit } from "../document/units.ts";
import type { DrawingRevision, DrawingScale, DrawingSheet, DrawingTitle, Vec3 } from "../document/types.ts";
import type { FlatPoint } from "./curves.ts";
import { boxesOverlap, crosses, type PaperView, type Segment } from "./dimension.ts";
import { depthPhrase, type Opening } from "./features.ts";
import { LEGEND_LINE, type Room } from "./layout.ts";
import { FRAME_OWNER, SIGHT_DASH, boxCurves, doubleArrow, lineCurve, stroke, text } from "./marks.ts";
import { CAPTION_HEIGHT, HEADLINE_HEIGHT, NOTE_STEP, TABLE_HEAD, TABLE_ROW, TEXT_HEIGHT, TITLE_ROW, paperName, titleBlockOf } from "./paper.ts";
import { currentRevision, isStamped, revisionTable, type RevisionWords } from "./revisions.ts";

import { scaleText } from "./scale-text.ts";
import { DIAMETER, LEAST_SHARE, SQUARE, fitLines, fitText, roundNoise } from "./text.ts";
import type { DimensionFormat } from "./tolerance.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner, type SceneText, type SheetWords, type TitleDefaults } from "./types.ts";

export { isStamped } from "./revisions.ts";

export type SightSide = "front" | "left" | "right" | "back";

/** The words of the fields that a title block has only when the sheet or the drawing says something for them. */
export interface StampWords {
  readonly number: string;
  readonly mass: string;
  /** Of the table of changes; `mark` also heads the field for the state. */
  readonly changes: RevisionWords;
}

export interface TitleStamp {
  readonly words: StampWords;
  /** The table of changes of the drawing (Drawing.revisions). */
  readonly revisions?: readonly DrawingRevision[] | undefined;
  /** What the field for the mass says (mass.ts, massFieldText), for a sheet that asks for it; empty or absent: it stays empty. */
  readonly mass?: string | undefined;
}

export interface TitleInput {
  readonly room: Room;
  readonly sheet: DrawingSheet;
  /** A word instead of a scale for a sheet that has none. */
  readonly scale: DrawingScale | string;
  readonly projection: ProjectionMethod;
  readonly sheetNumber: number;
  readonly sheetCount: number;
  readonly sides: readonly SightSide[];
  readonly defaults: TitleDefaults;
  readonly words: SheetWords;
  readonly measure: MeasureText;
  /**
   * The unit and decimal mark for what is not rounded like a measured length: the general tolerance, the scale and a paper size of its own. Absent: the decimal mark
   * is that of `words.number`, and the general tolerance is written in mm with its unit.
   */
  readonly format?: DimensionFormat;
  /** Absent: number, state, mass and table of changes are not written. */
  readonly stamp?: TitleStamp | undefined;
}

/** A caption on two lines: a little smaller, so that both stand where otherwise one does, and where their base lines lie below the upper edge. */
const TWO_LINES = 2.2;
const TWO_BASELINES = [2.9, 5.9] as const;
/** The value under such a caption keeps clear of it. */
const LOW_VALUE = { height: 3, up: 1.4 } as const;

type FieldKey = "title" | "material" | "edges" | "tolerance" | "name" | "date" | "scale" | "units" | "format" | "sheet";
type StampKey = "number" | "mass" | "revision";

/**
 * The tolerance where none is given, when it is not said in the user's own words. A fixed value is written with all its digits: rounded like a measured length it
 * would say another tolerance. It is in the unit of the document, or without one in mm and says so.
 */
export function generalToleranceText(general: DrawingTitle["general"], decimalComma: boolean, settings?: DimensionFormat["settings"]): string {
  if (!general) return "";
  if (general.kind !== "value") return `ISO 2768-1:1989 – ${general.grade}`;
  const value = settings ? mmToUnit(general.value, lengthUnitOf(settings)) : general.value;
  const written = value.toFixed(Math.min(100, Math.max(8, 1 - Math.floor(Math.log10(value))))).replace(/\.?0+$/, "");
  return `±${decimalComma ? written.replace(".", ",") : written}${settings ? "" : " mm"}`;
}

export function titleBlock(input: TitleInput): { marks: SceneMark[]; fields: Map<string, SceneBox>; box: SceneBox; fits: boolean } {
  const { room, sheet, words, measure, stamp } = input;
  const stored: DrawingTitle = sheet.title;
  const stamped = !!stamp && isStamped(stored, stamp.revisions);
  const { box: b, narrow, fits } = titleBlockOf(room.frame, stamped);
  const marks: SceneMark[] = [];
  const fields = new Map<string, SceneBox>();
  const comma = input.format?.decimalComma ?? words.number(0.5).includes(",");
  const values: Record<FieldKey, string> = {
    title: stored.title ?? input.defaults.title,
    material: stored.material ?? input.defaults.material,
    edges: stored.edges ?? (input.sides.length ? (words.sightSides?.(input.sides) ?? "") : ""),
    tolerance: stored.tolerance ?? generalToleranceText(stored.general, comma, input.format?.settings),
    name: stored.name ?? "",
    date: stored.date ?? "",
    scale: typeof input.scale === "string" ? input.scale : scaleText(input.scale, comma),
    units: words.title.unitsAre,
    // A size of its own says how it lies.
    format: sheet.paper === "custom" ? paperName(sheet, comma) : `${paperName(sheet, comma)} ${sheet.landscape ? words.title.landscape : words.title.portrait}`,
    sheet: `${input.sheetNumber} / ${input.sheetCount}`,
  };
  // The usual rows start below the row of the stamp.
  const rows = b.y + (stamped ? TITLE_ROW : 0);
  const cell = (key: FieldKey | StampKey, caption: string, content: string, x: number, y: number, width: number, height: number): void => {
    const owner: SceneOwner = { kind: "title", id: key };
    const box = { x: b.x + x, y: rows + y, width, height };
    fields.set(key, box);
    marks.push(stroke(owner, boxCurves(box)));
    const head = fitLines(measure, caption, CAPTION_HEIGHT, false, width - 3, 2, TWO_LINES), two = head.lines.length > 1;
    head.lines.forEach((line, i) => marks.push(text(owner, line, box.x + 2, box.y + (two ? TWO_BASELINES[i]! : 3.7), { height: head.height })));
    const headline = key === "title", low = two && !headline;
    const value = fitText(measure, content, headline ? HEADLINE_HEIGHT : low ? LOW_VALUE.height : TEXT_HEIGHT, headline, width - 3.5);
    if (value.text) marks.push(text(owner, value.text, box.x + 2, box.y + height - (headline ? 5 : low ? LOW_VALUE.up : 1.9), { height: value.height, bold: headline }));
  };
  const usual = (key: FieldKey, x: number, y: number, width: number, height: number): void => cell(key, words.title[key], values[key], x, y, width, height);
  const logo = stored.logo;
  // The top edge of the title with its symbol, and the four short fields: beside the title, in a narrow block in a row below it.
  const titleTop = narrow ? 33 : 22;
  usual("material", 0, 0, 118, 11);
  if (narrow) {
    usual("edges", 0, 11, 118, 11);
    usual("tolerance", 0, 22, 56, 11);
    usual("name", 56, 22, 31, 11);
    usual("date", 87, 22, 31, 11);
  } else {
    usual("name", 118, 0, 31, 11);
    usual("date", 149, 0, 31, 11);
    usual("edges", 0, 11, 118, 11);
    usual("tolerance", 118, 11, 62, 11);
  }
  // Without a logo no empty place is left for one.
  usual("title", logo ? 30 : 0, titleTop, logo ? 64 : 94, 22);
  if (narrow) {
    (["scale", "units", "format", "sheet"] as const).forEach((key, i) => usual(key, i * 29.5, 55, 29.5, 11));
  } else {
    // The longest word of these four is the one for the paper; the two beside it are short and give it what it lacks.
    const format = measure(values.format, TEXT_HEIGHT, false) + 3.5;
    const beside = Math.max(...[words.title.units, words.title.sheet].map((w) => measure(w, CAPTION_HEIGHT, false) + 3), ...[values.units, values.sheet].map((v) => measure(v, TEXT_HEIGHT, false) + 3.5));
    const left = format * LEAST_SHARE <= 31 ? 31 : Math.max(31, Math.min(Math.ceil(format), Math.floor(62 - beside)));
    usual("scale", 118, 22, left, 11);
    usual("units", 118 + left, 22, 62 - left, 11);
    usual("format", 118, 33, left, 11);
    usual("sheet", 118 + left, 33, 62 - left, 11);
  }
  if (stamped) {
    const [first, second] = narrow ? [46, 40] : [70, 48];
    cell("number", stamp.words.number, stored.number ?? "", 0, -TITLE_ROW, first, TITLE_ROW);
    cell("mass", stamp.words.mass, stored.mass ? (stamp.mass ?? "") : "", first, -TITLE_ROW, second, TITLE_ROW);
    cell("revision", stamp.words.changes.mark, currentRevision(stored, stamp.revisions) ?? "", first + second, -TITLE_ROW, b.width - first - second, TITLE_ROW);
  }
  if (logo) {
    const box = { x: b.x, y: rows + titleTop, width: 30, height: 22 };
    fields.set("logo", box);
    const owner: SceneOwner = { kind: "title", id: "logo" };
    const factor = Math.min(28 / Math.max(1, logo.width), 20 / Math.max(1, logo.height));
    const width = logo.width * factor, height = logo.height * factor;
    marks.push(stroke(owner, boxCurves(box)), { kind: "image", owner, picture: logo, x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height });
  }
  marks.push(...projectionSymbol(b.x + 94, rows + titleTop, input.projection));
  marks.push(stroke(FRAME_OWNER, boxCurves(b), LINE_WIDTHS.frame));
  if (stamp?.revisions) {
    const table = revisionTable(b, stamp.revisions, stamp.words.changes, measure);
    marks.push(...table.marks);
    if (table.box) fields.set("revisions", table.box);
  }
  return { marks, fields, box: b, fits };
}

/** The cone with its two circles: first angle shows the circles behind the cone, third angle before it. */
function projectionSymbol(x: number, y: number, projection: ProjectionMethod): SceneMark[] {
  const owner: SceneOwner = { kind: "title", id: "projection" };
  const cy = y + 11;
  const cone = x + (projection === "first" ? 4 : 13.2);
  const circles = x + (projection === "first" ? 16.6 : 7.2);
  return [
    stroke(owner, boxCurves({ x, y, width: 24, height: 22 })),
    stroke(owner, [
      lineCurve(cone, cy - 1.6, cone + 6.4, cy - 3.2),
      lineCurve(cone + 6.4, cy - 3.2, cone + 6.4, cy + 3.2),
      lineCurve(cone + 6.4, cy + 3.2, cone, cy + 1.6),
      lineCurve(cone, cy + 1.6, cone, cy - 1.6),
      { kind: "circle", center: { x: circles, y: cy }, radius: 3.2 },
      { kind: "circle", center: { x: circles, y: cy }, radius: 1.6 },
    ]),
    stroke(
      owner,
      [lineCurve(cone - 1.2, cy, cone + 7.6, cy), lineCurve(circles - 4.2, cy, circles + 4.2, cy), lineCurve(circles, cy - 4.2, circles, cy + 4.2)],
      LINE_WIDTHS.thin,
      [2, 0.5, 0.4, 0.5],
    ),
  ];
}

// ------------------------------------------------------------------------------------------------ the table of openings

/** Number, opening, from the left, from the front, size, depth, corners; together as wide as the title block. */
const COLUMNS = [10, 50, 24, 24, 34, 20, 18];

/**
 * The values of one row in the order of the columns. A hole is placed by its centre. The size is what is seen from above, in one column; the depth is how deep it is
 * cut, or that it goes through, never a size in the plane.
 */
export function tableCells(o: Opening, index: number, origin: Vec3, words: SheetWords, name?: string): string[] {
  const n = (mm: number) => words.number(roundNoise(mm));
  const width = o.max.x - o.min.x, height = o.max.y - o.min.y;
  const circle = o.form === "circle";
  const size = circle ? `${DIAMETER}${n(width)}` : o.form === "rectangle" && Math.abs(width - height) < 1e-3 ? `${SQUARE}${n(width)}` : `${n(width)} × ${n(height)}`;
  return [
    String(index + 1),
    name ?? "–",
    n((circle ? (o.min.x + o.max.x) / 2 : o.min.x) - origin.x),
    n((circle ? (o.min.y + o.max.y) / 2 : o.min.y) - origin.y),
    size,
    // The depth of a cut is a number alone; the two others are words.
    o.depth !== undefined ? n(o.depth) : (depthPhrase(o, words, words.number) ?? "–"),
    circle ? "–" : o.radius ? `R${n(o.radius)}` : words.table.square,
  ];
}

/** What a column is made narrower to at the most for another one: the name of an opening is the user's and can be shortened. */
const LEAST_NAME = 20;

/**
 * The widths of the columns: the usual ones as long as every word of the program keeps its size, else the columns that lack room take it from those that have more than
 * their texts need.
 */
function columnsFor(usual: readonly number[], cells: readonly (readonly string[])[], heads: readonly { readonly lines: readonly string[]; readonly height: number }[], measure: MeasureText): readonly number[] {
  const needs = (share: number): number[] =>
    usual.map((_, column) => {
      const head = heads[column]!;
      return 2 + Math.max(...cells.map((row) => measure(row[column]!, TEXT_HEIGHT * share, false)), ...head.lines.map((line) => measure(line, head.height, false)));
    });
  // The name of an opening alone is no reason.
  if (needs(LEAST_SHARE).every((need, column) => column === 1 || need <= usual[column]! + 1e-6)) return usual;
  const whole = usual.reduce((a, b) => a + b, 0);
  const wanted = [1, (1 + LEAST_SHARE) / 2, LEAST_SHARE].map(needs).map((need) => [need[0]!, Math.max(LEAST_NAME, need[1]!), ...need.slice(2)]);
  const need = wanted.find((n) => n.reduce((a, b) => a + b, 0) <= whole) ?? wanted.at(-1)!.map((n, column) => (column === 1 ? LEAST_NAME : n));
  const lacks = usual.map((width, column) => Math.max(0, need[column]! - width)), spare = usual.map((width, column) => Math.max(0, width - need[column]!));
  const lack = lacks.reduce((a, b) => a + b, 0), all = spare.reduce((a, b) => a + b, 0);
  const given = Math.min(1, all / lack), taken = Math.min(1, lack / all);
  return usual.map((width, column) => width + lacks[column]! * given - spare[column]! * taken);
}

export function openingTable(box: SceneBox, openings: readonly Opening[], origin: Vec3, words: SheetWords, measure: MeasureText, names: readonly (string | undefined)[] = []): SceneMark[] {
  const whole: SceneOwner = { kind: "table", id: "table" };
  const marks: SceneMark[] = [stroke(whole, boxCurves(box), LINE_WIDTHS.edge)];
  const captions = [words.table.number, words.table.opening, words.table.fromLeft, words.table.fromFront, words.table.size, words.table.depth, words.table.corners];
  const headsIn = (widths: readonly number[]) => captions.map((head, column) => fitLines(measure, head, CAPTION_HEIGHT, false, widths[column]! - 2, 2, TWO_LINES));
  const rows = openings.map((o, i) => tableCells(o, i, origin, words, names[i]));
  // Under a narrow title block every column gives up its share.
  const full = COLUMNS.reduce((a, b) => a + b, 0);
  const usual = box.width < full ? COLUMNS.map((width) => (width * box.width) / full) : COLUMNS;
  const columns = columnsFor(usual, rows, headsIn(usual), measure), heads = headsIn(columns);
  const rules = openings.map((_, i) => lineCurve(box.x, box.y + TABLE_HEAD + i * TABLE_ROW, box.x + box.width, box.y + TABLE_HEAD + i * TABLE_ROW));
  let x = box.x;
  for (const w of columns.slice(0, -1)) {
    x += w;
    rules.push(lineCurve(x, box.y, x, box.y + box.height));
  }
  marks.push(stroke(whole, rules));
  const put = (owner: SceneOwner, value: string, column: number, baseline: number, height: number) => {
    const left = box.x + columns.slice(0, column).reduce((a, b) => a + b, 0);
    const fitted = fitText(measure, value, height, false, columns[column]! - 2);
    marks.push(text(owner, fitted.text, left + columns[column]! / 2, baseline, { height: fitted.height, anchor: "middle" }));
  };
  heads.forEach(({ lines, height }, column) => lines.forEach((line, i) => put({ kind: "table", id: "head" }, line, column, box.y + (lines.length > 1 ? TWO_BASELINES[i]! : 4.8), height)));
  rows.forEach((row, i) => {
    row.forEach((value, column) => put({ kind: "table", id: String(i + 1) }, value, column, box.y + TABLE_HEAD + i * TABLE_ROW + 4.7, TEXT_HEIGHT));
  });
  return marks;
}

/** The circle around the number of an opening. */
const NUMBER_RADIUS = 4.5;
/** How far beside a small opening its number is looked for, and which way: diagonals first. */
const NUMBER_DISTANCES = [3, 6, 10, 15, 22, 30, 40, 55, 75, 100];
const NUMBER_WAYS = [[1, -1], [-1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0], [1, -0.5], [-1, -0.5], [1, 0.5], [-1, 0.5], [0.5, -1], [-0.5, -1], [0.5, 1], [-0.5, 1]] as const;
/** Where in a large opening the number goes when something is drawn through its middle, as parts of its width and height. */
const NUMBER_INSIDE = [[0, 0], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as const;

const distanceTo = ([a, b]: Segment, p: FlatPoint): number => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
};

export interface NumberRoom {
  /** The paper inside the frame. */
  readonly frame: SceneBox;
  /** Words which a number keeps off. */
  readonly blocked: readonly SceneBox[];
  /** Whether a word stays clear of the edges of the part. */
  readonly clear: (word: SceneText) => boolean;
}

const holds = (outer: SceneBox, inner: SceneBox, by: number): boolean =>
  inner.x >= outer.x + by && inner.y >= outer.y + by && inner.x + inner.width <= outer.x + outer.width - by && inner.y + inner.height <= outer.y + outer.height - by;

/**
 * The number of each listed opening in the view from above: inside it where the circle fits; else beside it with a line to its edge, so that no edge runs through
 * a number and a small hole is not hidden under its own.
 */
export function tableNumbers(view: PaperView, openings: readonly Opening[], room: NumberRoom): SceneMark[] {
  const boxes = openings.map((o): SceneBox => {
    const p = view.at(o.min.x, o.min.y), q = view.at(o.max.x, o.max.y);
    return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) };
  });
  const around = (c: FlatPoint): SceneBox => ({ x: c.x - NUMBER_RADIUS, y: c.y - NUMBER_RADIUS, width: 2 * NUMBER_RADIUS, height: 2 * NUMBER_RADIUS });
  const word = (i: number, at: FlatPoint): SceneText => text({ kind: "table", id: String(i + 1) }, String(i + 1), at.x, at.y + 1.75, { anchor: "middle" });
  const circles: FlatPoint[] = [];
  const lines: Segment[] = [];
  const apart = (at: FlatPoint) => circles.every((other) => Math.hypot(other.x - at.x, other.y - at.y) >= 2 * NUMBER_RADIUS + 0.5) && !room.blocked.some((other) => boxesOverlap(around(at), other, 0.5));
  const centreOf = (box: SceneBox): FlatPoint => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

  // Those which stand inside their openings are settled first: the others keep off them.
  const places = boxes.map((box, i): { at: FlatPoint; line?: Segment } | undefined => {
    for (const [dx, dy] of NUMBER_INSIDE) {
      const at = { x: box.x + box.width * (0.5 + dx), y: box.y + box.height * (0.5 + dy) };
      const fits = openings[i]!.form === "circle" ? Math.hypot(dx * box.width, dy * box.height) + NUMBER_RADIUS + 0.5 <= box.width / 2 : holds(box, around(at), 0.5);
      if (!fits || !apart(at) || !room.clear(word(i, at))) continue;
      circles.push(at);
      return { at };
    }
    return undefined;
  });

  /**
   * A place beside the opening. `strict` also keeps the circle inside the view and off every listed opening; `crossing` gives up, where nothing else is left, that
   * the lines to the numbers do not cross.
   */
  const beside = (i: number, strict: boolean, crossing = false): { at: FlatPoint; line: Segment } | undefined => {
    const box = boxes[i]!, centre = centreOf(box);
    for (const distance of NUMBER_DISTANCES) {
      for (const [x, y] of NUMBER_WAYS) {
        const length = Math.hypot(x, y), ux = x / length, uy = y / length;
        // Where the way leaves the opening: its circle, or the sides of its box.
        const out = openings[i]!.form === "circle" ? box.width / 2 : Math.min(box.width / 2 / (Math.abs(ux) || 1e-9), box.height / 2 / (Math.abs(uy) || 1e-9));
        const edge = { x: centre.x + ux * out, y: centre.y + uy * out };
        const at = { x: edge.x + ux * (distance + NUMBER_RADIUS), y: edge.y + uy * (distance + NUMBER_RADIUS) };
        const circle = around(at);
        if (!holds(strict ? view : room.frame, circle, 0.5) || (strict && boxes.some((other) => boxesOverlap(circle, other, 0.5)))) continue;
        if (!apart(at) || !room.clear(word(i, at))) continue;
        const line: Segment = [edge, { x: edge.x + ux * distance, y: edge.y + uy * distance }];
        // A line across another number or its line leaves open which number belongs to which opening.
        const tangled = () => lines.some((other) => crosses(line, other)) || circles.some((other) => distanceTo(line, other) < NUMBER_RADIUS);
        if (lines.some((other) => distanceTo(other, at) < NUMBER_RADIUS) || (!crossing && tangled())) continue;
        return { at, line };
      }
    }
    return undefined;
  };

  return openings.flatMap((_, i) => {
    let place = places[i];
    if (!place) {
      const found = beside(i, true) ?? beside(i, false) ?? beside(i, false, true);
      if (found) {
        circles.push(found.at);
        lines.push(found.line);
      }
      place = found ?? { at: centreOf(boxes[i]!) };
    }
    const owner: SceneOwner = { kind: "table", id: String(i + 1) };
    const marks = [stroke(owner, [{ kind: "circle", center: place.at, radius: NUMBER_RADIUS }]), word(i, place.at)];
    return place.line ? [stroke(owner, [lineCurve(place.line[0].x, place.line[0].y, place.line[1].x, place.line[1].y)]), ...marks] : marks;
  });
}

// ------------------------------------------------------------------------------------------------ notes and legend

export function noteTexts(room: Room, notes: readonly string[], measure: MeasureText): SceneMark[] {
  return notes.flatMap((note, i) => {
    const fitted = fitText(measure, note, TEXT_HEIGHT, false, room.notes.width);
    return fitted.text ? [text({ kind: "note", id: String(i) }, fitted.text, room.notes.x, room.notes.y - (notes.length - 1 - i) * NOTE_STEP, { height: fitted.height })] : [];
  });
}

export interface LegendRow {
  readonly sign?: "grain" | "sight";
  readonly text: string;
  readonly screenOnly?: true;
}

/** From one line of a legend that takes several to the next. */
const LEGEND_WRAP = 5;

/** The lines of the legend from the bottom up. */
export function legend(room: Room, rows: readonly LegendRow[], measure: MeasureText): SceneMark[] {
  const marks: SceneMark[] = [];
  const { x, width } = room.legend;
  let base = room.legend.y;
  rows.forEach((row) => {
    const indent = row.sign ? 18 : 0;
    const { lines, height } = fitLines(measure, row.text, TEXT_HEIGHT, false, width - indent, 3);
    const y = base - (lines.length - 1) * LEGEND_WRAP;
    base = y - LEGEND_LINE;
    if (row.sign === "grain") marks.push(stroke(FRAME_OWNER, doubleArrow({ x, y: y - TEXT_HEIGHT / 2 }, { x: x + 14, y: y - TEXT_HEIGHT / 2 })));
    if (row.sign === "sight") marks.push(stroke(FRAME_OWNER, [lineCurve(x, y - TEXT_HEIGHT / 2, x + 15, y - TEXT_HEIGHT / 2)], LINE_WIDTHS.edge, SIGHT_DASH));
    lines.forEach((line, i) => {
      const mark = text(FRAME_OWNER, line, x + indent, y + i * LEGEND_WRAP, { height });
      marks.push(row.screenOnly ? { ...mark, screenOnly: true } : mark);
    });
  });
  return marks;
}
