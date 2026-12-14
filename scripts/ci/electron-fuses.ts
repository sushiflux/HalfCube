// Command line for the Electron fuses of the packaged program. The policy and the checks are in electron-fuses-lib.ts.
//
//   node scripts/ci/electron-fuses.ts apply <application folder>
//        sets the fuses in <folder>/<product>.exe, then checks them like "check"
//   node scripts/ci/electron-fuses.ts check <application folder or exe>
//        reads the fuses of the exe back (with a folder: also resources\app.asar and the hash embedded in the exe) and fails on any
//        difference: exit code 1, the problems on stderr
import { statSync } from "node:fs";
import { basename } from "node:path";
import { applyFuses, checkAsar, checkFuses, findMainExe, readFuses, REQUIRED_FUSES } from "./electron-fuses-lib.ts";

function usage(): never {
  process.stderr.write("usage: node scripts/ci/electron-fuses.ts apply|check <application folder>\n       node scripts/ci/electron-fuses.ts check <exe>\n");
  process.exit(2);
}

async function main(argv: string[]): Promise<void> {
  const [command, target] = argv;
  if ((command !== "apply" && command !== "check") || !target) usage();
  const isExe = statSync(target).isFile();
  if (command === "apply" && isExe) usage();
  const exe = isExe ? target : findMainExe(target);
  if (command === "apply") {
    const copies = await applyFuses(exe);
    process.stdout.write(`Fuses set in ${basename(exe)} (${copies} fuse wire${copies === 1 ? "" : "s"}).\n`);
  }
  const problems = await checkFuses(exe);
  if (!isExe) problems.push(...checkAsar(target, exe));
  if (problems.length > 0) {
    process.stderr.write(`Electron fuses of ${exe} are not as required:\n${problems.map((p) => `  - ${p}`).join("\n")}\n`);
    process.exit(1);
  }
  const state = await readFuses(exe);
  const line = REQUIRED_FUSES.map((f) => `${f.name}=${state[f.name]}`).join(", ");
  process.stdout.write(`Fuses checked${isExe ? "" : " (asar and its embedded hash too)"}: ${line}\n`);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
