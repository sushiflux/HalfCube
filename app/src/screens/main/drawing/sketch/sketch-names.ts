// What a sketch on a sheet and its place are called in the window.
import type { DrawingSheet } from "../../../../document/types.ts";
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { viewTitle } from "../drawing-words.ts";

/** The number of a sketch: its place on the sheet, from 1; a new one that is not on the sheet yet comes last. */
export function sketchName(t: Translate, sheet: DrawingSheet | undefined, id: string): string {
  const list = sheet?.sketches ?? [], at = list.findIndex((x) => x.id === id);
  return t("main.drawingSheetSketch.name", { number: (at < 0 ? list.length : at) + 1 });
}

export interface PlaceWords {
  /** Within a sentence: "an der Vorderansicht". */
  readonly phrase: string;
  /** Alone: "An der Vorderansicht". */
  readonly tag: string;
  /** Beside the name of the sketch: "Vorderansicht". */
  readonly short: string;
}

export function placeWords(t: Translate, sheet: DrawingSheet | undefined, view: string | null | undefined, scene?: SheetScene | null): PlaceWords {
  const own = view ? sheet?.views.find((v) => v.id === view) : undefined;
  if (!own) return { phrase: t("main.drawingSheetSketch.place.paper"), tag: t("main.drawingSheetSketch.place.paperTag"), short: t("main.drawingSheetSketch.place.paperTag") };
  const name = viewTitle(t, own, scene), key = own.kind === "section" ? "section" : "view";
  return { phrase: t(`main.drawingSheetSketch.place.${key}`, { view: name }), tag: t(`main.drawingSheetSketch.place.${key}Tag`, { view: name }), short: name };
}
