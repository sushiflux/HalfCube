// The sheet of the parts list: heading, one table with a box to tick for every part, a line that says how the sizes are meant, and the title block, on as many pages of
// paper as the rows take. Every page is a scene like that of any other sheet, so screen and PDF show the same. Nothing is cut off without a sign: texts wrap, numbers
// shrink to fit. What is only on the screen (a part that is gone) takes no room on the paper. Pure functions.
import type { ProjectionMethod } from "../document/drawings.ts";
import type { DrawingSheet } from "../document/types.ts";
import { roomOf, type Room } from "./layout.ts";
import { FRAME_OWNER, boxCurves, lineCurve, stroke, text } from "./marks.ts";
import { NOTE_STEP, paperSize } from "./paper.ts";
import type { ListRow } from "./parts.ts";
import { DIAMETER, fitLines, roundNoise, wrapText } from "./text.ts";
import { noteTexts, titleBlock, type TitleStamp } from "./title.ts";
import type { DimensionFormat } from "./tolerance.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner, type SheetScene, type SheetWords, type TitleDefaults } from "./types.ts";
import { zoneMarks } from "./zones.ts";

export interface ListWords {
  /** Above the table, with the title of the drawing: "Zuschnittliste Beistelltisch". */
  readonly heading: (title: string) => string;
  readonly columns: Readonly<Record<"number" | "part" | "count" | "material" | "length" | "width" | "thickness" | "done", string>>;
  /** Under the table: how the sizes are meant, with the unit of the document. */
  readonly footnote: string;
  /** In the field for the scale of the title block: a list has none. */
  readonly noScale: string;
  /** In place of the number of a part that has none yet. */
  readonly fresh: string;
  /** Under the table when a part has no size ("–"). */
  readonly noSize: string;
  /** Under the table when a part could not be checked against the model ("?"). */
  readonly unchecked: string;
  /** In place of rows when there is no part. */
  readonly empty: string;
}

export interface CutListInput {
  /** The sheet with `list`: paper, title block and notes. */
  readonly sheet: DrawingSheet;
  /** From listRows, in its order. */
  readonly rows: readonly ListRow[];
  readonly projection: ProjectionMethod;
  readonly defaults: TitleDefaults;
  readonly words: SheetWords;
  readonly list: ListWords;
  readonly measure: MeasureText;
  /** The number of the first page of the list among all pages of the drawing, from 1. */
  readonly firstPage: number;
  /** All pages of the drawing. Absent: the list is the last sheet. */
  readonly pageCount?: number;
  /** The engine has not answered for the model as it is now. */
  readonly pending?: boolean;
  /** Of the title block, like those of any other sheet (TitleInput). */
  readonly format?: DimensionFormat;
  readonly stamp?: TitleStamp | undefined;
}

export interface CutListPage {
  readonly scene: SheetScene;
  /** Where each row of the page lies, by its key: for clicking, and for showing its state on the screen. */
  readonly rows: ReadonlyMap<string, SceneBox>;
}

export interface CutListWarning {
  readonly kind: "partLost" | "partChanged" | "partNew" | "partUnknown" | "nameCut";
  readonly key: string;
  readonly number?: number;
  readonly name: string;
}

export interface CutList {
  readonly pages: readonly CutListPage[];
  readonly warnings: readonly CutListWarning[];
}

/** Number, part, count, material, length, width, thickness, box to tick: together the width between the frame of an upright A4. A narrower paper has them narrower alike. */
const COLUMNS: readonly number[] = [10, 34, 12, 43, 22, 22, 22, 15];
const KEYS = ["number", "part", "count", "material", "length", "width", "thickness", "done"] as const;
const FULL_WIDTH = COLUMNS.reduce((a, b) => a + b, 0);
const widthOf = (columns: readonly number[]): number => columns.reduce((a, b) => a + b, 0);
/** The columns whose words start at the left. */
const LEFT: ReadonlySet<number> = new Set([1, 3]);
const ROW = 10;
const LINE = 5.5;
const TEXT = 4;
const HEAD_TEXT = 2.5;
/** From one line of a head on two lines to the next. */
const HEAD_LINE = 3.6;
/** The word in place of a number is a little smaller than the number, so that its column takes less from the names. */
const FRESH_TEXT = 3.5;
const HEADING = 6;
const HEADING_STEP = 9;
const TICK = 4;
/** A name or material is first written smaller down to this size, then wrapped at it. */
const LEAST_TEXT = 3.3;
/** A name of the longest length a name may have fits, also one of the widest letters; only a damaged or crafted one is longer. */
const MOST_LINES = 16;

