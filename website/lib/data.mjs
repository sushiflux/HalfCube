// Everything the pages show that is not written for the website itself: configuration, product name, functions, changes, releases, parts, licences.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseRelayEndpoint } from "../../config/report-relay.ts";
import { THIRD_PARTY } from "../../app/src/about/third-party.generated.ts";
import { compareVersionIds, inlineTokens, parseChangelog } from "../../app/src/updates/changelog.ts";
import { HIGHLIGHTS, ICONS } from "../content/function-symbols.mjs";
import { escapeHtml } from "./html.mjs";
import { repoRoot, websiteRoot } from "./paths.mjs";

export const LANGUAGES = ["de", "en"];
const readText = (...parts) => readFileSync(join(...parts), "utf8");
const readJson = (...parts) => JSON.parse(readText(...parts));
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const pair = (o) => [o.de, o.en];

export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => ({ ä: "ae", ö: "oe", ü: "ue", ß: "ss" })[letter])
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// ---------- configuration ----------

/** The owner's data; HALFCUBE_WEBSITE_OWNER names another file of the same shape. */
export function loadOwner(env = process.env) {
  const own = env.HALFCUBE_WEBSITE_OWNER;
  const file = own ? resolve(own) : join(websiteRoot, "config", "owner.json");
  return readJson(file);
}

const filled = (v) => typeof v === "string" && v.trim() !== "";

/** What is still missing for the pages Impressum and Datenschutz, as messages; empty = complete. */
export function ownerProblems(owner) {
  const problems = [];
  const names = { name: "Name", street: "Straße und Hausnummer", postalCode: "Postleitzahl", city: "Ort", country: "Land", email: "E-Mail-Adresse" };
  for (const [key, label] of Object.entries(names)) if (!filled(owner[key])) problems.push(`Impressum: ${label} fehlt ("${key}").`);
  if (filled(owner.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.email.trim())) problems.push('Impressum: Die E-Mail-Adresse ist unvollständig ("email").');
  const h = owner.hosting ?? {};
  if (!filled(h.provider)) problems.push('Datenschutz: Der Anbieter des Servers fehlt ("hosting.provider").');
  if (!filled(h.address)) problems.push('Datenschutz: Die Anschrift des Anbieters fehlt ("hosting.address").');
  if (typeof h.accessLog !== "boolean") problems.push('Datenschutz: Es fehlt, ob der Server ein Zugriffsprotokoll führt ("hosting.accessLog": true oder false).');
  if (h.accessLog === true && !(Number.isInteger(h.logDays) && h.logDays > 0)) problems.push('Datenschutz: Es fehlt, nach wie vielen Tagen das Protokoll gelöscht wird ("hosting.logDays").');
  return problems;
}

export function siteProblems(site) {
  const problems = [];
  if (typeof site.earlyAccess !== "boolean") problems.push('config/site.json: "earlyAccess" muss true oder false sein.');
  if (typeof site.demo !== "boolean") problems.push('config/site.json: "demo" muss true oder false sein.');
  if (!filled(site.collection)) problems.push('config/site.json: "collection" (Name der Teilesammlung) fehlt.');
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(site.repository ?? "")) problems.push('config/site.json: "repository" muss eine Adresse der Form https://github.com/<Konto>/<Projekt> sein.');
  if (site.siteUrl !== "" && !/^https:\/\/[^/\s]+$/.test(site.siteUrl ?? "")) problems.push('config/site.json: "siteUrl" muss leer sein oder mit https:// beginnen und ohne Schrägstrich enden.');
  return problems;
}

// ---------- releases ----------

export const CHANNELS = ["release", "beta", "nightly"];
export const CHANNEL_NAMES = { release: "Release", beta: "Beta", nightly: "Nightly" };
const CHANNEL_SIGNS = { release: "", beta: "β", nightly: "α" };

