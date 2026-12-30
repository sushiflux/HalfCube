// Where the views stand on a sheet, by fixed rules: the front view in the middle of the others in the order of the projection method, aligned with each other, each with the
// room of its name and its dimensions around it, centred in what the title block leaves free. The same input gives the same places. Pure functions.
import type { ProjectionMethod } from "../document/drawings.ts";
import type { DrawingPoint, DrawingRevision, DrawingSheet, DrawingTitle } from "../document/types.ts";
import type { DrawingBox } from "../engine/generated/protocol.ts";
import { paperView, type PaperView } from "./dimension.ts";
import { LABEL_HEIGHT, LABEL_WIDTH, NOTE_STEP, TABLE_GAP, TABLE_HEAD, TABLE_ROW, VIEW_GAP, VIEW_MARGIN, frameOf, titleBlockOf } from "./paper.ts";
import { isStamped, revisionTableHeight } from "./revisions.ts";
import type { SceneBox } from "./types.ts";
import { basisOf, type ViewKind } from "./viewspace.ts";

/** The room beside a view, in mm of paper, that its dimensions take. */
export interface Strip {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export const NO_STRIP: Strip = { left: 0, right: 0, top: 0, bottom: 0 };

export interface ViewSpec {
  readonly id: string;
  readonly kind: ViewKind;
  readonly from?: string | undefined;
  /** Where the user put its middle. */
  readonly place?: DrawingPoint | undefined;
  /** In mm of the model. */
  readonly box: DrawingBox;
  readonly strip: Strip;
  /** How wide its name above it is, in mm of paper. Absent: not known, LABEL_WIDTH. */
  readonly label?: number | undefined;
}

/** How far a name of a view stays clear of what stands beside it. */
const LABEL_CLEAR = 2;

// ------------------------------------------------------------------------------------------------ the free part of the paper

export interface Room {
  readonly frame: SceneBox;
  readonly title: SceneBox;
  /** The table of changes, right above the title block. */
  readonly revisions?: SceneBox;
  readonly table?: SceneBox;
  /** Left edge and base line of the lowest line of the legend; further lines stand above it. */
  readonly legend: { readonly x: number; readonly y: number; readonly width: number };
  /** The base line of the lowest note. */
  readonly notes: { readonly x: number; readonly y: number; readonly width: number };
  /** Where the views go. */
  readonly views: SceneBox;
}

const LEGEND_STEP = 7;
/** The legend stands beside the title block when at least this much is left there, else above it. */
const LEGEND_LEAST = 70;
const LEGEND_ROWS = 3;

/** What else of a sheet and its drawing takes room at the title block: a size of its own, the fields for number, mass and state, and the table of changes above it. */
export interface RoomTakers {
  readonly size?: DrawingSheet["size"];
  readonly title?: DrawingTitle | undefined;
  readonly revisions?: readonly DrawingRevision[] | undefined;
}

export function roomOf(paper: DrawingSheet["paper"], landscape: boolean, tableRows: number, notes: number, { size, title: fields, revisions }: RoomTakers = {}): Room {
  const frame = frameOf(paper, landscape, size);
  const bottom = frame.y + frame.height;
  const title = titleBlockOf(frame, isStamped(fields ?? {}, revisions)).box;
  const aboveTitle = title.y - revisionTableHeight(revisions?.length ?? 0);
  let top = aboveTitle;
  let table: SceneBox | undefined;
  if (tableRows > 0) {
    const height = TABLE_HEAD + tableRows * TABLE_ROW;
    table = { x: title.x, y: top - TABLE_GAP - height, width: title.width, height };
    top = table.y;
  }
  const noteBase = top - 3;
  if (notes > 0) top -= notes * NOTE_STEP + 3;
  const beside = title.x - frame.x >= LEGEND_LEAST;
  const legend = beside ? { x: frame.x + 6, y: bottom - 6, width: title.x - frame.x - 10 } : { x: frame.x + 6, y: top - 4, width: frame.width - 12 };
  if (!beside) top -= LEGEND_ROWS * LEGEND_STEP + 3;
  return {
    frame,
    title,
    ...(aboveTitle < title.y ? { revisions: { x: title.x, y: aboveTitle, width: title.width, height: title.y - aboveTitle } } : {}),
    ...(table ? { table } : {}),
    legend,
    notes: { x: title.x + 2, y: noteBase, width: title.width - 4 },
    views: { x: frame.x, y: frame.y, width: frame.width, height: top - frame.y },
  };
}

export const LEGEND_LINE = LEGEND_STEP;

// ------------------------------------------------------------------------------------------------ the places of the views

type Cell = readonly [column: number, row: number];

/** Around the front view in first angle projection; third angle mirrors them. */
const CELLS: Readonly<Record<ViewKind, Cell>> = { front: [0, 0], top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0], back: [2, 0], pictorial: [1, 1] };

