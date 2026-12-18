// The browser demo inside the website: taken from its finished folder, linked in few places, with a clear message while it is not built, switched off by one
// setting, and served under /demo/ with its own headers while every other page keeps the strict policy. The server is the one the website checks use.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoHeaders } from "../../../config/demo/headers.ts";
import { writeDemoFixture } from "./demo-fixture.ts";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../website/build.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as checkModule from "../../../website/check.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as demoModule from "../../../website/lib/demo.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as hostingModule from "../../../website/lib/hosting.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as exampleModule from "../../../website/tools/hosting.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as serverModule from "../../../website/tools/server.mjs";

interface Built {
  outDir: string;
  files: string[];
  data: { demo: { mb: number } | null };
}
type Options = { outDir: string; manual: boolean; env: Record<string, string>; demoFolder: string };
const { build } = buildModule as unknown as { build: (options: Options) => Promise<Built> };
const { demoProblems } = checkModule as unknown as { demoProblems: (files: Set<string>, pages: Map<string, string>, demo: boolean) => string[] };
const { demoMissing, demoWeight, demoChannels, demoChannelProblem } = demoModule as unknown as { demoMissing: (folder: string) => string; demoWeight: (folder: string) => number; demoChannels: (folder: string) => string[]; demoChannelProblem: (folder: string) => string };
const { check } = checkModule as unknown as { check: (options: { folder: string; preview?: boolean }) => Promise<{ problems: string[] }> };
const { headerProblems } = hostingModule as unknown as { headerProblems: (files: string[], headers: string, committed: string, options: { demo: boolean }) => string[] };
const { currentExample } = exampleModule as unknown as { currentExample: () => { upToDate: boolean; text: string } };
const { serve } = serverModule as unknown as { serve: (folder: string) => Promise<{ address: string; close: () => void }> };

const committed = readFileSync("website/hosting/_headers", "utf8");
const strict = Object.fromEntries(committed.split("\n").filter((l) => /^\s+\S/.test(l) && !l.includes("Cache-Control")).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
const FIXTURE_OPTIONS = { manual: false, env: {} };

let folder = "";
let demoFolder = "";
let on: Built;
const read = (built: Built, path: string) => readFileSync(join(built.outDir, path), "utf8");

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "halfcube-website-demo-"));
  demoFolder = join(folder, "demo-source");
  writeDemoFixture(demoFolder);
  on = await build({ ...FIXTURE_OPTIONS, outDir: join(folder, "on"), demoFolder });
}, 60_000);
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("taking the finished demo into the site", () => {
  it("puts the whole folder, with its packed copies, below /demo/", () => {
    for (const path of ["demo/index.html", "demo/index.html.br", "demo/index.html.gz", "demo/engine/halfcube-engine-2222222222.wasm.br", "demo/notices-de.html", "demo/assets/demo-abc123.js"]) expect(on.files).toContain(path);
  });

  it("says what to do while the demo has not been built", async () => {
    const empty = join(folder, "empty");
    mkdirSync(empty);
    expect(demoMissing(empty)).toMatch(/npm run build:demo/);
    expect(demoMissing(empty)).toMatch(/"demo" auf false/);
    await expect(build({ ...FIXTURE_OPTIONS, outDir: join(folder, "none"), demoFolder: empty })).rejects.toThrow(/Browser-Demo ist nicht gebaut/);
  });

  it("notices a demo folder that is not complete", () => {
    const half = join(folder, "half");
    writeDemoFixture(half);
    rmSync(join(half, "engine"), { recursive: true });
    expect(demoMissing(half)).toMatch(/fehlt die Engine/);
  });

  it("names the size of a first visit from the packed files of the page, the engine and the fonts", () => {
    expect(demoWeight(demoFolder)).toBeGreaterThan(0);
    expect(on.data.demo?.mb).toBe(1);
  });

  it("refuses a Dev build of the demo for the published site, and lets it pass for a preview", async () => {
    expect(demoChannels(demoFolder)).toEqual(["release"]);
    expect(demoChannelProblem(demoFolder)).toBe("");
    const dev = join(folder, "demo-dev");
    writeDemoFixture(dev, "dev");
    expect(demoChannelProblem(dev)).toMatch(/Dev-Bau.*HALFCUBE_CHANNEL=release npm run build:demo/);
    const nothing = join(folder, "demo-nothing");
    writeDemoFixture(nothing);
    writeFileSync(join(nothing, "assets", "demo-abc123.js"), "export const demo = 1;\n");
    expect(demoChannelProblem(nothing)).toMatch(/kein Baukanal/);
    const site = await build({ ...FIXTURE_OPTIONS, outDir: join(folder, "site-dev"), demoFolder: dev });
    expect((await check({ folder: site.outDir })).problems.join("\n")).toMatch(/Dev-Bau/);
    expect((await check({ folder: site.outDir, preview: true })).problems.join("\n")).not.toMatch(/Dev-Bau/);
    expect((await check({ folder: on.outDir })).problems.join("\n")).not.toMatch(/Dev-Bau/);
  });

  it("leaves the demo and every link to it out when it is switched off", async () => {
    const dir = join(folder, "site-off");
    const off = await buildWithoutDemo(dir);
    expect(off.data.demo).toBeNull();
    expect(off.files.filter((f) => f.startsWith("demo/"))).toEqual([]);
    expect(read(off, "_headers")).toBe(committed);
    const pages = new Map(off.files.filter((f) => f.endsWith(".html")).map((f) => [f, read(off, f)] as const));
    expect([...pages.values()].filter((html) => /Im Browser ausprobieren|Try it in the browser|demo\/index\.html/.test(html))).toEqual([]);
    expect(demoProblems(new Set(off.files), pages, false)).toEqual([]);
  });
});

