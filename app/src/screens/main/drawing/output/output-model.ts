// The decisions of the output window that need no window: the choices, the pages of the sheets, what the paper and the picture sizes allow, the names of the files
// and the lines the preview of an outline shows.
import type { DrawingSheet } from "../../../../document/types.ts";
import { planTiles, TILE_PAPERS, type TilePaper } from "../../../../drawing/tiles.ts";
import { pngChoices, type PngDpi } from "../../../../drawing/png/raster.ts";
import type { ShadePictures } from "../../../../drawing/service.ts";
import type { PdfInput, SceneStroke, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { LINE_WIDTHS } from "../../../../drawing/types.ts";
import { sanitizeFileName } from "../../../../export/export-file.ts";

export const OUTPUT_FORMATS = ["pdf", "dxf", "outline", "svg", "png", "print"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** How a sheet goes to the printer: on its own paper, shared out over small pages in true size, or reduced onto one of them. */
export const PRINT_WAYS = ["real", "tiled", "reduced"] as const;
export type PrintWay = (typeof PRINT_WAYS)[number];
export interface PrintLayout {
  readonly way: PrintWay;
  /** The small paper; without meaning for the own one. */
  readonly paper: TilePaper;
}

/** A calculated sheet with its pages (only the parts list has more than one). */
export interface OutputSheet {
  readonly sheet: DrawingSheet;
  /** 1 based, as the tabs count. */
  readonly number: number;
  readonly input: SheetInput;
  readonly scenes: readonly SheetScene[];
  /** The filled pictures its pages name, held here until the file is written. */
  readonly shades?: ShadePictures | undefined;
}

export interface OutputPage {
  readonly sheet: DrawingSheet;
  readonly number: number;
  readonly input: SheetInput;
  readonly scene: SheetScene;
  readonly shades?: ShadePictures | undefined;
  /** Which page of its sheet, 1 based, and how many the sheet has. */
  readonly part: number;
  readonly parts: number;
}

export const pagesOf = (sheets: readonly OutputSheet[]): OutputPage[] =>
  sheets.flatMap(({ sheet, number, input, scenes, shades }) => scenes.map((scene, i): OutputPage => ({ sheet, number, input, scene, shades, part: i + 1, parts: scenes.length })));

/** Where the writers and the preview find the filled pictures of these pages. */
export const shadeOf = (pages: readonly Pick<OutputPage, "shades">[]): NonNullable<PdfInput["shade"]> => {
  const held = [...new Set(pages.flatMap((p) => p.shades ?? []))];
  return (key) => held.find((shades) => shades.has(key))?.get(key);
};

/** Whether formats that hold one page per file may offer "all": every page is a file of its own. */
export const SEPARATE_FILES: ReadonlySet<OutputFormat> = new Set(["dxf", "svg", "png"]);

/** A sheet that is not larger than the paper is printed on it as it is; then there is nothing to share out. */
export function fitsOn(scene: Pick<SheetScene, "width" | "height">, paper: TilePaper): boolean {
  const [long, short] = TILE_PAPERS[paper];
  return Math.max(scene.width, scene.height) <= long + 0.01 && Math.min(scene.width, scene.height) <= short + 0.01;
}

/** Whether a page is larger than this paper, so that there is something to share out or to reduce. */
export const canTile = (pages: readonly OutputPage[], paper: TilePaper): boolean => pages.some((p) => !fitsOn(p.scene, paper));

/** The layout that is used: the wanted one with the wanted paper, else the other paper, else each sheet on its own. */
export function usableLayout(pages: readonly OutputPage[], wanted: PrintLayout): PrintLayout {
  const paper = canTile(pages, wanted.paper) ? wanted.paper : (Object.keys(TILE_PAPERS) as TilePaper[]).find((p) => canTile(pages, p));
  return paper ? { way: wanted.way, paper } : { way: "real", paper: wanted.paper };
}

/** The pages of the plan, the empty ones included: the most that can come out. */
export function tileCountAtMost(pages: readonly OutputPage[], paper: TilePaper): number {
  return pages.reduce((n, { scene }) => {
    if (fitsOn(scene, paper)) return n + 1;
    const plan = planTiles(scene.width, scene.height, paper);
    return n + plan.columns * plan.rows;
  }, 0);
}

export interface PngPick {
  readonly dpi: PngDpi;
  /** Points of each page. */
  readonly sizes: readonly { readonly width: number; readonly height: number }[];
  /** A page of the choice is too large at this resolution. */
  readonly refused: boolean;
}

export function pngPicks(pages: readonly Pick<OutputPage, "scene">[]): PngPick[] {
  const each = pages.map(({ scene }) => pngChoices(scene.width, scene.height));
  return ([150, 300, 600] as const).map((dpi, i) => ({
    dpi,
    sizes: each.map((c) => ({ width: c[i]!.width, height: c[i]!.height })),
    refused: each.some((c) => c[i]!.refused !== undefined),
  }));
}

/** The resolution that is used: the wanted one, else the finest below it that can be made. Null: none. */
export function usableDpi(picks: readonly PngPick[], wanted: PngDpi): PngDpi | null {
  const fine = picks.filter((p) => !p.refused).map((p) => p.dpi);
  return fine.includes(wanted) ? wanted : (fine.filter((d) => d < wanted).pop() ?? fine[0] ?? null);
}

/**
 * The name a file starts with. With several files each says its sheet, and the page of the sheet when it has several: "Table Sheet 2", "Table Sheet 3-2".
 * `several`: the number of files of this output.
 */
export function outputFileName(drawingName: string, extension: string, page: Pick<OutputPage, "number" | "part" | "parts">, several: boolean, sheetWord: string): string {
  const place = several ? ` ${sheetWord} ${page.number}${page.parts > 1 ? `-${page.part}` : ""}` : "";
  // A long name of the drawing is cut so that the sheet stays in it: no two files of an output have the same name.
  const base = Array.from(sanitizeFileName(drawingName)).slice(0, 80).join("").trimEnd();
  return `${sanitizeFileName(place ? `${base}${place}` : drawingName)}.${extension}`;
}

/** Pictures on the pages (the logo of the title block too); a DXF file has no room for them. */
export const pictureCount = (pages: readonly Pick<OutputPage, "scene">[]): number => pages.reduce((n, p) => n + p.scene.marks.filter((m) => m.kind === "image" && !m.screenOnly).length, 0);

/** Whether a page has a filled view; a DXF file shows its lines alone. */
export const hasShading = (pages: readonly Pick<OutputPage, "scene">[]): boolean => pages.some((p) => p.scene.marks.some((m) => m.kind === "raster" && !m.screenOnly));

/** The lines of one view as the sheet draws them, for the preview of its outline: sharp edges, and on request the hidden (dashed) and the smooth (thin) ones. */
export function outlineStrokes(scene: Pick<SheetScene, "marks">, view: string, show: { readonly hidden: boolean; readonly smooth: boolean }): SceneStroke[] {
  return scene.marks.filter((m): m is SceneStroke => {
    if (m.kind !== "stroke" || m.screenOnly || m.owner.kind !== "line" || m.owner.view !== view) return false;
    if (m.dash && m.dash.length > 0) return show.hidden;
    return m.width > LINE_WIDTHS.thin || show.smooth;
  });
}
