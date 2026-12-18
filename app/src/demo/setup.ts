// Makes the demo's small bridge and its limits known. main.tsx imports this file first: the settings, the language and the theme read the bridge while their
// modules load.
import { engineBytes, engineModuleUrl, engineWasmUrl } from "virtual:demo-engine";
import type { EnginePortEnvelope } from "../engine/bridge.ts";
import type { DesktopBridge } from "../platform.ts";
import { setPlatformLimits } from "../platform-limits.ts";
import { createEngineDownload } from "./engine-download.ts";
import { BrowserEngineHost, type WorkerPort } from "./engine-host.ts";
import { createDemoFiles, createExampleQuestion } from "./files.ts";
import { demoLimits } from "./limits.ts";
import { createDemoSettings, handedOverChoices } from "./settings.ts";
import type { FromWorker } from "./worker-protocol.ts";

export const exampleQuestion = createExampleQuestion();

const here = (path: string): string => new URL(path, document.baseURI).href;
const download = createEngineDownload(here(engineWasmUrl), engineBytes);

function createWorker(): WorkerPort {
  const worker = new Worker(new URL("./engine-worker.ts", import.meta.url), { type: "module" });
  const port: WorkerPort = { postMessage: (message, transfer = []) => worker.postMessage(message, transfer), onmessage: null, onerror: null, terminate: () => worker.terminate() };
  worker.onmessage = (event: MessageEvent<FromWorker>) => port.onmessage?.(event.data);
  worker.onerror = (event) => port.onerror?.(new Error(event.message || "the browser gave no reason"));
  return port;
}

const host = new BrowserEngineHost({
  moduleUrl: here(engineModuleUrl),
  loadModule: () => download.load(),
  createWorker,
  deliver: (generation, port) => {
    const envelope: EnginePortEnvelope = { halfcube: "engine-port", generation };
    window.postMessage(envelope, window.location.origin, [port]);
  },
});

// What is missing here (updates, export, printing, tables, saved steps, panel windows) the program treats as not available.
const bridge: Pick<DesktopBridge, "kind" | "os" | "versions" | "setupChoices" | "startEngine" | "openExternal" | "files" | "settings"> = {
  kind: "browser",
  os: "browser",
  versions: { electron: "", chrome: "", node: "" },
  setupChoices: null,
  startEngine: () => host.start(),
  openExternal: (url) => {
    window.open(url, "_blank", "noopener,noreferrer");
    return Promise.resolve({ ok: true });
  },
  files: createDemoFiles(exampleQuestion),
  settings: createDemoSettings(undefined, handedOverChoices(location.search)),
};
window.desktopBridge = bridge as DesktopBridge;
setPlatformLimits(demoLimits(download));
