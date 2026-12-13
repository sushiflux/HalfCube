// A line colour set on the settings page "Darstellung > Linien" for a sketch line type changes the colour the sketch is drawn in, at once, in an open sketch:
// "sketchUnder" (an under-constrained line) and "sketchFull" (a fully constrained one), light and dark (the colours are stored per mode). Measured on the pixels of
// the sketch view with the symbols and labels hidden. The defaults of the sketch colours are in sketch-state-colours.spec.ts, the page itself in settings-lines.spec.ts.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { getTheme, type Mode } from "../../../app/src/theme/themes.ts";
import { at, click, openSketch, readView, settled } from "../support/sketch-drive.ts";

const tokensOf = (mode: Mode) => getTheme("praezision").tokens[mode];
const OVERRIDE = "#FF00FF";
/** How far (largest channel difference) a pixel may be from a colour mixed with the ground to count as that colour. */
const MATCH = 25;
const MATCH_STRICT = 12;
/** The least share of the colour at which a pixel shows that the line is in it. */
const SHARE = 0.5;

/** The pixels of the sketch view without symbols and labels, and how much of a colour the line around a place shows (0 to 1, whatever its sub-pixel position). */
async function shoot(page: Page) {
  for (const name of ["Constraints", "Dimensions"]) {
    const box = page.getByRole("checkbox", { name });
    if (await box.isChecked()) await box.uncheck();
  }
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("sketch-palette")).toBeVisible();
  const host = page.getByTestId("viewport-host");
  const img = decodePng(await host.screenshot());
  const box = (await host.boundingBox())!;
  const scale = img.width / box.width;
  const pixel = (p: { x: number; y: number }): Rgb => pixelAt(img, Math.round((p.x - box.x) * scale), Math.round((p.y - box.y) * scale));
  /** A pixel of the line is the ground mixed with the line's colour, `ground + share * (colour - ground)`; the best share among the pixels around p that are such a mixture. */
  const shareOf = (p: { x: number; y: number }, colour: Rgb, ground: Rgb, tolerance = MATCH): number => {
    const m = [colour[0] - ground[0], colour[1] - ground[1], colour[2] - ground[2]] as const;
    const mm = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
    let best = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const q = pixel({ x: p.x + dx, y: p.y + dy });
        const d = [q[0] - ground[0], q[1] - ground[1], q[2] - ground[2]] as const;
        const share = Math.min(1, Math.max(0, (d[0] * m[0] + d[1] * m[1] + d[2] * m[2]) / mm));
        const off = Math.max(Math.abs(d[0] - share * m[0]), Math.abs(d[1] - share * m[1]), Math.abs(d[2] - share * m[2]));
        if (off <= tolerance && share > best) best = share;
      }
    }
    return best;
  };
  return { shareOf };
}

/** Opens the settings in the open sketch, goes to the page "Linien", takes one line type from the list and types the colour into the picker's hex field. */
async function setLineColour(page: Page, line: string, hex: string): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-display").click();
  await page.getByTestId("settings-sub-lines").click();
  await expect(page.getByTestId("lines-settings")).toBeVisible();
  await page.getByTestId(`setting-line-${line}`).click();
  await expect(page.getByTestId("lines-detail")).toHaveAttribute("data-line", line);
  const field = page.getByTestId("lines-picker-hex");
  await field.fill(hex);
  await field.press("Enter");
  await expect(page.getByTestId(`setting-line-${line}`)).toHaveAttribute("data-modified", "");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  await page.mouse.move(2, 2);
}

for (const mode of ["light", "dark"] as const) {
  test(`a colour set for "under-constrained" on the Lines page is the colour of a free sketch line at once (${mode})`, async ({ app }) => {
    test.setTimeout(120_000);
    const tokens = tokensOf(mode);
    const page = await openSketch(app, `lang=en&theme=praezision&mode=${mode}`);
    // A free line away from the axes and the grid's main lines.
    await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addLine(a: unknown, b: unknown): Promise<unknown> } } }).__halfcube.editor.addLine({ x: -62, y: 22 }, { x: -22, y: 47 }));
    await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
    await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "under", { timeout: 15_000 });
    const ground = hexToRgb(tokens.viewport);
    const under = hexToRgb(tokens.sketchUnder);
    const magenta = hexToRgb(OVERRIDE);
    const middle = await at(page, -42, 34.5);

    const before = await shoot(page);
    expect(before.shareOf(middle, under, ground), "before: the line is in the theme's colour").toBeGreaterThan(SHARE);
    expect(before.shareOf(middle, magenta, ground, MATCH_STRICT), "before: it is not magenta").toBeLessThan(SHARE);

    await setLineColour(page, "sketchUnder", OVERRIDE);
    await expect.poll(async () => (await shoot(page)).shareOf(middle, magenta, ground), { message: "the line is drawn in the colour from the page" }).toBeGreaterThan(SHARE);
    const after = await shoot(page);
    expect(after.shareOf(middle, under, ground, MATCH_STRICT), "after: it is no longer the theme's colour").toBeLessThan(SHARE);
    expect(app.errors).toEqual([]);
  });

  test(`a colour set for "fully constrained" on the Lines page is the colour of a fully constrained sketch line (${mode})`, async ({ app }) => {
    test.setTimeout(120_000);
    const tokens = tokensOf(mode);
    const page = await openSketch(app, `lang=en&theme=praezision&mode=${mode}`);
    // A rectangle from the origin, 60 by 40 typed: fully constrained.
    await page.getByTestId("tool-rectangle").click();
    const o = await at(page, 0, 0);
    await click(page, o);
    await page.mouse.move(o.x - 120, o.y - 70, { steps: 4 });
    await page.keyboard.press("6");
    await page.keyboard.type("0");
    await page.keyboard.press("Tab");
    await page.keyboard.type("40");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
    await page.keyboard.press("Escape");
    await settled(page);
    const ground = hexToRgb(tokens.viewport);
    const full = hexToRgb(tokens.sketchFull);
    const magenta = hexToRgb(OVERRIDE);
    // The left edge (the bottom one lies on the axis of the sketch).
    const edge = await at(page, -60, 20);

    const before = await shoot(page);
    expect(before.shareOf(edge, full, ground), "before: the edge is in the theme's colour").toBeGreaterThan(SHARE);
    expect(before.shareOf(edge, magenta, ground, MATCH_STRICT), "before: it is not magenta").toBeLessThan(SHARE);

    await setLineColour(page, "sketchFull", OVERRIDE);
    await expect.poll(async () => (await shoot(page)).shareOf(edge, magenta, ground), { message: "the edge is drawn in the colour from the page" }).toBeGreaterThan(SHARE);
    const after = await shoot(page);
    expect(after.shareOf(edge, full, ground, MATCH_STRICT), "after: it is no longer the theme's colour").toBeLessThan(SHARE);
    expect(colourDistance(hexToRgb(OVERRIDE), full), "precondition of the test: the override differs from the default").toBeGreaterThan(100);
    expect(app.errors).toEqual([]);
  });
}
