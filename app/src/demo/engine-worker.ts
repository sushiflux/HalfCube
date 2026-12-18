// The engine worker of the demo: the computing runs here, so the window keeps moving while it does.
import { createEngineWorkerCore } from "./engine-worker-core.ts";
import type { ToWorker } from "./worker-protocol.ts";

// The compiler settings of the interface know the window, not the scope of a worker.
const scope = self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void; onmessage: ((event: MessageEvent<ToWorker>) => void) | null };
const core = createEngineWorkerCore((message, transfer = []) => scope.postMessage(message, transfer));
scope.onmessage = (event) => core.handle(event.data);
