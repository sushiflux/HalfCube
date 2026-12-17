// The corner action of windows, dialogs and notices as a corner tab (ui/CornerTabFrame.tsx), in the real program:
//   - the form: the tab lies flush with the top and right edge inside the closed outline, as wide and (at least) as high as 48 px, and under a header with
//     a separator line it is exactly as tall as the header, ends on the line and is square at its bottom left; without a line it is rounded a little there;
//   - no content runs under the tab;
//   - the same at 100 % and 150 % "Größe der Oberfläche";
//   - the keyboard ring is visible, the name of the button names the window;
//   - contrast of the tab (rest and hover) against the window and of the symbol against the tab, in the seven themes, light and dark;
//   - pictures of the dialogs, light and dark, in _build/screens/eck-lasche/.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { forcedScale } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";

const BASE_DPR = forcedScale() ?? 1;
const SHOTS = "_build/screens/eck-lasche";
const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Case {
  /** Name of the picture file and of the test. */
  name: string;
  search: string;
  /** The element that carries the outline (border and radius). */
  frame: string;
  /** The test id of the corner tab. */
  close: string;
  /** A separator line runs under the header. */
  line: boolean;
  /** What the name of the corner tab has to contain. */
  label: RegExp;
  settings?: Record<string, string>;
}

const MAIN = "?screen=main&lang=de";
const CASES: readonly Case[] = [
  { name: "about", search: `${MAIN}&about=info`, frame: '[data-testid="about-dialog"]', close: "about-close", line: true, label: /Über HalfCube/ },
  { name: "features", search: `${MAIN}&features=sketch`, frame: '[data-testid="features-dialog"]', close: "features-close", line: true, label: /Was kann HalfCube/ },
  { name: "news", search: `${MAIN}&updates-demo=news`, frame: '[data-testid="news-window"]', close: "news-close", line: true, label: /Was ist neu/ },
  { name: "changes", search: `${MAIN}&updates-demo=news&changes=app`, frame: '[data-testid="changes-window"]', close: "changes-close", line: true, label: /Alle Änderungen/ },
  { name: "update", search: `${MAIN}&updates-demo=found&updates-auto=off&update=window`, frame: '[data-testid="update-window"]', close: "update-close", line: true, label: /Update/ },
  { name: "settings", search: `${MAIN}&settings=display`, frame: '[role="dialog"][aria-modal="true"]', close: "settings-close", line: false, label: /Einstellungen/ },
  { name: "parameters", search: `${MAIN}&parameters=1`, frame: '[data-testid="parameters-window"]', close: "param-close", line: true, label: /Parameter/ },
  { name: "welcome", search: "?lang=de", frame: '[role="dialog"][aria-modal="true"]', close: "welcome-close", line: false, label: /Willkommen/ },
  { name: "function-dialog", search: "?demo=feature-dialog&lang=de", frame: '[data-testid="demo-dialog"]', close: "demo-close", line: false, label: /Schließen/ },
];

/** The page's scale: a stored level is only used while the window has the room for it (prefs/interface-scale.ts), so the real factor is read back. */
async function scaleOf(page: Page): Promise<number> {
  return page.evaluate((base) => Math.round((window.devicePixelRatio / base) * 100) / 100, BASE_DPR);
}

async function openCase(app: AppUnderTest, c: Case, extra: Record<string, string> = {}): Promise<void> {
  await app.open(c.search, { ...c.settings, ...extra });
  await expect(app.page.getByTestId(c.close)).toBeVisible({ timeout: 60_000 });
  // The window springs in; what is measured is where it stands when it has stopped.
  await expect
    .poll(async () => {
      const a = await app.page.getByTestId(c.close).boundingBox();
      await app.page.waitForTimeout(120);
      const b = await app.page.getByTestId(c.close).boundingBox();
      return a !== null && b !== null && a.x === b.x && a.y === b.y;
    })
    .toBe(true);
  await app.page.evaluate(() => document.fonts.ready.then(() => undefined));
}

