// Contrast of the view headers and what belongs to them in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of the headers of four views (inactive and active), the Home button, the line between the views,
// the status line about the active view, the list "Aufteilung", the menu of a view's name, the menu of the Home button, and the tag of
// a view shown alone. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Pair {
  name: string;
  kind: "text" | "ui";
  ratio: number;
  foreground: string;
  background: string;
}

type Hooks = { __halfcube: { viewport: { paneCount(): number; paneViewport(slot: number): unknown; whenIdle(): Promise<void> } } };

async function allReady(page: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((n) => {
        const g = (window as unknown as Hooks).__halfcube.viewport;
        return g.paneCount() === n && Array.from({ length: n }, (_, i) => g.paneViewport(i)).every((p) => p !== null);
      }, count),
    )
    .toBe(true);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
}

/** Reads the contrast pairs of what is on the page right now; `what` names the group for the report. */
function readPairs(page: Page, what: string): Promise<Pair[]> {
  return page.evaluate((group): Pair[] => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d canvas");
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const backgroundOf = (el: Element): Rgba => {
      let acc: Rgba = [0, 0, 0, 0];
      for (let node: Element | null = el; node; node = node.parentElement) {
        acc = over(acc, parse(getComputedStyle(node).backgroundColor));
        if (acc[3] >= 0.999) return acc;
      }
      return over(acc, [255, 255, 255, 1]);
    };
    const lum = (c: Rgba): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    const out: Pair[] = [];
    const add = (name: string, kind: "text" | "ui", fgCss: string, bg: Rgba) => {
      const fg = over(parse(fgCss), bg);
      out.push({ name: `${group}: ${name}`, kind, ratio: ratio(fg, bg), foreground: hex(fg), background: hex(bg) });
    };
    const byId = (id: string): Element => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) throw new Error(`contrast target missing: ${id}`);
      return el;
    };
    const first = (el: Element, selector: string): Element => {
      const found = el.querySelector(selector);
      if (!found) throw new Error(`contrast target missing: ${selector}`);
      return found;
    };
    const text = (name: string, el: Element, bg: Rgba = backgroundOf(el)) => add(name, "text", getComputedStyle(el).color, bg);
    const icon = (name: string, el: Element, bg: Rgba = backgroundOf(el)) => add(name, "ui", getComputedStyle(el).color, bg);
    const border = (name: string, el: Element, bg: Rgba) => add(name, "ui", getComputedStyle(el).borderTopColor, bg);
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parse(root.getPropertyValue(name).trim());
    const surface = token("--c-surface");
    const surface2 = token("--c-surface-2");
    const viewport = token("--c-viewport");

    if (group === "headers") {
      const quiet = byId("view-header-0");
      const active = byId("view-header-1");
      text("name, inactive header", byId("view-name-0"));
      text("name, active header", byId("view-name-1"));
      add("name under the pointer (hover fill surface-2)", "text", getComputedStyle(byId("view-name-0")).color, surface2);
      text("projection, inactive header", byId("view-projection-0"));
      text("projection, active header", byId("view-projection-1"));
      text("\"gekoppelt\", inactive header", byId("view-coupled-0"));
      icon("chevron of the name, inactive header", first(byId("view-name-0"), "span"));
      icon("chevron of the name, active header", first(byId("view-name-1"), "span"));
      icon("button for one view alone, inactive header", byId("view-solo-0"));
      icon("button for one view alone, active header", byId("view-solo-1"));
      add("button for one view alone under the pointer (hover fill surface-2)", "ui", getComputedStyle(byId("view-solo-0")).color, surface2);
      add("accent line of the active header (primary on its fill)", "ui", getComputedStyle(byId("view-active-line")).backgroundColor, backgroundOf(active));
      add("accent line of the active header (primary on the inactive header)", "ui", getComputedStyle(byId("view-active-line")).backgroundColor, backgroundOf(quiet));
      icon("Home button on the view", byId("nav-home"), viewport);
      icon("arrow of the Home button on the view", first(byId("nav-home-more"), "svg"), viewport);
      add("line between the views (muted) on the view", "ui", getComputedStyle(byId("viewport")).backgroundColor, viewport);
      text("status line about the view", byId("status-view"));
      text("button \"Zoom auf Auswahl\" ... selection note on the bar", byId("status-selection"));
      icon("button \"Alles zeigen\" on the bar", byId("nav-fit"), surface);
      icon("layout button on the bar", byId("nav-views"), surface);
    } else if (group === "list") {
      const menu = byId("nav-views-card");
      const bg = backgroundOf(menu);
      text("layout name", byId("nav-layout-two" + "H"));
      text("layout name, chosen", byId("nav-layout-four"));
      add("check mark and left line of the chosen layout (primary on the menu)", "ui", root.getPropertyValue("--c-primary"), bg);
      add("layout icon (muted) on the menu", "ui", root.getPropertyValue("--c-muted"), bg);
      add("layout name under the pointer (hover fill surface-2)", "text", getComputedStyle(byId("nav-layout-twoH")).color, surface2);
      text("coupling entry", byId("nav-views-couple"));
      text("coupling hint", first(byId("nav-views-couple"), "small"));
      add("coupling hint under the pointer (hover fill surface-2)", "text", getComputedStyle(first(byId("nav-views-couple"), "small")).color, surface2);
      add("check box of the coupling (primary on the menu)", "ui", getComputedStyle(first(byId("nav-views-couple"), "span")).borderTopColor, bg);
      text("line about showing a view alone", byId("nav-views-hint"));
      border("frame of the list (muted) on the view", menu, viewport);
    } else if (group === "name-menu") {
      const menu = byId("view-menu-2");
      const bg = backgroundOf(menu);
      text("heading of the menu", first(menu, "div"));
      text("entry", byId("view-option-top"));
      text("entry, chosen", byId("view-option-front"));
      text("projection under an entry", first(byId("view-option-top"), "small"));
      add("projection under an entry under the pointer (hover fill surface-2)", "text", getComputedStyle(first(byId("view-option-top"), "small")).color, surface2);
      add("check mark and left line of the chosen entry (primary on the menu)", "ui", root.getPropertyValue("--c-primary"), bg);
      add("icon of an entry (muted) on the menu", "ui", root.getPropertyValue("--c-muted"), bg);
      text("entry for one view alone", byId("view-menu-solo-2"));
      text("hint of that entry", first(byId("view-menu-solo-2"), "small"));
      border("frame of the menu (muted) on the view", menu, viewport);
    } else if (group === "home-menu") {
      const menu = byId("home-menu");
      const bg = backgroundOf(menu);
      text("heading of the menu", first(menu, "div"));
      text("entry \"Isometrisch\"", byId("home-iso"));
      text("hint of the entry", first(byId("home-iso"), "small"));
      text("entry \"festlegen\"", byId("home-set"));
      text("entry \"zurücksetzen\", disabled", byId("home-reset"));
      text("note about the start view", byId("home-note"), bg);
      add("icon of an entry (muted) on the menu", "ui", root.getPropertyValue("--c-muted"), bg);
      border("frame of the menu (muted) on the view", menu, viewport);
    } else if (group === "solo") {
      const tag = byId("view-solo-tag");
      text("name of the view alone", first(tag, "b"));
      text("note about the layout that comes back", first(tag, "span:not([aria-hidden])"));
      text("button \"Alle Ansichten zeigen\"", byId("view-solo-back"));
      border("frame of the tag (muted) on the view", tag, viewport);
      icon("header button to show all views", byId("view-solo-0"));
      add("layout button with the alone view marked (fn on the bar)", "ui", root.getPropertyValue("--c-fn"), surface);
      text("status line about the view alone", byId("status-view"));
    }
    return out;
  }, what);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`view headers contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
      await page.getByTestId("nav-views").click();
      await page.getByTestId("nav-layout-four").click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
      await allReady(page, 4);
      await page.mouse.move(2, 2);

      const pairs: Pair[] = [];
      pairs.push(...(await readPairs(page, "headers")));

      // The list "Aufteilung" (focus on the chosen layout; the pointer on another entry for the hover fill is a computed pair above).
      await page.getByTestId("nav-views").click();
      await expect(page.getByTestId("nav-views-card")).toBeVisible();
      pairs.push(...(await readPairs(page, "list")));
      await page.keyboard.press("Escape");

      // The menu of the name of a view (the front view, bottom left, opens upwards).
      await page.getByTestId("view-name-2").click();
      await expect(page.getByTestId("view-menu-2")).toBeVisible();
      pairs.push(...(await readPairs(page, "name-menu")));
      await page.keyboard.press("Escape");

      // The menu of the Home button of the perspective view.
      await page.getByTestId("view-pane-1").getByTestId("nav-home").click({ button: "right" });
      await expect(page.getByTestId("home-menu")).toBeVisible();
      pairs.push(...(await readPairs(page, "home-menu")));
      await page.keyboard.press("Escape");

      // One view alone.
      await page.getByTestId("view-solo-2").click();
      await expect(page.getByTestId("view-solo-tag")).toBeVisible();
      await allReady(page, 1);
      pairs.push(...(await readPairs(page, "solo")));
      if (process.env.HALFCUBE_CONTRAST_REPORT) {
        const worst = [...pairs].sort((a, b) => a.ratio - b.ratio).slice(0, 6).map((p) => `${p.ratio.toFixed(2)} ${p.name}`);
        console.log(`CONTRAST ${theme} ${mode} (${pairs.length} pairs): ${worst.join(" | ")}`);
      }

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        // A disabled entry is exempt from the contrast rules (WCAG 1.4.3), it is still readable text in the theme's muted colour.
        if (p.name.includes("disabled")) continue;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
