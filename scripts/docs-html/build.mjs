// Builds the offline HTML manual (German and English) from docs/handbuch/*.md, the same Markdown and renderer the PDF uses.
//
//   node scripts/docs-html/build.mjs [--out-dir <folder>] [--channel <name>] [--version-id <id>] [--version-file <path>] [--lang de|en]
//
// Output (default folder _build/handbuch-html), one self-contained folder per language that works opened from disk (file://):
//   <lang>/index.html       the manual; every heading carries a stable id (see anchors.mjs: s-7-12 for section 7.12)
//   <lang>/anchors.json     machine-readable list of every heading id: { format, lang, version, anchors: [{ id, depth, number, title }] }
//   <lang>/manual.css, manual.js, assets/ (wordmark), fonts/ (Geist, SIL OFL, with its licence text), bilder/ (the manual's images, the PNG ones
//   as lossless WebP, see shrink-png.mjs),
//   clips/ (the short recordings of docs/handbuch/<lang>/clips/*.webm, one per tool; the program's hover help plays them from here)
//   manifest.json           languages and the number of anchors and images, for the packaging step
// No network request: the page carries a Content-Security-Policy that allows only its own folder, and the build fails when the HTML
// refers to anything else. Light and dark follow the system; ?theme=light or ?theme=dark in the address forces one.
// Version and date come from version.txt like the PDF's (--version-id replaces the id for test builds, --channel adds the symbol).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readVersionInfo } from "../docs-pdf/build.mjs";
import { renderBody, parseFrontMatter } from "../docs-pdf/render.mjs";
import { collectAnchors, createIdAssigner } from "./anchors.mjs";
import { applyClips } from "./clip-figures.mjs";
import { linkCrossReferences } from "./cross-refs.mjs";
import { MANUAL_JS, manualCss, manualPage } from "./page.mjs";
import { shrinkAll, webpName } from "./shrink-png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const pdfDir = join(repoRoot, "scripts", "docs-pdf");

/** The manuals (the same files the PDF is made from). */
export const MANUALS = [
  { lang: "de", source: join(repoRoot, "docs", "handbuch", "de", "HANDBUCH.md") },
  { lang: "en", source: join(repoRoot, "docs", "handbuch", "en", "HANDBOOK.md") },
];

/** Width and height of a PNG from its header, or null. */
function pngSize(data) {
  if (data.length < 24 || data.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

/**
 * Renders one manual to HTML (no file is written). `images` decides what happens to an image: "copy" returns the files to copy,
 * "check" (for tests) only needs the path to exist as far as `exists` says so.
 * @returns {{ html: string, anchors: object[], images: Map<string, string>, toc: object[], meta: object }}
 */
export function renderManual({ markdown, sourceDir, lang, version, brandName, credit, exists = existsSync, readImage = readFileSync, readText = (file) => readFileSync(file, "utf8") }) {
  const { meta, body } = parseFrontMatter(markdown);
  const images = new Map();
  const embed = (href, title) => {
    if (/^(https?:|data:|\/\/)/i.test(href)) throw new Error(`Das Handbuch darf nichts aus dem Netz laden, Bild: ${href}`);
    const rel = decodeURI(href).replace(/\\/g, "/");
    const file = resolve(sourceDir, rel);
    const inside = relative(sourceDir, file);
    if (inside.startsWith("..") || resolve(inside) === inside) throw new Error(`Bild liegt außerhalb des Handbuch-Ordners: ${href}`);
    if (!exists(file)) throw new Error(`Bild nicht gefunden: ${href} (gesucht unter ${file})`);
    images.set(inside.split(sep).join("/"), file);
    // Width and height as attributes (no inline style, no layout jump); PNGs are taken at scale 2 and shown at half their pixel size,
    // like in the PDF. A title of "1x" marks an image taken at scale 1.
    const size = /\.png$/i.test(file) ? pngSize(readImage(file)) : null;
    const scale = title && /\b1x\b/i.test(title) ? 1 : 2;
    const dimensions = size ? ` width="${Math.round(size.width / scale)}" height="${Math.round(size.height / scale)}"` : "";
    return { src: href, style: `${dimensions} loading="lazy" decoding="async"` };
  };
  const assign = createIdAssigner();
  const { html, toc, hasMermaid } = renderBody(body, { sourceDir, en: lang === "en", headingId: assign, embed });
  if (hasMermaid) throw new Error("Das HTML-Handbuch kennt keine Mermaid-Diagramme (sie bräuchten ein Skript aus dem Netz oder eine Kopie davon).");
  const anchors = collectAnchors(markdown);
  // "Abschnitt 7.12" and the like become links (HTML only; the PDF stays as it is); a reference to a missing section stops the build.
  const { html: linked } = linkCrossReferences(html, { ids: new Set(anchors.map((a) => a.id)), lang });
  const wrapped = linked
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, "</table></div>")
    .replace(/<a href="(https?:\/\/[^"]*)"/g, '<a rel="noopener noreferrer" href="$1"');
  // The clip markers (<!--clip:id--> on a line of their own, see clip-figures.mjs) become figures; a marker without its file stops the build.
  const available = new Map();
  for (const m of wrapped.matchAll(/<!--clip:([A-Za-z0-9][A-Za-z0-9-]*)-->/g)) {
    const id = m[1];
    if (exists(join(sourceDir, "clips", `${id}.webm`))) available.set(id, clipEntry(readText, exists, sourceDir, id));
  }
  const { html: content, used: clips } = applyClips(wrapped, { lang, available });
  const page = manualPage({ lang, meta, version, content, toc, credit, brandName });
  return { html: page, anchors, images, toc, meta, clips };
}