const mirrored = ([c, r]: Cell, projection: ProjectionMethod): Cell => (projection === "first" ? [c, r] : [-c, -r]);

/** The step from a view to one placed beside it: in first angle projection a view lies on the side away from where it looks from. */
function step(from: ViewKind, to: ViewKind, projection: ProjectionMethod): Cell {
  if (to === "pictorial") return mirrored([1, 1], projection);
  const base = basisOf(from), towards = basisOf(to).towards;
  const dot = (a: { x: number; y: number; z: number }) => Math.round(a.x * towards.x + a.y * towards.y + a.z * towards.z);
  const right = dot(base.right), up = dot(base.up);
  if (right === 0 && up === 0) return [1, 0];
  return mirrored([right === 0 ? 0 : -right, up], projection);
}

/** The way a view placed beside another one can be moved: along the line between the two ("x" or "y"), or anywhere (null) where they do not lie in one line. */
export function alignedAxis(from: ViewKind, to: ViewKind, projection: ProjectionMethod): "x" | "y" | null {
  const [column, row] = step(from, to, projection);
  return row === 0 && column !== 0 ? "x" : column === 0 && row !== 0 ? "y" : null;
}

function cellsOf(views: readonly ViewSpec[], projection: ProjectionMethod): Cell[] {
  const byId = new Map(views.map((v) => [v.id, v]));
  const wanted = new Map<string, Cell>();
  const cellOf = (v: ViewSpec, seen: number): Cell => {
    let cell = wanted.get(v.id);
    if (cell) return cell;
    const base = v.from === undefined || seen > views.length ? undefined : byId.get(v.from);
    if (base) {
      const [c, r] = cellOf(base, seen + 1);
      const [dc, dr] = step(base.kind, v.kind, projection);
      cell = [c + dc, r + dr];
    } else cell = mirrored(CELLS[v.kind], projection);
    wanted.set(v.id, cell);
    return cell;
  };
  const taken = new Set<string>();
  return views.map((v) => {
    let [c] = cellOf(v, 0);
    const [, r] = cellOf(v, 0);
    while (taken.has(`${c} ${r}`)) c++;
    taken.add(`${c} ${r}`);
    return [c, r] as const;
  });
}

export interface Arrangement {
  /** The outline of each view on the paper, in the order of the views. */
  readonly views: readonly PaperView[];
  /** All views with their room lie inside the free part of the paper. */
  readonly fits: boolean;
}

interface Axis1D {
  /** Where the outline of each view begins, counted from the start of the whole block. */
  readonly starts: number[];
  readonly total: number;
}

/**
 * Columns or rows one behind the other. Views of one column that show the same direction of the model across it are aligned by the model; `low` and `size` of a view
 * and its room before and after are in mm of paper, along the paper.
 */
function lanes(items: readonly { lane: number; group: string; low: number; size: number; before: number; after: number }[]): Axis1D {
  const starts: number[] = items.map(() => 0);
  let total = 0;
  const order = [...new Set(items.map((i) => i.lane))].sort((a, b) => a - b);
  for (const lane of order) {
    const members = items.flatMap((item, index) => (item.lane === lane ? [{ item, index }] : []));
    const origin = new Map<string, number>();
    for (const { item } of members) origin.set(item.group, Math.min(origin.get(item.group) ?? Infinity, item.low));
    let before = 0, after = 0;
    for (const { item } of members) {
      const at = item.low - origin.get(item.group)!;
      before = Math.max(before, item.before - at);
      after = Math.max(after, at + item.size + item.after);
    }
    if (total > 0) total += VIEW_GAP;
    for (const { item, index } of members) starts[index] = total + before + item.low - origin.get(item.group)!;
    total += before + after;
  }
  return { starts, total };
}

