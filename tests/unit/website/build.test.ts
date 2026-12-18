// Builds the website without the manual into a temporary folder and looks at the result: every link leads somewhere, nothing comes from another server,
// nothing that the security headers would block, the early-access label and the owner's data come from one place.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeDemoFixture } from "./demo-fixture.ts";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../website/build.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as checkModule from "../../../website/check.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as pageModule from "../../../website/lib/page.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as headerModule from "../../../website/tools/server.mjs";

interface Page {
  key: string;
  path: [string, string];
}
interface Data {
  reports: boolean;
  site: { earlyAccess: boolean; repository: string; collection: string };
  releases: { all: unknown[]; newest: unknown; byChannel: Record<string, unknown> };
  functions: { total: number; areas: { items: { title: [string, string]; items: { title: [string, string] }[] }[] }[]; problems: string[] };
  parts: { parts: { id: string; path?: string }[] };
  ownerMissing: string[];
}
interface Result {
  outDir: string;
  assets: string;
  data: Data;
  pages: Map<string, Page>;
  files: string[];
}
const { build, linkManual, withSystemDark } = buildModule as unknown as {
  build: (options: { outDir: string; manual: boolean; env?: Record<string, string>; demoFolder?: string }) => Promise<Result>;
  linkManual: (html: string, options: Record<string, unknown>) => string;
  withSystemDark: (css: string) => string;
};
const { pageProblems, wrongWords } = checkModule as unknown as {
  pageProblems: (path: string, html: string, options: { exists: (f: string) => boolean; idsOf: (f: string) => Set<string>; repository: string }) => string[];
  wrongWords: (path: string, html: string) => string[];
};
const { makeContext, renderPage } = pageModule as unknown as { makeContext: (options: Record<string, unknown>) => unknown; renderPage: (context: unknown) => string };
const { readHeaders } = headerModule as unknown as { readHeaders: (text: string) => { match: RegExp; headers: Record<string, string> }[] };

let folder = "";
let result: Result;
const read = (path: string) => readFileSync(join(result.outDir, path), "utf8");
const render = (data: Data, key: string, lang = "de") => renderPage(makeContext({ data, pages: result.pages, assets: result.assets, page: result.pages.get(key), lang }));

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "halfcube-website-"));
  writeDemoFixture(join(folder, "demo"));
  result = await build({ outDir: join(folder, "site"), manual: false, env: {}, demoFolder: join(folder, "demo") });
}, 60_000);
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe("the built website", () => {
  it("has every page in both languages", () => {
    const html = result.files.filter((f) => /^(de|en)\//.test(f));
    expect(html).toHaveLength(result.pages.size * 2);
    expect(html.filter((f) => !read(f).includes(`<html lang="${f.slice(0, 2)}"`))).toEqual([]);
  });

  it("has no dead links, no foreign servers and nothing the security headers block", () => {
    const files = new Set(result.files);
    const ids = (file: string) => new Set([...read(file).matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]!));
    const problems = result.files
      .filter((f) => f.endsWith(".html"))
      .flatMap((f) => [...pageProblems(f, read(f), { exists: (x) => files.has(x) || x.startsWith("handbuch/"), idsOf: (x) => (x.startsWith("handbuch/") ? new Set(["712-wenn-dann-mit-if-in-formeln"]) : ids(x)), repository: result.data.site.repository }), ...wrongWords(f, read(f))]);
    expect(problems.filter((p) => !p.includes("handbuch/"))).toEqual([]);
  });

  it("lists exactly the functions of the program", () => {
    expect(result.data.functions.problems).toEqual([]);
    expect(read("de/funktionen.html").match(/aria-controls="[^"]*"[^>]*class="fe|class="fe[^"]*"/g)).toHaveLength(result.data.functions.total);
  });

  it("contains no machine paths and nothing private", () => {
    const texts = result.files.filter((f) => /\.(html|js|css|txt|xml|json)$/.test(f) && !f.includes("/licenses/"));
    expect(texts.filter((f) => /[A-Z]:[\\/](?:Users|Projekte)|\/Users\/|intern\/|\.claude/.test(read(f)))).toEqual([]);
  });

  it("shows no copyright line", () => {
    expect(result.files.filter((f) => f.endsWith(".html") && read(f).includes("©"))).toEqual([]);
  });

  it("keeps search engines out while address or owner are missing", () => {
    expect(read("robots.txt")).toContain("Disallow: /");
    expect(read("de/index.html")).toContain('content="noindex"');
  });
});

