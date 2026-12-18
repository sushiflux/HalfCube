// Builds the website into _build/website: static files that any web server can deliver.
//
//   node website/build.mjs                     the whole site
//   node website/build.mjs --without-manual    without the manual (much faster while working on the pages)
//   node website/build.mjs --out-dir <folder>
//   node website/build.mjs --demo-dir <folder> the finished browser demo (default _build/demo); "demo" in config/site.json switches it off
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildAll } from "../scripts/docs-html/build.mjs";
import { nav, notFound } from "./content/texts.mjs";
import { LANGUAGES, loadAll } from "./lib/data.mjs";
import { DEMO_DIR, defaultDemoFolder, demoMissing, demoWeight } from "./lib/demo.mjs";
import { headersWithDemo } from "./lib/hosting.mjs";
import { escapeHtml, fill } from "./lib/html.mjs";
import { makeContext, renderPage } from "./lib/page.mjs";
import { defaultOutDir, repoRoot, websiteRoot } from "./lib/paths.mjs";
import { changesPage, downloadPage } from "./pages/download.mjs";
import { functionsPage } from "./pages/functions.mjs";
import { imprintPage, licencesPage, privacyPage } from "./pages/legal.mjs";
import { loftPage, partPages } from "./pages/loft.mjs";
import { startPage } from "./pages/start.mjs";

/** Every page of the site: key -> page. */
export function allPages(data) {
  const list = [startPage, functionsPage, downloadPage, loftPage(data.site), ...partPages(data.site, data.parts.parts), changesPage, licencesPage, imprintPage, privacyPage];
  return new Map(list.map((p) => [p.id ?? p.key, p]));
}

/** Files below a folder, with "/" between the names. */
export function filesIn(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(folder, join(e.parentPath, e.name)).split(sep).join("/"))
    .sort();
}

/**
 * Without scripts the page follows the system setting: every rule for :root[data-theme="dark"] is written a second time
 * for a page whose theme was not set and whose system is dark.
 */
export function withSystemDark(css) {
  const rules = css.match(/^:root\[data-theme="dark"\][^{}]*\{[^{}]*\}/gm) ?? [];
  return `${css}\n@media (prefers-color-scheme: dark) {\n${rules.map((r) => r.replaceAll('[data-theme="dark"]', ":not([data-theme])")).join("\n")}\n}\n`;
}

/** Collects the assets under a name made from their content, so browsers can keep them for good. Returns the folder from the top of the site. */
function writeAssets(outDir) {
  const temporary = join(outDir, "assets", "new");
  mkdirSync(temporary, { recursive: true });
  for (const folder of ["images", "3d", "parts"]) cpSync(join(websiteRoot, "assets", folder), join(temporary, folder), { recursive: true });
  for (const file of filesIn(join(websiteRoot, "client"))) cpSync(join(websiteRoot, "client", file), join(temporary, file));
  const fonts = join(repoRoot, "app", "src", "assets", "fonts");
  for (const file of ["Geist-Variable.woff2", "GeistMono-Variable.woff2"]) cpSync(join(fonts, file), join(temporary, "fonts", file));
  for (const theme of ["light", "dark"]) cpSync(join(repoRoot, "branding", "wordmark", `halfcube-wordmark-${theme}.svg`), join(temporary, `wordmark-${theme}.svg`));
  for (const file of ["icon.ico", "icon-256.png"]) cpSync(join(repoRoot, "branding", "icons", file), join(temporary, file));
  cpSync(join(repoRoot, "app", "public", "licenses"), join(temporary, "licenses"), { recursive: true });
  for (const file of ["LICENSE", "NOTICE", "TRADEMARKS.md"]) cpSync(join(repoRoot, file), join(temporary, "licenses", `${file.replace(/\.md$/, "")}.txt`));
  writeFileSync(join(temporary, "site.css"), withSystemDark(readFileSync(join(websiteRoot, "styles", "site.css"), "utf8")));
  cpSync(join(websiteRoot, "styles", "manual.css"), join(temporary, "manual.css"));
  const hash = createHash("sha256");
  for (const file of filesIn(temporary)) hash.update(file).update(readFileSync(join(temporary, file)));
  const name = hash.digest("hex").slice(0, 10);
  cpSync(temporary, join(outDir, "assets", name), { recursive: true });
  rmSync(temporary, { recursive: true });
  return `assets/${name}`;
}

