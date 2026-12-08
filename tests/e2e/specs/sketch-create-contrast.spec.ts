// Contrast of what the sketch tools add, in every theme, light and dark: the real, rendered colours (getComputedStyle, composited over the real
// backgrounds) of the line type choice in the palette, of the message at a count field, of the text dialog (title, calm hint, error hint), and the
// real pixels of a centre line and a construction line against the view. Targets: 4.5:1 for text, 3:1 for the parts of the interface that carry
// meaning (the invalid border, the lines of the sketch); the High-contrast theme must reach 7:1 for text. Disabled controls are exempt from the
// rule (WCAG 1.4.3), but HalfCube keeps their text readable all the same: the greyed line type choice must still reach 3:1.
import { expect, test } from "../support/fixtures.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { colourDistance, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { at, chooseTool, clickAt, command, openSketch, readView, selectIds } from "../support/sketch-drive.ts";
import { shootHost } from "../support/viewport.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

const toLinear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number): number => {
  const s = Math.min(1, Math.max(0, v));
  return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * Math.pow(s, 1 / 2.4) - 0.055);
};
const luminance = (c: Rgb): number => 0.2126 * toLinear(c[0]) + 0.7152 * toLinear(c[1]) + 0.0722 * toLinear(c[2]);
const ratioOf = (a: Rgb, b: Rgb): number => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the line type choice, the count message, the text dialog and the new line kinds: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openSketch(app, `lang=en&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const part = 3;
      const results: { name: string; ratio: number; need: number; foreground: string; background: string; reportOnly: boolean }[] = [];
      const measure = async (targets: ContrastTarget[]) => results.push(...(await readContrast(page, targets)));

      // The pixels of the lines first (nothing selected, the pointer away): an ordinary, a construction and a centre line.
      await command(page, "sketch.line.add", { start: { x: -140, y: 33 }, end: { x: -20, y: 33 } });
      await command(page, "sketch.line.add", { start: { x: -140, y: 57 }, end: { x: -20, y: 57 }, construction: true });
      await command(page, "sketch.centerline.add", { start: { x: -140, y: 77 }, end: { x: -20, y: 77 } });
      await page.getByRole("checkbox", { name: "Constraints" }).uncheck();
      await page.getByRole("checkbox", { name: "Dimensions" }).uncheck();
      await page.mouse.move(2, 2);
      await selectIds(page, []);
      const shot = await shootHost(page);
      // How a line is drawn. A line little more than a pixel wide usually shares its ink between two rows, so no single pixel shows its full colour.
      // Anti-aliasing mixes in linear light: the deviations from the ground, added up across the line, are the line's colour times its width, wherever
      // it lies on the pixel grid. Measured against the wanted colour they give the width (CSS px) and, freed of it, the colour. The column with the
      // most ink is taken (dashes have gaps); the ground is read in the same column, so a grid line crossing there does not count.
      const drawnLine = async (v: number, wanted: Rgb): Promise<{ width: number; colour: Rgb }> => {
        const a = shot.at(await at(page, -120, v)), b = shot.at(await at(page, -40, v));
        let most = -1;
        let line: { width: number; colour: Rgb } = { width: 0, colour: [0, 0, 0] };
        for (let x = a.x; x <= b.x; x += 1) {
          const ground = pixelAt(shot.image, x, a.y - 4).map(toLinear);
          const sum = [0, 0, 0];
          for (let dy = -3; dy <= 3; dy++) pixelAt(shot.image, x, a.y + dy).forEach((c, k) => (sum[k]! += toLinear(c) - ground[k]!));
          const ink = Math.abs(sum[0]!) + Math.abs(sum[1]!) + Math.abs(sum[2]!);
          if (ink <= most) continue;
          most = ink;
          const full = wanted.map((c, k) => toLinear(c) - ground[k]!);
          const pixels = full.reduce((n, f, k) => n + f * sum[k]!, 0) / full.reduce((n, f) => n + f * f, 0);
          line = { width: pixels / shot.scale, colour: ground.map((g, k) => fromLinear(g + sum[k]! / pixels)) as unknown as Rgb };
        }
        return line;
      };
      // The ratio is the one of the theme's colour of the line kind against the view's colour; the pixels only have to prove that the line is drawn in
      // that colour.
      const tokens = getTheme(theme).tokens[mode];
      const weights = getTheme(theme).weights;
      // At a whole scale the shot shows the drawn pixels themselves; at a fractional one it is resampled, which changes the ink by up to about an eighth.
      const limits = Number.isInteger(shot.scale) ? { colour: 10, width: 0.08 } : { colour: 20, width: 0.15 };
      for (const [name, v, token, width] of [["construction line", 57, tokens.construction, weights.construction], ["centre line", 77, tokens.centre, weights.centre]] as const) {
        const wanted = hexToRgb(token);
        results.push({ name: `${name} (${token}) against the view (${tokens.viewport})`, ratio: ratioOf(wanted, hexToRgb(tokens.viewport)), need: part, foreground: token, background: tokens.viewport, reportOnly: false });
        const drawn = await drawnLine(v, wanted);
        test.info().annotations.push({ type: name, description: `${drawn.width.toFixed(2)} px of ${width}, colour ${drawn.colour.map((c) => c.toFixed(0)).join(",")} of ${wanted.join(",")}` });
        expect(colourDistance(drawn.colour, wanted), `${theme} ${mode}: the ${name} is drawn in its colour ${token}`).toBeLessThan(limits.colour);
        expect(Math.abs(drawn.width / width - 1), `${theme} ${mode}: the ${name} has the ink of a line ${width} px wide (${drawn.width.toFixed(2)})`).toBeLessThan(limits.width);
      }
      await page.getByRole("checkbox", { name: "Constraints" }).check();
      await page.getByRole("checkbox", { name: "Dimensions" }).check();

      // The line type choice: a line selected (all three available, "normal" on).
      const ids = (await readView(page)).lines.map((l) => l.id);
      await selectIds(page, [ids[0]!]);
      await measure([
        { name: "line type: heading", selector: "[data-testid='line-type-section'] > div:first-child", need: text },
        { name: "line type: Normal (on)", selector: "[data-testid='line-type-normal']", need: text },
        { name: "line type: Construction line (available)", selector: "[data-testid='line-type-construction']", need: text },
        { name: "line type: Centre line (available)", selector: "[data-testid='line-type-centerline']", need: text },
      ]);
      // The choice greyed out (a circle among the selection takes the centre line away): still 3:1 (the dimmed muted text, 70 %).
      await command(page, "sketch.circle.add", { center: { x: -80, y: 100 }, diameter: "12 mm" });
      const circle = (await readView(page)).circles[0]!.id;
      await selectIds(page, [ids[0]!, circle]);
      await measure([{ name: "line type: Centre line (unavailable)", selector: "[data-testid='line-type-centerline']", need: part }]);
      await selectIds(page, []);
      await measure([{ name: "line type: Normal (nothing selected)", selector: "[data-testid='line-type-normal']", need: part }]);

      // The menu under "Create": the entries and the box (the families stand in columns).
      await page.getByTestId("toolgroup-create-menu").click();
      await expect(page.getByTestId("toolgroup-create-list")).toBeVisible();
      await measure([
        { name: "Create menu: an entry", selector: "[data-testid='toolmenu-centerline']", need: text },
        { name: "Create menu: the last entry", selector: "[data-testid='toolmenu-patternCirc']", need: text },
      ]);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("toolgroup-create-list")).toHaveCount(0);

      // The message at a count field: the polygon with 2 sides.
      await chooseTool(page, "polygonInner");
      await clickAt(page, [-30, 70]);
      const p = await at(page, -8, 78);
      await page.mouse.move(p.x, p.y, { steps: 4 });
      await page.keyboard.press("2");
      await expect(page.locator("#typed-error")).toBeVisible();
      await measure([
        { name: "count message (sides)", selector: "#typed-error", need: text },
        { name: "count field: its number", selector: "[data-testid='typed-sides']", need: text },
      ]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      // The text dialog: the calm hint, then the red message.
      await chooseTool(page, "text");
      await clickAt(page, [-70, 100]);
      await expect(page.getByTestId("text-panel")).toBeVisible();
      await page.getByTestId("text-text").pressSequentially("Hello");
      await expect(page.getByTestId("text-hint")).toContainText("Width");
      await measure([
        { name: "text dialog: title", selector: "[data-testid='text-dialog'] h2", need: text },
        { name: "text dialog: calm hint", selector: "[data-testid='text-hint']", need: text },
        { name: "text dialog: the text typed", selector: "[data-testid='text-text']", need: text },
        { name: "text dialog: the height", selector: "[data-testid='text-height']", need: text },
        { name: "text dialog: OK", selector: "[data-testid='text-ok']", need: text },
        { name: "text dialog: Cancel", selector: "[data-testid='text-cancel']", need: text },
      ]);
      await page.getByTestId("text-weight").fill("50");
      await expect(page.getByTestId("text-hint")).toHaveAttribute("data-invalid", "true");
      await measure([{ name: "text dialog: red message", selector: "[data-testid='text-hint']", need: text }]);

      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${results.map((r) => `${r.ratio.toFixed(2)} ${r.name}`).join(" | ")}`);
      const failures = results.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`);
      test.info().annotations.push({ type: "pairs", description: String(results.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