/** Builds with "demo": false from a changed copy of site.json: the real file stays as it is. */
async function buildWithoutDemo(outDir: string): Promise<Built> {
  const site = JSON.parse(readFileSync("website/config/site.json", "utf8")) as Record<string, unknown>;
  const copy = join(folder, "site-off-config.json");
  writeFileSync(copy, JSON.stringify({ ...site, demo: false }));
  return build({ manual: false, env: { HALFCUBE_WEBSITE_SITE: copy }, outDir, demoFolder });
}

describe("the entries", () => {
  const entry = /href="\.\.\/demo\/index\.html\?lang=(?:de|en)"/;

  it("are on the start page, in the rule section and on the download page, in both languages", () => {
    for (const path of ["de/index.html", "en/index.html"]) expect(read(on, path).match(new RegExp(entry, "g"))).toHaveLength(2);
    for (const path of ["de/download.html", "en/download.html"]) expect(read(on, path).match(new RegExp(entry, "g"))).toHaveLength(1);
    expect(read(on, "de/index.html")).toContain("Im Browser ausprobieren");
    expect(read(on, "en/index.html")).toContain("Try it in the browser");
    expect(read(on, "de/download.html")).toContain("Erst ansehen, dann laden");
  });

  it("hand the language of their page to the demo", () => {
    for (const lang of ["de", "en"]) for (const page of ["index", "download"]) expect(read(on, `${lang}/${page}.html`)).toContain(`href="../demo/index.html?lang=${lang}"`);
  });

  it("are nowhere else", () => {
    const other = on.files.filter((f) => /^(de|en)\/.*\.html$/.test(f) && !/(index|download|lizenzen|licences)\.html$/.test(f));
    expect(other.filter((f) => /demo\//.test(read(on, f).replace(/<a class="nl[^>]*>/g, "")))).toEqual([]);
  });

  it("say what works, what needs the program and how much a first visit loads", () => {
    const text = read(on, "de/download.html").replace(/<[^>]+>/g, " ");
    expect(text).toMatch(/Beispiele ansehen und ändern, ein neues Teil zeichnen und es als \.hcube-Datei speichern/);
    expect(text).toMatch(/gibt es nur im Programm/);
    expect(text).toMatch(/Beim ersten Besuch lädt die Seite etwa 1\u00a0MB/);
  });

  it("carry the note for phones next to the link, and the stylesheet shows it exactly where the demo's own gate would", () => {
    const html = read(on, "en/index.html");
    expect(html.match(/<span class="no">Trying it in the browser needs a computer\.<\/span>/g)).toHaveLength(2);
    const css = readFileSync(join(on.outDir, on.files.find((f) => /assets\/\w+\/site\.css$/.test(f))!), "utf8");
    const gate = readFileSync("app/src/demo/ScreenGate.tsx", "utf8");
    const width = /MIN_WIDTH = (\d+)/.exec(gate)![1];
    expect(css).toContain(`@media not all and (min-width: ${width}px), not all and (any-pointer: fine)`);
  });

  it("link the licence page of the demo from the licence page and name the demo in the privacy page", () => {
    expect(read(on, "de/lizenzen.html")).toContain('href="../demo/notices-de.html"');
    expect(read(on, "en/licences.html")).toContain('href="../demo/notices-en.html"');
    expect(read(on, "de/datenschutz.html")).toMatch(/Die Demo rechnet ganz in deinem Browser/);
    expect(read(on, "en/privacy.html")).toMatch(/calculates entirely in your browser/);
  });
});

describe("the headers of the demo path", () => {
  let server: { address: string; close: () => void };
  beforeAll(async () => {
    server = await serve(on.outDir);
  });
  afterAll(() => server.close());

  const get = async (path: string, encoding = "br") => {
    const answer = await fetch(`${server.address}${path}`, { headers: { "Accept-Encoding": encoding } });
    return { status: answer.status, headers: answer.headers, text: await answer.text() };
  };
  // the checks run over http, where the server leaves out the header that asks for https
  const withoutHsts = (headers: Record<string, string>) => Object.entries(headers).filter(([name]) => name !== "Strict-Transport-Security");
  const demoWithoutHsts = withoutHsts({ ...strict, ...demoHeaders });
  const strictWithoutHsts = withoutHsts(strict);

  it("send exactly the headers of config/demo/headers.ts for every file below /demo/", async () => {
    for (const path of ["/demo/index.html", "/demo/assets/demo-abc123.js", "/demo/engine/halfcube-engine-2222222222.wasm", "/demo/engine/halfcube-engine-1111111111.mjs", "/demo/notices-en.html", "/demo/licenses/boost.txt"]) {
      const { headers } = await get(path);
      for (const [name, value] of demoWithoutHsts) expect([path, name, headers.get(name)]).toEqual([path, name, value]);
    }
    expect((await get("/demo/index.html")).headers.get("Content-Security-Policy")).toContain("script-src 'self' 'wasm-unsafe-eval'");
  });

  it("keep the strict policy for the rest of the site", async () => {
    for (const path of ["/", "/index.html", "/de/index.html", "/en/download.html", "/de/lizenzen.html", "/404.html", "/robots.txt", `/${on.files.find((f) => /^assets\/\w+\/site\.css$/.test(f))!}`]) {
      const { headers } = await get(path);
      for (const [name, value] of strictWithoutHsts) expect([path, name, headers.get(name)]).toEqual([path, name, value]);
      expect([path, headers.get("Content-Security-Policy")?.includes("wasm-unsafe-eval")]).toEqual([path, false]);
    }
  });

  it("name every type correctly, also for WebAssembly and modules", async () => {
    expect((await get("/demo/engine/halfcube-engine-2222222222.wasm")).headers.get("Content-Type")).toBe("application/wasm");
    expect((await get("/demo/engine/halfcube-engine-1111111111.mjs")).headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect((await get("/demo/assets/demo-abc123.js")).headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect((await get("/demo/assets/demo-abc123.css")).headers.get("Content-Type")).toBe("text/css; charset=utf-8");
    expect((await get("/demo/index.html")).headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  });

  it("send the packed copies, Brotli first, gzip when only that is accepted, and plain files otherwise", async () => {
    expect((await get("/demo/engine/halfcube-engine-2222222222.wasm", "br, gzip")).headers.get("Content-Encoding")).toBe("br");
    expect((await get("/demo/engine/halfcube-engine-2222222222.wasm", "gzip")).headers.get("Content-Encoding")).toBe("gzip");
    expect((await get("/demo/engine/halfcube-engine-2222222222.wasm", "identity")).headers.get("Content-Encoding")).toBeNull();
    expect((await get("/demo/index.html", "br")).headers.get("Vary")).toBe("Accept-Encoding");
  });

  it("keep only files with a checksum in their name for good", async () => {
    const kept = async (path: string) => (await get(path)).headers.get("Cache-Control") ?? "";
    for (const path of ["/demo/assets/demo-abc123.js", "/demo/engine/halfcube-engine-2222222222.wasm", "/demo/engine/halfcube-engine-1111111111.mjs"]) expect([path, await kept(path)]).toEqual([path, "public, max-age=31536000, immutable"]);
    for (const path of ["/demo/index.html", "/demo/notices-de.html", "/demo/licenses/boost.txt", "/de/index.html"]) expect([path, (await kept(path)).includes("immutable")]).toEqual([path, false]);
  });

  it("have exactly one rule that sets a policy for every address", () => {
    expect(headerProblems(on.files, read(on, "_headers"), committed, { demo: true })).toEqual([]);
  });
});

describe("the check", () => {
  it("finds two rules that both set a policy for the demo, which a host could join into one that blocks WebAssembly", () => {
    const overlapping = `${committed}\n/demo/*\n  Content-Security-Policy: ${demoHeaders["Content-Security-Policy"]}\n`;
    expect(headerProblems(on.files, overlapping, committed, { demo: true }).some((p) => p.includes("/demo/index.html hat 2 Regeln"))).toBe(true);
  });

  it("finds the strict policy on the demo and a demo policy on a page", () => {
    const text = read(on, "_headers");
    const swapped = text.replace(demoHeaders["Content-Security-Policy"], "default-src 'none'");
    expect(headerProblems(on.files, swapped, committed, { demo: true }).some((p) => p.includes("/demo/index.html") && p.includes("Content-Security-Policy"))).toBe(true);
    const loose = text.replace(`/de/*\n  Content-Security-Policy: ${strict["Content-Security-Policy"]}`, `/de/*\n  Content-Security-Policy: ${demoHeaders["Content-Security-Policy"]}`);
    expect(headerProblems(on.files, loose, committed, { demo: true }).some((p) => p.includes("/de/index.html"))).toBe(true);
  });

  it("finds a missing engine, a missing packed copy and a page without a link to the demo", () => {
    const files = new Set(on.files.filter((f) => !f.includes("engine/") || f.endsWith(".mjs") || f.endsWith(".br") || f.endsWith(".gz")));
    expect(demoProblems(files, new Map([["de/index.html", "<p></p>"]]), true).join("\n")).toMatch(/keine Engine/);
    const unpacked = new Set(on.files.filter((f) => f !== "demo/assets/demo-abc123.js.br"));
    expect(demoProblems(unpacked, new Map(), true).join("\n")).toMatch(/demo-abc123\.js: Es fehlt die gepackte Fassung/);
    expect(demoProblems(new Set(on.files), new Map(), true).join("\n")).toMatch(/Keine Seite verweist/);
  });

  it("finds links to a demo that is switched off", () => {
    const pages = new Map([["de/index.html", '<a href="../demo/index.html?lang=de">x</a>']]);
    expect(demoProblems(new Set(["de/index.html"]), pages, false).join("\n")).toMatch(/abgeschaltet/);
  });

  it("keeps the Caddy example in step with config/demo/headers.ts", () => {
    expect(currentExample().upToDate).toBe(true);
    const caddy = currentExample().text;
    for (const [name, value] of Object.entries(demoHeaders)) expect(caddy).toContain(`${name} "${value}"`);
    expect(caddy).toContain("precompressed br gzip");
    expect(caddy).toContain('Content-Type "application/wasm"');
  });
});
