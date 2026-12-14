// Contrast of what the 3D curve adds, in every theme, light and dark (Praezision, Skizze, Graphit, Blaupause, Kontrast, Farbsicher,
// Daemmerung): the real, rendered colours (getComputedStyle, composited over the real backgrounds) of its dialog (the message, the kind bar chosen and
// not, a chosen and an empty selection field with their frames), the browser folder "3D curves", and the line of the curve itself in the 3D view: the
// colour of the line type "3D curve" against both colours of the view's background, and that the view really draws the curve in it. Targets: 4.5:1 for
// text and 3:1 for the parts that carry meaning (the line included); the High-contrast theme must reach 7:1 for text.
import type { Page } from "@playwright/test";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { box, must, openFromMenu, openMain, snapshot } from "../support/block4.ts";
import { bodies, modelSettled } from "../support/block5.ts";
import { readContrast, type ContrastResult, type ContrastTarget } from "../support/contrast.ts";
import { expect, test } from "../support/fixtures.ts";
import { settleMotion } from "../support/layout.ts";
import { colourDistance, hexToRgb } from "../support/png.ts";
import { shootHost } from "../support/viewport.ts";
import { clickThe, frameFree, type V3 } from "../support/construction-more.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;
const CYL = { x: 20, y: 40, r: 10, h: 30 } as const;
const POINTS: V3[] = [
  [-20, 20, 0],
  [20, 60, 20],
  [30, 30, 30],
];

/**
 * The pairs inside the dialog against its real background. The dialog's surface is the fill of the SVG outline drawn under its content (NotchFrame),
 * which no element's background-color shows, so the common reader (support/contrast.ts) would fall through to the page behind; here the background
 * is that fill. The foreground is the element's text colour or its border colour.
 */
async function dialogPairs(page: Page, targets: { name: string; selector: string; border?: boolean; need: number }[]): Promise<ContrastResult[]> {
  const read = await page.evaluate((list) => {
    const hex = (css: string): string => {
      const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(css);
      if (!m) throw new Error(`not a colour: ${css}`);
      return `#${[m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, "0")).join("")}`;
    };
    const outline = document.querySelector("[data-testid='curve3d-dialog'] svg path");
    if (!outline) throw new Error("the dialog has no outline");
    const background = hex(getComputedStyle(outline).fill);
    return list.map((t) => {
      const el = document.querySelector(t.selector);
      if (!el) throw new Error(`not on the page: ${t.selector}`);
      const style = getComputedStyle(el);
      return { ...t, foreground: hex(t.border ? style.borderTopColor : style.color), background };
    });
  }, targets);
  return read.map((r) => ({ name: r.name, ratio: contrastRatio(r.foreground, r.background), need: r.need, foreground: r.foreground, background: r.background, reportOnly: false }));
}

/** Pixels of the 3D view within a small distance of the colour (the line's soft edges blend it with the background). */
async function pixelsOf(page: Page, hex: string): Promise<number> {
  const { image } = await shootHost(page);
  const want = hexToRgb(hex);
  let n = 0;
  for (let i = 0; i < image.data.length; i += 4) if (colourDistance([image.data[i]!, image.data[i + 1]!, image.data[i + 2]!], want) <= 12) n++;
  return n;
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the 3D curve's dialog, its folder and its line: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(180_000);
      const page = await openMain(app, "en", `&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const ui = theme === "kontrast" ? 4.5 : 3;
      const results: ContrastResult[] = [];
      const measure = async (targets: ContrastTarget[]) => {
        await settleMotion(page);
        results.push(...(await readContrast(page, targets)));
      };
      const b = await box(page, { w: 40, d: 40, h: 20, x: 0, y: 40 });
      const c = await must(page, "cylinder.create", { plane: "xy", diameter: { value: 2 * CYL.r, unit: "mm" }, height: { value: CYL.h, unit: "mm" }, centerX: CYL.x, centerY: CYL.y });
      await expect.poll(async () => (await bodies(page)).length).toBe(2);
      await modelSettled(page);

      await openFromMenu(page, "construct", "curve3d");
      await expect(page.getByTestId("curve3d-dialog")).toBeVisible();
      await frameFree(page, POINTS);
      await clickThe(
        page,
        { kind: "face", body: c.body as string },
        [-60, -40, -20, -80].map((a) => [CYL.x + CYL.r * Math.cos((a * Math.PI) / 180), CYL.y + CYL.r * Math.sin((a * Math.PI) / 180), 26] as V3),
      );
      await expect(page.getByTestId("curve3d-first")).toHaveAttribute("data-chosen", "true");
      // The kind bar has backgrounds of its own: the common reader finds them.
      await measure([
        { name: "dialog: the chosen kind", selector: "[data-testid='curve3d-kind-intersection']", need: text },
        { name: "dialog: a kind not chosen", selector: "[data-testid='curve3d-kind-projection']", need: text },
      ]);
      results.push(...(await dialogPairs(page, [
        { name: "dialog: the message", selector: "[data-testid='curve3d-hint']", need: text },
        { name: "dialog: a chosen field, its text", selector: "[data-testid='curve3d-first']", need: text },
        { name: "dialog: a chosen field, its frame", selector: "[data-testid='curve3d-first']", border: true, need: ui },
        { name: "dialog: an empty field, its text", selector: "[data-testid='curve3d-second']", need: text },
        { name: "dialog: an empty field, its frame", selector: "[data-testid='curve3d-second']", border: true, need: ui },
      ])));
      await clickThe(page, { kind: "face", body: b.body }, [[-10, 30, 20], [-12, 50, 20], [0, 25, 20]]);
      await expect(page.getByTestId("curve3d-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("curve3d-ok").click();
      await expect(page.getByTestId("curve3d-dialog")).toHaveCount(0);
      await modelSettled(page);
      expect((await snapshot(page)).timeline.at(-1)).toMatchObject({ type: "curve3d" });
      await page.mouse.move(2, 2);
      await measure([{ name: "browser: the folder 3D curves", selector: "[data-testid='tree-row-folder:curves3d']", need: text }]);

      // The line: the colour of its line type against both colours of the background, and drawn in that colour.
      const tokens = getTheme(theme).tokens[mode];
      for (const bg of [tokens.viewport, tokens.viewport2]) {
        results.push({ name: `3D view: the curve's line on ${bg}`, ratio: contrastRatio(tokens.curve3d, bg), need: 3, foreground: tokens.curve3d, background: bg, reportOnly: false });
      }
      await settleMotion(page);
      expect(await pixelsOf(page, tokens.curve3d), `the view draws the curve in ${tokens.curve3d}`).toBeGreaterThan(20);

      const failed = results.filter((r) => !r.reportOnly && r.ratio < r.need);
      test.info().annotations.push({ type: "pairs", description: results.map((r) => `${r.name}: ${r.ratio.toFixed(2)} (need ${r.need}) ${r.foreground} on ${r.background}`).join("\n") });
      expect(failed.map((r) => `${r.name}: ${r.ratio.toFixed(2)} < ${r.need} (${r.foreground} on ${r.background})`)).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
