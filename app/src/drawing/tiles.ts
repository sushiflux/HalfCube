// A large sheet as several small pages in true size, to be glued together: pages that overlap by 10 mm, marks in the margins that meet each other when two pages lie
// right, the place of the page in the grid (A1, A2 ...; the letter is the row from the top, the number the column) and on every page a line of 100 mm to check the
// print with. Pages nothing of the sheet falls on are left out. The pages are scenes like any other, for the PDF writer, the SVG writer and
// printing. Pure functions.
//
// Lines are cut exactly at the edge of the part of the sheet a page shows, the filling of a view behind the last of its points that reaches over that edge. Letters,
// arrowheads and pictures cannot be cut: one that reaches into that part is on the page as a whole and may reach into the margin.
import { clipCurve } from "./clip.ts";
import { placeCurve, type FlatCurve, type FlatPoint } from "./curves.ts";
import type { MeasureText, PdfInput, SceneMark, SceneRaster, SceneStroke, SceneText, SheetScene } from "./types.ts";

/** Long and short side in mm. */
export const TILE_PAPERS = { A4: [297, 210], Letter: [279.4, 215.9] } as const;
export type TilePaper = keyof typeof TILE_PAPERS;

export const TILE_OVERLAP_MM = 10;
/** The margin no usual printer reaches into, at the top and both sides. */
export const TILE_MARGIN_MM = 8;
/** The strip at the lower edge for the line to check with and the name of the page. */
export const TILE_FOOT_MM = 18;
export const TILE_CHECK_MM = 100;

export interface TilePlan {
  readonly paper: TilePaper;
  readonly landscape: boolean;
  /** The page in mm. */
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** The part of a page that shows the sheet. */
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  /** Where the part of the first page begins on the sheet; at or before its upper left corner. */
  readonly originX: number;
  readonly originY: number;
}

function planFor(sheetWidth: number, sheetHeight: number, paper: TilePaper, landscape: boolean): TilePlan {
  const [long, short] = TILE_PAPERS[paper];
  const pageWidth = landscape ? long : short;
  const pageHeight = landscape ? short : long;
  const width = pageWidth - 2 * TILE_MARGIN_MM;
  const height = pageHeight - TILE_MARGIN_MM - TILE_FOOT_MM;
  const count = (sheet: number, part: number): number => (sheet <= part + 1e-6 ? 1 : Math.ceil((sheet - TILE_OVERLAP_MM - 1e-6) / (part - TILE_OVERLAP_MM)));
  const columns = count(sheetWidth, width);
  const rows = count(sheetHeight, height);
  // What the pages can show beyond the sheet is shared by both sides.
  const origin = (sheet: number, part: number, n: number): number => -(n * part - (n - 1) * TILE_OVERLAP_MM - sheet) / 2;
  return { paper, landscape, pageWidth, pageHeight, width, height, columns, rows, originX: origin(sheetWidth, width, columns), originY: origin(sheetHeight, height, rows) };
}

/** How a sheet of this size is shared out, with the pages lying the way that needs fewer of them. */
export function planTiles(sheetWidth: number, sheetHeight: number, paper: TilePaper): TilePlan {
  if (!(sheetWidth > 0 && sheetHeight > 0 && sheetWidth <= 5000 && sheetHeight <= 5000)) throw new RangeError(`No sheet of ${sheetWidth} x ${sheetHeight} mm.`);
  const upright = planFor(sheetWidth, sheetHeight, paper, false);
  const lying = planFor(sheetWidth, sheetHeight, paper, true);
  const pages = (plan: TilePlan): number => plan.columns * plan.rows;
  if (pages(upright) !== pages(lying)) return pages(upright) < pages(lying) ? upright : lying;
  return sheetWidth > sheetHeight ? lying : upright;
}

/** The part of the sheet a page shows. */
export function tileArea(plan: TilePlan, column: number, row: number): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  return { x: plan.originX + column * (plan.width - TILE_OVERLAP_MM), y: plan.originY + row * (plan.height - TILE_OVERLAP_MM), width: plan.width, height: plan.height };
}

const rowName = (row: number): string => (row < 26 ? String.fromCharCode(65 + row) : rowName(Math.floor(row / 26) - 1) + rowName(row % 26));
export const tileName = (column: number, row: number): string => `${rowName(row)}${column + 1}`;

