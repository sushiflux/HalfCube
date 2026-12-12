// The context badge over the 3D view (ContextBar.tsx), in every theme, light and dark: the colours the page really draws it with. Its words against its own
// surface need 4.5:1 (High contrast 7:1), its frame and its marks against its surface and its frame against the view (both ends of the view's gradient)
// need 3:1 (High contrast 4.5:1). The same pairs are in contrast.ts (u17, u24, t27, t28, u25) and held to the stored tokens by the unit tests; this spec
// holds the drawn page to them, so a class swapped in the component or a token that is not applied shows up here. A sketch is open: the badge then shows
// its pencil too.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Drawn {
  ratio: number;
  fg: string;
  bg: string;
  alpha: number;
}

/** Contrast of what the badge draws against the colour behind it, all read from the rendered page. */
function drawnPairs(page: Page): Promise<Record<string, Drawn>> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const parse = (css: string): { c: [number, number, number]; a: number } => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return { c: [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0], a: (d[3] ?? 0) / 255 };
    };
    const lum = (c: [number, number, number]): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const hex = (c: [number, number, number]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    const pair = (fgCss: string, bgCss: string): Drawn => {
      const fg = parse(fgCss);
      const bg = parse(bgCss);
      const hi = Math.max(lum(fg.c), lum(bg.c));
      const lo = Math.min(lum(fg.c), lum(bg.c));
      return { ratio: (hi + 0.05) / (lo + 0.05), fg: hex(fg.c), bg: hex(bg.c), alpha: Math.min(fg.a, bg.a) };
    };
    const badge = document.querySelector("[data-testid='context-bar']") as HTMLElement;
    const style = getComputedStyle(badge);
    const surface = style.backgroundColor;
    const colourOf = (selector: string): string => getComputedStyle(badge.querySelector(selector) as Element).color;
    const root = getComputedStyle(document.documentElement);
    return {
      "frame on its surface": pair(style.borderTopColor, surface),
      "frame on the view (top of its gradient)": pair(style.borderTopColor, root.getPropertyValue("--c-viewport").trim()),
      "frame on the view (bottom of its gradient)": pair(style.borderTopColor, root.getPropertyValue("--c-viewport-2").trim()),
      "name (text colour) on its surface": pair(colourOf("[data-testid='context-path'] b"), surface),
      "muted label on its surface": pair(colourOf("span.font-medium"), surface),
      "plane (muted) on its surface": pair(colourOf("[data-testid='context-plane']"), surface),
      "sketch pencil (primary) on its surface": pair(colourOf("[data-testid='context-path'] .text-primary"), surface),
      "accent strip (primary) on its surface": pair(getComputedStyle(badge.querySelector("span[aria-hidden='true']") as Element).backgroundColor, surface),
    };
  });
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`context badge: text, frame and marks against its surface and its frame against the view, ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.getByTestId("tool-sketch").click();
      await page.getByTestId("tree-row-plane:xy").click();
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("context-bar").locator(".text-primary")).toBeVisible();

      const high = theme === "kontrast";
      const needs = (name: string): number => (name.includes("name") || name.includes("label") || name.includes("plane") ? (high ? 7 : 4.5) : high ? 4.5 : 3);
      const drawn = await drawnPairs(page);
      const failures: string[] = [];
      for (const [name, d] of Object.entries(drawn)) {
        if (d.alpha < 1) failures.push(`${name}: a colour is see-through (alpha ${d.alpha.toFixed(2)}), its contrast depends on what lies behind`);
        if (d.ratio < needs(name)) failures.push(`${name}: ${d.ratio.toFixed(2)} (${d.fg} on ${d.bg}), needs ${needs(name)}`);
      }
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`BADGE ${theme} ${mode}: ${Object.entries(drawn).map(([n, d]) => `${d.ratio.toFixed(2)} ${n}`).join(" | ")}`);
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
