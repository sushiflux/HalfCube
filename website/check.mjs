// Checks the built website before it goes online: is everything filled in, does every link lead somewhere, does nothing break the strict security
// headers. Ends with an error while something is missing.
//
//   node website/check.mjs              everything (after npm run build:website)
//   node website/check.mjs --preview    without the owner's data and the address, for working on the pages
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { filesIn } from "./build.mjs";
import { loadAll } from "./lib/data.mjs";
import { DEMO_DIR, demoChannelProblem } from "./lib/demo.mjs";
import { headerProblems } from "./lib/hosting.mjs";
import { defaultOutDir, websiteRoot } from "./lib/paths.mjs";
import { currentExample } from "./tools/hosting.mjs";
import { outdatedScreens } from "./tools/pictures.mjs";

const decode = (text) => text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Links, pictures and scripts of one page that lead nowhere or to another server, and everything the security headers would block. */
export function pageProblems(path, html, { exists, idsOf, repository }) {
  const problems = [];
  const text = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const [tag] of text.matchAll(/<[a-z][^>]*>/gi)) {
    // the wordmarks of the manual (wm-light, wm-dark) get their size from its stylesheet
    const name = /^<([a-z0-9-]+)/i.exec(tag)[1].toLowerCase();
    if (/\sstyle="/.test(tag)) problems.push(`${path}: style="…" wird von den Sicherheitsregeln blockiert: ${tag.slice(0, 80)}`);
    if (/\son[a-z]+="/.test(tag)) problems.push(`${path}: Skript im Element wird blockiert: ${tag.slice(0, 80)}`);
    if (name === "style") problems.push(`${path}: <style> wird von den Sicherheitsregeln blockiert.`);
    if (name === "script" && !/\ssrc="/.test(tag)) problems.push(`${path}: Skript ohne eigene Datei wird blockiert.`);
    if (name === "img" && !/\salt="/.test(tag)) problems.push(`${path}: Bild ohne alt: ${tag.slice(0, 80)}`);
    if (name === "img" && !/\swidth="/.test(tag) && !/class="wm-/.test(tag)) problems.push(`${path}: Bild ohne Maße: ${tag.slice(0, 80)}`);
    const addresses = [...tag.matchAll(/\s(href|src|poster|data-file)="([^"]*)"/g)].map((m) => decode(m[2]));
    for (const [, set] of tag.matchAll(/\s(?:srcset|imagesrcset)="([^"]*)"/g)) addresses.push(...set.split(",").map((s) => s.trim().split(" ")[0]));
    for (const address of addresses) {
      if (/^https?:/i.test(address)) {
        const visible = name === "a" || (name === "link" && /rel="(canonical|alternate)"/.test(tag));
        if (!visible) problems.push(`${path}: lädt von einem anderen Server: ${address}`);
        else if (!address.startsWith("https://")) problems.push(`${path}: Link ohne https: ${address}`);
        else if (address.startsWith("https://github.com/") && !address.startsWith(repository) && !/third|lizenzen|licences|notices/.test(path)) problems.push(`${path}: Link zu einem fremden Projekt: ${address}`);
        continue;
      }
      if (/^(mailto|tel):/.test(address)) continue;
      const [file, id] = address.split("#");
      const clean = file.split("?")[0];
      const target = clean === "" ? path : clean.startsWith("/") ? clean.slice(1) : posix.normalize(posix.join(posix.dirname(path), clean));
      if (!exists(target)) problems.push(`${path}: Link ins Leere: ${address}`);
      else if (id && target.endsWith(".html") && !idsOf(target).has(decodeURIComponent(id))) problems.push(`${path}: Sprungziel fehlt: ${address}`);
    }
  }
  const ids = [...text.matchAll(/<[^>]*\sid="([^"]*)"/g)].map((m) => m[1]);
  for (const id of new Set(ids.filter((v, i) => ids.indexOf(v) !== i))) problems.push(`${path}: Die Kennung "${id}" gibt es doppelt.`);
  if (/\{[a-zA-Z]+\}|undefined|\[object |NaN/.test(text.replace(/<[^>]+>/g, " "))) problems.push(`${path}: nicht eingesetzter Text: ${/.{0,30}(\{[a-zA-Z]+\}|undefined|\[object |NaN).{0,30}/.exec(text.replace(/<[^>]+>/g, " "))[0]}`);
  return problems;
}

/** Words that would be wrong about the licence. */
export const wrongWords = (path, html) => (/open[ -]source/i.test(html.replace(/<[^>]+>/g, " ")) ? [`${path}: HalfCube steht unter der PolyForm Shield License und ist nicht „Open Source“.`] : []);

/** The browser demo and everything that points to it: present and complete while "demo" is true, nowhere at all while it is false. */
export function demoProblems(files, pages, demo) {
  const problems = [];
  const inside = [...files].filter((f) => f.startsWith(`${DEMO_DIR}/`));
  if (!demo) {
    if (inside.length) problems.push(`Die Browser-Demo ist abgeschaltet ("demo": false), aber ${DEMO_DIR}/ hat ${inside.length} Dateien.`);
    for (const [path, html] of pages) if (new RegExp(`(?:href|src)="[^"]*${DEMO_DIR}/`).test(html) || /demo\/notices|Im Browser ausprobieren|Try it in the browser/.test(html)) problems.push(`${path}: Die Browser-Demo ist abgeschaltet, aber die Seite verweist auf sie.`);
    return problems;
  }
  for (const f of [`${DEMO_DIR}/index.html`, `${DEMO_DIR}/notices-de.html`, `${DEMO_DIR}/notices-en.html`]) if (!files.has(f)) problems.push(`Die Browser-Demo ist nicht vollständig: ${f} fehlt (npm run build:demo, danach die Website neu bauen).`);
  if (!inside.some((f) => /^demo\/engine\/[^/]+\.wasm$/.test(f)) || !inside.some((f) => /^demo\/engine\/[^/]+\.mjs$/.test(f))) problems.push("Die Browser-Demo hat keine Engine (demo/engine/*.wasm und *.mjs).");
  // every file that is sent packed has both copies, and a packed copy has its original
  for (const f of inside) if (/\.(br|gz)$/.test(f) && !files.has(f.replace(/\.(br|gz)$/, ""))) problems.push(`${f}: Die Datei, die hier gepackt liegt, fehlt.`);
  for (const f of inside) if (/\.(wasm|mjs|js|css|html)$/.test(f) && !(files.has(`${f}.br`) && files.has(`${f}.gz`))) problems.push(`${f}: Es fehlt die gepackte Fassung (.br oder .gz).`);
  // the pages link to the demo and nothing in them reaches a place that is not the website's
  const linked = [...pages].filter(([path, html]) => /^(?:de|en)\//.test(path) && new RegExp(`href="\\.\\./${DEMO_DIR}/index\\.html\\?lang=(?:de|en)"`).test(html)).map(([path]) => path);
  if (!linked.some((p) => p.startsWith("de/")) || !linked.some((p) => p.startsWith("en/"))) problems.push("Keine Seite verweist auf die Browser-Demo.");
  return problems;
}

export async function check({ folder = defaultOutDir, preview = false, env = process.env } = {}) {
  if (!existsSync(join(folder, "index.html"))) return { problems: ["Die Website ist noch nicht gebaut: zuerst npm run build:website."], hints: [] };
  const problems = [];
  const hints = [];
  const data = await loadAll({ env });
  if (!preview) problems.push(...data.ownerMissing.map((p) => `${p} Einzutragen in website/config/owner.json oder in der Datei aus HALFCUBE_WEBSITE_OWNER.`));
  problems.push(...data.functions.problems, ...outdatedScreens().map((s) => `Das Bild ${s} ist älter als das Handbuch: node website/tools/pictures.mjs ausführen.`));
  if (!preview && data.site.siteUrl === "") hints.push('Die öffentliche Adresse fehlt ("siteUrl" in website/config/site.json). Ohne sie gibt es keine sitemap.xml, und Suchmaschinen bleiben ausgesperrt.');
  if (!data.releases.newest) hints.push("Es ist noch keine Version eingetragen; die Download-Seite sagt das so.");

  const files = new Set(filesIn(folder));
  const pages = new Map([...files].filter((f) => f.endsWith(".html")).map((f) => [f, readFileSync(join(folder, f), "utf8")]));
  const ids = new Map();
  const idsOf = (file) => {
    if (!ids.has(file)) ids.set(file, new Set([...pages.get(file).matchAll(/\sid="([^"]*)"/g)].map((m) => decode(m[1]))));
    return ids.get(file);
  };
  if (!files.has("handbuch/de/index.html") || !files.has("handbuch/en/index.html")) problems.push("Das Handbuch fehlt: npm run build:website ohne --without-manual ausführen.");
  for (const [path, html] of pages) {
    problems.push(...pageProblems(path, html, { exists: (f) => files.has(f), idsOf, repository: data.site.repository }));
    // the licence pages of the demo quote the copyright lines of other projects, one of which is named "Open Source Robotics Foundation"
    if (!path.startsWith("handbuch/")) problems.push(...wrongWords(path, path.startsWith(`${DEMO_DIR}/`) ? html.replace(/<details>[\s\S]*?<\/details>/g, "") : html));
    if (!preview && /class="[^"]*\bwarn\b[^"]*">Vorschau|>Preview:/.test(html)) problems.push(`${path}: Die Seite wurde ohne die Angaben zum Betreiber gebaut. Nach dem Eintragen neu bauen.`);
  }
  problems.push(...demoProblems(files, pages, data.site.demo));
  // a Dev build of the demo is fine for working on the pages, never for the published site
  if (!preview && data.site.demo && files.has(`${DEMO_DIR}/index.html`)) {
    const dev = demoChannelProblem(join(folder, DEMO_DIR));
    if (dev) problems.push(dev);
  }
  if (files.has("_headers")) problems.push(...headerProblems([...files], readFileSync(join(folder, "_headers"), "utf8"), readFileSync(join(websiteRoot, "hosting", "_headers"), "utf8"), { demo: data.site.demo }));
  if (!currentExample().upToDate) problems.push("website/hosting/Caddyfile.example ist veraltet (der Teil für die Demo): node website/tools/hosting.mjs ausführen.");
  for (const file of files) if (file.endsWith(".css")) for (const [, address] of readFileSync(join(folder, file), "utf8").matchAll(/url\("?([^")]+)"?\)/g)) if (!address.startsWith("data:") && !files.has(posix.normalize(posix.join(dirname(file), address)))) problems.push(`${file}: Datei fehlt: ${address}`);
  return { problems, hints, pages: pages.size, files: files.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { preview: { type: "boolean", default: false }, folder: { type: "string" } } });
  const { problems, hints, pages, files } = await check({ preview: values.preview, folder: values.folder ? resolve(values.folder) : undefined });
  for (const h of hints) console.warn(`Hinweis: ${h}`);
  for (const p of problems) console.error(`FEHLER ${p}`);
  console.log(problems.length ? `Die Website ist noch nicht fertig: ${problems.length} Punkte.` : `Website in Ordnung: ${pages} Seiten, ${files} Dateien${values.preview ? " (Vorschau, Angaben zum Betreiber nicht geprüft)" : ""}.`);
  process.exitCode = problems.length ? 1 : 0;
}
