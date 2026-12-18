// The engine files of the demo build (vite.demo.config.ts), as addresses relative to the page.
declare module "virtual:demo-engine" {
  export const engineModuleUrl: string;
  export const engineWasmUrl: string;
  /** Size of the .wasm file, unpacked. */
  export const engineBytes: number;
}
