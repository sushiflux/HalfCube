// Downloads and compiles the engine, with the share that has really arrived as the first step of the loading screen. Neither may wait for ever: a line
// that stands still and a browser that does not get done end the try with an error, and the visitor can try again. The size of the file is known from the
// build: the length a server announces is the compressed one, while the page counts the bytes after unpacking.
import { EngineStalledError } from "../engine/errors.ts";
import type { StartStep } from "../platform-limits.ts";
import type { LoadingStep } from "../ui/loading/types.ts";
import { demoText } from "./texts.ts";

/** The download's share of the progress line, against one for each step of the engine's start. */
const WEIGHT = 9;

/** So long a download may stand still. There is no limit for all of it: a slow line gets done as long as something arrives. */
const STILL_MS = 45_000;
/** So long the browser may work on what has arrived. It takes seconds, on a weak computer perhaps a minute. */
const COMPILE_MS = 180_000;

export interface EngineDownload extends StartStep {
  load(): Promise<WebAssembly.Module>;
}

export function createEngineDownload(wasmUrl: string, wasmBytes: number, fetcher: (url: string, signal: AbortSignal) => Promise<Response> = (url, signal) => fetch(url, { signal })): EngineDownload {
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
    const request = new AbortController();
    let arrived = 0, answered = false, timer: ReturnType<typeof setTimeout> | undefined;
    let giveUp: (error: Error) => void = () => undefined;
    const stalled = new Promise<never>((_resolve, reject) => (giveUp = reject));
    /** Waits anew, for the server or for the browser. */
    const waitFor = (stage: "download" | "compile"): void => {
      clearTimeout(timer);
      timer = setTimeout(
        () => {
          const size = arrived < wasmBytes ? `${arrived} of ${wasmBytes} bytes` : `${arrived} bytes`;
          const message =
            stage === "compile"
              ? `The browser did not finish compiling the engine within ${COMPILE_MS / 1000} s (${wasmUrl}, ${size}).`
              : `The engine could not be downloaded from ${wasmUrl}: ${answered ? `no new data for ${STILL_MS / 1000} s, after ${size}` : `the server gave no answer for ${STILL_MS / 1000} s`}.`;
          giveUp(new EngineStalledError(message, stage));
        },
        stage === "compile" ? COMPILE_MS : STILL_MS,
      );
    };

    const work = async (): Promise<WebAssembly.Module> => {
      waitFor("download");
      const response = await fetcher(wasmUrl, request.signal).catch((e: unknown) => {
        throw new Error(`The engine could not be downloaded from ${wasmUrl}: ${e instanceof Error ? e.message : String(e)}`);
      });
      if (!response.ok || !response.body) throw new Error(`The engine could not be downloaded from ${wasmUrl}: the server answered ${response.status} ${response.statusText}.`);
      answered = true;
      const reader = response.body.getReader();
      const counted = new ReadableStream<Uint8Array<ArrayBuffer>>({
        // Asked for when the browser has worked through what it has: only while this waits for the line it is the line that stands still.
        async pull(controller) {
          waitFor("download");
          const { done, value } = await reader.read();
          if (request.signal.aborted) return;
          waitFor("compile");
          if (done) return controller.close();
          arrived += value.byteLength;
          show("active", Math.min(100, Math.floor((arrived / wasmBytes) * 100)));
          controller.enqueue(value);
        },
      });
      return WebAssembly.compileStreaming(new Response(counted, { headers: { "Content-Type": "application/wasm" } }));
    };

    try {
      const compiled = await Promise.race([work(), stalled]);
      show("done", 100);
      return compiled;
    } catch (e) {
      // Nothing of this try goes on beside the next one.
      request.abort();
      throw e;
    } finally {
      clearTimeout(timer);
    }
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