interface Geometry {
  frame: { left: number; top: number; right: number; bottom: number; border: number[]; radius: number };
  tab: { left: number; top: number; right: number; bottom: number; width: number; height: number; trRadius: number; blRadius: number; background: string };
  header: { left: number; right: number; bottom: number; lineWidth: number; lineColour: string };
  under: string[];
  label: string;
}

/** Measures the frame, the tab and its header row, and lists every element that reaches under the tab. Runs in the page. */
function measure(page: Page, frameSelector: string, closeId: string): Promise<Geometry> {
  return page.evaluate(
    ({ frameSelector: frameSel, closeId: id }) => {
      const frame = document.querySelector<HTMLElement>(frameSel);
      const tab = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (!frame || !tab) throw new Error(`missing: ${frameSel} / ${id}`);
      const header = tab.parentElement as HTMLElement;
      const f = frame.getBoundingClientRect();
      const t = tab.getBoundingClientRect();
      const h = header.getBoundingClientRect();
      const fs = getComputedStyle(frame);
      const ts = getComputedStyle(tab);
      const hs = getComputedStyle(header);
      const under: string[] = [];
      for (const el of Array.from(frame.querySelectorAll<HTMLElement>("*"))) {
        if (el === tab || tab.contains(el) || el.contains(tab)) continue;
        // What an ancestor clips away (a scrolled-out row of a scroll area) is not there to run under the tab: the box is cut by every clipping ancestor.
        const r = { left: el.getBoundingClientRect().left, top: el.getBoundingClientRect().top, right: el.getBoundingClientRect().right, bottom: el.getBoundingClientRect().bottom, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height };
        for (let up = el.parentElement; up && up !== frame; up = up.parentElement) {
          const o = getComputedStyle(up);
          if (o.overflowX === "visible" && o.overflowY === "visible") continue;
          const c = up.getBoundingClientRect();
          r.left = Math.max(r.left, c.left);
          r.top = Math.max(r.top, c.top);
          r.right = Math.min(r.right, c.right);
          r.bottom = Math.min(r.bottom, c.bottom);
        }
        if (r.width === 0 || r.height === 0 || r.right <= r.left || r.bottom <= r.top) continue;
        const w = Math.min(r.right, t.right) - Math.max(r.left, t.left);
        const hh = Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top);
        if (w > 0.5 && hh > 0.5) under.push(`${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ""}.${el.className.toString().slice(0, 50)} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} vs tab ${Math.round(t.left)},${Math.round(t.top)} ${Math.round(t.width)}x${Math.round(t.height)}`);
      }
      return {
        frame: { left: f.left, top: f.top, right: f.right, bottom: f.bottom, border: [fs.borderTopWidth, fs.borderRightWidth, fs.borderBottomWidth, fs.borderLeftWidth].map(parseFloat), radius: parseFloat(fs.borderTopRightRadius) },
        tab: { left: t.left, top: t.top, right: t.right, bottom: t.bottom, width: t.width, height: t.height, trRadius: parseFloat(ts.borderTopRightRadius), blRadius: parseFloat(ts.borderBottomLeftRadius), background: ts.backgroundColor },
        header: { left: h.left, right: h.right, bottom: h.bottom, lineWidth: parseFloat(hs.borderBottomWidth), lineColour: hs.borderBottomColor },
        under,
        label: tab.getAttribute("aria-label") ?? "",
      };
    },
    { frameSelector, closeId },
  );
}

