// The dotted outline of a copy left out of a pattern, in every theme, light and dark: its colour reaches 3:1 against the view colour (4.5:1 in
// the High-contrast theme), it differs from the hover colour, and it is really drawn (pixels of its colour in the screenshot); while the pointer
// is on it the hover mark shows and the outline stays visible.
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, test } from "../support/fixtures.ts";
import { box, clickWorld, frameRow, hoverWorld, idle, openFromMenu, openMain, shown, type V3 } from "../support/block4.ts";
import { clientNow } from "../support/faces.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Image, type Rgb } from "../support/png.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

const luminance = ([r, g, b]: Rgb): number => {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: Rgb, b: Rgb): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

for (const mode of MODES) {
  for (const theme of THEMES) {
    test(`the outline of a copy left out is visible and differs from the hover: theme ${theme}, ${mode}`, async ({ app }) => {
      const { page } = app;
      await openMain(app, "en", `&theme=${theme}&mode=${mode}`);
      await box(page);
      await frameRow(page, [-6, 0, 0], [36, 0, 0]);
      await openFromMenu(page, "create", "pattern");
      await clickWorld(page, [3, -3, 10], "face");
      await clickWorld(page, [9, 0, 0], "construction");
      await page.getByTestId("pattern-count1").fill("3");
      await page.getByTestId("pattern-spacing1").fill("15");
      await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(2);
      await idle(page);
      const tokens = getTheme(theme).tokens[mode];
      const outline = hexToRgb(tokens.primary);
      const hover = hexToRgb(tokens.hover);
      const background = hexToRgb(tokens.viewport);
      // The colours the program draws with must be told apart, and the outline must stand out from the view.
      const need = theme === "kontrast" ? 4.5 : 3;
      expect(ratio(outline, background), "outline against the view colour").toBeGreaterThanOrEqual(need);
      expect(distance(outline, hover), "outline against the hover colour").toBeGreaterThanOrEqual(90);

      // Leave the copy at place 2 out, and look at the place on the screen.
      await clickWorld(page, [18, -3, 10], "face");
      await expect(page.getByTestId("pattern-skipped")).toContainText("1 left out");
      await page.mouse.move(2, 2);
      await idle(page);
      const corners: V3[] = [];
      for (const x of [25, 35]) for (const y of [-5, 5]) for (const z of [0, 10]) corners.push([x, y, z]);
      const projected = await Promise.all(corners.map((c) => clientNow(page, c)));
      const rect = { x0: Math.min(...projected.map((p) => p.x)), y0: Math.min(...projected.map((p) => p.y)), x1: Math.max(...projected.map((p) => p.x)), y1: Math.max(...projected.map((p) => p.y)) };
      const scale = await page.evaluate(() => window.devicePixelRatio);
      const shoot = async (): Promise<Image> => decodePng(await page.screenshot());
      const inked = (img: Image, from: Rgb, tolerance: number): number => {
        let n = 0;
        for (let y = Math.floor(rect.y0 * scale); y < Math.ceil(rect.y1 * scale); y++) {
          for (let x = Math.floor(rect.x0 * scale); x < Math.ceil(rect.x1 * scale); x++) if (colourDistance(pixelAt(img, x, y), from) <= tolerance) n++;
        }
        return n;
      };
      const resting = await shoot();
      const restInk = inked(resting, outline, 40);
      expect(restInk, "pixels of the outline colour at the place").toBeGreaterThan(15);

      // The pointer on the outline: the place is marked with the hover colour (a translucent mark on the bare place), the outline is still there.
      const changed = (img: Image): number => {
        let n = 0;
        for (let y = Math.floor(rect.y0 * scale); y < Math.ceil(rect.y1 * scale); y++) {
          for (let x = Math.floor(rect.x0 * scale); x < Math.ceil(rect.x1 * scale); x++) if (colourDistance(pixelAt(img, x, y), pixelAt(resting, x, y)) > 8) n++;
        }
        return n;
      };
      await hoverWorld(page, [28, -3, 10]);
      await expect.poll(async () => changed(await shoot()), { message: "the hover mark at the place" }).toBeGreaterThan(300);
      const hovered = await shoot();
      expect(inked(hovered, outline, 40), "the outline while it is hovered").toBeGreaterThan(5);
      // The mark leans toward the hover hue: the middle of the place moves closer to it than it was bare. The hover fill may be made darker or
      // lighter on a pale view so that it stands out (selection-tint.ts), so the hue is compared with the brightness taken out.
      const chroma = ([r, g, b]: Rgb): Rgb => {
        const m = (r + g + b) / 3;
        return [r - m, g - m, b - m];
      };
      const middle = await clientNow(page, [30, 0, 5]);
      const at = (img: Image) => pixelAt(img, Math.round(middle.x * scale), Math.round(middle.y * scale));
      expect(distance(chroma(at(hovered)), chroma(hover))).toBeLessThan(distance(chroma(at(resting)), chroma(hover)));
      // The pointer away: the place is bare again.
      await page.mouse.move(2, 2);
      await expect.poll(async () => changed(await shoot()), { message: "the hover mark goes away" }).toBeLessThan(40);
    });
  }
}