/**
 * Columns whose views have names that would run into the next ones are moved apart, so far that they do not. The usual room is LABEL_WIDTH and the gap between two views; a
 * longer name needs more only where something stands at its height. Returns how far the longest name reaches.
 */
function makeRoomForNames(views: readonly ViewSpec[], cells: readonly Cell[], sizes: readonly { width: number; height: number }[], columns: Axis1D, rows: Axis1D): { columns: Axis1D; reach: number } {
  const starts = [...columns.starts];
  let { total } = columns;
  const lanesThere = [...new Set(cells.map(([c]) => c))].sort((a, b) => a - b);
  for (const lane of lanesThere.slice(1)) {
    let push = 0;
    views.forEach((v, i) => {
      if (v.label === undefined || cells[i]![0] >= lane) return;
      const bottom = rows.starts[i]! - v.strip.top, top = bottom - LABEL_HEIGHT, end = starts[i]! + v.label + LABEL_CLEAR;
      views.forEach((next, j) => {
        if (cells[j]![0] !== lane) return;
        const upper = rows.starts[j]!, { strip } = next;
        // Beside the outline stand the dimensions on the left; above it the name and the dimensions there begin with the outline.
        if (top < upper + sizes[j]!.height + strip.bottom && bottom > upper) push = Math.max(push, end - (starts[j]! - strip.left));
        else if (top < upper && bottom > upper - strip.top - LABEL_HEIGHT) push = Math.max(push, end - starts[j]!);
      });
    });
    if (push < 1e-6) continue;
    cells.forEach(([c], i) => {
      if (c >= lane) starts[i] = starts[i]! + push;
    });
    total += push;
  }
  return { columns: { starts, total }, reach: Math.max(0, ...views.map((v, i) => starts[i]! + (v.label ?? 0))) };
}

/** Between two places tried for a view, in mm of paper. */
const PLACE_STEP = 5;

/**
 * The room of the name of a view whose dimensions above it end at `y`, as a box that keeps VIEW_GAP to others: made smaller by what the name itself needs less, LABEL_CLEAR
 * beside it and nothing more above and below, so that a name moves another view only where the two would run into each other.
 */
export const nameRoom = (x: number, y: number, label: number): SceneBox => {
  const less = VIEW_GAP - LABEL_CLEAR;
  return { x: x + less, y: y - LABEL_HEIGHT + less, width: label - 2 * less, height: LABEL_HEIGHT - 2 * less };
};

/**
 * Where sections and details stand, whose own alignment with the view they are taken from is up to the user: where he put them, else the first free place, row by row
 * from the top left. The other views never move for them. `taken`: the views on the sheet with their dimensions and names. `size`: of what is drawn; `place` is its
 * middle. Returns the upper left corners. A view without any free place lies in the middle of the sheet over the others, and `fits` is false.
 */
export function placeBeside(
  views: readonly { readonly width: number; readonly height: number; readonly place?: DrawingPoint | undefined; readonly label?: number | undefined }[],
  taken: readonly SceneBox[],
  room: Pick<Room, "frame" | "title" | "revisions" | "table" | "views">,
): { places: DrawingPoint[]; fits: boolean } {
  const { frame } = room;
  const around = (x: number, y: number, v: { width: number; height: number }): SceneBox => ({ x, y: y - LABEL_HEIGHT, width: Math.max(v.width, LABEL_WIDTH), height: v.height + LABEL_HEIGHT });
  const inside = (box: SceneBox): boolean =>
    box.x >= frame.x + VIEW_MARGIN && box.y >= frame.y + VIEW_MARGIN && box.x + box.width <= frame.x + frame.width - VIEW_MARGIN && box.y + box.height <= frame.y + frame.height - VIEW_MARGIN;
  // Its name stays clear of what stands beside it too, where it is longer than the usual room.
  const named = (x: number, y: number, v: { label?: number | undefined }): SceneBox[] => (v.label === undefined ? [] : [nameRoom(x, y, v.label)]);
  const own = views.map((v) => (v.place ? around(v.place.x - v.width / 2, v.place.y - v.height / 2, v) : null));
  let fits = own.every((box) => box === null || inside(box));
  const blocked: SceneBox[] = [...taken, room.title, ...(room.revisions ? [room.revisions] : []), ...(room.table ? [room.table] : []), ...own.flatMap((box) => (box ? [box] : [])), ...views.flatMap((v) => (v.place ? named(v.place.x - v.width / 2, v.place.y - v.height / 2, v) : []))];
  const apart = (a: SceneBox, b: SceneBox): boolean =>
    a.x + a.width + VIEW_GAP <= b.x || b.x + b.width + VIEW_GAP <= a.x || a.y + a.height + VIEW_GAP <= b.y || b.y + b.height + VIEW_GAP <= a.y;
  const places = views.map((v): DrawingPoint => {
    if (v.place) return { x: v.place.x - v.width / 2, y: v.place.y - v.height / 2 };
    for (let y = frame.y + VIEW_MARGIN + LABEL_HEIGHT; y + v.height <= frame.y + frame.height - VIEW_MARGIN; y += PLACE_STEP) {
      for (let x = frame.x + VIEW_MARGIN; x + v.width <= frame.x + frame.width - VIEW_MARGIN; x += PLACE_STEP) {
        const box = around(x, y, v);
        const boxes = [box, ...named(x, y, v)];
        if (!inside(box) || x + (v.label ?? 0) > frame.x + frame.width - 1 || !blocked.every((b) => boxes.every((a) => apart(a, b)))) continue;
        blocked.push(...boxes);
        return { x, y };
      }
    }
    fits = false;
    return { x: room.views.x + (room.views.width - v.width) / 2, y: room.views.y + (room.views.height - v.height) / 2 };
  });
  return { places, fits };
}

