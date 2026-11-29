// Writes or checks the public feature overview.
//
//   node scripts/features/generate.ts           write docs/funktionen/FUNKTIONEN.md and FEATURES.md
//   node scripts/features/generate.ts --check   exit 1 when a file is missing or out of date
//
// No dependencies besides Node itself.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { features } from "../../app/src/features/data.ts";
import { featuresFileName, renderFeatures } from "./render.ts";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "funktionen");
const check = process.argv.includes("--check");
let stale = 0;

for (const language of ["de", "en"] as const) {
  const path = join(dir, featuresFileName[language]);
  const content = renderFeatures(features, language);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) {
      console.error(`${featuresFileName[language]} is out of date.`);
      stale++;
    }
  } else {
    writeFileSync(path, content);
    console.log(`Wrote ${featuresFileName[language]}`);
  }
}
if (stale > 0) {
  console.error('Run "npm run features" and commit the result.');
  process.exit(1);
}
