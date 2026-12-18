// The logic of the engine worker, independent of where it runs (a module worker of the browser, a Node worker thread in the tests).
//
// Contract of the module (engine/src/platform/main_wasm.cpp): the default export of halfcube-engine.mjs is an async factory that takes overrides and
// returns the module with _hc_init, _hc_handle, _malloc, _free and HEAPU8. The replies of one _hc_handle call arrive through onEngineMessage before it
// returns.
//
// One trap (integer division by zero, a call through a null pointer, abort) leaves the module in an undefined state. The worker then reports "fatal" once
// and refuses everything after it; the page throws it away and starts a new one.
import { PROTOCOL_VERSION } from "../engine/generated/protocol.ts";
import type { FromWorker, ToWorker } from "./worker-protocol.ts";

export interface EngineModule {
  _hc_init(): number;
  _hc_handle(headerPtr: number, headerBytes: number, payloadPtr: number, payloadBytes: number): void;
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  /** Read it again after every allocation: the view is replaced when the memory grows. */
  HEAPU8: Uint8Array;
}

type Instantiated = (instance: WebAssembly.Instance, module: WebAssembly.Module) => void;

export interface ModuleOverrides {
  onEngineMessage(header: string, payload: ArrayBuffer | null): void;
  print(text: string): void;
  printErr(text: string): void;
  instantiateWasm?(imports: WebAssembly.Imports, done: Instantiated): object;
}

export type ModuleLoader = (moduleUrl: string, overrides: ModuleOverrides) => Promise<EngineModule>;

const importEngine: ModuleLoader = async (moduleUrl, overrides) => {
  const imported = (await import(/* @vite-ignore */ moduleUrl)) as { default?: unknown };
  if (typeof imported.default !== "function") throw new Error("The engine script has no default export (the factory createEngineModule).");
  return (imported.default as (o: ModuleOverrides) => Promise<EngineModule>)(overrides);
};

export interface EngineWorkerCore {
  handle(message: ToWorker): void;
}

function describe(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const head = `${e.name}: ${e.message}`;
  if (!e.stack) return head;
  return e.stack.startsWith(head) ? e.stack : `${head}\n${e.stack}`;
}

export function createEngineWorkerCore(post: (message: FromWorker, transfer?: Transferable[]) => void, load: ModuleLoader = importEngine): EngineWorkerCore {
  const encoder = new TextEncoder();
  let engine: EngineModule | null = null;
  let dead = false;

  const fatal = (message: string) => {
    dead = true;
    post({ kind: "fatal", message });
  };

  async function init({ moduleUrl, module }: Extract<ToWorker, { kind: "init" }>): Promise<void> {
    try {
      // The factory never settles when the instantiation it leaves to us fails, so that failure ends the wait here.
      const loaded = await new Promise<EngineModule>((resolve, reject) => {
        load(moduleUrl, {
          onEngineMessage: (header, payload) => post({ kind: "msg", header, payload }, payload ? [payload] : []),
          print: (text) => post({ kind: "log", text }),
          printErr: (text) => post({ kind: "log", text }),
          ...(module
            ? {
                instantiateWasm: (imports: WebAssembly.Imports, done: Instantiated) => {
                  WebAssembly.instantiate(module, imports).then((instance) => done(instance, module), reject);
                  return {};
                },
              }
            : {}),
        }).then(resolve, reject);
      });
      const version = loaded._hc_init();
      if (version !== PROTOCOL_VERSION) {
        fatal(`The engine speaks protocol version ${version}, this page expects ${PROTOCOL_VERSION}: the files come from different builds. Reload the page.`);
        return;
      }
      engine = loaded;
    } catch (e) {
      fatal(`The WebAssembly engine could not be started from ${moduleUrl}: ${describe(e)}`);
      return;
    }
    post({ kind: "ready" });
  }

  function run(message: Extract<ToWorker, { kind: "msg" }>): void {
    if (dead) return;
    const loaded = engine;
    if (!loaded) {
      fatal("A command reached the WebAssembly engine before it was ready.");
      return;
    }
    const header = encoder.encode(message.header);
    const payload = message.payload ? new Uint8Array(message.payload) : null;
    const place = (bytes: Uint8Array, what: string): number => {
      // An address beyond 2 GB comes back as a negative number.
      const pointer = loaded._malloc(Math.max(bytes.byteLength, 1)) >>> 0;
      if (pointer === 0) throw new Error(`Out of memory: ${bytes.byteLength} bytes for ${what}.`);
      loaded.HEAPU8.set(bytes, pointer);
      return pointer;
    };
    try {
      const headerPtr = place(header, "a message header");
      const payloadPtr = payload && payload.byteLength > 0 ? place(payload, "a message payload") : 0;
      loaded._hc_handle(headerPtr, header.byteLength, payloadPtr, payload?.byteLength ?? 0);
      loaded._free(headerPtr);
      if (payloadPtr) loaded._free(payloadPtr);
    } catch (e) {
      // A trap or an abort escapes every catch of the engine and ends up here. A C++ exception does only when it came before the command's own work:
      // the message itself found no room in the memory.
      const cause = e instanceof Error ? describe(e) : `A message of ${header.byteLength + (payload?.byteLength ?? 0)} bytes could not be taken in (${String(e)}).`;
      fatal(`The WebAssembly engine crashed: ${cause}\nMemory in use: ${Math.round(loaded.HEAPU8.byteLength / 2 ** 20)} MB`);
    }
  }

  return {
    handle(message) {
      if (message.kind === "init") void init(message);
      else run(message);
    },
  };
}
