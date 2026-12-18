// The response headers of the website. The strict policy for the pages comes from hosting/_headers; the browser demo, which has to compile WebAssembly, gets
// the policy of config/demo/headers.ts for its own path. Both the _headers file of the built site and the demo block of the Caddy example are written from
// that one source, never typed twice.
import { CONTENT_TYPES, demoHeaders } from "../../config/demo/headers.ts";

export const DEMO_DIR = "demo";

/** The rules of a _headers file: [{ path, headers }]. */
export function readRules(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (/^\S/.test(line)) rules.push({ path: line.trim(), headers: {} });
    else {
      const at = line.indexOf(":");
      rules.at(-1).headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return rules;
}

/** The addresses a rule of a _headers file stands for: * matches anything. */
export const ruleRegex = (path) => new RegExp(`^${path.replace(/[.+?^${}()|[\]\\]/g, (c) => `\\${c}`).replace(/\*/g, ".*")}$`);

const block = (path, headers) => `${path}\n${Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`).join("\n")}\n`;

/** What the demo's own files send: the policy of the demo, plus what every page of the site sends and the demo's headers do not mention. */
export function demoRule(strict) {
  return { ...strict, ...demoHeaders };
}

/** The strict headers of the pages, the rule for /* of hosting/_headers. */
const strictOf = (rules) => {
  const strict = rules.find((r) => r.path === "/*")?.headers;
  if (!strict) throw new Error("website/hosting/_headers braucht eine Regel für /*.");
  return strict;
};

/** The value of the header that keeps files with a checksum in their name for good. */
function keepForGood(rules) {
  const found = rules.find((r) => r.headers["Cache-Control"]);
  if (!found) throw new Error('website/hosting/_headers braucht eine Regel mit "Cache-Control" für /assets/*.');
  return found.headers["Cache-Control"];
}

/**
 * The _headers file of a site that contains the demo. The pages keep the strict policy and the demo path has its own, and no address matches both
 * rules: hosts differ in what they do when two rules name the same header (replace, join, or the first one wins), and a joined policy would block WebAssembly.
 * topLevel: the files and folders at the top of the site, [{ name, folder }].
 */
export function headersWithDemo(committed, topLevel) {
  const rules = readRules(committed);
  const strict = strictOf(rules);
  const rest = rules.filter((r) => r.path !== "/*");
  // the folders of the pages are always covered, also in a build without the manual
  const entries = [...new Map([...["de", "en", "assets", "handbuch"].map((name) => [name, { name, folder: true }]), ...topLevel.map((e) => [e.name, e])]).values()];
  const pages = ["/", ...entries.filter((e) => e.name !== DEMO_DIR).map((e) => (e.folder ? `/${e.name}/*` : `/${e.name}`))];
  const cache = { "Cache-Control": keepForGood(rest) };
  return [
    "# Written by website/build.mjs. The pages keep the strict policy, the demo has its own (config/demo/headers.ts).",
    "# No address matches two of the rules that set a policy.",
    "",
    ...pages.map((path) => block(path, strict)),
    block(`/${DEMO_DIR}/*`, demoRule(strict)),
    ...rest.map((r) => block(r.path, r.headers)),
    block(`/${DEMO_DIR}/assets/*`, cache),
    block(`/${DEMO_DIR}/engine/*`, cache),
  ].join("\n");
}

const CADDY_BEGIN = "# >>> demo: written by node website/tools/hosting.mjs, do not edit by hand";
const CADDY_END = "# <<< demo";

/** The part of the Caddy example for the demo path, between two marker lines. */
export function caddyDemo(committed) {
  const rules = readRules(committed);
  const cache = keepForGood(rules.filter((r) => r.path !== "/*"));
  const policy = Object.entries(demoRule(strictOf(rules))).map(([name, value]) => `\t\t\t${name} "${value}"`);
  const types = Object.entries(CONTENT_TYPES).map(([extension, type], i) => `\t\t@type${i} path *${extension}\n\t\theader @type${i} Content-Type "${type}"`);
  return [
    `\t${CADDY_BEGIN}`,
    "\t# The demo compiles WebAssembly, so its path replaces the policy of the pages. The files lie next to packed copies (.br, .gz).",
    `\thandle /${DEMO_DIR}/* {`,
    "\t\theader {",
    ...policy,
    "\t\t}",
    ...types,
    `\t\theader /${DEMO_DIR}/assets/* Cache-Control "${cache}"`,
    `\t\theader /${DEMO_DIR}/engine/* Cache-Control "${cache}"`,
    "\t\tfile_server {",
    "\t\t\tprecompressed br gzip",
    "\t\t}",
    "\t}",
    `\t${CADDY_END}`,
  ].join("\n");
}

/** The Caddy example with its demo part replaced by a freshly written one. */
export function caddyExample(text, committed) {
  const begin = text.indexOf(`\t${CADDY_BEGIN}`);
  const end = text.indexOf(`\t${CADDY_END}`);
  if (begin < 0 || end < begin) throw new Error(`website/hosting/Caddyfile.example braucht die Zeilen "${CADDY_BEGIN}" und "${CADDY_END}".`);
  return text.slice(0, begin) + caddyDemo(committed) + text.slice(end + CADDY_END.length + 1);
}

/**
 * What is wrong with the _headers file of a built site: every address needs exactly one rule that sets a policy, the strict one for the pages and the demo's own
 * for everything below /demo/; the demo's files send the headers of config/demo/headers.ts, and only files with a checksum in their name are kept for good.
 * files: the paths of the built site without a leading slash; committed: the text of hosting/_headers.
 */
export function headerProblems(files, headersText, committed, { demo }) {
  const rules = readRules(headersText).map((r) => ({ ...r, match: ruleRegex(r.path) }));
  const strict = strictOf(readRules(committed));
  const problems = [];
  const addresses = ["/", ...files.filter((f) => f !== "_headers").map((f) => `/${f}`)];
  for (const address of addresses) {
    const own = demo && address.startsWith(`/${DEMO_DIR}/`);
    const policies = rules.filter((r) => r.match.test(address) && r.headers["Content-Security-Policy"] !== undefined);
    if (policies.length !== 1) problems.push(`_headers: ${address} hat ${policies.length} Regeln mit einer Richtlinie (nötig: genau eine).`);
    else {
      const [{ headers }] = policies;
      for (const [name, value] of Object.entries(own ? demoRule(strict) : strict)) if (headers[name] !== value) problems.push(`_headers: ${address}: ${name} ist nicht ${own ? "die der Demo" : "die der Seiten"} (config/demo/headers.ts, hosting/_headers).`);
    }
    const kept = rules.some((r) => r.match.test(address) && /\bimmutable\b/.test(r.headers["Cache-Control"] ?? ""));
    const hashed = /^\/(?:demo\/)?assets\//.test(address) || (demo === true && address.startsWith(`/${DEMO_DIR}/engine/`));
    if (kept !== hashed) problems.push(`_headers: ${address} ${hashed ? "wird nicht" : "wird"} für immer zwischengespeichert, ${hashed ? "obwohl der Name vom Inhalt abhängt" : "obwohl der Name gleich bleibt"}.`);
  }
  return problems;
}
