// A large sheet made smaller so that it is whole on one small page. Its scale does not hold any more, so the page says so in words with how much it was reduced, and
// carries no line to check the print with. The page is a scene like any other, for the PDF writer, the SVG writer and printing. Pure functions.
import type { FlatCurve, FlatPoint } from "./curves.ts";
import { TILE_PAPERS, type TilePaper } from "./tiles.ts";
import type { MeasureText, SceneMark, SheetScene } from "./types.ts";

/** Kept free at the edges: with the margin the sheet has itself, no usual printer cuts off its frame. */
const MARGIN_MM = 4;
/** The strip at the lower edge for the words. */
const FOOT_MM = 11;
const NOTE_HEIGHT = 3.5;
/** A thinner line does not come out on every printer. */
const LEAST_WIDTH = 0.1;

export interface Reduction {
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** By how much every length on the sheet is multiplied. */
  readonly factor: number;
  /** Where the upper left corner of the sheet lies on the page. */
  readonly x: number;
  readonly y: number;
}

/** How a sheet lies on one page of this paper, turned like the sheet. It is never made larger. */
export function planReduction(sheetWidth: number, sheetHeight: number, paper: TilePaper): Reduction {
  if (!(sheetWidth > 0 && sheetHeight > 0)) throw new RangeError(`No sheet of ${sheetWidth} x ${sheetHeight} mm.`);
  const [long, short] = TILE_PAPERS[paper];
  const lying = sheetWidth > sheetHeight;
  const pageWidth = lying ? long : short, pageHeight = lying ? short : long;
  const width = pageWidth - 2 * MARGIN_MM, height = pageHeight - MARGIN_MM - FOOT_MM;
  const factor = Math.min(1, width / sheetWidth, height / sheetHeight);
  return { pageWidth, pageHeight, factor, x: (pageWidth - sheetWidth * factor) / 2, y: MARGIN_MM + (height - sheetHeight * factor) / 2 };
}

function reduced(curve: FlatCurve, at: (p: FlatPoint) => FlatPoint, by: number): FlatCurve {
  switch (curve.kind) {
    case "point":
      return { ...curve, at: at(curve.at) };
    case "line":
      return { ...curve, start: at(curve.start), end: at(curve.end) };
    case "circle":
      return { ...curve, center: at(curve.center), radius: curve.radius * by };
    case "arc":
      return { ...curve, center: at(curve.center), radius: curve.radius * by, start: at(curve.start), end: at(curve.end) };
    case "ellipse":
      return { ...curve, center: at(curve.center), longRadius: curve.longRadius * by, shortRadius: curve.shortRadius * by };
    case "ellipseArc":
      return { ...curve, center: at(curve.center), longRadius: curve.longRadius * by, shortRadius: curve.shortRadius * by, start: at(curve.start), end: at(curve.end) };
    case "spline":
      return { ...curve, poles: curve.poles.map(at) };
  }
}

function onPage(mark: SceneMark, at: (p: FlatPoint) => FlatPoint, by: number): SceneMark {
  switch (mark.kind) {
    case "stroke":
      return { ...mark, curves: mark.curves.map((c) => reduced(c, at, by)), width: Math.max(LEAST_WIDTH, mark.width * by), ...(mark.dash ? { dash: mark.dash.map((d) => d * by) } : {}) };
    case "fill":
      return { ...mark, points: mark.points.map(at) };
    case "text":
      return { ...mark, at: at(mark.at), height: mark.height * by };
    case "image":
    case "raster":
      return { ...mark, ...at({ x: mark.x, y: mark.y }), width: mark.width * by, height: mark.height * by };
  }
}

/** The whole percent the page says. Rounded down, so that it never says 100 for a sheet that was made smaller. */
export const percentOf = (reduction: Reduction): number => Math.floor(reduction.factor * 100 + 1e-9);

/** The sheet on one page. `note`: the words on it, for a whole percent. `measure`: the one the scene was made with. */
export function reduceSheet(scene: SheetScene, paper: TilePaper, note: (percent: number) => string, measure: MeasureText): SheetScene {
  const plan = planReduction(scene.width, scene.height, paper);
  const { factor, pageWidth, pageHeight } = plan;
  const at = (p: FlatPoint): FlatPoint => ({ x: plan.x + p.x * factor, y: plan.y + p.y * factor });
  const words = note(percentOf(plan));
  // Long words are written smaller rather than over the edge.
  const height = NOTE_HEIGHT * Math.min(1, (pageWidth - 4 * MARGIN_MM) / Math.max(1e-6, measure(words, NOTE_HEIGHT, true)));
  return {
    width: pageWidth,
    height: pageHeight,
    scale: scene.scale,
    marks: [
      ...scene.marks.filter((mark) => !mark.screenOnly).map((mark) => onPage(mark, at, factor)),
      { kind: "text", owner: { kind: "frame" }, text: words, at: { x: pageWidth / 2, y: pageHeight - 5 }, height, anchor: "middle", bold: true },
    ],
    views: new Map(),
    dimensions: new Map(),
    fields: new Map(),
    warnings: scene.warnings,
    pending: scene.pending,
    noCheckLine: true,
  };
}
