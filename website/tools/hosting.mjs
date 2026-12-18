// Writes the part of hosting/Caddyfile.example that serves the browser demo, from config/demo/headers.ts (the policy and the file types of the demo).
//
//   node website/tools/hosting.mjs           writes the example
//   node website/tools/hosting.mjs --check   only reports whether it is up to date (check:website does the same)
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { caddyExample } from "../lib/hosting.mjs";
import { websiteRoot } from "../lib/paths.mjs";

const example = join(websiteRoot, "hosting", "Caddyfile.example");
const headers = join(websiteRoot, "hosting", "_headers");

/** The example as it should be, and whether the file on disk is the same. */
export function currentExample() {
  const text = readFileSync(example, "utf8");
  const wanted = caddyExample(text, readFileSync(headers, "utf8"));
  return { text, wanted, upToDate: text === wanted };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { wanted, upToDate } = currentExample();
  if (process.argv.includes("--check")) {
    console.log(upToDate ? "Caddyfile.example ist aktuell." : "Caddyfile.example ist veraltet: node website/tools/hosting.mjs ausführen.");
    process.exitCode = upToDate ? 0 : 1;
  } else {
    writeFileSync(example, wanted);
    console.log(upToDate ? "Caddyfile.example war schon aktuell." : "Caddyfile.example geschrieben.");
  }
}
