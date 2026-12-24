// Finds text that has no room: opens the pages of the program in a browser without a window, in the pseudo language (German with every text lengthened,
// app/src/dev/pseudo-texts.ts) or in a translation, and reports every text that is cut off. The same pages in German are measured first, so only what the
// longer texts cause is listed.
//
//   npm run check:text-room                      the pseudo language at 960 and 1280 pixels
//   npm run check:text-room -- --lang it         a translation, finished or not
//   npm run check:text-room -- --page settings   only pages whose name contains the word
//   npm run check:text-room -- --shots           also writes a picture of every page with a finding to _build/i18n/text-room
//
// It needs Microsoft Edge (part of Windows) and no engine: what only appears with a model is not looked at. Exit code 1 with findings in a translation;
// the pseudo language only points at risks.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const valueOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const language = valueOf("--lang") ?? "pseudo";
const only = valueOf("--page");
const out = join(root, "_build", "i18n", "text-room");
const SIZES = [
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
];

/** The pages by name: the address of each in a dev build without the desktop program around it. */
function pages(dialogs) {
  const main = (query) => `demo=none&screen=main${query ? `&${query}` : ""}`;
  return [
    ["loading", "demo=start"],
    ["loading-error", "demo=start-error"],
    ["welcome", "demo=welcome"],
    ["main-window", main("")],
    ["render-workspace", main("workspace=render")],
    ["panel-step", "demo=panel-step"],
    ["panel-restart", "demo=panel-restart"],
    ["crash", "demo=crash&calm=1"],
    ...["display", "lines", "view", "graphics", "navigation", "sketch", "keys", "print", "help", "updates"].map((tab) => [`settings-${tab}`, main(`settings=${tab}`)]),
    ["about-info", main("about=info")],
    ["about-licenses", main("about=licenses")],
    ["parameters", main("parameters=1")],
    ["features", main("features=sketch")],
    ["gallery", "demo=gallery"],
    ["feature-dialog", "demo=feature-dialog"],
    ...["crossing", "warning", "tree"].map((scene) => [`construction-${scene}`, `demo=block6&scene=${scene}`]),
    ...dialogs.map(([id, variant]) => [`dialog-${id}-${variant}`, `demo=block4&dialog=${id}&variant=${encodeURIComponent(variant)}`]),
  ];
}

/** Runs in the page: every text that lies outside the box of an ancestor that hides what sticks out. */
function cutTexts() {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const SLACK = 1.5;
  // Behind an open dialog stands the main window, which is a page of its own here.
  const modal = [...document.querySelectorAll("dialog[open], [role=dialog][aria-modal=true], [role=alertdialog]")].at(-1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? "").trim();
    const parent = node.parentElement;
    if (text === "" || !parent || parent.closest("script,style,[aria-hidden=true],.sr-only")) continue;
    if (modal && !modal.contains(parent)) continue;
    if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) continue;
    const box = { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)), top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) };
    let reason = null;
    for (let el = parent; el && el !== document.documentElement && !reason; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "contents") continue;
      const r = el.getBoundingClientRect();
      // A 1 px box is the usual way to hide a text from the eye and keep it for a screen reader.
      if (r.width <= 1.5 || r.height <= 1.5) break;
      const hides = (value) => value === "hidden" || value === "clip";
      const scrolls = (value) => value === "auto" || value === "scroll";
      if (hides(style.overflowX) && (box.right > r.right + SLACK || box.left < r.left - SLACK)) reason = style.textOverflow === "ellipsis" ? "ellipsis" : "cut sideways";
      // Half a line may stick out of a tight box without anything of the letters being lost.
      else if (hides(style.overflowY) && (box.bottom > r.bottom + 5 || box.top < r.top - 5)) reason = "cut below";
      if (scrolls(style.overflowX) && box.right > r.right + SLACK) reason = "needs sideways scrolling";
      // What scrolls out of view in a list is not cut off.
      if (scrolls(style.overflowY) || scrolls(style.overflowX)) break;
      if (style.position === "fixed") {
        if (!reason && (box.right > innerWidth + SLACK || box.left < -SLACK)) reason = "outside the window";
        break;
      }
    }
    if (!reason) continue;
    const path = [];
    for (let el = parent; el && path.length < 3; el = el.parentElement) if (el.dataset.testid) path.push(el.dataset.testid);
    // The place, not the words: it has to be the same in both languages.
    const index = [...(parent.parentElement?.children ?? [])].indexOf(parent);
    found.push({ reason, place: `${path.join(" < ") || "?"} ${parent.tagName.toLowerCase()}:${index}`, text: text.slice(0, 90) });
  }
  return found;
}

