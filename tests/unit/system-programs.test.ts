// Programs of Windows are started by their full path (desktop/src/system-program.ts): a bare name is looked for in the current folder first, and a file of that name in a
// folder somebody sent would be run. Read from the sources, so a start added later is held to it too.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../e2e/support/paths.ts";

const FOLDERS = ["desktop/src", "installer/app", "installer/setup"];
const SOURCES = /\.(ts|cjs|mjs|js|cs)$/;
/** The first argument of a start is a text without a folder: spawn("x.exe"), execFile('x'), new ProcessStartInfo("x"), Process.Start("x"), FileName = "x". */
const BARE = /(?:\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|ProcessStartInfo|Process\.Start)\(|\bFileName\s*=)\s*(["'`])(?!\$\{)[^"'`\\/]*\1/g;

function* sources(folder: string): Generator<string> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (/^(node_modules|bin|obj|_build)$/.test(entry.name)) continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (SOURCES.test(entry.name)) yield path;
  }
}

it("no program is started by its bare name", () => {
  const found: string[] = [];
  let files = 0;
  for (const folder of FOLDERS)
    for (const path of sources(join(repoRoot, folder))) {
      files += 1;
      // db.exec("BEGIN") of the settings is SQL.
      for (const [text] of readFileSync(path, "utf8").matchAll(BARE)) if (!/^exec\(\s*["'`](?:BEGIN|COMMIT|ROLLBACK|PRAGMA|\s*CREATE)/.test(text)) found.push(`${relative(repoRoot, path).replaceAll("\\", "/")}: ${text}`);
    }
  expect(files).toBeGreaterThan(80);
  expect(found).toEqual([]);
});

it("the pattern finds what it is for", () => {
  for (const bad of ['spawn("attrib.exe", [])', "execFile('reg', [])", 'new ProcessStartInfo("cmd.exe")', 'FileName = "explorer.exe"']) expect(bad.match(BARE)).not.toBeNull();
  for (const good of ["spawn(program, args)", 'execFile(systemProgram("reg.exe"), [])', "new ProcessStartInfo(setupExe)"]) expect(good.match(BARE)).toBeNull();
});