for (const scale of ["100", "150"] as const) {
  for (const c of CASES) {
    test(`corner tab form: ${c.name}, interface size ${scale} %`, async ({ app }) => {
      await openCase(app, c, { "settings.interfaceScale": scale });
      const factor = await scaleOf(app.page);
      // A level the window has no room for falls back to the next smaller one: the level the numbers below are measured at has to be the one asked for.
      expect(factor, "the level that really applies").toBeCloseTo(Number(scale) / 100, 2);
      const g = await measure(app.page, c.frame, c.close);
      const eps = 0.15;
      // The outline is closed all the way round: one device pixel wide on every side (1 CSS px at 100 %, the browser rounds it to whole device pixels at 150 %),
      // with the card radius.
      const line = g.frame.border[0]!;
      expect(g.frame.border, "border widths").toEqual([line, line, line, line]);
      expect(line).toBeGreaterThan(0.6);
      expect(line).toBeLessThanOrEqual(1);
      expect(g.frame.radius).toBe(6);
      // Flush with the top and right edge, inside the outline.
      expect(Math.abs(g.tab.top - (g.frame.top + line)), "tab top lies on the outline").toBeLessThan(eps);
      expect(Math.abs(g.tab.right - (g.frame.right - line)), "tab right lies on the outline").toBeLessThan(eps);
      // The corner follows the frame's rounded corner (6 px minus the outline).
      expect(g.tab.trRadius).toBeCloseTo(5, 0);
      // 48 px at least, in both directions.
      expect(g.tab.width).toBeCloseTo(48, 1);
      expect(g.tab.height).toBeGreaterThanOrEqual(48 - eps);
      if (c.line) {
        // A line under the header: the tab is exactly as tall as the header, its bottom edge sits on the line, the bottom left is square, and the line runs
        // under the tab to the right edge.
        expect(g.header.lineWidth).toBeCloseTo(line, 2);
        expect(Math.abs(g.tab.bottom - (g.header.bottom - g.header.lineWidth)), "tab bottom on the line").toBeLessThan(eps);
        expect(g.tab.blRadius).toBe(0);
        expect(Math.abs(g.header.right - g.tab.right)).toBeLessThan(eps);
      } else {
        expect(g.header.lineWidth).toBe(0);
        expect(Math.abs(g.tab.bottom - g.header.bottom), "tab as tall as the header row").toBeLessThan(eps);
        expect(g.tab.blRadius).toBe(4);
      }
      // Nothing of the window runs under the tab.
      expect(g.under, "elements under the tab").toEqual([]);
      expect(g.label).toMatch(c.label);
      expect(app.errors).toEqual([]);
    });
  }
}

test("the outline runs on unbroken over the tab: the pixels above and right of the tab are the outline colour, not the tab's red", async ({ app }) => {
  test.skip(BASE_DPR !== 1, "pixel rows are read at one device pixel per CSS pixel");
  for (const c of [CASES[0]!, CASES[5]!]) {
    await openCase(app, c);
    const g = await measure(app.page, c.frame, c.close);
    const colours = await app.page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return { line: root.getPropertyValue("--c-line-strong").trim(), red: root.getPropertyValue("--c-corner-tab").trim() };
    });
    const x0 = Math.floor(g.frame.left);
    const y0 = Math.floor(g.frame.top);
    const w = Math.ceil(g.frame.right) - x0;
    const image = decodePng(await app.page.screenshot({ clip: { x: x0, y: y0, width: w, height: 80 } }));
    const line = hexToRgb(colours.line);
    const red = hexToRgb(colours.red);
    const midX = Math.round((g.tab.left + g.tab.right) / 2) - x0;
    const rightX = Math.round(g.frame.right) - 1 - x0;
    const topY = Math.round(g.frame.top) - y0;
    const nearer = (p: Rgb) => colourDistance(p, line) < colourDistance(p, red);
    // Top outline over the tab, right outline beside it; the tab's own fill right below and left of them.
    expect(nearer(pixelAt(image, midX, topY)), `${c.name}: the top outline over the tab`).toBe(true);
    expect(nearer(pixelAt(image, rightX, topY + 24)), `${c.name}: the right outline beside the tab`).toBe(true);
    expect(nearer(pixelAt(image, midX, topY + 3)), `${c.name}: the tab's fill under the outline`).toBe(false);
    expect(nearer(pixelAt(image, rightX - 3, topY + 24)), `${c.name}: the tab's fill left of the outline`).toBe(false);
  }
});