const server = await createServer({
  configFile: join(root, "vite.config.ts"),
  // A cache of its own, so a dev server that is running keeps its files.
  cacheDir: join(root, "_build", "i18n", "vite"),
  logLevel: "silent",
  server: { port: 0, strictPort: false, hmr: false, watch: null },
});
await server.listen();
const base = server.resolvedUrls?.local[0] ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await chromium.launch({ channel: "msedge", headless: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const results = [];
const failed = [];
let looked = 0;
try {
  const registry = await server.ssrLoadModule("/src/dev/block4-dialogs/registry.tsx");
  const dialogs = registry.galleryDialogIds.flatMap((id) => registry.galleryVariantNames(id).map((variant) => [id, variant]));
  const list = pages(dialogs).filter(([name]) => !only || name.includes(only));
  // The first page makes the dev server prepare every library, which takes longer than any page after it.
  const warmUp = await browser.newPage();
  await warmUp.goto(`${base}?${pages([])[3][1]}`, { waitUntil: "load" });
  await warmUp.waitForFunction(() => (document.getElementById("root")?.childElementCount ?? 0) > 0, undefined, { timeout: 180_000 });
  await warmUp.close();
  const todo = SIZES.flatMap((size) => list.map((page, i) => ({ size, page, order: (size.width === 960 ? 0 : 10_000) + i })));
  const worker = async () => {
    const page = await (await browser.newContext({ reducedMotion: "reduce", locale: "de-DE" })).newPage();
    const look = async (query, lang) => {
      await page.goto(`${base}?lang=${lang}&${query}`, { waitUntil: "load" });
      await page.waitForFunction(() => (document.getElementById("root")?.childElementCount ?? 0) > 0);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(350);
      return page.evaluate(cutTexts);
    };
    for (let next = todo.shift(); next; next = todo.shift()) {
      const { size, order } = next;
      const [name, query] = next.page;
      await page.setViewportSize(size);
      try {
        const german = new Set((await look(query, "de")).map((f) => `${f.place} ${f.reason}`));
        const found = (await look(query, language)).filter((f) => !german.has(`${f.place} ${f.reason}`));
        looked += 1;
        if (found.length > 0 && args.includes("--shots")) await page.screenshot({ path: join(out, `${name}-${size.width}.png`) });
        for (const f of found) results.push({ order, width: size.width, name, ...f });
      } catch (error) {
        failed.push(`${name} (${size.width}): could not be opened: ${String(error.message).split("\n")[0]}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
} finally {
  await browser.close();
  await server.close();
}

// The same place comes back on many pages (the head of every dialog); it is named once, with the pages it was seen on.
const places = new Map();
for (const f of results.sort((a, b) => a.order - b.order)) {
  const id = `${f.width} ${f.reason} ${f.place} ${f.text}`;
  const same = places.get(id);
  if (same) same.pages.push(f.name);
  else places.set(id, { ...f, pages: [f.name] });
}
const lines = [...places.values()].map((f) => `${f.width} px  ${f.pages[0]}${f.pages.length > 1 ? ` and ${f.pages.length - 1} more` : ""}: ${f.reason}: "${f.text}" [${f.place}]`);
writeFileSync(join(out, "report.txt"), `${[...failed, ...lines].join("\n")}\n`);
for (const line of [...failed, ...lines]) console.log(line);
console.log(`\n${looked} pages looked at in "${language}", ${lines.length} places without enough room, ${failed.length} pages not opened. Report: _build/i18n/text-room/report.txt`);
process.exitCode = failed.length > 0 || (language !== "pseudo" && lines.length > 0) ? 1 : 0;
