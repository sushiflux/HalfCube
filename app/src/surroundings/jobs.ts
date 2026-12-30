// Has pictures of surroundings read in a worker of their own, one for each file: it is ended when it is done, and with it all the memory it took, and it is ended when
// a file keeps it busy for too long.
import { openSurroundings, prepareSurroundings, type PrepareResult, type SurroundingsPixels } from "./prepare.ts";
import { damaged, LIGHT_PICTURE_CODES, LightPictureError } from "./problem.ts";
import type { SurroundingsAnswer, SurroundingsRequest } from "./surroundings.worker.ts";

/** The largest files take a few seconds; on a slow computer it may be ten times as long. */
export const READ_TIMEOUT_MS = 120_000;

export interface SurroundingsJobs {
  /** The bytes are given away: they cannot be used afterwards. */
  prepare(file: Uint8Array): Promise<PrepareResult>;
  /** Rejects when the file is none the program wrote. */
  open(file: Uint8Array): Promise<SurroundingsPixels>;
}

function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./surroundings.worker.ts", import.meta.url), { type: "module", name: "surroundings" });
}

export function surroundingsJobs(start: () => Worker | null = startWorker, timeout = READ_TIMEOUT_MS): SurroundingsJobs {
  const ask = async <T>(request: SurroundingsRequest, here: () => Promise<T>): Promise<T> => {
    const worker = start();
    if (!worker) return here();
    let clock: ReturnType<typeof setTimeout> | undefined, block: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<T>((resolve, reject) => {
        clock = setTimeout(() => reject(new Error(`Not read within ${timeout / 1000} seconds.`)), timeout);
        worker.addEventListener("message", ({ data }: MessageEvent<SurroundingsAnswer>) => {
          clearTimeout(block);
          if ("beat" in data) {
            if (data.beat !== null) block = setTimeout(() => reject(damaged("A block of the file cannot be unpacked.")), data.beat);
          } else if (data.ok) resolve(data.result as T);
          else reject(new Error(data.error));
        });
        worker.addEventListener("error", (event) => reject(new Error(event.message || "The reader broke off.")));
        worker.addEventListener("messageerror", () => reject(new Error("The answer of the reader cannot be read.")));
        worker.postMessage(request, [request.file.buffer as ArrayBuffer]);
      });
    } finally {
      clearTimeout(clock);
      clearTimeout(block);
      worker.terminate();
    }
  };
  return {
    async prepare(file) {
      // Something of the page may still use the buffer the bytes lie in.
      const own = file.byteLength === file.buffer.byteLength && file.buffer instanceof ArrayBuffer ? file : file.slice();
      try {
        return await ask({ kind: "prepare", file: own }, () => prepareSurroundings(own));
      } catch (error) {
        if (error instanceof LightPictureError) return { ok: false, problem: error.problem };
        return { ok: false, problem: { code: LIGHT_PICTURE_CODES.failed, detail: error instanceof Error ? error.message : String(error) } };
      }
    },
    open(file) {
      const own = file.slice();
      return ask({ kind: "open", file: own }, () => openSurroundings(own));
    },
  };
}