/** The entry of a clip in docs/handbuch/<lang>/clips/clips.json (its picture size), or an empty one when the index does not list it. */
function clipEntry(readText, exists, sourceDir, id) {
  const index = join(sourceDir, "clips", "clips.json");
  if (!exists(index)) return {};
  try {
    return JSON.parse(readText(index)).clips?.find((c) => c.id === id) ?? {};
  } catch {
    return {};
  }
}

/** Throws when the page asks for anything outside its folder or when an anchor is missing, doubled or not matched by the list. */
export function verifyPage(html, anchors, lang) {
  const problems = [];
  for (const m of html.matchAll(/\b(?:src|href|poster|data|action)="([^"]*)"/g)) {
    const url = m[1];
    const tag = html.slice(Math.max(0, m.index - 80), m.index);
    const isNavigation = /<a\s[^>]*$/.test(tag) || /<a\s+rel="noopener noreferrer"\s*$/.test(tag);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url) && !(isNavigation && /^https?:/i.test(url))) problems.push(`Verweis nach außen: ${url}`);
  }
  if (/@import|url\(\s*["']?https?:/i.test(html)) problems.push("CSS lädt aus dem Netz");
  if (/<(?:link|iframe|object|embed|video|audio|source)\b[^>]*(?:src|href)="https?:/i.test(html)) problems.push("Ein Element lädt aus dem Netz");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) problems.push(`Kennung doppelt im ${lang}-Handbuch: ${id}`);
    seen.add(id);
  }
  for (const a of anchors) if (!seen.has(a.id)) problems.push(`Kennung ${a.id} fehlt in der Seite`);
  if (problems.length > 0) throw new Error(`HTML-Handbuch ${lang}: ${problems.slice(0, 10).join("; ")}`);
}

function copyInto(source, target) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}

/** Builds one language into `<outDir>/<lang>`. Returns a short report. */
export function buildManual({ lang, source, outDir, version, theme, brandName, credit, brandingDir }) {
  const target = join(outDir, lang);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const markdown = readFileSync(source, "utf8");
  const sourceDir = dirname(source);
  const { html, anchors, images } = renderManual({ markdown, sourceDir, lang, version, brandName, credit });
  verifyPage(html, anchors, lang);
  writeFileSync(join(target, "manual.css"), manualCss(theme));
  writeFileSync(join(target, "manual.js"), MANUAL_JS);
  writeFileSync(
    join(target, "anchors.json"),
    `${JSON.stringify({ format: 1, lang, version, anchors }, null, 2)}\n`,
  );
  for (const mode of ["light", "dark"]) {
    copyInto(join(brandingDir, `${theme.brandSlug}-wordmark-${mode}.svg`), join(target, "assets", `wordmark-${mode}.svg`));
  }
  for (const { files } of [theme.fonts.sans, theme.fonts.mono]) {
    for (const file of Object.values(files)) copyInto(join(pdfDir, file), join(target, "fonts", file.replace(/^.*\//, "")));
  }
  copyInto(join(pdfDir, "fonts", "OFL-LICENSE.txt"), join(target, "fonts", "OFL-LICENSE.txt"));
  // PNG screenshots go in smaller, as WebP or with a palette (shrink-png.mjs); anything else as it is.
  const pictures = [...images].map(([rel, file]) => [file, join(target, rel)]);
  shrinkAll(pictures.filter(([file]) => /\.png$/i.test(file)));
  for (const [file, to] of pictures.filter(([f]) => !/\.png$/i.test(f))) copyInto(file, to);
  // The page names each picture as it was written.
  const written = html.replace(/(<img\b[^>]*?\ssrc=")([^"]+\.png)"/gi, (tag, before, src) => (existsSync(join(target, decodeURI(webpName(src)))) ? `${before}${webpName(src)}"` : tag));
  writeFileSync(join(target, "index.html"), written);
  const clips = copyClips(join(sourceDir, "clips"), join(target, "clips"));
  return { lang, anchors: anchors.length, images: images.size, clips };
}

/** The name of a clip file: letters, digits and hyphens (the tool's id, "patternRect", "sketch-fillet"), then ".webm". Anything else in the folder is not copied. */
export const CLIP_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*\.webm$/;

/** Copies the clips of a language (docs/handbuch/<lang>/clips/*.webm) as they are; no folder, no clips. Returns how many. */
export function copyClips(from, to) {
  if (!existsSync(from)) return 0;
  const names = readdirSync(from, { withFileTypes: true }).filter((e) => e.isFile() && CLIP_NAME.test(e.name)).map((e) => e.name);
  for (const name of names) copyInto(join(from, name), join(to, name));
  return names.length;
}

/** Builds the manuals named in `languages` (default both). */
export function buildAll({ outDir, versionFile, versionId, channel, languages }) {
  const theme = JSON.parse(readFileSync(join(pdfDir, "theme.json"), "utf8"));
  const branding = JSON.parse(readFileSync(resolve(pdfDir, theme.brandingFile), "utf8"));
  theme.brandSlug = branding.slug;
  const brandingDir = resolve(pdfDir, theme.wordmark.dir);
  const info = readVersionInfo(versionFile ?? join(repoRoot, "version.txt"), channel ?? process.env.HALFCUBE_CHANNEL);
  let version = info.version;
  if (versionId) {
    if (!/^v(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$/.test(versionId)) throw new Error(`--version-id ${versionId} ist keine Version mit fünf Zahlen.`);
    version = info.version.replace(/^v[\d.]+/, versionId);
  }
  const results = [];
  for (const manual of MANUALS) {
    if (languages && !languages.includes(manual.lang)) continue;
    const credit = theme.credit[manual.lang];
    results.push(buildManual({ ...manual, outDir, version, theme, brandName: branding.name, credit, brandingDir }));
  }
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify({ format: 1, version, languages: results }, null, 2)}\n`);
  return results;
}

function parseArguments(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (["--out-dir", "--channel", "--version-id", "--version-file", "--lang"].includes(arg)) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} braucht einen Wert.`);
      options[arg.slice(2)] = argv[i + 1];
      i += 1;
    } else throw new Error(`Unbekannte Option ${arg}.`);
  }
  return options;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArguments(process.argv.slice(2));
    const languages = o.lang ? [o.lang] : undefined;
    if (languages && !MANUALS.some((m) => m.lang === o.lang)) throw new Error(`--lang ${o.lang}: erlaubt sind de und en.`);
    const outDir = resolve(o["out-dir"] ?? join(repoRoot, "_build", "handbuch-html"));
    const results = buildAll({
      outDir,
      versionFile: o["version-file"] ? resolve(o["version-file"]) : undefined,
      versionId: o["version-id"],
      channel: o.channel,
      languages,
    });
    for (const r of results) console.log(`HTML-Handbuch ${r.lang}: ${r.anchors} Kennungen, ${r.images} Bilder, ${r.clips} Clips -> ${join(outDir, r.lang, "index.html")}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
