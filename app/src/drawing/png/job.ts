// The way the page asks for the PNG of a sheet: in a worker of its own, which is ended when it is done, cancelled or takes too long.
import type { PdfInput } from "../types.ts";
import type { ShapeOptions } from "../svg/shapes.ts";
import type { PngAnswer, PngFailure, PngRequest, SheetPng } from "./png.worker.ts";
import type { PngDpi } from "./raster.ts";
import { shadesOf } from "./filling.ts";

export type { SheetPng, PngFailure };

/** A sheet of the largest picture takes well under a minute; on a slow computer it may be many times as long. */
export const PNG_TIMEOUT_MS = 600_000;

export class PngFailed extends Error {
  /** "cancelled": the caller's signal. */
  readonly code: PngFailure | "cancelled";

  constructor(code: PngFailed["code"], message: string) {
    super(message);
    this.name = "PngFailed";
    this.code = code;
  }
}

export interface PngJobOptions extends ShapeOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void;
  readonly start?: () => Worker;
  readonly timeout?: number;
}

const startWorker = (): Worker => new Worker(new URL("./png.worker.ts", import.meta.url), { type: "module", name: "png" });

export async function writePngInWorker(input: Pick<PdfInput, "scene" | "fonts" | "picture" | "shade">, dpi: PngDpi, options: PngJobOptions = {}): Promise<SheetPng> {
  const { signal, onProgress, start = startWorker, timeout = PNG_TIMEOUT_MS, ...shape } = options;
  if (signal?.aborted) throw new PngFailed("cancelled", "cancelled");
  const pictures = new Map<string, Uint8Array>();
  for (const mark of input.scene.marks) {
    if (mark.kind !== "image" || mark.screenOnly) continue;
    const bytes = input.picture(mark.picture.checksum);
    if (bytes) pictures.set(mark.picture.checksum, bytes);
  }
  const worker = start();
  let clock: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<SheetPng>((resolve, reject) => {
      clock = setTimeout(() => reject(new PngFailed("failed", `The picture was not made within ${timeout / 1000} seconds.`)), timeout);
      abort = () => reject(new PngFailed("cancelled", "cancelled"));
      signal?.addEventListener("abort", abort);
      worker.addEventListener("message", ({ data }: MessageEvent<PngAnswer>) => {
        if (data.kind === "progress") onProgress?.(data.done, data.total);
        else if (data.kind === "done") resolve(data.result);
        else reject(new PngFailed(data.code, data.error));
      });
      worker.addEventListener("error", (event) => reject(new PngFailed("failed", event.message || "The picture maker broke off.")));
      worker.addEventListener("messageerror", () => reject(new PngFailed("failed", "The answer of the picture maker cannot be read.")));
      const request: PngRequest = { scene: input.scene, fonts: input.fonts, pictures, shades: shadesOf([input.scene], input.shade), dpi, options: shape };
      // Copied, not handed over: the page goes on using its fonts, pictures and scene.
      worker.postMessage(request);
    });
  } finally {
    clearTimeout(clock);
    if (abort) signal?.removeEventListener("abort", abort);
    worker.terminate();
  }
}
