// Runs the end-to-end suite against the real desktop program (Electron, native engine), natively on this PC.
//
//   npm run test:e2e                      builds the bundles once (global setup), then runs every spec
//   npm run test:e2e -- welcome           further arguments go to `playwright test`
//
// Environment:
//   HALFCUBE_E2E_SKIP_BUILD=1         reuses the bundles in _build/e2e of an earlier run
//   HALFCUBE_E2E_ENGINE_EXE=<path>    the engine program to run with (default: engine/_build/windows-release, else windows-release-testing)
//   HALFCUBE_E2E_FORCE_DPR=<factor>   the scale factor the windows draw at (device pixels per CSS pixel). Default 1, with a page of the same size on
//                                     every monitor, so a result does not depend on the monitor the windows open on. "monitor" runs at the real scale
//                                     of that monitor; at a fractional one (175 %) some layout and pixel checks fail by rounding
//                                     (30.0000019 instead of 30).
//   HALFCUBE_E2E_WINDOW_FOLDER=<path> keeps the place of the windows there instead of in _build/e2e-window
// The program's windows open inactive on the secondary monitor (tests/e2e/support/electron-app.ts); nothing takes the focus. They can be moved, resized,
// made small and large by hand while a test runs, and the next one opens where the last one was left (its size and "minimized" too, "maximized" not) (tests/e2e/support/owner-window-main.cjs).
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const cli = join(root, "node_modules", "@playwright", "test", "cli.js");

// The soak test carries its seed in its title, and every Playwright process loads the file anew: draw the seed once, here.
if (process.env.HALFCUBE_SOAK === "1" && !process.env.HALFCUBE_SOAK_SEED) process.env.HALFCUBE_SOAK_SEED = String(Math.floor(Math.random() * 2 ** 31));
const child = spawn(process.execPath, [cli, "test", ...process.argv.slice(2)], { cwd: root, env: process.env, stdio: "inherit" });
child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