describe("one place for each setting", () => {
  // these two pages quote the program's own lists, where the words may appear as the name of a function
  const own = () => [...result.pages.keys()].filter((key) => key !== "functions" && key !== "changes");

  it("takes the early-access label off every page", () => {
    const data = { ...result.data, site: { ...result.data.site, earlyAccess: false } };
    expect(own().filter((key) => /Frühphase/.test(render(data, key, "de")))).toEqual([]);
    expect(own().filter((key) => /early (access|stage)/i.test(render(data, key, "en")))).toEqual([]);
    expect(render(result.data, "start")).toContain("Frühphase");
    expect(render(result.data, "download", "en")).toMatch(/early stage/);
  });

  it("stays calm while no version is published", () => {
    const data = { ...result.data, releases: { all: [], newest: null, byChannel: { release: null, beta: null, nightly: null } } };
    expect(own().filter((key) => /undefined|null\b|Setup-v/.test(render(data, key)))).toEqual([]);
    expect(render(data, "download")).toContain("Noch ist keine Version zum Herunterladen da.");
  });

  it("describes sending a bug report only while the program can send one", () => {
    const configured = (JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "config", "report-relay.json"), "utf8")) as { endpoint: string }).endpoint !== "";
    expect(/Cloudflare|Discord/.test(read("de/datenschutz.html"))).toBe(configured);
    for (const [lang, title, other] of [["de", "Fehler melden im Programm", "Datenschutzerklärung von Discord"], ["en", "Reporting a bug in the program", "Privacy policy of Discord"]] as const) {
      const on = render({ ...result.data, reports: true }, "privacy", lang);
      expect(on).toContain(title);
      expect(on).toContain(other);
      expect(on).not.toContain("{product}");
      expect(wrongWords(`${lang}/privacy.html`, on)).toEqual([]);
      expect(render({ ...result.data, reports: false }, "privacy", lang)).not.toMatch(/Cloudflare|Discord/);
    }
  });

  it("writes the owner's data into legal notice and privacy", async () => {
    const file = join(folder, "owner.json");
    const owner = { name: "Erika <Muster>", street: "Musterweg 1", postalCode: "12345", city: "Musterstadt", country: "Deutschland", email: "post@example.org", phone: "", hosting: { provider: "Beispiel GmbH", address: "Beispielweg 2", accessLog: true, logDays: 7 } };
    writeFileSync(file, JSON.stringify(owner));
    const own = await build({ outDir: join(folder, "own"), manual: false, env: { HALFCUBE_WEBSITE_OWNER: file }, demoFolder: join(folder, "demo") });
    const imprint = readFileSync(join(own.outDir, "de", "impressum.html"), "utf8");
    const privacy = readFileSync(join(own.outDir, "en", "privacy.html"), "utf8");
    expect(own.data.ownerMissing).toEqual([]);
    expect(imprint).toContain("Erika &lt;Muster&gt;");
    expect(imprint).toContain('href="mailto:post@example.org"');
    expect(imprint).not.toContain("Vorschau");
    expect(privacy).toContain("Beispiel GmbH");
    expect(privacy).toMatch(/\b7\b/);
    expect(privacy).not.toContain("Preview");
  }, 60_000);
});

describe("the headers", () => {
  const rules = readHeaders(readFileSync("website/hosting/_headers", "utf8"));
  const headers = rules[0]!.headers;

  it("allow only files of the site and no inline scripts", () => {
    expect(headers["Content-Security-Policy"]).toContain("default-src 'none'");
    expect(headers["Content-Security-Policy"]).not.toMatch(/unsafe|https?:|\*/);
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(headers["Cross-Origin-Embedder-Policy"]).toBe("require-corp");
  });

  it("are the same for Caddy", () => {
    const caddy = readFileSync("website/hosting/Caddyfile.example", "utf8");
    for (const [name, value] of rules.flatMap((r) => Object.entries(r.headers))) expect(caddy).toContain(`${name} "${value}"`);
  });

  it("keep only files with a changing name for good", () => {
    const keeps = (path: string) => rules.some((r) => r.match.test(path) && r.headers["Cache-Control"]);
    expect([keeps("/assets/abc/site.css"), keeps("/de/index.html"), keeps("/handbuch/de/manual.css")]).toEqual([true, false, false]);
  });
});

describe("small steps of the build", () => {
  it("repeats the dark theme for visitors without scripts", () => {
    const css = withSystemDark(':root[data-theme="dark"] {\n  --a: 1;\n}\n');
    expect(css).toContain("@media (prefers-color-scheme: dark) {\n:root:not([data-theme]) {");
  });

  it("links the manual to the site and takes its copyright line off", () => {
    const html = '<head></head><p class="doc-version">Version v1</p><footer class="page-end"><span>© 2026 X</span><span>Y</span></footer>';
    const out = linkManual(html, { lang: "de", assets: "assets/a", startPath: "de/index.html", texts: { back: "Zur Website", other: "English" } });
    expect(out).toContain('href="../../de/index.html"');
    expect(out).toContain('href="../../handbuch/en/index.html"');
    expect(out).not.toContain("©");
    expect(() => linkManual("<p>other</p>", { lang: "de", texts: {} })).toThrow("linkManual");
  });
});
