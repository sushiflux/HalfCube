// Opens every page of the built website in a headless Edge (no window) and measures it: errors, requests to other servers, missing files, sideways
// scrolling, things that jump while loading, contrast, size of the buttons. Uses the real response headers of hosting/_headers.
// Then it uses the pages like a visitor (check-behaviour.mjs), unless only some pages are wanted.
//
//   node website/tools/check-pages.mjs [--pictures <folder>] [--only <part of the address>] [--widths 360,1440]
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { filesIn } from "../build.mjs";
import { defaultOutDir } from "../lib/paths.mjs";
import { checkBehaviour } from "./check-behaviour.mjs";
import { serve } from "./server.mjs";

/** Runs in the page: everything that can be measured there. */
function measure() {
  const problems = [];
  const page = document.documentElement;
  if (page.scrollWidth > page.clientWidth) {
    const wide = [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > page.clientWidth + 1 && !e.closest("svg")).slice(0, 4);
    problems.push(`breiter als das Fenster (${page.scrollWidth} statt ${page.clientWidth}): ${wide.map((e) => `${e.tagName.toLowerCase()}.${e.className}`).join(", ")}`);
  }
  const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  const known = new Map();
  const colour = (text) => {
    if (!known.has(text)) {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = text;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      known.set(text, [r, g, b, a / 255]);
    }
    return known.get(text);
  };
  const over = (top, below) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3]));
  const light = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const behind = (element) => {
    const layers = [];
    for (let e = element; e; e = e.parentElement) {
      const c = colour(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((below, top) => over(top, below), [255, 255, 255]);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const weak = new Map();
  let lowest = 99;
  while (walker.nextNode()) {
    const e = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || !e.checkVisibility({ visibilityProperty: true }) || e.closest(".skip, noscript, title, .rr s")) continue;
    const style = getComputedStyle(e);
    const svg = e.closest("svg");
    let ground = behind(e);
    if (e.classList.contains("nt")) ground = over(colour(getComputedStyle(e.previousElementSibling).fill), ground);
    const own = [...colour(svg ? style.fill : style.color)];
    for (let p = e; p; p = p.parentElement) own[3] *= Number(getComputedStyle(p).opacity);
    const [a, b] = [light(over(own, ground)), light(ground)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    lowest = Math.min(lowest, ratio);
    if (ratio < 4.5) weak.set(`${e.tagName.toLowerCase()}.${e.getAttribute("class") ?? ""}`, `${ratio.toFixed(2)} "${walker.currentNode.textContent.trim().slice(0, 30)}"`);
  }
  for (const [where, what] of weak) problems.push(`Kontrast unter 4,5: ${where} ${what}`);
  for (const e of document.querySelectorAll("button, .btn, .nl, .card, .ft nav a, .lang a, input")) {
    if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const r = e.getBoundingClientRect();
    if (r.height < 40 || r.width < 24) problems.push(`kleine Fläche zum Klicken: ${e.className || e.tagName} ${Math.round(r.width)} × ${Math.round(r.height)}`);
  }
  // texts and fields that lie on top of each other (not the bar that stays in place, not the numbers in the drawings)
  const boxes = [];
  const add = (e, rects) => {
    for (const r of rects) if (r.width > 3 && r.height > 3) boxes.push({ e, l: r.left, r: r.right, t: r.top, b: r.bottom });
  };
  const texts = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const e = texts.currentNode.parentElement;
    if (!texts.currentNode.textContent.trim() || !e.checkVisibility({ visibilityProperty: true }) || e.closest("svg, .labels, noscript")) continue;
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    add(e, range.getClientRects());
  }
  for (const e of document.querySelectorAll("main .find, main .btn, main .half.body img")) {
    if (!e.checkVisibility()) continue;
    const r = e.getBoundingClientRect();
    // the first 15 % of the large picture are empty
    const empty = e.tagName === "IMG" ? r.width * 0.15 : 0;
    add(e, [new DOMRect(r.left + empty, r.top, r.width - empty, r.height)]);
  }
  boxes.sort((a, b) => a.t - b.t);
  boxes.forEach((a, i) => {
    for (let k = i + 1; k < boxes.length && boxes[k].t < a.b - 5; k += 1) {
      const b = boxes[k];
      const picture = a.e.tagName === "IMG" || b.e.tagName === "IMG";
      const meant = a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e) || (picture && (a.e.closest(".cap") || b.e.closest(".cap")));
      if (!meant && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 5) problems.push(`liegt übereinander: ${a.e.tagName}.${a.e.className} "${a.e.textContent.trim().slice(0, 24)}" und ${b.e.tagName}.${b.e.className} "${b.e.textContent.trim().slice(0, 24)}"`);
    }
  });
  const names = [...document.querySelectorAll("button, a, input")].filter((e) => e.checkVisibility() && !(e.getAttribute("aria-label") || e.textContent.trim() || e.closest("label")?.textContent.trim() || [...e.querySelectorAll("img")].some((i) => i.alt)));
  for (const e of names) problems.push(`ohne Namen: ${e.outerHTML.slice(0, 80)}`);
  if (document.querySelectorAll("h1").length !== 1) problems.push(`${document.querySelectorAll("h1").length} Überschriften h1`);
  return { problems: [...new Set(problems)], lowest, shift: window.shifted };
}

