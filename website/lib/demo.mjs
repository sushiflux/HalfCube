// The browser demo inside the website: where the finished folder comes from, whether it is complete, and how much a first visit loads.
// The demo is built on its own (npm run build:demo); the website takes the folder as it is and puts it below /demo/.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { repoRoot } from "./paths.mjs";

export { DEMO_DIR } from "./hosting.mjs";

export const defaultDemoFolder = join(repoRoot, "_build", "demo");

/** The page of the demo that the website links to, and the page with the licences of the demo in a language. */
export const DEMO_START = "index.html";
export const demoNotices = (lang) => `notices-${lang}.html`;

const listFiles = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(folder, join(e.parentPath, e.name)).split(sep).join("/"));

/** Why the finished demo folder cannot be used, as a message; "" when it is complete. */
export function demoMissing(folder) {
  const how = 'zuerst "npm run build:demo" ausführen (die Engine dafür baut engine/scripts/build-wasm.ps1 -Demo), oder in website/config/site.json "demo" auf false setzen';
  if (!existsSync(join(folder, DEMO_START))) return `Die Browser-Demo ist nicht gebaut (${DEMO_START} fehlt in ${folder}): ${how}.`;
  const lost = ["de", "en"].map(demoNotices).filter((f) => !existsSync(join(folder, f)));
  if (lost.length) return `Die Browser-Demo ist unvollständig (${lost.join(", ")} fehlt): ${how}.`;
  const engine = listFiles(folder).filter((f) => f.startsWith("engine/"));
  if (!engine.some((f) => f.endsWith(".wasm")) || !engine.some((f) => f.endsWith(".mjs"))) return `Im Ordner der Browser-Demo fehlt die Engine (engine/*.wasm und engine/*.mjs): ${how}.`;
  return "";
}

/** The size of a file as a browser that accepts Brotli receives it. */
const sent = (file) => statSync(existsSync(`${file}.br`) ? `${file}.br` : file).size;

/** Files that load at the first visit besides the page and what it names: the engine, its worker, the 3D view, the symbols. */
const FIRST_VISIT = /^(?:engine\/[^/]+|assets\/(?:engine-worker|three-viewport|icon-\d+)-[^/]+)$/;

/**
 * What a first visit loads, in bytes: the page with its script and style, the fonts and symbols, the engine (module, worker, WebAssembly) and the 3D view,
 * each as the packed copy where there is one. Languages, examples and dialogs load later and are not counted.
 */
export function demoWeight(folder) {
  const files = new Set([DEMO_START]);
  const html = readFileSync(join(folder, DEMO_START), "utf8");
  const named = [...html.matchAll(/(?:src|href)="\.\/([^"]+\.(?:js|css|png))"/g)].map((m) => m[1]);
  for (const path of named) {
    files.add(path);
    if (path.endsWith(".css")) for (const [, font] of readFileSync(join(folder, path), "utf8").matchAll(/url\(\.\/([^)"']+\.woff2)\)/g)) files.add(posix.join(posix.dirname(path), font));
  }
  for (const path of listFiles(folder)) if (FIRST_VISIT.test(path) && !/\.(br|gz)$/.test(path)) files.add(path);
  let bytes = 0;
  for (const path of files) if (existsSync(join(folder, path))) bytes += sent(join(folder, path));
  return bytes;
}

// The build id and channel the bundler baked into the demo's scripts (config/build-info.ts, __BUILD_INFO__); the minified script writes {id:`v...`,channel:`dev`}.
const BAKED = /["']?\bid["']?\s*:\s*[`'"]v\d+(?:\.\d+){4}[`'"]\s*,\s*["']?channel["']?\s*:\s*[`'"](dev|nightly|beta|release)[`'"]/g;

/** The channels the scripts of a built demo folder were built for (one value for a whole build); empty when none is found. */
export function demoChannels(folder) {
  const channels = new Set();
  for (const file of listFiles(folder)) {
    if (!/\.m?js$/.test(file)) continue;
    for (const m of readFileSync(join(folder, file), "utf8").matchAll(BAKED)) channels.add(m[1]);
  }
  return [...channels];
}

/** Why the demo folder must not be published as it is: a Dev build has test hooks (window.__halfcube) and shows "</>" as its version. "" when it is fine. */
export function demoChannelProblem(folder) {
  const channels = demoChannels(folder);
  if (channels.length === 0) return `Im Ordner der Browser-Demo (${folder}) ist kein Baukanal zu finden; die Prüfung passt nicht mehr zur Ausgabe des Bündlers (demoChannels in website/lib/demo.mjs).`;
  if (channels.includes("dev")) return `Die Browser-Demo ist ein Dev-Bau (Kanal dev: Test-Haken wie window.__halfcube, Version mit "</>"). Für die Veröffentlichung neu bauen: HALFCUBE_CHANNEL=release npm run build:demo (nightly oder beta gehen auch), danach die Website neu bauen.`;
  return "";
}
