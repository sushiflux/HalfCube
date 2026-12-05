// The registers of the step kinds collect their modules with import.meta.glob, which exists only under Vite and Vitest. The end-to-end
// specs, the scripts and the desktop process load some app modules directly in Node, where a module that calls import.meta.glob
// fails when it loads. So none of those entries may reach such a module through value imports; this test walks their imports and says
// which chain does it. (Type-only imports are erased and do not count.)
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith("_")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const importPattern = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?["']([^"']+)["']/g;

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every file the entries load, each with the file that first imported it. */
function loadedFrom(entries: readonly string[]): Map<string, string | null> {
  const parent = new Map<string, string | null>(entries.map((e) => [e, null]));
  const queue = [...entries];
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const match of readFileSync(file, "utf8").matchAll(importPattern)) {
      const target = resolveImport(file, match[1] ?? "");
      if (target && !parent.has(target)) {
        parent.set(target, file);
        queue.push(target);
      }
    }
  }
  return parent;
}

describe("modules that run without the bundler", () => {
  const entries = [
    ...walk(join(root, "tests/e2e")),
    ...walk(join(root, "scripts")),
    ...walk(join(root, "desktop/src")),
    join(root, "playwright.config.ts"),
  ];
  const loaded = loadedFrom(entries);

  it("walks the imports of the end-to-end specs, the scripts and the desktop process", () => {
    const appModules = [...loaded.keys()].filter((f) => relative(root, f).replaceAll("\\", "/").startsWith("app/src/"));
    expect(appModules.length).toBeGreaterThan(20);
    // The document check is one of them: the specs validate documents with it.
    expect(appModules.some((f) => f.replaceAll("\\", "/").endsWith("app/src/document/validate.ts"))).toBe(true);
  });

  it("never load a module that collects others with import.meta.glob", () => {
    const chains: string[] = [];
    for (const file of loaded.keys()) {
      if (!relative(root, file).replaceAll("\\", "/").startsWith("app/src/")) continue;
      if (!/import\.meta\.glob/.test(readFileSync(file, "utf8"))) continue;
      const chain: string[] = [];
      for (let f: string | null | undefined = file; f; f = loaded.get(f)) chain.push(relative(root, f).replaceAll("\\", "/"));
      chains.push(chain.reverse().join(" -> "));
    }
    expect(chains).toEqual([]);
  });
});
