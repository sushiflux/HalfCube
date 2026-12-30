#!/usr/bin/env node
// Prints the cache key part for the prebuilt libraries of the picture program: a hash of everything in third_party/manifest.json that decides
// which sources the components of the group "render" are built from (address, commit or checksum, folders) and of the two scripts that build
// them. A change to any of them gives a new key. The workflow adds the compiler version.
//
//   node scripts/ci/render-key.mjs      prints "windows-<hash16>"
// In GitHub Actions the line "key=<value>" is also appended to $GITHUB_OUTPUT.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const { components } = JSON.parse(readFileSync(join(repo, "third_party/manifest.json"), "utf8"));
const pins = components.filter((c) => c.group === "render").map((c) => [c.id, c.fetch]);
const unpinned = pins.filter(([, f]) => !(f?.kind === "git" ? /^[0-9a-f]{40}$/.test(f.commit) : /^[0-9a-f]{64}$/.test(f?.sha256 ?? "")));
if (pins.length === 0 || unpinned.length > 0) {
  console.error(`render-key: no commit or checksum in third_party/manifest.json for: ${unpinned.map(([id]) => id).join(", ") || "the whole group render"}`);
  process.exit(1);
}
const hash = createHash("sha256").update(JSON.stringify(pins));
for (const file of ["render/scripts/build-windows.ps1", "engine/scripts/vsenv.ps1"]) hash.update(readFileSync(join(repo, file), "utf8").replace(/\r\n/g, "\n"));
const key = `windows-${hash.digest("hex").slice(0, 16)}`;
console.log(key);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `key=${key}\n`);