/** The widths of the columns. The first one is made for numbers: with a word in it, it takes what it lacks from the two whose texts wrap. */
function columnsOf({ rows, list, measure }: Pick<CutListInput, "rows" | "list" | "measure">, room: number): readonly number[] {
  const usual = room < FULL_WIDTH ? COLUMNS.map((c) => (c * room) / FULL_WIDTH) : COLUMNS;
  const [number, part, count, material, ...others] = usual as [number, number, number, number, ...number[]];
  const lacks = rows.some((r) => !r.off && r.number === undefined) ? Math.max(0, measure(list.fresh, FRESH_TEXT, true) + 3 - number) : 0;
  if (!lacks) return usual;
  const share = part / (part + material);
  return [number + lacks, part - lacks * share, count, material - lacks * (1 - share), ...others];
}

/** One line made smaller until it fits: for numbers and heads, of which no sign may be missing. */
const shrunk = (measure: MeasureText, value: string, height: number, bold: boolean, width: number): number => height * Math.min(1, width / (measure(value, height, bold) || 1));

interface Cell {
  readonly column: number;
  /** A round part has one diameter across width and thickness. */
  readonly span: number;
  readonly lines: readonly string[];
  readonly bold: boolean;
  /** The size of the text and the way from line to line, where they are not those of a row. */
  readonly size?: number;
  readonly step?: number;
}

interface Laid {
  readonly row: ListRow;
  readonly cells: readonly Cell[];
  readonly height: number;
  readonly cut: boolean;
}

function layRow(input: CutListInput, row: ListRow, columns: readonly number[]): Laid {
  const { measure, words, list } = input;
  const n = (mm: number): string => words.number(roundNoise(mm));
  const one = (column: number, value: string, bold = false, span = 1): Cell => ({ column, span, lines: value ? [value] : [], bold });
  const wrapped = (column: number, value: string) => {
    const width = columns[column]! - 3;
    return measure(value, LEAST_TEXT, false) <= width ? { lines: [value], cut: false } : wrapText(measure, value, LEAST_TEXT, false, width, MOST_LINES);
  };
  const name = wrapped(1, row.name || "–");
  const material = wrapped(3, row.material || "–");
  const size = row.size;
  const sizes: Cell[] = !size
    ? [one(4, "–"), one(5, "–"), one(6, "–")]
    : size.kind === "round"
      ? [one(4, n(size.length)), one(5, `${DIAMETER}${n(size.diameter)}`, false, 2)]
      : [one(4, n(size.length)), one(5, n(size.width)), one(6, n(size.thickness))];
  return {
    row,
    cells: [
      row.number === undefined ? { ...one(0, list.fresh, true), size: FRESH_TEXT } : one(0, String(row.number), true),
      { column: 1, span: 1, lines: name.lines, bold: false },
      one(2, row.state === "unknown" ? `${row.count}?` : String(row.count)),
      { column: 3, span: 1, lines: material.lines, bold: false },
      ...sizes,
    ],
    height: Math.max(ROW, Math.max(name.lines.length, material.lines.length) * LINE + 4),
    cut: name.cut || material.cut,
  };
}

interface Layout {
  readonly room: Room;
  readonly columns: readonly number[];
  readonly title: string;
  readonly heading: readonly string[];
  readonly top: number;
  readonly footnotes: readonly string[];
  /** The rows of each page that go on paper. */
  readonly pages: readonly (readonly Laid[])[];
  /** Parts that are gone, shown below the footnotes on the screen, on the last page as far as there is room. */
  readonly gone: readonly Laid[];
  readonly bottom: number;
}

const footHeight = (lines: number): number => (lines ? 12 + (lines - 1) * LINE + 2 : 0);