interface Area {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const meets = (a: Area, x0: number, y0: number, x1: number, y1: number): boolean => x1 >= a.x0 && x0 <= a.x1 && y1 >= a.y0 && y0 <= a.y1;

/** What of a curve of a scene (y down) lies in the area. */
function cut(curve: FlatCurve, area: Area): FlatCurve[] {
  // clip.ts counts y upwards, as the views of the model do; mirrored there and back, what the eye sees stays the same.
  const mirror = (p: FlatPoint): FlatPoint => ({ x: p.x, y: -p.y });
  let pieces = [placeCurve(curve, mirror, mirror)];
  const sides = [
    { axis: "x", at: area.x0, keep: "above" },
    { axis: "x", at: area.x1, keep: "below" },
    { axis: "y", at: -area.y1, keep: "above" },
    { axis: "y", at: -area.y0, keep: "below" },
  ] as const;
  for (const side of sides) pieces = pieces.flatMap((piece) => clipCurve(piece, { kind: "side", ...side }));
  return pieces.map((piece) => placeCurve(piece, mirror, mirror));
}

/** The box a text takes on the sheet. */
function textArea(mark: SceneText, measure: MeasureText): Area {
  const width = measure(mark.text, mark.height, mark.bold);
  const from = mark.anchor === "start" ? 0 : -width * (mark.anchor === "middle" ? 0.5 : 1);
  const above = mark.height * 1.2;
  const below = mark.height * 0.35;
  const { x, y } = mark.at;
  return mark.upright ? { x0: x - above, y0: y - from - width, x1: x + below, y1: y - from } : { x0: x + from, y0: y - above, x1: x + from + width, y1: y + below };
}

/** The points of a filling that fall on the area, placed on the page; undefined: none. */
function cutRaster(mark: SceneRaster, area: Area, dx: number, dy: number): SceneRaster | undefined {
  const shown = mark.part ?? { left: 0, top: 0, columns: mark.columns, rows: mark.rows };
  // Millimetres of one point. A point that reaches over the edge is kept whole.
  const across = mark.width / shown.columns;
  const down = mark.height / shown.rows;
  const left = Math.max(0, Math.floor((area.x0 - mark.x) / across + 1e-6));
  const right = Math.min(shown.columns, Math.ceil((area.x1 - mark.x) / across - 1e-6));
  const top = Math.max(0, Math.floor((area.y0 - mark.y) / down + 1e-6));
  const bottom = Math.min(shown.rows, Math.ceil((area.y1 - mark.y) / down - 1e-6));
  if (!(right > left && bottom > top)) return undefined;
  const all = right - left === shown.columns && bottom - top === shown.rows;
  return {
    ...mark,
    ...(all ? {} : { part: { left: shown.left + left, top: shown.top + top, columns: right - left, rows: bottom - top } }),
    x: mark.x + left * across + dx,
    y: mark.y + top * down + dy,
    width: (right - left) * across,
    height: (bottom - top) * down,
  };
}

/** Whether a filling shows only the white around the body: such a page has nothing on it. Without its picture nobody can say, and it counts as something. */
function blank({ key, part, columns, rows }: SceneRaster, shade: PdfInput["shade"]): boolean {
  const picture = shade?.(key);
  if (!picture || picture.columns !== columns || picture.rows !== rows) return false;
  const { left, top, columns: across, rows: down } = part ?? { left: 0, top: 0, columns, rows };
  for (let y = top; y < top + down; y++) {
    const from = (y * columns + left) * 3;
    if (picture.rgb.subarray(from, from + across * 3).some((c) => c !== 255)) return false;
  }
  return true;
}

/** A mark as it stands on the page whose part of the sheet is `area`; undefined: nothing of it is there. */
function onPage(mark: SceneMark, area: Area, measure: MeasureText): SceneMark | undefined {
  const dx = TILE_MARGIN_MM - area.x0;
  const dy = TILE_MARGIN_MM - area.y0;
  const at = (p: FlatPoint): FlatPoint => ({ x: p.x + dx, y: p.y + dy });
  switch (mark.kind) {
    case "stroke": {
      const curves = mark.curves.flatMap((curve) => cut(curve, area)).map((curve) => placeCurve(curve, at));
      return curves.length > 0 ? ({ ...mark, curves } satisfies SceneStroke) : undefined;
    }
    case "fill": {
      const xs = mark.points.map((p) => p.x);
      const ys = mark.points.map((p) => p.y);
      return mark.points.length > 0 && meets(area, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)) ? { ...mark, points: mark.points.map(at) } : undefined;
    }
    case "text": {
      const box = textArea(mark, measure);
      return meets(area, box.x0, box.y0, box.x1, box.y1) ? { ...mark, at: at(mark.at) } : undefined;
    }
    case "image":
      return meets(area, mark.x, mark.y, mark.x + mark.width, mark.y + mark.height) ? { ...mark, x: mark.x + dx, y: mark.y + dy } : undefined;
    case "raster":
      return cutRaster(mark, area, dx, dy);
  }
}

const OWNER = { kind: "frame" } as const;
const THIN = 0.18;

const line = (x0: number, y0: number, x1: number, y1: number): FlatCurve => ({ kind: "line", start: { x: x0, y: y0 }, end: { x: x1, y: y1 } });
const stroke = (curves: FlatCurve[]): SceneMark => ({ kind: "stroke", owner: OWNER, width: THIN, curves });

