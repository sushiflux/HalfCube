// What the paper and scale windows and the general tolerance offer, and how typed values are read. Pure functions.
import type { DrawingPaperSize, DrawingScale, DrawingSheet, DrawingTitle } from "../../../../document/types.ts";
import { lengthUnitOf, unitToMm } from "../../../../document/units.ts";
import { paperFits, SCALES } from "../../../../drawing/paper.ts";
import { parseScale, type ParsedScale } from "../../../../drawing/scale-text.ts";
import type { DimensionFormat } from "../../../../drawing/tolerance.ts";
import { MAX_DRAWING_PAPER_MM, MIN_DRAWING_PAPER_MM } from "../../../../engine/generated/protocol.ts";
import { parseDecimal } from "../../analysis-model.ts";

type Paper = DrawingSheet["paper"];

/** The formats that are offered at once, in two columns; the rest is behind "more". */
export const USUAL_PAPERS: readonly (readonly Paper[])[] = [["A0", "A1", "A2", "A3"], ["A4", "A5", "ansiA", "ansiB"]];
export const MORE_PAPERS: readonly (readonly Paper[])[] = [["ansiC", "ansiD", "ansiE", "legal"], ["archA", "archB", "archC", "archD", "archE", "archE1"]];

export type OwnSize =
  | { readonly size: DrawingPaperSize }
  /** `width`, `height`: that field does not say a number within the limits (empty: not yet). `tooSmall`: the title block has no room. */
  | { readonly width: boolean; readonly height: boolean; readonly tooSmall: boolean };

const side = (typed: string): number | null => {
  const value = parseDecimal(typed);
  return value !== null && value >= MIN_DRAWING_PAPER_MM && value <= MAX_DRAWING_PAPER_MM ? value : null;
};

export function readOwnSize(width: string, height: string): OwnSize {
  const w = side(width), h = side(height);
  if (w === null || h === null) return { width: w === null, height: h === null, tooSmall: false };
  const size = { width: w, height: h };
  return paperFits("custom", w > h, size) ? { size } : { width: false, height: false, tooSmall: true };
}

/** The two fields of an own scale; "1:7.5" typed or pasted into the first one counts for both. */
export function readOwnScale(paper: string, model: string): ParsedScale {
  return parseScale(paper.includes(":") ? paper : `${paper}:${model}`);
}

const sameScale = (a: DrawingScale, b: DrawingScale): boolean => a.paper === b.paper && a.model === b.model;

/** The usual scales in the window, from the largest: the eight of every day, and the present and the largest that fits when they are others. */
export function offeredScales(shown: DrawingScale | undefined, largest: DrawingScale | null): DrawingScale[] {
  const usual = SCALES.filter((s) => (s.paper > 1 || s.model <= 10));
  const extra = [shown, largest].flatMap((s) => (s && SCALES.some((known) => sameScale(known, s)) && !usual.some((u) => sameScale(u, s)) ? [s] : []));
  return SCALES.filter((s) => usual.some((u) => sameScale(u, s)) || extra.some((e) => sameScale(e, s)));
}

export type ToleranceKind = "text" | "value" | "iso";
export type Grade = "f" | "m" | "c" | "v";

/** Which of the three the sheet says now. */
export const toleranceKindOf = (title: Pick<DrawingTitle, "tolerance" | "general">): ToleranceKind =>
  title.tolerance !== undefined || !title.general ? "text" : title.general.kind === "value" ? "value" : "iso";

/** A ± value typed in the unit of the document, in mm; null when it is none. */
export function readEven(typed: string, settings: DimensionFormat["settings"]): number | null {
  const number = parseDecimal(typed), value = number && unitToMm(number, lengthUnitOf(settings));
  return value !== null && value >= 1e-6 && value <= 1000 ? value : null;
}
