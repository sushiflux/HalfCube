// Contrast of what the repeat key (Space) and the refused timeline editing show, in every theme, light and dark: the real, rendered colours
// (getComputedStyle, composited over the real backgrounds) of the line "Wiederholt: …" in the status bar and of the tooltip that gives the
// reason why the rollback marker cannot be moved while a sketch is open (the marker itself keeps its colour and is measured in
// timeline-edit-contrast.spec.ts). Targets: 4.5:1 for text; the High-contrast theme must reach 7:1.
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

/** The status line and the tooltip of the blocked marker, both on the page now. */
function readPairs(page: Page): Promise<Pair[]> {
  return page.evaluate((): Pair[] => {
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
    const find = (selector: string): Element => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`contrast target missing: ${selector}`);
      return el;
    };
    const out: Pair[] = [];
    const add = (name: string, fg: Rgba, bg: Rgba) => {
      const top = over(fg, bg);
      out.push({ name, ratio: ratio(top, bg), foreground: hex(top), background: hex(bg) });
    };
    const line = find("[data-testid='status-message']");
    add("status line: Repeated / Wiederholt", parse(getComputedStyle(line).color), backgroundOf(line));
    const tip = find(".hc-tip:has([data-testid='timeline-marker'])");
    const after = getComputedStyle(tip, "::after");
    add("tooltip of the blocked marker: its reason", parse(after.color), over(parse(after.backgroundColor), backgroundOf(tip)));
    return out;
  });
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`repeat key and refused editing contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      // An open sketch: the marker is blocked (its reason is its tooltip), and Space starts the last sketch tool again.
      await page.getByTestId("tool-sketch").click();
      await page.getByTestId("tree-row-plane:xy").click();
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
      await page.getByTestId("tool-line").click();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Space");
      await expect(page.getByTestId("status-message")).toHaveText("Repeated: Line");
      await expect(page.getByTestId("timeline-marker")).toHaveAttribute("aria-disabled", "true");
      await page.mouse.move(2, 2);

      const pairs = await readPairs(page);
      const need = theme === "kontrast" ? 7 : 4.5;
      const failures = pairs.filter((p) => p.ratio < need).map((p) => `${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${pairs.map((p) => `${p.ratio.toFixed(2)} ${p.name}`).join(" | ")}`);
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
