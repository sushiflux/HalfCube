// Uses the built website in a headless Edge the way a visitor does: language, light and dark, the demonstration of "if", functions, parts, keyboard,
// reduced motion, no scripts, wrong addresses. Returns the problems it finds.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { demoWeight } from "../lib/demo.mjs";
import { defaultOutDir, websiteRoot } from "../lib/paths.mjs";
import { checkDemo } from "./check-demo.mjs";
import { serve } from "./server.mjs";

export async function checkBehaviour({ folder = defaultOutDir, loft = "cubeloft", pictures = "" } = {}) {
  const { chromium } = await import("playwright-core");
  const server = await serve(folder);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const problems = [];
  let checks = 0;
  const expect = (name, value, wanted) => {
    checks += 1;
    if (JSON.stringify(value) !== JSON.stringify(wanted)) problems.push(`${name}: ${JSON.stringify(value)} statt ${JSON.stringify(wanted)}`);
  };
  const open = async (path, options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "de-DE", ...options });
    const page = await context.newPage();
    page.on("pageerror", (e) => problems.push(`${path}: ${e.message}`));
    await page.goto(`${server.address}${path}`, { waitUntil: "networkidle" });
    return page;
  };
  const where = (page) => new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash;
  const picture = async (page, name) => {
    if (pictures) await page.screenshot({ path: `${pictures}/behaviour-${name}.png` });
  };
  try {
    // the first visit follows the browser, later visits follow the choice
    for (const [locale, language] of [["de-AT", "de"], ["en-US", "en"], ["fr-FR", "en"]]) {
      const page = await open("/", { locale });
      await page.waitForURL(/\/(de|en)\//);
      expect(`Sprache bei ${locale}`, where(page), `/${language}/index.html`);
      expect(`nichts abgelegt bei ${locale}`, await page.evaluate(() => localStorage.length + document.cookie.length), 0);
      await page.context().close();
    }
    {
      const page = await open("/de/funktionen.html#sketch.draw");
      await page.click('.hr [data-language="en"]');
      await page.waitForURL(/\/en\//);
      expect("Sprachwechsel bleibt auf der Seite", where(page).split("#")[0], "/en/functions.html");
      await page.goto(`${server.address}/`);
      await page.waitForURL(/\/(de|en)\//);
      expect("gemerkte Sprache", where(page), "/en/index.html");
      await page.click(".hr [data-theme-button]");
      const theme = await page.evaluate(() => document.documentElement.dataset.theme);
      await page.reload();
      expect("gemerkte Ansicht", await page.evaluate(() => document.documentElement.dataset.theme), theme);
      expect("nur die zwei Angaben abgelegt", await page.evaluate(() => Object.keys(localStorage).sort()), ["halfcube-language", "halfcube-theme"]);
      await page.context().close();
    }

    // the demonstration: it runs while it is seen, follows the slider, shows the numbers of the manual
    {
      const page = await open("/de/index.html");
      await page.locator("#rule .rg").scrollIntoViewIfNeeded();
      await page.waitForTimeout(1200);
      expect("Vorführung läuft", await page.getAttribute("[data-rule-play]", "aria-label"), "Vorführung anhalten");
      await page.click("[data-rule-play]");
      expect("Vorführung hält an", await page.getAttribute("[data-rule-play]", "aria-label"), "Vorführung abspielen");
      const examples = [["Regal", [[100, 1], [199, 1], [200, 2], [300, 3]]], ["Deckel", [[100, 2], [160, 3], [230, 4]]], ["Flansch", [[60, 4], [100, 6], [200, 8]]]];
      for (const [label, sizes] of examples) {
        const name = String(label);
        await page.click(`.ro button:has-text("${name}")`);
        for (const [size, count] of sizes) {
          await page.locator("[data-rule-size]").fill(String(size));
          const shown = await page.evaluate(() => [Number(document.querySelector('[data-row="count"] i').textContent), Number(document.querySelector("[data-rule-sketch] .sk").dataset.holes)]);
          expect(`${name} mit ${String(size)} mm`, shown, [count, count]);
        }
        await page.waitForTimeout(1300);
        await page.locator(".rg").scrollIntoViewIfNeeded();
        await picture(page, name);
      }
      await page.focus(".grip");
      const before = Number(await page.getAttribute(".grip", "aria-valuenow"));
      await page.keyboard.press("ArrowRight");
      expect("Schnitt mit der Tastatur", Number(await page.getAttribute(".grip", "aria-valuenow")), before + 2);
      await page.focus("#tab-0");
      await page.keyboard.press("ArrowDown");
      expect("Nahaufnahmen mit der Tastatur", await page.locator("[data-panel]:not([hidden])").getAttribute("data-panel"), "1");
      await page.context().close();
    }
    {
      const page = await open("/en/index.html", { reducedMotion: "reduce" });
      await page.locator("#rule .rg").scrollIntoViewIfNeeded();
      const read = () => page.evaluate(() => document.querySelector("[data-rule-body]").innerHTML.length + document.querySelector('[data-row="count"]').textContent);
      const one = await read();
      await page.waitForTimeout(900);
      expect("weniger Bewegung: Vorführung steht", await read(), one);
      expect("weniger Bewegung: kein Abspielknopf", await page.locator("[data-rule-play]").isVisible(), false);
      await page.context().close();
    }

    // functions: search, area, link to an entry
    {
      const page = await open("/de/funktionen.html");
      const rows = () => page.locator(".fx:visible").count();
      const all = await rows();
      await page.fill("[data-search]", "gewinde");
      await page.waitForTimeout(250);
      expect("Suche findet weniger als alles", (await rows()) > 0 && (await rows()) < all, true);
      expect("Treffer sind markiert", (await page.locator(".fpage mark").count()) > 0, true);
      expect("Suche steht in der Adresse", where(page), "/de/funktionen.html?q=gewinde");
      await picture(page, "suche");
      await page.fill("[data-search]", "xyzxyz");
      await page.waitForTimeout(250);
      expect("nichts gefunden", await page.locator("[data-empty]").isVisible(), true);
      await page.click("[data-reset]");
      expect("alles wieder da", await rows(), all);
      await page.click('[data-area-filter="install"]');
      expect("ein Bereich", await page.locator("[data-area]:visible").count(), 1);
      await page.click("[data-all]");
      expect("alles offen", (await page.locator(".fpage .fe[aria-expanded=false]").count()) === 0, true);
      await page.context().close();
      const entry = await open("/de/funktionen.html#body.fillet");
      expect("Link öffnet den Eintrag", await entry.getAttribute('[id="body.fillet"]', "aria-expanded"), "true");
      expect("Link zeigt den Eintrag", await entry.evaluate(() => document.getElementById("body.fillet").getBoundingClientRect().top < innerHeight), true);
      await entry.context().close();
    }

    // parts: filters, sizes, views
    {
      const page = await open(`/de/${loft}.html`);
      const cards = () => page.locator(".card:visible").count();
      const all = await cards();
      await page.click('[data-category-filter="chairs"]');
      const chairs = await cards();
      expect("Kategorie zeigt so viele, wie daneben steht", chairs, Number(await page.textContent('[data-category-filter="chairs"] i')));
      expect("Filter steht in der Adresse", where(page), `/de/${loft}.html?category=chairs`);
      await page.reload();
      expect("Filter bleibt beim Neuladen", await cards(), chairs);
      await page.fill("[data-search]", "zzz");
      expect("kein Teil passt", await page.locator("[data-empty]").isVisible(), true);
      await page.click("[data-reset]");
      expect("alle Teile wieder da", await cards(), all);
      await page.click('[data-sort-filter="name"]');
      const names = await page.locator(".card b").allTextContents();
      expect("nach Namen sortiert", names, [...names].sort((a, b) => a.localeCompare(b, "de")));
      await page.context().close();
    }
    {
      const page = await open(`/de/${loft}/sitz-steh-tisch.html`);
      await page.waitForSelector(".stage3.ready, .stage3.flat");
      expect("3D-Ansicht läuft", await page.locator(".stage3.ready").count(), 1);
      await page.waitForTimeout(300);
      const outer = await page.textContent("[data-outer]");
      await page.locator('[data-parameter="Höhe"]').fill("1200");
      await page.waitForTimeout(500);
      const higher = await page.textContent("[data-outer]");
      expect("Außenmaß folgt der Höhe", [outer, higher], ["1.600 × 800 × 743 mm", "1.600 × 800 × 1.203 mm"]);
      await page.click('[data-cut="0.5"]');
      await page.waitForTimeout(700);
      await picture(page, "teil");
      await page.click("[data-reset-sizes]");
      await page.waitForTimeout(500);
      expect("Zurücksetzen", await page.textContent("[data-outer]"), outer);
      await page.context().close();
    }

    // the browser demo under /demo/ (only while the site has one)
    checks += 1;
    const weightMb = existsSync(join(folder, "demo", "index.html")) ? Math.round(demoWeight(join(folder, "demo")) / 1e6) : 0;
    await checkDemo({ folder, server, browser, expect, problems, picture, weightMb, committed: readFileSync(join(websiteRoot, "hosting", "_headers"), "utf8") });

    // menu on a phone
    {
      const page = await open("/de/index.html", { viewport: { width: 390, height: 800 }, hasTouch: true });
      await page.click("[data-menu]");
      expect("Menü offen", await page.locator(".drawer .nl:visible").count(), 5);
      await picture(page, "menue");
      await page.keyboard.press("Escape");
      expect("Menü zu", await page.locator(".drawer").isVisible(), false);
      await page.context().close();
    }

    // without scripts
    for (const colorScheme of ["light", "dark"]) {
      const page = await open("/de/index.html", { javaScriptEnabled: false, colorScheme });
      expect(`ohne Skripte (${colorScheme}): ein Schriftzug`, await page.locator(".hd .home img:visible").count(), 1);
      expect(`ohne Skripte (${colorScheme}): Bild des Teils`, await page.locator(".stage3 .still img:visible").count(), 1);
      await picture(page, `ohne-skripte-${colorScheme}`);
      await page.goto(`${server.address}/de/funktionen.html`);
      expect(`ohne Skripte (${colorScheme}): Beschreibungen offen`, await page.locator(".fd:visible").count(), await page.locator(".fd").count());
      await page.context().close();
    }
    {
      const page = await open("/de/gibt/es/nicht.html");
      expect("falsche Adresse", await page.locator("h1").textContent(), "Diese Seite gibt es nicht.");
      expect("falsche Adresse: Schriftzug geladen", await page.locator(".wm:visible").evaluate((i) => i.naturalWidth > 0), true);
      await picture(page, "404");
      await page.context().close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  return { problems, checks };
}
