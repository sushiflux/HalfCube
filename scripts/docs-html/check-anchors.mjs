// Checks that every manual section id the program refers to (app/src/help/manual-anchors.ts) exists in the German and the English
// manual, and that both manuals have the same numbered section ids.
// Usage: node scripts/docs-html/check-anchors.mjs
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkTopics, collectAnchors, compareNumberedIds } from "./anchors.mjs";
import { MANUALS } from "./build.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Anchors of every manual, by language: { de: [...], en: [...] }. */
export function loadAnchors() {
  return Object.fromEntries(MANUALS.map((m) => [m.lang, collectAnchors(readFileSync(m.source, "utf8"))]));
}

/** The topic table of the program. */
export async function loadTopics() {
  const module = await import(pathToFileURL(join(root, "app", "src", "help", "manual-anchors.ts")).href);
  return module.MANUAL_ANCHORS;
}

/** All problems found (empty = fine). */
export async function runChecks() {
  const byLang = loadAnchors();
  return [...checkTopics(await loadTopics(), byLang), ...compareNumberedIds(byLang)];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = await runChecks();
  for (const e of errors) console.error(`FEHLER ${e}`);
  if (errors.length > 0) {
    console.error(`Handbuch-Kennungen: ${errors.length} Fehler.`);
    process.exit(1);
  }
  console.log("Handbuch-Kennungen: in Ordnung.");
}
