// The browser demo under the path of the website, used like a visitor does: the entry on the start page, the demo that starts and calculates there, the headers
// of every answer below /demo/, the way back and to the download, and the note instead of the link on a phone. Called by check-behaviour.mjs; returns nothing,
// it reports through `expect` and `problems`.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { demoHeaders } from "../../config/demo/headers.ts";
import { readRules } from "../lib/hosting.mjs";

/** The headers a response below /demo/ must carry: the demo's own, without HSTS (the check runs over http). */
export function wantedDemoHeaders(committed) {
  const strict = readRules(committed).find((r) => r.path === "/*").headers;
  const { "Strict-Transport-Security": _hsts, ...wanted } = { ...strict, ...demoHeaders };
  return wanted;
}

/** The welcome of the program opens by itself (at the first start, and again once the example picker has closed); Esc closes it, as it does for a visitor. */
async function dismissWelcome(page, picture) {
  const welcome = page.getByRole("dialog");
  if (await welcome.waitFor({ state: "visible", timeout: 6000 }).then(() => true, () => false)) {
    await page.waitForTimeout(600);
    await picture(page, "demo-willkommen");
    await page.keyboard.press("Escape");
    await welcome.waitFor({ state: "hidden" });
  }
}

export async function checkDemo({ folder, server, browser, expect, problems, picture, committed, weightMb }) {
  if (!existsSync(join(folder, "demo", "index.html"))) return 0;
  const wanted = wantedDemoHeaders(committed);
  const before = problems.length;
  const open = async (path, options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "de-DE", extraHTTPHeaders: { "Accept-Encoding": "br, gzip" }, ...options });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(`${path}: ${e.message}`));
    await page.goto(`${server.address}${path}`, { waitUntil: "load" });
    return page;
  };

  // the entry on the start page leads to the demo, which starts and calculates under /demo/
  {
    // the browser speaks English, the page German: the demo takes the language and the dark view of the page it was opened from
    const page = await open("/de/index.html", { locale: "en-GB", colorScheme: "light" });
    await page.click(".hr [data-theme-button]");
    const answers = [];
    const outside = [];
    const errors = [];
    page.on("response", (r) => {
      const url = new URL(r.url());
      answers.push({ path: url.pathname, status: r.status(), headers: r.headers(), length: Number(r.headers()["content-length"] ?? 0) });
    });
    page.on("request", (r) => !r.url().startsWith(server.address) && !/^(blob|data):/.test(r.url()) && outside.push(r.url()));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    expect("Demo: Eintrag sichtbar", await page.locator(".say .trial > a").isVisible(), true);
    expect("Demo: Hinweis für Telefone versteckt", await page.locator(".say .trial .no").isVisible(), false);
    await picture(page, "demo-eintrag");
    answers.length = 0;
    await page.click(".say .trial > a");
    await page.waitForURL(/\/demo\/index\.html\?lang=de&mode=dark$/);
    await page.waitForSelector('[data-testid="demo-bar"]', { timeout: 120_000 });
    await page.waitForSelector('[data-testid="loading-screen"]', { state: "detached", timeout: 120_000 });
    await page.waitForSelector('[data-testid="tool-sketch"]:not([disabled])', { timeout: 60_000 });
    expect("Demo: Sprache und Ansicht der Seite", [await page.evaluate(() => document.documentElement.lang), await page.evaluate(() => document.documentElement.dataset.mode)], ["de", "dark"]);
    expect("Demo: eigene Seite, kein Rahmen", [await page.locator("iframe").count(), new URL(page.url()).pathname], [0, "/demo/index.html"]);
    expect("Demo: Engine geladen und gestartet", await page.locator('[data-testid="tool-sketch"]').isEnabled(), true);

    await dismissWelcome(page, picture);

    // calculating: a finished example opens and its bodies exist; a changed parameter changes the volume
    await page.click('[data-testid="demo-bar-examples"]');
    await page.click('[data-testid="demo-example-shelf"]');
    await page.waitForSelector('[data-testid="demo-examples"]', { state: "detached" });
    const facts = () =>
      page.evaluate(() => {
        const hooks = window.__halfcube;
        if (!hooks) return null;
        const view = hooks.model.getModelView();
        const doc = hooks.model.document.getSnapshot();
        return { id: doc.documentId, volumes: view.bodies.filter((b) => !b.preview).map((b) => b.volume), problems: view.steps.filter((s) => s.state === "error").length, parameter: doc.parameters.find((p) => p.name === "Breite")?.id };
      });
    const hooks = await page.evaluate(() => Boolean(window.__halfcube));
    if (hooks) {
      await page.waitForFunction(() => window.__halfcube.model.getModelView().bodies.some((b) => !b.preview && b.volume > 0), null, { timeout: 60_000 });
      const first = await facts();
      expect("Demo: Beispiel rechnet ohne Fehler", [first.id, first.volumes.length > 0, first.problems], ["example-shelf", true, 0]);
      const outcome = await page.evaluate((id) => window.__halfcube.model.commands.run("parameter.set", { id, value: "320 mm" }), first.parameter);
      expect("Demo: Parameter lässt sich ändern", outcome.ok, true);
      await page.waitForFunction((v) => window.__halfcube.model.getModelView().bodies.filter((b) => !b.preview).some((b) => Math.abs(b.volume - v) > 1), first.volumes[0], { timeout: 60_000 });
      expect("Demo: Änderung rechnet ohne Fehler", (await facts()).problems, 0);
    } else {
      // a build without the test hooks: the bodies of the example are in the browser list, and no step reports a problem
      await page.waitForSelector('[data-testid^="tree-row-body"]', { timeout: 60_000 });
      expect("Demo: Beispiel rechnet ohne Fehler", await page.locator('[data-testid="status-problems"]').count(), 0);
    }
    await dismissWelcome(page, picture);
    await picture(page, "demo-beispiel");

    // exactly the headers of config/demo/headers.ts on every answer below /demo/, the right types, packed files, long caching only for hashed files
    const below = answers.filter((a) => a.path.startsWith("/demo/"));
    expect("Demo: Antworten unter /demo/", below.length > 10, true);
    const wrong = below.flatMap((a) => Object.entries(wanted).filter(([name, value]) => a.headers[name.toLowerCase()] !== value).map(([name]) => `${a.path} ${name}`));
    expect("Demo: Kopfzeilen wie config/demo/headers.ts", wrong, []);
    const wasm = below.find((a) => a.path.endsWith(".wasm"));
    expect("Demo: WebAssembly mit Typ und Brotli", [wasm?.headers["content-type"], wasm?.headers["content-encoding"]], ["application/wasm", "br"]);
    expect("Demo: Modul mit Typ", below.find((a) => a.path.endsWith(".mjs"))?.headers["content-type"], "text/javascript; charset=utf-8");
    const kept = below.filter((a) => (a.headers["cache-control"] ?? "").includes("immutable")).map((a) => a.path);
    expect("Demo: nur Dateien mit Prüfsumme im Namen werden behalten", kept.filter((p) => !/^\/demo\/(assets|engine)\//.test(p)), []);
    expect("Demo: Seite selbst wird nicht für immer behalten", below.find((a) => a.path === "/demo/index.html")?.headers["cache-control"], undefined);
    expect("Demo: alle Antworten in Ordnung", below.filter((a) => a.status >= 400).map((a) => a.path), []);
    expect("Demo: fremde Server", outside, []);
    expect("Demo: Konsole ohne Fehler (auch keine Verstöße gegen die Richtlinie)", errors, []);
    // only the light or dark choice the visitor made on the website itself is kept (localStorage of the same address); the demo adds nothing
    expect("Demo: nichts abgelegt außer im Tab", [await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== "halfcube-theme").length + document.cookie.length), await page.context().cookies().then((c) => c.length)], [0, 0]);
    // what the pages say about the first visit (about N MB) is what a visitor who accepts Brotli receives, within a megabyte
    const bytes = below.reduce((sum, a) => sum + a.length, 0);
    expect("Demo: erster Besuch wie auf den Seiten angegeben", Math.abs(bytes / 1e6 - weightMb) <= 1, true);
    // the bar names the way back and the download, both in the language of the demo
    expect("Demo: Weg zurück", [await page.getAttribute('[data-testid="demo-bar-website"]', "href"), await page.getAttribute('[data-testid="demo-bar-download"]', "href")], ["../de/index.html", "../de/download.html"]);
    await page.click('[data-testid="demo-bar-download"]');
    await page.waitForURL(/\/de\/download\.html$/);
    expect("Demo: Download-Seite erreichbar", await page.locator("h1").count(), 1);
    await page.goBack();
    await page.waitForSelector('[data-testid="demo-bar-website"]');
    await page.click('[data-testid="demo-bar-website"]');
    await page.waitForURL(/\/de\/index\.html$/);
    expect("Demo: zurück zur Website", await page.locator(".say h1").count(), 1);
    await page.context().close();
  }

  // the download page and the other language
  {
    const page = await open("/en/download.html", { locale: "de-DE" });
    expect("Demo: Eintrag auf der Download-Seite", [await page.locator(".rw .trial > a").isVisible(), await page.locator(".rw h2").first().textContent()], [true, "Look first, then download"]);
    await picture(page, "demo-download");
    await page.click(".rw .trial > a");
    await page.waitForURL(/\/demo\/index\.html\?lang=en&mode=light$/);
    await page.waitForSelector('[data-testid="demo-bar-website"]');
    expect("Demo: Weg zurück in der Sprache der Seite, nicht der des Browsers", await page.getAttribute('[data-testid="demo-bar-website"]', "href"), "../en/index.html");
    await page.context().close();
  }

  // a phone and a narrow window get the note and no link
  for (const [name, options] of /** @type {[string, object][]} */ ([["Telefon", { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true }], ["schmales Fenster", { viewport: { width: 900, height: 800 } }]])) {
    const page = await open("/de/index.html", options);
    expect(`Demo (${String(name)}): Eintrag durch Hinweis ersetzt`, [await page.locator(".say .trial > a").isVisible(), await page.locator(".say .trial .no").isVisible()], [false, true]);
    expect(`Demo (${String(name)}): Hinweis in allen Einträgen`, await page.locator(".trial .no:visible").count(), 2);
    await picture(page, `demo-${name === "Telefon" ? "telefon" : "schmal"}`);
    await page.context().close();
  }
  // the demo's own gate takes over where someone opens the address anyway
  {
    const page = await open("/demo/index.html", { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
    await page.waitForSelector('[data-testid="demo-gate"]');
    expect("Demo (Telefon): die Demo selbst sagt, dass sie einen Computer braucht", await page.getAttribute('[data-testid="demo-gate"]', "data-kind"), "needsComputer");
    await page.context().close();
  }
  return problems.length - before;
}
