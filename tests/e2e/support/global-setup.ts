// Playwright globalSetup: builds the bundles the Electron program runs from (UI, harness page, main process) into
// _build/e2e before the first test. HALFCUBE_E2E_SKIP_BUILD=1 reuses the bundles of an earlier run.
//
// Then the engine is started once on its own. After a restart of the PC, and after every build of the engine, Windows checks its files before
// the first start, which can take longer than a test may (43 s measured). That belongs to the PC and not to the test that happens to
// be the first; its time is printed. What the program does while it waits for such a start is tested by slow-start.spec.ts.
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { PROTOCOL_ID, PROTOCOL_VERSION } from "../../../app/src/engine/generated/protocol.ts";
import { ENGINE_START_LIMIT_MS } from "../../../app/src/engine/bridge.ts";
import { engineExecutable } from "./electron-app.ts";
import { prepare } from "./prepare.ts";

async function startEngineOnce(): Promise<void> {
  const exe = engineExecutable();
  const launcher = join(dirname(exe), "halfcube-engine-sandbox.exe");
  const transport = new NativeTransport({ exe, ...(existsSync(launcher) ? { launcher: { exe: launcher, args: [] } } : {}) });
  const begin = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const answered = new Promise<void>((resolve, reject) => {
      transport.onMessage = () => resolve();
      transport.onExit = (info) => reject(new Error(`The engine ended before the first test: ${info.message}\n${info.diagnostics ?? ""}`));
      timer = setTimeout(() => reject(new Error(`The engine did not answer within ${ENGINE_START_LIMIT_MS / 1000} s before the first test. ${transport.diagnostics}`)), ENGINE_START_LIMIT_MS);
    });
    await transport.start();
    transport.send(JSON.stringify({ type: "hello", id: 1, protocol: PROTOCOL_VERSION, protocolId: PROTOCOL_ID, client: "e2e" }));
    await answered;
    console.log(`[e2e] first engine start: ${Math.round(performance.now() - begin)} ms`);
  } finally {
    clearTimeout(timer);
    transport.kill();
  }
}

export default async function globalSetup(): Promise<void> {
  if (process.env.HALFCUBE_E2E_SKIP_BUILD !== "1") await prepare();
  await startEngineOnce();
}
