// The files of the output window, made from calculated pages: PDF, DXF, SVG and PNG, and the pages for the printer. Nothing here shows anything.
import geistUrl from "../../../../assets/fonts/Geist-Variable.woff2?url";
import { writePdfInWorker } from "../../../../drawing/pdf/job.ts";
import type { SheetPdf } from "../../../../drawing/pdf/write.ts";
import { writePngInWorker } from "../../../../drawing/png/job.ts";
import type { PngDpi } from "../../../../drawing/png/raster.ts";
import { writeSheetSvg, type SheetSvg } from "../../../../drawing/svg/write.ts";
import { sheetHatches } from "../../../../drawing/dxf/sheet/hatch.ts";
import { writeSheetDxf, type SheetDxfResult } from "../../../../drawing/dxf/sheet/write.ts";
import { reduceSheet } from "../../../../drawing/reduce.ts";
import { tileSheet } from "../../../../drawing/tiles.ts";
import type { PdfInput, SheetScene } from "../../../../drawing/types.ts";
import { fitsOn, shadeOf, type OutputPage, type PrintLayout } from "./output-model.ts";

export type Picture = (checksum: string) => Uint8Array | undefined;
/** The filled picture of a view by its key. */
export type Shade = NonNullable<PdfInput["shade"]>;

let fontBytes: Promise<Uint8Array> | null = null;
const loadFont = (): Promise<Uint8Array> => {
  fontBytes ??= fetch(geistUrl)
    .then(async (answer) => {
      if (!answer.ok) throw new Error(`The font file could not be read (HTTP ${answer.status}).`);
      return new Uint8Array(await answer.arrayBuffer());
    })
    .catch((error: unknown) => {
      fontBytes = null;
      throw error;
    });
  return fontBytes;
};

const loadFonts = async (): Promise<PdfInput["fonts"]> => {
  const bytes = await loadFont();
  return { regular: bytes, bold: bytes };
};

export class Stopped extends Error {
  constructor() {
    super("cancelled");
    this.name = "Stopped";
  }
}

export const stopIf = (signal: AbortSignal): void => {
  if (signal.aborted) throw new Stopped();
};

/** A turn of the event loop, so that the window can draw the progress and hear the stop button. */
export const breathe = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

export interface PdfJob {
  readonly scenes: readonly SheetScene[];
  readonly title: string;
  readonly author?: string | undefined;
  readonly picture: Picture;
  readonly shade: Shade;
  readonly language: string;
}

export async function makePdf(job: PdfJob, signal: AbortSignal): Promise<SheetPdf> {
  const fonts = await loadFonts();
  stopIf(signal);
  const [first, ...rest] = job.scenes;
  if (!first) throw new Error("No page.");
  let worker: Worker | null = null;
  // The writer listens for errors of its worker: this ends its wait, and it then ends the worker itself.
  const stop = (): void => void worker?.dispatchEvent(new ErrorEvent("error", { message: "cancelled" }));
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await writePdfInWorker(
      { scene: first, title: job.title, ...(job.author ? { author: job.author } : {}), fonts, picture: job.picture, shade: job.shade },
      { language: job.language, furtherSheets: rest },
      () => {
        if (typeof Worker === "undefined") return null;
        worker = new Worker(new URL("../../../../drawing/pdf/pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" });
        return worker;
      },
    );
  } catch (error) {
    stopIf(signal);
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

export async function makeSvg(scene: SheetScene, picture: Picture, shade: Shade): Promise<SheetSvg> {
  return writeSheetSvg({ scene, fonts: await loadFonts(), picture, shade });
}

export async function makePng(scene: SheetScene, picture: Picture, shade: Shade, dpi: PngDpi, signal: AbortSignal, onProgress: (done: number, total: number) => void) {
  const fonts = await loadFonts();
  return writePngInWorker({ scene, fonts, picture, shade }, dpi, { signal, onProgress });
}

export function makeDxf(page: OutputPage, plain: boolean): SheetDxfResult {
  const { input, scene } = page;
  return writeSheetDxf(scene, { hatches: sheetHatches(input, scene), format: input.format, plain });
}

/**
 * The pages for the printer: each sheet on its own paper, shared out in true size over small pages, or reduced onto one of them. A sheet that is not larger than the
 * small paper stays as it is. `note`: what a reduced page says about itself, for a whole percent.
 */
export function printPages(pages: readonly OutputPage[], layout: PrintLayout, note: (percent: number) => string): SheetScene[] {
  return pages.flatMap((page) => {
    const { scene, input } = page;
    if (layout.way === "real" || fitsOn(scene, layout.paper)) return [scene];
    return layout.way === "tiled" ? tileSheet(scene, layout.paper, input.measure, shadeOf([page])).pages : [reduceSheet(scene, layout.paper, note, input.measure)];
  });
}
