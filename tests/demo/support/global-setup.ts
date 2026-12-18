// Builds the demo into _build/demo-e2e/site with the engine that has the test commands and serves it. HALFCUBE_DEMO_SKIP_BUILD=1 uses the page of an
// earlier run; HALFCUBE_DEMO_SITE takes a finished folder (for example _build/demo).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import { serveDemo } from "../../../config/demo/serve.ts";

export default async function globalSetup(): Promise<() => void> {
  const site = join(repoRoot, process.env.HALFCUBE_DEMO_SITE ?? "_build/demo-e2e/site");
  if (process.env.HALFCUBE_DEMO_SITE === undefined && process.env.HALFCUBE_DEMO_SKIP_BUILD !== "1") {
    const engine = "engine/_build/wasm-demo-testing";
    if (!existsSync(join(repoRoot, engine))) throw new Error(`${engine} is missing; run engine/scripts/build-wasm.ps1 -Demo -TestCommands first.`);
    execFileSync(process.execPath, [join(repoRoot, "node_modules/vite/bin/vite.js"), "build", "--config", "vite.demo.config.ts", "--logLevel", "warn"], {
      cwd: repoRoot,
      stdio: "inherit",
      env: { ...process.env, HALFCUBE_DEMO_OUT: "_build/demo-e2e/site", HALFCUBE_DEMO_ENGINE: engine, HALFCUBE_DEMO_QUICK: "1" },
    });
  }
  const { url, server } = await serveDemo(site);
  process.env.HALFCUBE_DEMO_URL = url;
  return () => {
    server.closeAllConnections();
    server.close();
  };
}