function layout(input: CutListInput): Layout {
  const { sheet, measure, list } = input;
  const room = roomOf(sheet.paper, sheet.landscape, 0, sheet.notes.length, { ...(sheet.size ? { size: sheet.size } : {}), title: sheet.title, revisions: input.stamp?.revisions });
  const columns = columnsOf(input, room.frame.width), width = widthOf(columns);
  const title = sheet.title.title ?? input.defaults.title;
  const heading = wrapText(measure, list.heading(title), HEADING, true, width - 12, 2).lines;
  const top = room.frame.y + 22 + Math.max(0, heading.length - 1) * HEADING_STEP;
  const shown = input.rows.filter((r) => !r.off);
  const printed = shown.filter((r) => r.state !== "lost").map((r) => layRow(input, r, columns));
  const footnotes = [list.footnote, ...(printed.some((p) => !p.row.size) ? [list.noSize] : []), ...(printed.some((p) => p.row.state === "unknown") ? [list.unchecked] : [])].flatMap(
    (value) => wrapText(measure, value, 3.5, false, width - 12, 3).lines,
  );
  const bottom = (room.revisions ?? room.title).y - (sheet.notes.length ? sheet.notes.length * NOTE_STEP + 3 : 0) - 3;
  const end = bottom - footHeight(footnotes.length);
  const pages: Laid[][] = [[]];
  let y = top + ROW;
  for (const row of printed) {
    const page = pages.at(-1)!;
    if (page.length && y + row.height > end) {
      pages.push([row]);
      y = top + ROW + row.height;
    } else {
      page.push(row);
      y += row.height;
    }
  }
  return { room, columns, title, heading, top, footnotes, pages, gone: shown.filter((r) => r.state === "lost").map((r) => layRow(input, r, columns)), bottom };
}

/** How many pages of paper the list takes, so that every title block can count them. */
export const listPageCount = (input: CutListInput): number => layout(input).pages.length;

const owner = (id: string): SceneOwner => ({ kind: "table", id });

/** The cells of one row or of the heads, with the lines around and between them. */
function rowMarks(measure: MeasureText, id: string, x: number, y: number, height: number, columns: readonly number[], cells: readonly Cell[]): SceneMark[] {
  const who = owner(id), wide = widthOf(columns);
  const lines = [lineCurve(x, y + height, x + wide, y + height), lineCurve(x, y, x, y + height), lineCurve(x + wide, y, x + wide, y + height)];
  // Columns a wider cell runs across get no line.
  const covered = new Set(cells.flatMap((c) => Array.from({ length: c.span - 1 }, (_, i) => c.column + i + 1)));
  let at = x;
  for (let column = 1; column < columns.length; column++) {
    at += columns[column - 1]!;
    if (!covered.has(column)) lines.push(lineCurve(at, y, at, y + height));
  }
  const marks: SceneMark[] = [stroke(who, lines)];
  for (const cell of cells) {
    const left = x + columns.slice(0, cell.column).reduce((a, b) => a + b, 0);
    const width = columns.slice(cell.column, cell.column + cell.span).reduce((a, b) => a + b, 0);
    const start = LEFT.has(cell.column);
    const step = cell.step ?? LINE, tall = cell.size ?? TEXT;
    const block = (cell.lines.length - 1) * step + tall;
    // The lines of a wrapped text have one size.
    const usual = cell.size ?? (cell.lines.length > 1 ? LEAST_TEXT : TEXT);
    cell.lines.forEach((value, i) => {
      const size = shrunk(measure, value, usual, cell.bold, width - 3);
      marks.push(text(who, value, start ? left + 2 : left + width / 2, y + (height - block) / 2 + tall + i * step, { height: size, anchor: start ? "start" : "middle", bold: cell.bold }));
    });
  }
  return marks;
}

function partMarks(input: CutListInput, laid: Laid, x: number, y: number, columns: readonly number[]): SceneMark[] {
  const marks = rowMarks(input.measure, laid.row.key, x, y, laid.height, columns, laid.cells);
  const tickX = x + widthOf(columns) - columns.at(-1)! / 2 - TICK / 2;
  marks.push(stroke(owner(laid.row.key), boxCurves({ x: tickX, y: y + laid.height / 2 - TICK / 2, width: TICK, height: TICK })));
  return marks;
}

