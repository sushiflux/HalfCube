// The frames of the menus that open from the navigation bar over the 3D view (orbit mode, display style, selection tool, selection
// filters, layout list), in every theme, light and dark: the real rendered border colour against the real background of the view
// (the viewport token). Meaningful UI parts need 3:1; the High-contrast theme needs 4.5:1. All menus on the view share one border token.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

const MENUS = [
  { name: "orbit mode", opener: "nav-orbit-choose", menu: "nav-orbit-menu" },
  { name: "display style", opener: "nav-display", menu: "nav-display-menu" },
  { name: "selection tool", opener: "nav-select-choose", menu: "nav-select-menu" },
  { name: "selection filters", opener: "nav-filter", menu: "nav-filter-menu" },
  { name: "layout list", opener: "nav-views", menu: "nav-views-card" },
] as const;

/** Contrast of the menu's top border against the view background, with both read from the rendered page. */
function frameContrast(page: Page, menuId: string): Promise<{ ratio: number; border: string; view: string }> {
  return page.evaluate((id) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const parse = (css: string): [number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
    };
    const lum = (c: [number, number, number]): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const menu = document.querySelector(`[data-testid="${id}"]`)!;
    const border = parse(getComputedStyle(menu).borderTopColor);
    const view = parse(getComputedStyle(document.documentElement).getPropertyValue("--c-viewport").trim());
    const hi = Math.max(lum(border), lum(view));
    const lo = Math.min(lum(border), lum(view));
    const hex = (c: [number, number, number]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    return { ratio: (hi + 0.05) / (lo + 0.05), border: hex(border), view: hex(view) };
  }, menuId);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`nav bar menus: frame contrast against the view, ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });

      const need = theme === "kontrast" ? 4.5 : 3;
      const failures: string[] = [];
      const seen: string[] = [];
      for (const m of MENUS) {
        await page.getByTestId(m.opener).click();
        await expect(page.getByTestId(m.menu)).toBeVisible();
        const r = await frameContrast(page, m.menu);
        seen.push(`${r.ratio.toFixed(2)} ${m.name}`);
        if (r.ratio < need) failures.push(`${m.name}: ${r.ratio.toFixed(2)} (${r.border} on ${r.view}), needs ${need}`);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId(m.menu)).toHaveCount(0);
      }
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`NAVMENUS ${theme} ${mode}: ${seen.join(" | ")}`);
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
