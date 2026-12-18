// The manual for a spec that opens it: the program serves the manual from the folder HALFCUBE_MANUAL_DIR names (the test bundle has no repository next to
// it), so importing this module builds the manual (about a second, into a folder of its own) and points the programs this process starts at it.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./paths.ts";

// One folder per process: the workers load this file at the same time and the build clears its folder first.
export const manualDir = join(repoRoot, "_build", `handbuch-e2e-${process.pid}`);
execFileSync(process.execPath, [join(repoRoot, "scripts", "docs-html", "build.mjs"), "--out-dir", manualDir], { cwd: repoRoot, stdio: "ignore", windowsHide: true });
process.env.HALFCUBE_MANUAL_DIR = manualDir;
process.on("exit", () => rmSync(manualDir, { recursive: true, force: true }));