/** Checks config/releases.json; returns messages. */
export function releaseProblems(list) {
  const problems = [];
  list.forEach((r, i) => {
    const where = `config/releases.json, Eintrag ${i + 1}`;
    if (!CHANNELS.includes(r.channel)) problems.push(`${where}: "channel" muss ${CHANNELS.join(", ")} sein.`);
    if (!/^v\d+(\.\d+){4}$/.test(r.version ?? "")) problems.push(`${where}: "version" fehlt oder hat eine falsche Form.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "")) problems.push(`${where}: "date" muss die Form JJJJ-MM-TT haben.`);
    // the tag goes into addresses of the pages: a version, and behind it at most the channel
    if (!/^v\d+(\.\d+)+(-(nightly|beta))?$/.test(r.tag ?? "")) problems.push(`${where}: "tag" fehlt oder hat eine falsche Form.`);
    if (!/^[\w.-]+\.exe$/.test(r.setup?.file ?? "") || !(r.setup?.bytes > 0) || !/^[0-9a-f]{64}$/.test(r.setup?.sha256 ?? "")) problems.push(`${where}: "setup" braucht file, bytes und sha256.`);
    if (!(r.documentFormat > 0)) problems.push(`${where}: "documentFormat" fehlt.`);
  });
  return problems;
}

/** The releases, newest first, with the addresses on GitHub; newest = the one the download page offers. */
export function releasesOf(list, repository) {
  const sorted = [...list]
    .sort((a, b) => compareVersionIds(b.version, a.version) || (a.date < b.date ? 1 : -1))
    .map((r) => {
      const sign = CHANNEL_SIGNS[r.channel];
      return {
        ...r,
        name: CHANNEL_NAMES[r.channel],
        // a full release is shown with its short version, which is its tag
        label: sign ? `${r.version} (${sign})` : r.tag,
        page: `${repository}/releases/tag/${r.tag}`,
        url: `${repository}/releases/download/${r.tag}/${r.setup.file}`,
      };
    });
  // the most tested channel that has a version comes first
  const newest = CHANNELS.map((c) => sorted.find((r) => r.channel === c)).find(Boolean) ?? null;
  return { all: sorted, newest, byChannel: Object.fromEntries(CHANNELS.map((c) => [c, sorted.find((r) => r.channel === c) ?? null])) };
}

// ---------- functions ----------

const KEY_NAMES = { Ctrl: "Strg", Shift: "Umschalt", Del: "Entf", Backspace: "Rücktaste", Enter: "Eingabe", Space: "Leertaste", Home: "Pos1", End: "Ende" }; // as the program writes them (app/src/features/data.ts)
const keyCaps = (key, lang) =>
  key.split(", ").map((combo) =>
    combo === "+"
      ? combo
      : combo
          .split("+")
          .map((k) => (lang === "de" ? (KEY_NAMES[k] ?? k) : k))
          .join("+"),
  );

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const KEEP_CASE = /^(viewBox|pathLength|preserveAspectRatio)$/;
/** One node of a symbol as SVG text. Its styles become attributes, because the pages allow no inline styles. */
function glyphNode(n) {
  const attributes = { ...n.a, ...n.s };
  const text = Object.entries(attributes)
    .map(([k, v]) => ` ${KEEP_CASE.test(k) ? k : kebab(k)}="${escapeHtml(String(v))}"`)
    .join("");
  return n.c ? `<${n.t}${text}>${n.c.map(glyphNode).join("")}</${n.t}>` : `<${n.t}${text}/>`;
}

/** The symbols of the program. Its module collects the symbol files with a feature of its bundler, so a copy with plain imports is read instead. */
export async function loadGlyphs() {
  const ui = join(repoRoot, "app", "src", "ui");
  const url = (file) => JSON.stringify(pathToFileURL(file).href);
  const files = readdirSync(join(ui, "glyphs"))
    .filter((f) => f.endsWith(".ts"))
    .sort();
  const source = readText(ui, "glyph-data.ts");
  const replaced = source
    .replace('from "./glyph-scale.ts"', `from ${url(join(ui, "glyph-scale.ts"))}`)
    .replace(/const found = import\.meta\.glob[^;]*;/, `const found = {${files.map((f, i) => `${JSON.stringify(`./glyphs/${f}`)}: { default: set${i} }`).join(",")}};`);
  if (replaced.includes("import.meta.glob")) throw new Error("app/src/ui/glyph-data.ts hat eine neue Form; website/lib/data.mjs (loadGlyphs) anpassen.");
  const copy = join(tmpdir(), `halfcube-website-glyphs-${process.pid}.mts`);
  writeFileSync(copy, `${files.map((f, i) => `import set${i} from ${url(join(ui, "glyphs", f))};`).join("\n")}\n${replaced}`);
  try {
    return (await import(pathToFileURL(copy).href)).glyphData;
  } finally {
    rmSync(copy, { force: true });
  }
}

/** Every entry of docs/funktionen/funktionen.json, unchanged and in its order, with an address, the program's own symbol and the names for the start page. */
export async function loadFunctions() {
  const text = readText(repoRoot, "docs", "funktionen", "funktionen.json");
  const glyphs = await loadGlyphs();
  const problems = [];
  const ids = new Set();
  const used = new Set();
  const symbols = new Map();
  const entry = (area, over) => (item) => {
    const id = `${over}.${slug(item.title.en)}`;
    if (ids.has(id)) problems.push(`Zwei Funktionen haben dieselbe Adresse: ${id}`);
    ids.add(id);
    const symbol = ICONS[area]?.[item.title.de];
    if (symbol) {
      used.add(`${area}/${item.title.de}`);
      if (glyphs[symbol]) symbols.set(symbol, glyphs[symbol].map(glyphNode).join(""));
      else problems.push(`Das Programm hat kein Symbol "${symbol}".`);
    }
    return {
      id,
      title: pair(item.title),
      note: item.note ? pair(item.note) : null,
      keys: item.key ? [keyCaps(item.key, "de"), keyCaps(item.key, "en")] : null,
      symbol: symbol ?? null,
      items: (item.items ?? []).map(entry(area, id)),
    };
  };
  const areas = JSON.parse(text).areas.map((a) => {
    const items = a.items.map(entry(a.id, a.id));
    const highlights = (HIGHLIGHTS[a.id] ?? []).map((title) => {
      const found = items.find((i) => i.title[0] === title);
      if (!found) problems.push(`Startseite: Die Funktion "${title}" gibt es im Bereich "${a.id}" nicht mehr.`);
      return found;
    });
    return { id: a.id, title: pair(a.title), summary: pair(a.summary), items, highlights: highlights.filter(Boolean), count: items.reduce((n, i) => n + 1 + i.items.length, 0) };
  });
  for (const [area, list] of Object.entries(ICONS)) for (const title of Object.keys(list)) if (!used.has(`${area}/${title}`)) problems.push(`Symbol ohne Funktion: ${area} / ${title}`);
  return { areas, symbols, problems, total: ids.size, digest: sha256(text) };
}

// ---------- changes ----------

/** The entries of the published changelogs, newest first, in both languages: [{ id, date, channel, sections }]. */
export function loadChanges() {
  const files = { release: "CHANGELOG.md", beta: "CHANGELOG.beta.md", nightly: "CHANGELOG.nightly.md" };
  const read = (lang) =>
    Object.entries(files)
      .filter(([, file]) => existsSync(join(repoRoot, file)))
      .flatMap(([channel, file]) => parseChangelog(readText(repoRoot, file), lang).map((e) => ({ ...e, channel })))
      .filter((e) => e.id)
      .sort((a, b) => compareVersionIds(b.id, a.id));
  return LANGUAGES.map(read);
}

/** A changelog line as HTML. */
export const inlineHtml = (text) =>
  inlineTokens(text)
    .map((t) => (t.kind === "strong" ? `<b>${escapeHtml(t.text)}</b>` : t.kind === "code" ? `<code>${escapeHtml(t.text)}</code>` : escapeHtml(t.text)))
    .join("");

export { compareVersionIds };

// ---------- parts ----------

/** The parts with the size of their files and the format they are written in. */
export function loadParts() {
  const data = readJson(websiteRoot, "content", "parts.json");
  const parts = data.parts.map((p) => {
    const file = join(websiteRoot, "assets", "parts", `${p.id}.hcube`);
    const bytes = readFileSync(file);
    return { ...p, slugs: p.title.map(slug), bytes: bytes.length };
  });
  return { ...data, parts, documentFormat: documentFormat() };
}

/** The file format this working state writes the parts with (none of them places a component several times), so a release has to read it. */
export function documentFormat() {
  const constant = readJson(repoRoot, "protocol", "engine-protocol.json").constants.find((c) => c.name === "documentFormatPlain");
  return constant.value;
}

// ---------- everything ----------

export async function loadAll({ env = process.env } = {}) {
  // HALFCUBE_WEBSITE_SITE names another file of the same shape (the tests build a site with the demo switched off)
  const site = env.HALFCUBE_WEBSITE_SITE ? readJson(resolve(env.HALFCUBE_WEBSITE_SITE)) : readJson(websiteRoot, "config", "site.json");
  const list = readJson(websiteRoot, "config", "releases.json").releases;
  const problems = [...siteProblems(site), ...releaseProblems(list)];
  const brand = readJson(repoRoot, "branding", "branding.json");
  const functions = await loadFunctions();
  if (problems.length) throw new Error(problems.join("\n"));
  const releases = releasesOf(list, site.repository);
  const parts = loadParts();
  const owner = loadOwner(env);
  return {
    site,
    brand,
    owner,
    ownerMissing: ownerProblems(owner),
    releases,
    functions,
    /** true while the newest published version does not have exactly the functions of this working state */
    functionsNewer: releases.newest?.functions !== functions.digest,
    changes: loadChanges(),
    parts,
    /** true while the newest published version cannot open the parts */
    partsNewer: (releases.newest?.documentFormat ?? 0) < parts.documentFormat,
    thirdParty: THIRD_PARTY,
    /** true while the program can send bug reports (an address is set); the privacy page describes it then */
    reports: parseRelayEndpoint(readJson(repoRoot, "config", "report-relay.json")) !== undefined,
    pictures: readJson(websiteRoot, "content", "pictures.json"),
  };
}