export async function checkPages({ folder = defaultOutDir, widths = [360, 768, 1440, 2560], only = "", pictures = "", report = () => {} } = {}) {
  const { chromium } = await import("playwright-core");
  const pages = filesIn(folder).filter((f) => /^(de|en)\/.*\.html$/.test(f) && f.includes(only));
  const server = await serve(folder);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const found = [];
  const weights = {};
  let lowest = 99;
  let worstShift = 0;
  let count = 0;
  if (pictures) mkdirSync(pictures, { recursive: true });
  try {
    for (const theme of ["light", "dark"]) {
      for (const width of widths) {
        const context = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : width > 2000 ? 1300 : 900 }, colorScheme: theme, locale: "de-DE", hasTouch: width < 700 });
        await context.addInitScript(() => {
          window.shifted = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) if (!e.hadRecentInput) window.shifted += e.value;
          }).observe({ type: "layout-shift", buffered: true });
        });
        for (const path of pages) {
          const page = await context.newPage();
          const problems = new Set();
          let bytes = 0;
          page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.add(`Konsole: ${m.text()}`));
          page.on("pageerror", (e) => problems.add(`Fehler: ${e.message}`));
          page.on("request", (r) => !r.url().startsWith(server.address) && !r.url().startsWith("blob:") && !r.url().startsWith("data:") && problems.add(`fremder Server: ${r.url()}`));
          page.on("response", (r) => {
            if (r.status() >= 400) problems.add(`fehlt: ${r.url().slice(server.address.length)}`);
            bytes += Number(r.headers()["content-length"] ?? 0);
          });
          await page.goto(`${server.address}/${path}`, { waitUntil: "load" });
          await page.waitForLoadState("networkidle");
          const first = bytes;
          if (path.endsWith("/index.html")) await page.waitForTimeout(2300); // the cut of the start page comes to rest
          const result = await page.evaluate(measure);
          for (const p of result.problems) problems.add(p);
          lowest = Math.min(lowest, result.lowest);
          worstShift = Math.max(worstShift, result.shift);
          if (result.shift > 0.02) problems.add(`springt beim Laden (${result.shift.toFixed(3)})`);
          if (await page.evaluate(() => document.cookie.length + localStorage.length > 0)) problems.add("legt ohne Klick etwas im Browser ab");
          if (pictures || width === 1440) {
            // through the whole page once, so that everything is loaded
            await page.evaluate(async () => {
              for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight * 0.8) {
                scrollTo({ top: y, behavior: "instant" });
                await new Promise((r) => setTimeout(r, 60));
              }
              scrollTo({ top: 0, behavior: "instant" });
            });
            await page.waitForLoadState("networkidle");
          }
          if (theme === "light" && width === 1440) weights[path] = [first, bytes];
          if (pictures) await page.screenshot({ path: join(pictures, `${path.replace(/[/]/g, "_").replace(".html", "")}-${theme}-${width}.png`), fullPage: true });
          for (const p of problems) found.push(`${path} (${theme === "light" ? "hell" : "dunkel"}, ${width}): ${p}`);
          count += 1;
          await page.close();
        }
        await context.close();
        report(`${theme === "light" ? "hell" : "dunkel"}, ${width} px: ${pages.length} Seiten`);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  return { found, count, pages: pages.length, weights, lowest, worstShift };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { pictures: { type: "string", default: "" }, only: { type: "string", default: "" }, widths: { type: "string", default: "360,768,1440,2560" } } });
  const result = await checkPages({ ...values, widths: values.widths.split(",").map(Number), report: (line) => console.log(line) });
  for (const line of result.found) console.error(`FEHLER ${line}`);
  console.log(`Kleinster Kontrast ${result.lowest.toFixed(2)}:1, größte Verschiebung beim Laden ${result.worstShift.toFixed(3)}.`);
  for (const [path, [first, all]] of Object.entries(result.weights)) if (!/^\w+\/\w+\//.test(path)) console.log(`${path}: ${Math.round(first / 1000)} KB beim Öffnen, ${Math.round(all / 1000)} KB nach dem Durchblättern`);
  console.log(`${result.count} Aufrufe von ${result.pages} Seiten, ${result.found.length} Befunde.`);
  let bad = result.found.length;
  if (!values.only) {
    const { problems, checks } = await checkBehaviour({ pictures: values.pictures });
    for (const line of problems) console.error(`FEHLER ${line}`);
    console.log(`Bedienung: ${checks} Prüfungen, ${problems.length} Befunde.`);
    bad += problems.length;
  }
  process.exitCode = bad ? 1 : 0;
}