/** The address without a language and the page for wrong addresses: both languages, as little as possible. */
function smallPage({ data, base, title, scripts, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="robots" content="noindex">
${scripts.map((s) => `<script src="${base}${s}"></script>`).join("\n")}
<link rel="stylesheet" href="${base}site.css">
<link rel="icon" href="${base}icon.ico" sizes="32x32">
</head>
<body>
<div class="site p-small"><main class="small paper"><p class="wms"><img class="wm lt" src="${base}wordmark-light.svg" width="${data.wordmark[0]}" height="${data.wordmark[1]}" alt="${escapeHtml(data.brand.name)}"><img class="wm dk" src="${base}wordmark-dark.svg" width="${data.wordmark[0]}" height="${data.wordmark[1]}" alt="${escapeHtml(data.brand.name)}"></p>${body}</main></div>
</body>
</html>
`;
}

/** Adds the way back to the website, the language switch and the chosen theme to the finished manual. */
export function linkManual(html, { lang, assets, startPath, texts }) {
  const other = lang === "de" ? "en" : "de";
  const up = "../../";
  const links = `<p class="to-site"><a href="${up}${startPath}">${texts.back}</a><a href="${up}handbuch/${other}/index.html" hreflang="${other}" lang="${other}">${texts.other}</a></p>`;
  const marks = { head: "</head>", version: /(<p class="doc-version">[^<]*<\/p>)/ };
  if (!html.includes(marks.head) || !marks.version.test(html)) throw new Error("Das Handbuch hat eine neue Form; website/build.mjs (linkManual) anpassen.");
  // the site's own footer carries no copyright line, so the manual on the site does not either
  return html.replace(/(<footer class="page-end">)<span>©[^<]*<\/span>/, "$1").replace(marks.version, `$1${links}`).replace(marks.head, `<script src="${up}${assets}/theme.js"></script><link rel="stylesheet" href="${up}${assets}/manual.css"><link rel="icon" href="${up}${assets}/icon.ico" sizes="32x32"></head>`);
}

export async function build({ outDir = defaultOutDir, manual = true, env = process.env, demoFolder = defaultDemoFolder } = {}) {
  const data = await loadAll({ env });
  // the demo is built on its own; a site that links to it needs the finished folder
  const demoProblem = data.site.demo ? demoMissing(demoFolder) : "";
  if (demoProblem) throw new Error(demoProblem);
  data.demo = data.site.demo ? { mb: Math.max(1, Math.round(demoWeight(demoFolder) / 1e6)) } : null;
  const viewBox = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(readFileSync(join(repoRoot, "branding", "wordmark", "halfcube-wordmark-light.svg"), "utf8"));
  data.wordmark = viewBox.slice(1).map((v) => Math.round(Number(v)));
  rmSync(outDir, { recursive: true, force: true, maxRetries: 5 });
  mkdirSync(outDir, { recursive: true });
  const assets = writeAssets(outDir);
  data.previewPicture = `${assets}/images/pc-light-1000.webp`;
  const write = (path, text) => {
    const file = join(outDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };

  const pages = allPages(data);
  for (const page of pages.values()) LANGUAGES.forEach((lang, i) => write(page.path[i], renderPage(makeContext({ data, pages, assets, page, lang }))));

  const languages = `<p class="acts"><a class="btn main" href="{de}" lang="de" hreflang="de"><span>Deutsch</span></a><a class="btn line" href="{en}" hreflang="en"><span>English</span></a></p>`;
  write("index.html", smallPage({ data, base: `${assets}/`, title: data.brand.name, scripts: ["theme.js", "language.js"], body: fill(languages, { de: startPage.path[0], en: startPage.path[1] }) }));
  // a wrong address can be at any depth, so this one page links from the top of the site
  const missing = `<h1 lang="de">${escapeHtml(notFound.title[0])}</h1><p class="lead">${escapeHtml(notFound.title[1])}</p>${fill(languages, { de: `/${startPage.path[0]}`, en: `/${startPage.path[1]}` })}`;
  write("404.html", smallPage({ data, base: `/${assets}/`, title: `${notFound.title[0]} · ${data.brand.name}`, scripts: ["theme.js"], body: missing }));

  const { siteUrl } = data.site;
  const open = siteUrl !== "" && data.ownerMissing.length === 0;
  write("robots.txt", open ? `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n");
  if (siteUrl) {
    const addresses = [...pages.values()].flatMap((p) => p.path).concat(manual ? LANGUAGES.map((l) => `handbuch/${l}/index.html`) : []);
    write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses.map((a) => `<url><loc>${siteUrl}/${a}</loc></url>`).join("\n")}\n</urlset>\n`);
  }
  if (data.demo) cpSync(demoFolder, join(outDir, DEMO_DIR), { recursive: true });

  if (manual) {
    // the manual names the version of its newest changes, not the number of this build, which nobody can download
    const [newest] = data.changes[0];
    buildAll({ outDir: join(outDir, "handbuch"), versionId: newest?.id, channel: newest?.channel });
    LANGUAGES.forEach((lang, i) => {
      const file = join(outDir, "handbuch", lang, "index.html");
      if (!existsSync(file)) throw new Error(`Das Handbuch (${lang}) wurde nicht gebaut.`);
      const texts = { back: ["Zur Website", "To the website"][i], other: ["English", "Deutsch"][i] };
      writeFileSync(file, linkManual(readFileSync(file, "utf8"), { lang, assets, startPath: startPage.path[i], texts }));
    });
  }
  const committed = readFileSync(join(websiteRoot, "hosting", "_headers"), "utf8");
  // with the demo the pages and the demo get rules of their own that never overlap (lib/hosting.mjs)
  const top = readdirSync(outDir, { withFileTypes: true }).filter((e) => e.name !== "_headers");
  write("_headers", data.demo ? headersWithDemo(committed, top.map((e) => ({ name: e.name, folder: e.isDirectory() }))) : committed);
  const files = filesIn(outDir);
  return { outDir, assets, data, pages, files, bytes: files.reduce((sum, f) => sum + statSync(join(outDir, f)).size, 0) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { "out-dir": { type: "string" }, "without-manual": { type: "boolean", default: false }, "demo-dir": { type: "string" } } });
  const result = await build({ outDir: values["out-dir"] ? resolve(values["out-dir"]) : defaultOutDir, manual: !values["without-manual"], ...(values["demo-dir"] ? { demoFolder: resolve(values["demo-dir"]) } : {}) });
  console.log(`Website: ${result.pages.size * 2} Seiten, ${result.files.length} Dateien, ${(result.bytes / 1e6).toFixed(1)} MB in ${relative(repoRoot, result.outDir) || result.outDir}`);
  console.log(result.data.demo ? `Browser-Demo unter /${DEMO_DIR}/, erster Besuch etwa ${result.data.demo.mb} MB.` : "Ohne Browser-Demo (\"demo\" in website/config/site.json ist false).");
  for (const p of result.data.functions.problems) console.warn(`Hinweis: ${p}`);
  if (result.data.ownerMissing.length) console.warn(`Vorschau: ${nav.imprint[0]} und ${nav.privacy[0]} sind noch unvollständig (website/config/owner.json).`);
}
