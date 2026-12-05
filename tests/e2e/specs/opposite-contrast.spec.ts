// Contrast of the button "Gegenseite" beside the axis navigator in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of its symbol at rest, under the pointer (hover fill) and of its focus ring, all on the colour of the
// 3D view it sits on. Targets: 3:1 for the symbol and the focus ring (meaningful UI parts); the High-contrast theme must reach 4.5:1.
// The disabled button of a coupled view is exempt from the contrast rules (WCAG 1.4.3) like every disabled control.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Pair {
  name: string;
  ratio: number;
  foreground: string;
  background: string;
}

/** Reads the contrast pairs of the button as it is on the page now. */
function readPairs(page: Page, group: "rest" | "hover" | "focus"): Promise<Pair[]> {
  return page.evaluate((what): Pair[] => {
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
    const lum = (c: Rgba): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    const el = document.querySelector("[data-testid='nav-opposite']");
    if (!el) throw new Error("the button Gegenseite is missing");
    const root = getComputedStyle(document.documentElement);
    const viewport = parse(root.getPropertyValue("--c-viewport").trim());
    const style = getComputedStyle(el);
    const out: Pair[] = [];
    const add = (name: string, fg: Rgba, bg: Rgba) => {
      const top = over(fg, bg);
      out.push({ name: `${what}: ${name}`, ratio: ratio(top, bg), foreground: hex(top), background: hex(bg) });
    };
    if (what === "rest") {
      add("symbol at rest on the view", parse(style.color), viewport);
    } else if (what === "hover") {
      const fill = over(parse(style.backgroundColor), viewport);
      add("symbol under the pointer on its hover fill", parse(style.color), fill);
    } else {
      if (style.outlineStyle === "none") throw new Error("the focused button shows no focus ring");
      add("focus ring on the view", parse(style.outlineColor), viewport);
    }
    return out;
  }, group);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`the button Gegenseite contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(90_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      const b = page.getByTestId("nav-opposite");
      await expect(b).toBeVisible();
      await page.mouse.move(2, 2);

      const pairs: Pair[] = [];
      pairs.push(...(await readPairs(page, "rest")));
      await b.hover();
      pairs.push(...(await readPairs(page, "hover")));
      await page.mouse.move(2, 2);
      await b.focus();
      // A key press makes the focus a keyboard focus (the ring only shows for those).
      await page.keyboard.press("Shift");
      pairs.push(...(await readPairs(page, "focus")));

      const need = theme === "kontrast" ? 4.5 : 3;
      const failures = pairs.filter((p) => p.ratio < need).map((p) => `${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${pairs.map((p) => `${p.ratio.toFixed(2)} ${p.name}`).join(" | ")}`);
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