export function arrangeViews(views: readonly ViewSpec[], factor: number, room: SceneBox, projection: ProjectionMethod): Arrangement {
  const cells = cellsOf(views, projection);
  const sizes = views.map((v) => ({ width: (v.box.maxU - v.box.minU) * factor, height: (v.box.maxV - v.box.minV) * factor }));
  const key = (a: { x: number; y: number; z: number }) => [a.x, a.y, a.z].map((n) => n.toFixed(3)).join();
  const usual = lanes(views.map((v, i) => ({
    lane: cells[i]![0],
    group: key(basisOf(v.kind).right),
    low: v.box.minU * factor,
    size: sizes[i]!.width,
    before: v.strip.left,
    after: Math.max(v.strip.right, LABEL_WIDTH - sizes[i]!.width),
  })));
  const rows = lanes(views.map((v, i) => ({
    lane: cells[i]![1],
    group: key(basisOf(v.kind).up),
    low: -v.box.maxV * factor,
    size: sizes[i]!.height,
    before: v.strip.top + LABEL_HEIGHT,
    after: v.strip.bottom,
  })));
  const { columns, reach } = makeRoomForNames(views, cells, sizes, usual, rows);
  // A name that would run over the frame on the right moves all views to the left, as far as there is room.
  const middle = (room.width - columns.total) / 2, over = Math.max(0, middle + reach + 1 - room.width);
  const fits = columns.total <= room.width - 2 * VIEW_MARGIN && rows.total <= room.height - 2 * VIEW_MARGIN && (over === 0 || middle - over >= VIEW_MARGIN);
  const x0 = room.x + middle - over, y0 = room.y + (room.height - rows.total) / 2;
  const places = views.map((_, i) => ({ x: x0 + columns.starts[i]!, y: y0 + rows.starts[i]! }));

  // A view the user moved goes where it was put, and the views placed beside it that were not moved themselves go along. A view beside another one keeps its
  // alignment with it: only the way along the line between the two is its own.
  const index = new Map(views.map((v, i) => [v.id, i]));
  const shiftOf = (i: number, seen: number): { x: number; y: number } => {
    const v = views[i]!;
    const base = v.from === undefined || seen > views.length ? undefined : index.get(v.from);
    const follow = base === undefined ? { x: 0, y: 0 } : shiftOf(base, seen + 1);
    if (!v.place) return follow;
    const own = { x: v.place.x - sizes[i]!.width / 2 - places[i]!.x, y: v.place.y - sizes[i]!.height / 2 - places[i]!.y };
    const axis = base === undefined ? null : alignedAxis(views[base]!.kind, v.kind, projection);
    return axis === "x" ? { x: own.x, y: follow.y } : axis === "y" ? { x: follow.x, y: own.y } : own;
  };
  return {
    views: views.map((v, i) => {
      const shift = shiftOf(i, 0);
      return paperView(v.box, places[i]!.x + shift.x, places[i]!.y + shift.y, factor);
    }),
    fits,
  };
}

