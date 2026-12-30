// Stops the packaging when a program was built with a newer MSVC toolset than the Visual C++ runtime that ships with it, or when the licence notice
// names another runtime version. The rules are in vc-runtime-check-lib.ts.
//
//   node scripts/ci/vc-runtime-check.ts --runtime <file>... --programs <file>...
import { join } from "node:path";
import { linkerVersion, noticeRuntimeVersion, readNamed, runtimeProblems } from "./vc-runtime-check-lib.ts";

const lists: { "--runtime": string[]; "--programs": string[] } = { "--runtime": [], "--programs": [] };
let current: string[] | null = null;
for (const arg of process.argv.slice(2)) {
  if (arg === "--runtime" || arg === "--programs") current = lists[arg];
  else if (current) current.push(arg);
  else {
    process.stderr.write("usage: node scripts/ci/vc-runtime-check.ts --runtime <file>... --programs <file>...\n");
    process.exit(2);
  }
}
const version = noticeRuntimeVersion(join(import.meta.dirname, "..", "..", "third_party", "notices.sources.json"));
const programs = lists["--programs"].map(readNamed);
const problems = runtimeProblems(programs, lists["--runtime"].map(readNamed), version);
if (problems.length > 0) {
  process.stderr.write(`Die VC++-Laufzeit passt nicht zu den Programmen:\n${problems.map((p) => `  - ${p}`).join("\n")}\n`);
  process.exit(1);
}
let newest = { major: 0, minor: 0 };
for (const { data } of programs) {
  const linker = linkerVersion(data);
  if (linker && (linker.major > newest.major || (linker.major === newest.major && linker.minor > newest.minor))) newest = linker;
}
process.stdout.write(`VC++-Laufzeit ${version} passt: neuestes Toolset der ${programs.length} Programme und Bibliotheken ist ${newest.major}.${newest.minor}.\n`);
