// Downloads and compiles the engine, with the share that has really arrived as the first step of the loading screen. The size of the file is known from the
// build: the length a server announces is the compressed one, while the page counts the bytes after unpacking.
import type { StartStep } from "../platform-limits.ts";
import type { LoadingStep } from "../ui/loading/types.ts";
import { demoText } from "./texts.ts";

/** The download's share of the progress line, against one for each step of the engine's start. */
const WEIGHT = 9;

export interface EngineDownload extends StartStep {
  load(): Promise<WebAssembly.Module>;
}

export function createEngineDownload(wasmUrl: string, wasmBytes: number, fetcher: (url: string) => Promise<Response> = (url) => fetch(url)): EngineDownload {
  const listeners = new Set<() => void>();
  let module: Promise<WebAssembly.Module> | null = null;
  let state: LoadingStep["state"] = "pending";
  let percent = 0;
  let step: LoadingStep | null = null;

  const show = (next: LoadingStep["state"], nextPercent: number) => {
    if (next === state && nextPercent === percent) return;
    state = next;
    percent = nextPercent;
    step = null;
    for (const listener of [...listeners]) listener();
  };

  const run = async (): Promise<WebAssembly.Module> => {
    show("active", 0);
    const response = await fetcher(wasmUrl).catch((e: unknown) => {
      throw new Error(`The engine could not be downloaded from ${wasmUrl}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!response.ok || !response.body) throw new Error(`The engine could not be downloaded from ${wasmUrl}: the server answered ${response.status} ${response.statusText}.`);
    let arrived = 0;
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          arrived += chunk.byteLength;
          show("active", Math.min(100, Math.floor((arrived / wasmBytes) * 100)));
          controller.enqueue(chunk);
        },
      }),
    );
    const compiled = await WebAssembly.compileStreaming(new Response(counted, { headers: { "Content-Type": "application/wasm" } }));
    show("done", 100);
    return compiled;
  };

  return {
    load() {
      module ??= run().catch((e: unknown) => {
        // The next try downloads again.
        module = null;
        show("failed", percent);
        throw e;
      });
      return module;
    },
    get() {
      step ??= {
        id: "download",
        label: demoText(state === "done" ? "downloadDone" : "downloadActive"),
        state,
        weight: WEIGHT,
        ...(state === "active" ? { fraction: percent / 100, detail: `${percent} %` } : {}),
      };
      return step;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
