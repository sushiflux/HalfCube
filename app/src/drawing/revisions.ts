// The table of changes of a drawing: it stands on the title block, the newest row next to it, and names the state the drawing is in. Pure functions.
import type { DrawingRevision, DrawingTitle } from "../document/types.ts";
import { boxCurves, lineCurve, stroke, text } from "./marks.ts";
import { CAPTION_HEIGHT, TEXT_HEIGHT } from "./paper.ts";
import { fitText } from "./text.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner } from "./types.ts";
import { LETTERS } from "./zones.ts";

/** More rows than this are not on the sheet: the older ones stay in the file, and a line says so. */
export const MOST_REVISION_ROWS = 8;
export const REVISION_HEAD = 5;
export const REVISION_ROW = 6;

/** The words of the table. */
export interface RevisionWords {
  readonly mark: string;
  readonly change: string;
  readonly date: string;
  readonly name: string;
  /** In the row above the oldest one that is shown, when there are older ones. */
  readonly older: string;
}

/** The widths of the columns mark, change, date and name, under a title block of the usual width and under a narrow one. */
const COLUMNS = [14, 106, 30, 30] as const;
const NARROW_COLUMNS = [14, 54, 26, 24] as const;

/** Whether a title block has the row for number, mass and state. */
export const isStamped = (title: DrawingTitle, revisions?: readonly DrawingRevision[]): boolean =>
  title.number !== undefined || title.revision !== undefined || title.mass === true || !!revisions?.length;

export function revisionTableHeight(count: number): number {
  if (count <= 0) return 0;
  return REVISION_HEAD + REVISION_ROW * (Math.min(count, MOST_REVISION_ROWS) + (count > MOST_REVISION_ROWS ? 1 : 0));
}

/** What state the drawing is in: the last row of its table of changes, else what the sheet says itself; undefined: neither says it. */
export const currentRevision = (title: Pick<DrawingTitle, "revision">, revisions: readonly DrawingRevision[] | undefined): string | undefined => revisions?.at(-1)?.mark ?? title.revision;

/**
 * The mark to propose for the next row: the letter or number behind that of the last row, "A" for the first one. Undefined: the last one is neither, so nobody can
 * say what comes next.
 */
export function nextRevisionMark(revisions: readonly Pick<DrawingRevision, "mark">[] | undefined): string | undefined {
  const last = revisions?.at(-1)?.mark.trim();
  if (last === undefined) return LETTERS[0];
  if (/^\d{1,15}$/.test(last)) return String(Number(last) + 1);
  if (!/^[A-Za-z]+$/.test(last)) return undefined;
  const chars = Array.from(last.toUpperCase());
  for (let i = chars.length - 1; i >= 0; i--) {
    // Also behind an I or O that was typed by hand the next letter is the next of the alphabet.
    const next = Array.from(LETTERS).find((letter) => letter > chars[i]!);
    if (next !== undefined) {
      chars[i] = next;
      return chars.join("");
    }
    chars[i] = LETTERS[0]!;
  }
  return LETTERS[0] + chars.join("");
}

/** The table in the place above `below`, as wide as it; nothing without rows. `box`: where it lies. */
export function revisionTable(below: SceneBox, rows: readonly DrawingRevision[], words: RevisionWords, measure: MeasureText): { marks: SceneMark[]; box?: SceneBox } {
  if (!rows.length) return { marks: [] };
  const height = revisionTableHeight(rows.length);
  const box: SceneBox = { x: below.x, y: below.y - height, width: below.width, height };
  const columns = box.width < COLUMNS.reduce((a: number, b) => a + b, 0) ? NARROW_COLUMNS : COLUMNS;
  const owner: SceneOwner = { kind: "title", id: "revisions" };
  const marks: SceneMark[] = [stroke(owner, boxCurves(box), LINE_WIDTHS.edge)];
  const lefts = columns.map((_, i) => box.x + columns.slice(0, i).reduce((a: number, b) => a + b, 0));
  const put = (value: string, column: number, baseline: number, size: number) => {
    const fitted = fitText(measure, value, size, false, columns[column]! - 3);
    if (fitted.text) marks.push(text(owner, fitted.text, lefts[column]! + 2, baseline, { height: fitted.height }));
  };

  const older = rows.length > MOST_REVISION_ROWS;
  const shown = rows.slice(-MOST_REVISION_ROWS);
  const first = box.y + REVISION_HEAD + (older ? REVISION_ROW : 0);
  const rules = [lineCurve(box.x, box.y + REVISION_HEAD, box.x + box.width, box.y + REVISION_HEAD)];
  shown.forEach((_, i) => {
    if (i || older) rules.push(lineCurve(box.x, first + i * REVISION_ROW, box.x + box.width, first + i * REVISION_ROW));
  });
  // The line about the older rows runs across all columns.
  for (const x of lefts.slice(1)) {
    rules.push(lineCurve(x, box.y, x, box.y + REVISION_HEAD), lineCurve(x, first, x, box.y + box.height));
  }
  marks.push(stroke(owner, rules));

  [words.mark, words.change, words.date, words.name].forEach((head, column) => put(head, column, box.y + 3.7, CAPTION_HEIGHT));
  if (older) {
    const fitted = fitText(measure, words.older, CAPTION_HEIGHT, false, box.width - 4);
    marks.push(text(owner, fitted.text, box.x + 2, box.y + REVISION_HEAD + 4.3, { height: fitted.height }));
  }
  shown.forEach((row, i) => {
    [row.mark, row.text, row.date ?? "", row.name ?? ""].forEach((value, column) => put(value, column, first + i * REVISION_ROW + 4.6, TEXT_HEIGHT));
  });
  return { marks, box };
}
