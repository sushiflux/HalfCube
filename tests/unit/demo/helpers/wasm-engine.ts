// The demo's engine in Node: the real host, worker logic and WebAssembly module behind the program's own client.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker, type Transferable as NodeTransferable } from "node:worker_threads";
import { BrowserEngineHost, type EngineHostOptions, type WorkerPort } from "../../../../app/src/demo/engine-host.ts";
import type { FromWorker } from "../../../../app/src/demo/worker-protocol.ts";
import type { EngineBridge } from "../../../../app/src/engine/bridge.ts";
import { EngineClient } from "../../../../app/src/engine/client.ts";
import type { ExitInfo } from "../../../../app/src/engine/transport.ts";
import { DesktopTransport } from "../../../../app/src/engine/transports/desktop-transport.ts";
import { repoRoot } from "../../../../config/build-info.ts";
import { commandProblems, engineMessageProblems } from "../../engine/helpers/schema.ts";
import type { TestEngine } from "../../engine/helpers/harness.ts";

const build = (name: string): string => join(repoRoot, "engine", "_build", name, "halfcube-engine.mjs");
/** The engine the demo ships, and the same one with the commands that crash and hang it. */
export const demoEngine = build("wasm-demo");
export const demoTestingEngine = build("wasm-demo-testing");
export const skipUnless = (path: string): string | false => (existsSync(path) ? false : `demo engine missing (${path})`);

export function nodeWorker(): WorkerPort {
  const worker = new Worker(new URL("./node-worker-entry.ts", import.meta.url));
  const port: WorkerPort = {
    postMessage: (message, transfer = []) => worker.postMessage(message, transfer as unknown as NodeTransferable[]),
    onmessage: null,
    onerror: null,
    terminate: () => void worker.terminate(),
  };
  worker.on("message", (data: FromWorker) => port.onmessage?.(data));
  worker.on("error", (e) => port.onerror?.(e instanceof Error ? e : new Error(String(e))));
  return port;
}

export async function startDemoEngine(path: string, options: Partial<EngineHostOptions> = {}): Promise<TestEngine> {
  const ports = new Map<number, MessagePort>();
  const host = new BrowserEngineHost({
    moduleUrl: pathToFileURL(path).href,
    loadModule: () => Promise.resolve(null),
    createWorker: nodeWorker,
    deliver: (generation, port) => ports.set(generation, port),
    ...options,
  });
  const bridge: EngineBridge = { startEngine: () => host.start() };
  const schemaErrors: string[] = [];
  const exits: ExitInfo[] = [];
  const transports: DesktopTransport[] = [];
  const client = new EngineClient({
    clientName: "demo-tests",
    createTransport: () => {
      const transport = new DesktopTransport(bridge, (generation) => Promise.resolve(ports.get(generation)!));
      const send = transport.send.bind(transport);
      transport.send = (header, payload) => {
        const problems = commandProblems(JSON.parse(header));
        if (problems.length > 0) schemaErrors.push(`command ${header.slice(0, 200)}: ${problems.join("; ")}`);
        send(header, payload);
      };
      transports.push(transport);
      return transport;
    },
    onMessage: (m) => {
      const problems = engineMessageProblems(m);
      if (problems.length > 0) schemaErrors.push(`${m.type}: ${problems.join("; ")}`);
    },
    onExit: (info) => exits.push(info),
  });
  await client.start();
  return { client, transports, schemaErrors, exits, unsolicited: [], unchecked: (fn) => fn() };
}