test("the keyboard ring is visible on the tab, and Enter closes the window", async ({ app }) => {
  const c = CASES[0]!;
  await openCase(app, c);
  const { page } = app;
  const tab = page.getByTestId(c.close);
  // The last input is the keyboard, so the browser treats the focus as a keyboard focus.
  await page.keyboard.press("Shift");
  await tab.focus();
  const ring = await tab.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), colour: s.outlineColor, symbol: s.color, fill: s.backgroundColor, offset: parseFloat(s.outlineOffset) };
  });
  expect(ring.style).toBe("solid");
  expect(ring.width).toBeGreaterThanOrEqual(2);
  // The ring lies inside the tab, in the symbol colour.
  expect(ring.offset).toBeLessThan(0);
  expect(ring.colour).toBe(ring.symbol);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("about-dialog")).toHaveCount(0);
});

for (const mode of MODES) {
  for (const theme of THEMES) {
    test(`contrast of the corner tab: theme ${theme}, ${mode}`, async ({ app }, testInfo) => {
      const { page } = app;
      await app.open(`?demo=feature-dialog&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
      const tab = page.getByTestId("demo-close");
      await expect(tab).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      });
      type State = { fill: string; symbol: string; surface: string };
      const read = (): Promise<State> =>
        tab.evaluate((el) => {
          const s = getComputedStyle(el);
          const root = getComputedStyle(document.documentElement);
          return { fill: s.backgroundColor, symbol: s.color, surface: root.getPropertyValue("--c-surface").trim() };
        });
      const rest = await read();
      await tab.hover();
      await expect.poll(async () => (await read()).fill).not.toBe(rest.fill);
      const hover = await read();
      const rgb = (css: string): [number, number, number] => {
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
        if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
        const h = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(css);
        if (!h) throw new Error(`colour not understood: ${css}`);
        const digits = h[1]!.length === 3 ? h[1]!.split("").map((d) => d + d).join("") : h[1]!;
        const n = parseInt(digits, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      };
      const lum = ([r, g, b]: [number, number, number]) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a: [number, number, number], b: [number, number, number]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
      const surface = rgb(rest.surface);
      const need = 3;
      const rows = [
        ["rest: tab against the window", ratio(rgb(rest.fill), surface)],
        ["rest: symbol against the tab", ratio(rgb(rest.symbol), rgb(rest.fill))],
        ["hover: tab against the window", ratio(rgb(hover.fill), surface)],
        ["hover: symbol against the tab", ratio(rgb(hover.symbol), rgb(hover.fill))],
      ] as const;
      await testInfo.attach("corner-tab-contrast.txt", { body: rows.map(([n, r]) => `${n}: ${r.toFixed(2)}:1 (needs ${need}:1)`).join("\n"), contentType: "text/plain" });
      testInfo.annotations.push({ type: "contrast", description: `${theme} ${mode}: lowest ${Math.min(...rows.map((r) => r[1])).toFixed(2)}:1` });
      for (const [name, value] of rows) expect(value, `${theme} ${mode}, ${name}`).toBeGreaterThanOrEqual(need);
      // The symbol is the light one, and the hover is lighter in the dark themes and darker in the light ones.
      expect(lum(rgb(rest.symbol))).toBeGreaterThan(lum(rgb(rest.fill)));
      if (mode === "dark") expect(lum(rgb(hover.fill))).toBeGreaterThan(lum(rgb(rest.fill)));
      else expect(lum(rgb(hover.fill))).toBeLessThan(lum(rgb(rest.fill)));
    });
  }
}

for (const mode of MODES) {
  test(`pictures of the dialogs, ${mode}`, async ({ app }) => {
    mkdirSync(SHOTS, { recursive: true });
    for (const c of CASES) {
      await openCase(app, c, { "theme.mode": mode });
      await expect(app.page.locator("html")).toHaveAttribute("data-mode", mode);
      await app.page.screenshot({ path: `${SHOTS}/${c.name}-${mode}.png` });
    }
    expect(app.errors).toEqual([]);
  });
}
