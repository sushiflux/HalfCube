// A Node worker thread that runs the demo's engine worker logic in place of the browser's module worker, so the tests load the real WebAssembly module
// through the real code. Node strips the types of this file itself.
import { parentPort, type Transferable as NodeTransferable } from "node:worker_threads";
import { createEngineWorkerCore } from "../../../../app/src/demo/engine-worker-core.ts";
import type { ToWorker } from "../../../../app/src/demo/worker-protocol.ts";

const port = parentPort;
if (!port) throw new Error("This file must run as a worker thread.");
const core = createEngineWorkerCore((message, transfer = []) => port.postMessage(message, transfer as unknown as NodeTransferable[]));
port.on("message", (message: ToWorker) => core.handle(message));
