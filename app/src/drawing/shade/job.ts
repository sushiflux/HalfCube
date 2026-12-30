// The way the page asks for the filling of a view: in a worker of its own, which is ended when it is done or no longer wanted, and with it the memory it took.
import type { ShadePicture, ShadeRequest } from "../types.ts";
import { shadePicture, ShadeRefused } from "./raster.ts";
import type { ShadeReply } from "./shade.worker.ts";

function startWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./shade.worker.ts", import.meta.url), { type: "module", name: "shade" });
}

/** Rejects with the signal's reason when it is aborted, else with a ShadeRefused. The arrays of the request are handed over and are empty afterwards. */
export async function shadeInWorker(request: ShadeRequest, signal: AbortSignal, start: () => Worker | null = startWorker): Promise<ShadePicture> {
  signal.throwIfAborted();
  const worker = start();
  // Without workers (tests in Node) there is no window that could stand still.
  if (!worker) return shadePicture(request);
  let abort: (() => void) | undefined;
  try {
    return await new Promise<ShadePicture>((resolve, reject) => {
      abort = () => reject(signal.reason as Error);
      signal.addEventListener("abort", abort);
      worker.addEventListener("message", ({ data }: MessageEvent<ShadeReply>) => {
        if (data.ok) resolve(data.picture);
        else reject(new ShadeRefused(data.reason, data.error));
      });
      worker.addEventListener("error", (event) => reject(new ShadeRefused("failed", event.message || "The filling broke off.")));
      worker.addEventListener("messageerror", () => reject(new ShadeRefused("failed", "The answer of the filling cannot be read.")));
      const buffers = new Set<ArrayBuffer>();
      for (const { mesh } of request.bodies) for (const array of [mesh.positions, mesh.normals, mesh.indices, mesh.triangleFace]) buffers.add(array.buffer as ArrayBuffer);
      worker.postMessage(request, [...buffers]);
    });
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    worker.terminate();
  }
}
