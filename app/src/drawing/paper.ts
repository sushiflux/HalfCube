// The fixed measures of a sheet, all in mm of paper: paper sizes, the frame, the usual scales, the rows beside a view and the sizes of texts and arrows.
import type { DrawingScale, DrawingSheet } from "../document/types.ts";
import type { SceneBox } from "./types.ts";

const inches = (long: number, short: number): readonly [number, number] => [long * 25.4, short * 25.4];

/** Long and short side. That of a size of its own is only the stand-in for a sheet that does not say it. */
const PAPER: Readonly<Record<DrawingSheet["paper"], readonly [number, number]>> = {
  A0: [1189, 841],
  A1: [841, 594],
  A2: [594, 420],
  A3: [420, 297],
  A4: [297, 210],
  A5: [210, 148],
  ansiA: inches(11, 8.5),
  ansiB: inches(17, 11),
  ansiC: inches(22, 17),
  ansiD: inches(34, 22),
  ansiE: inches(44, 34),
  legal: inches(14, 8.5),
  archA: inches(12, 9),
  archB: inches(18, 12),
  archC: inches(24, 18),
  archD: inches(36, 24),
  archE: inches(48, 36),
  archE1: inches(42, 30),
  custom: [297, 210],
};

/** `size`: of a sheet with a size of its own, which already says how it lies. */
export function paperSize(paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): { width: number; height: number } {
  if (paper === "custom" && size) return { width: size.width, height: size.height };
  const [long, short] = PAPER[paper];
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

/** What a sheet calls its paper; the names are the same in every language. */
const NAMES: Readonly<Record<Exclude<DrawingSheet["paper"], "custom">, string>> = {
  A0: "A0",
  A1: "A1",
  A2: "A2",
  A3: "A3",
  A4: "A4",
  A5: "A5",
  ansiA: "Letter",
  ansiB: "Tabloid",
  ansiC: "ANSI C",
  ansiD: "ANSI D",
  ansiE: "ANSI E",
  legal: "Legal",
  archA: "Arch A",
  archB: "Arch B",
  archC: "Arch C",
  archD: "Arch D",
  archE: "Arch E",
  archE1: "Arch E1",
};

/** The name of the paper; a size of its own is named by its measures in mm, as it lies: "500 × 300 mm". */
export function paperName(sheet: Pick<DrawingSheet, "paper" | "landscape" | "size">, decimalComma: boolean): string {
  if (sheet.paper !== "custom") return NAMES[sheet.paper];
  const { width, height } = paperSize(sheet.paper, sheet.landscape, sheet.size);
  const mm = (n: number): string => {
    const value = String(Number(n.toFixed(1)));
    return decimalComma ? value.replace(".", ",") : value;
  };
  return `${mm(width)} × ${mm(height)} mm`;
}

/** The frame: 20 mm on the left for filing, 10 mm elsewhere. */
export function frameOf(paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): SceneBox {
  const { width, height } = paperSize(paper, landscape, size);
  return { x: 20, y: 10, width: width - 30, height: height - 20 };
}

/** The usual scales, the largest first. */
export const SCALES: readonly DrawingScale[] = (
  [[10, 1], [5, 1], [2, 1], [1, 1], [1, 2], [1, 5], [1, 10], [1, 20], [1, 50], [1, 100], [1, 200], [1, 500], [1, 1000]] as const
).map(([paper, model]) => ({ paper, model }));

export const factorOf = (scale: DrawingScale): number => scale.paper / scale.model;

/** The first dimension line lies 10 mm from the outline of its view, each further row 7 mm beyond. */
export const FIRST_ROW = 10;
export const ROW_STEP = 7;
export const rowOffset = (row: number): number => FIRST_ROW + ROW_STEP * row;
/** How near, in mm, a dragged dimension line has to come to a row or to another line to snap to it. */
export const SNAP = 1.8;
export const SNAP_LEAST_OFFSET = 5;

/** Heights of capitals. */
export const TEXT_HEIGHT = 3.5;
/** How far letters reach below their base line, as a part of the height of the capitals. */
export const DESCENT = 0.25;
export const CAPTION_HEIGHT = 2.5;
export const HEADLINE_HEIGHT = 7;

export const ARROW_LENGTH = 2.5;
export const ARROW_HALF_WIDTH = ARROW_LENGTH * 0.1317;
/** The gap between a feature and the start of its extension line, and how far that runs past the dimension line. */
export const EXTENSION_GAP = 2;
export const EXTENSION_OVER = 2;

/** The room of a view's name above it, and the width that is kept for it whatever the language. */
export const LABEL_HEIGHT = 5.5;
export const LABEL_WIDTH = 34;
/** The room between two views with everything that belongs to them. */
export const VIEW_GAP = 8;
/** The room that is left free between the views and the frame. */
export const VIEW_MARGIN = 3;

export const TITLE_BLOCK = { width: 180, height: 44 } as const;
/** The title block of a paper whose frame is narrower than the usual one: its two halves stand on top of each other. */
export const NARROW_TITLE_BLOCK = { width: 118, height: 66 } as const;
/** What the row with the number of the drawing, the mass and the state adds to a title block. */
export const TITLE_ROW = 11;
/** The least height of the frame that stays free above a title block. */
const LEAST_ABOVE_TITLE = 20;

export interface TitlePlace {
  /** In the lower right corner of the frame. */
  readonly box: SceneBox;
  readonly narrow: boolean;
  /** The block lies inside the frame and leaves room above it. */
  readonly fits: boolean;
}

/** Where the title block of a frame stands. `stamped`: it has the row for number, mass and state. */
export function titleBlockOf(frame: SceneBox, stamped: boolean): TitlePlace {
  const narrow = frame.width < TITLE_BLOCK.width - 1e-6;
  const { width, height: base } = narrow ? NARROW_TITLE_BLOCK : TITLE_BLOCK;
  const height = base + (stamped ? TITLE_ROW : 0);
  return {
    box: { x: frame.x + frame.width - width, y: frame.y + frame.height - height, width, height },
    narrow,
    fits: width <= frame.width + 1e-6 && height + LEAST_ABOVE_TITLE <= frame.height + 1e-6,
  };
}

/** Whether a sheet can be of this paper: every title block, also with its additional row, has its room. */
export const paperFits = (paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): boolean => titleBlockOf(frameOf(paper, landscape, size), true).fits;
export const TABLE_HEAD = 7;
export const TABLE_ROW = 6;
/** More openings than this are not listed: the table would leave no room for the views. */
export const TABLE_MOST_ROWS = 20;
export const TABLE_GAP = 5;
export const NOTE_STEP = 5.5;

/** More dimensions than this on one view cannot be read; the sheet then keeps the outer sizes and lists the openings. */
export const MOST_DIMENSIONS_PER_VIEW = 40;
