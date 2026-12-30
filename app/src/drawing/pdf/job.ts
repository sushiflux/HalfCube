// The way the page asks for a PDF: in a worker of its own, which is ended when it is done (and with it the memory it took) or when it takes too long.
import { shadesOf } from "../png/filling.ts";
import type { PdfInput, SheetScene } from "../types.ts";
import type { PdfAnswer, PdfRequest } from "./pdf.worker.ts";
import { PdfError, writeSheetPdf, type PdfOptions, type SheetPdf } from "./write.ts";

/** A sheet of 100 000 lines takes a few seconds; on a slow computer it may be ten times as long. */
export const PDF_TIMEOUT_MS = 120_000;

function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" });
}

/** The pictures the sheets name, as far as they are there. */
function picturesOf(input: PdfInput, scenes: readonly SheetScene[]): Map<string, Uint8Array> {
  const pictures = new Map<string, Uint8Array>();
  for (const { marks } of scenes) {
    for (const mark of marks) {
      if (mark.kind !== "image" || mark.screenOnly) continue;
      const bytes = input.picture(mark.picture.checksum);
      if (bytes) pictures.set(mark.picture.checksum, bytes);
    }
  }
  return pictures;
}

/** Rejects with a PdfError when the sheet cannot be written. The language of the file is that of the page unless the options name one. */
export async function writePdfInWorker(input: PdfInput, options: PdfOptions = {}, start: () => Worker | null = startWorker, timeout = PDF_TIMEOUT_MS): Promise<SheetPdf> {
  const chosen: PdfOptions = { ...options, language: options.language ?? (typeof document === "undefined" ? undefined : document.documentElement.lang) };
  const worker = start();
  if (!worker) return writeSheetPdf(input, chosen);
  let clock: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<SheetPdf>((resolve, reject) => {
      clock = setTimeout(() => reject(new Error(`The PDF was not written within ${timeout / 1000} seconds.`)), timeout);
      worker.addEventListener("message", ({ data }: MessageEvent<PdfAnswer>) => {
        if (data.ok) resolve(data.result);
        else reject(data.code ? new PdfError(data.code, data.error) : new Error(data.error));
      });
      worker.addEventListener("error", (event) => reject(new Error(event.message || "The PDF writer broke off.")));
      worker.addEventListener("messageerror", () => reject(new Error("The answer of the PDF writer cannot be read.")));
      const { scene, title, author, fonts } = input;
      const scenes = [scene, ...(chosen.furtherSheets ?? [])];
      const request: PdfRequest = { input: { scene, title, author, fonts }, pictures: picturesOf(input, scenes), shades: shadesOf(scenes, input.shade), options: chosen };
      // Copied, not handed over: the page goes on using its fonts, pictures and scene.
      worker.postMessage(request);
    });
  } finally {
    clearTimeout(clock);
    worker.terminate();
  }
}
