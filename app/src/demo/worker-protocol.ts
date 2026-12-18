// Messages between the demo page (engine-host.ts) and the engine worker. Types only.

/** Page -> worker. */
export type ToWorker =
  /**
   * Create the engine: the address of halfcube-engine.mjs and its compiled WebAssembly module (the page has downloaded and compiled it, so a restart
   * does not load it again). Without a module the script finds its .wasm file by itself (the tests).
   */
  | { kind: "init"; moduleUrl: string; module: WebAssembly.Module | null }
  /** One engine command; the payload (if any) is transferred. */
  | { kind: "msg"; header: string; payload: ArrayBuffer | null };

/** Worker -> page. */
export type FromWorker =
  | { kind: "ready" }
  | { kind: "msg"; header: string; payload: ArrayBuffer | null }
  /** The module could not be loaded or trapped; its state is undefined, the worker must be thrown away. */
  | { kind: "fatal"; message: string }
  | { kind: "log"; text: string };