/** The pages of the parts list. The same input gives the same pages. */
export function cutList(input: CutListInput): CutList {
  const { sheet, words, list, measure } = input;
  const plan = layout(input);
  const { frame } = plan.room;
  const { x } = frame, width = widthOf(plan.columns);
  const heads = KEYS.map((key, column): Cell => {
    const { lines, height } = fitLines(measure, list.columns[key], HEAD_TEXT, false, plan.columns[column]! - 3, 2);
    return { column, span: 1, lines, bold: false, size: height, step: HEAD_LINE };
  });

  const pages = plan.pages.map((rows, index): CutListPage => {
    const marks: SceneMark[] = [stroke(FRAME_OWNER, boxCurves(frame), LINE_WIDTHS.frame), ...(sheet.zones ? zoneMarks(sheet.paper, sheet.landscape, sheet.size) : [])];
    const boxes = new Map<string, SceneBox>();
    plan.heading.forEach((line, i) => marks.push(text(owner("heading"), line, x + 6, frame.y + 14 + i * HEADING_STEP, { height: shrunk(measure, line, HEADING, true, width - 12), bold: true })));
    marks.push(...rowMarks(measure, "head", x, plan.top, ROW, plan.columns, heads));
    let y = plan.top + ROW;
    for (const laid of rows) {
      marks.push(...partMarks(input, laid, x, y, plan.columns));
      boxes.set(laid.row.key, { x, y, width, height: laid.height });
      y += laid.height;
    }
    marks.push(stroke(owner("table"), boxCurves({ x, y: plan.top, width, height: y - plan.top }), LINE_WIDTHS.edge));
    let below = y + 12;
    if (input.rows.every((r) => r.off)) {
      marks.push(text(owner("empty"), list.empty, x + 6, below));
      below += LINE;
    }
    for (const line of plan.footnotes) {
      marks.push(text(owner("footnote"), line, x + 6, below));
      below += LINE;
    }
    if (index === plan.pages.length - 1) {
      let at = below;
      for (const laid of plan.gone) {
        if (at + laid.height > plan.bottom) break;
        const own = [...partMarks(input, laid, x, at, plan.columns), stroke(owner(laid.row.key), [lineCurve(x, at, x + width, at)])];
        for (const mark of own) marks.push({ ...mark, screenOnly: true });
        boxes.set(laid.row.key, { x, y: at, width, height: laid.height });
        at += laid.height;
      }
    }
    marks.push(...noteTexts(plan.room, sheet.notes, measure));

    const block = titleBlock({
      room: plan.room,
      sheet,
      scale: list.noScale,
      projection: input.projection,
      sheetNumber: input.firstPage + index,
      sheetCount: input.pageCount ?? input.firstPage + plan.pages.length - 1,
      sides: [],
      defaults: input.defaults,
      words,
      measure,
      ...(input.format ? { format: input.format } : {}),
      stamp: input.stamp,
    });
    marks.push(...block.marks);
    const scene: SheetScene = {
      ...paperSize(sheet.paper, sheet.landscape, sheet.size),
      scale: { paper: 1, model: 1 },
      marks,
      views: new Map(),
      dimensions: new Map(),
      fields: block.fields,
      warnings: block.fits ? [] : [{ kind: "doesNotFit" }],
      pending: input.pending === true,
    };
    return { scene, rows: boxes };
  });

  const warnings: CutListWarning[] = [];
  const cut = new Set([...plan.pages.flat(), ...plan.gone].filter((l) => l.cut).map((l) => l.row.key));
  for (const row of input.rows) {
    if (row.off) continue;
    const about = { key: row.key, name: row.name, ...(row.number === undefined ? {} : { number: row.number }) };
    if (row.state === "lost") warnings.push({ kind: "partLost", ...about });
    if (row.state === "changed") warnings.push({ kind: "partChanged", ...about });
    if (row.state === "new") warnings.push({ kind: "partNew", ...about });
    if (row.state === "unknown") warnings.push({ kind: "partUnknown", ...about });
    if (cut.has(row.key)) warnings.push({ kind: "nameCut", ...about });
  }
  return { pages, warnings };
}