/** The corners of the part, the marks that meet those of the neighbours, the line of 100 mm and the name of the page. All of it lies in the margins. */
function furniture(plan: TilePlan, column: number, row: number, present: ReadonlySet<string>, number: number, count: number): SceneMark[] {
  const x0 = TILE_MARGIN_MM;
  const y0 = TILE_MARGIN_MM;
  const x1 = x0 + plan.width;
  const y1 = y0 + plan.height;
  const marks: SceneMark[] = [];
  const corner = 5;
  const gap = 1;
  for (const [x, sx] of [[x0, -1], [x1, 1]] as const) {
    for (const [y, sy] of [[y0, -1], [y1, 1]] as const) marks.push(stroke([line(x + sx * gap, y, x + sx * (gap + corner), y)]), stroke([line(x, y + sy * gap, x, y + sy * (gap + corner))]));
  }
  // A cross on a small square, so that it is not taken for the middle of a hole. The same place of the sheet on both pages of a seam, in the middle of what they share.
  const glue = (x: number, y: number): void => {
    marks.push(stroke([line(x - 3, y, x + 3, y)]), stroke([line(x, y - 3, x, y + 3)]), stroke([line(x - 1.5, y - 1.5, x + 1.5, y - 1.5), line(x + 1.5, y - 1.5, x + 1.5, y + 1.5), line(x + 1.5, y + 1.5, x - 1.5, y + 1.5), line(x - 1.5, y + 1.5, x - 1.5, y - 1.5)]));
  };
  const half = TILE_OVERLAP_MM / 2;
  const seams = [
    { there: present.has(tileName(column - 1, row)), x: x0 + half },
    { there: present.has(tileName(column + 1, row)), x: x1 - half },
  ];
  for (const seam of seams) {
    if (!seam.there) continue;
    glue(seam.x, y0 - 4);
    glue(seam.x, y1 + 4);
  }
  const across = [
    { there: row > 0 && present.has(tileName(column, row - 1)), y: y0 + half },
    { there: present.has(tileName(column, row + 1)), y: y1 - half },
  ];
  for (const seam of across) {
    if (!seam.there) continue;
    glue(x0 - 4, seam.y);
    glue(x1 + 4, seam.y);
  }
  const base = plan.pageHeight - 6;
  const from = x0 + 6;
  marks.push(
    stroke([line(from, base - 1.5, from, base + 1.5)]),
    stroke([line(from, base, from + TILE_CHECK_MM, base)]),
    stroke([line(from + TILE_CHECK_MM, base - 1.5, from + TILE_CHECK_MM, base + 1.5)]),
    { kind: "text", owner: OWNER, text: `${TILE_CHECK_MM} mm`, at: { x: from + TILE_CHECK_MM + 2.5, y: base + 1.25 }, height: 2.5, anchor: "start", bold: false },
    { kind: "text", owner: OWNER, text: `${tileName(column, row)}   ${number}/${count}`, at: { x: x1 - 6, y: base + 2 }, height: 4, anchor: "end", bold: true },
  );
  return marks;
}

export interface TiledSheet {
  readonly plan: TilePlan;
  /** Row by row from the top, without the empty ones. */
  readonly pages: readonly SheetScene[];
  /** The name on each page, "A1", "A2" ... */
  readonly names: readonly string[];
}

/** The pages of a sheet. `measure`: the one the scene was made with; `shade`: its filled pictures. */
export function tileSheet(scene: SheetScene, paper: TilePaper, measure: MeasureText, shade?: PdfInput["shade"]): TiledSheet {
  const plan = planTiles(scene.width, scene.height, paper);
  const marks = scene.marks.filter((mark) => !mark.screenOnly);
  const filled: { column: number; row: number; marks: SceneMark[] }[] = [];
  for (let row = 0; row < plan.rows; row++) {
    for (let column = 0; column < plan.columns; column++) {
      const part = tileArea(plan, column, row);
      const area: Area = { x0: part.x, y0: part.y, x1: part.x + part.width, y1: part.y + part.height };
      const found = marks.flatMap((mark) => onPage(mark, area, measure) ?? []);
      if (found.some((mark) => mark.kind !== "raster" || !blank(mark, shade))) filled.push({ column, row, marks: found });
    }
  }
  const names = filled.map((tile) => tileName(tile.column, tile.row));
  const present = new Set(names);
  const pages = filled.map((tile, i): SheetScene => ({
    width: plan.pageWidth,
    height: plan.pageHeight,
    scale: scene.scale,
    marks: [...tile.marks, ...furniture(plan, tile.column, tile.row, present, i + 1, filled.length)],
    views: new Map(),
    dimensions: new Map(),
    fields: new Map(),
    warnings: i === 0 ? scene.warnings : [],
    pending: scene.pending,
    // The line of 50 mm would lie on the one of 100 mm.
    noCheckLine: true,
  }));
  return { plan, pages, names };
}
