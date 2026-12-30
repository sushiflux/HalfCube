// Paints the PNG of a sheet beside the page, so that the window stays free while millions of points are made.
import type { PdfInput, ShadePicture } from "../types.ts";
import { PdfError, sheetShapes, type ShapeOptions, type SheetArtInput } from "../svg/shapes.ts";
import { paintSheetPng, PngRefused, type PaintEnv, type PngDpi } from "./raster.ts";
import { PngTooLarge } from "./encode.ts";

/** A SheetArtInput without its functions: the pictures and fillings the sheet names are handed over with it. */
export interface PngRequest {
  readonly scene: PdfInput["scene"];
  readonly fonts: PdfInput["fonts"];
  readonly pictures: ReadonlyMap<string, Uint8Array>;
  readonly shades?: ReadonlyMap<string, ShadePicture>;
  readonly dpi: PngDpi;
  readonly options: ShapeOptions;
}

export interface SheetPng {
  readonly bytes: Uint8Array;
  readonly missingSigns: readonly string[];
  readonly missingPictures: readonly string[];
}

export type PngFailure = "pending" | "badScene" | "refused" | "tooLarge" | "failed";

export type PngAnswer =
  | { readonly kind: "progress"; readonly done: number; readonly total: number }
  | { readonly kind: "done"; readonly result: SheetPng }
  | { readonly kind: "error"; readonly code: PngFailure; readonly error: string };

const canvasEnv: PaintEnv<Path2D, ImageBitmap> = {
  canvas(width, height) {
    const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("No canvas to paint on.");
    context.imageSmoothingQuality = "high";
    return context;
  },
  path: (d) => new Path2D(d),
  picture: (image) => createImageBitmap(new Blob([image.bytes.slice()], { type: `image/${image.type}` })),
};

export async function makeSheetPng(request: PngRequest, env: PaintEnv<Path2D, ImageBitmap> = canvasEnv, onProgress?: (done: number, total: number) => void): Promise<SheetPng> {
  const input: SheetArtInput = { scene: request.scene, fonts: request.fonts, picture: (checksum) => request.pictures.get(checksum), shade: (key) => request.shades?.get(key) };
  const art = sheetShapes(input, request.options);
  const bytes = await paintSheetPng(art, request.dpi, env, onProgress ? { onProgress } : {});
  return { bytes, missingSigns: art.missingSigns, missingPictures: art.missingPictures };
}

const failureOf = (error: unknown): PngFailure => (error instanceof PdfError ? error.code : error instanceof PngRefused ? "refused" : error instanceof PngTooLarge ? "tooLarge" : "failed");

const scope = globalThis as unknown as {
  addEventListener?(type: "message", listener: (event: MessageEvent<PngRequest>) => void): void;
  postMessage(message: PngAnswer, transfer?: Transferable[]): void;
  document?: unknown;
};

// Only in a worker: tests import makeSheetPng without one.
if (scope.document === undefined) {
  scope.addEventListener?.("message", ({ data }) => {
    makeSheetPng(data, canvasEnv, (done, total) => scope.postMessage({ kind: "progress", done, total })).then(
      (result) => scope.postMessage({ kind: "done", result }, [result.bytes.buffer as ArrayBuffer]),
      (error: unknown) => scope.postMessage({ kind: "error", code: failureOf(error), error: error instanceof Error ? error.message : String(error) }),
    );
  });
}
