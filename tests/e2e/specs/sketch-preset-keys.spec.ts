// The sketch letters T (Trim) and O (Offset) of the key map (app/src/keys/presets.ts): in an open sketch the key starts the tool, in both presets (the sketch
// letters of the standard preset are part of the Fusion-like one), the tool does its work (a click trims the line at the crossing), and out of a sketch the
// key starts nothing. The page of the keys and recording a new key are in settings-keys.spec.ts. The real keyboard and mouse, the real engine.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { at, click, command, readView, sessionState, settled } from "../support/sketch-drive.ts";

const PRESET = "keys.preset";

/** Opens the main window with the preset (settings are stored before the page loads) and a sketch on the top plane; the focus is on the page. */
async function sketchWith(app: AppUnderTest, preset: "standard" | "fusion"): Promise<Page> {
  const { page } = app;
  await app.open("?screen=main&lang=en", { [PRESET]: preset });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await settled(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return page;
}

for (const preset of ["standard", "fusion"] as const) {
  test(`preset ${preset}: T starts Trim and O starts Offset in an open sketch`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await sketchWith(app, preset);
    // The preset really is the one asked for (the stored setting is what the program reads).
    await expect.poll(() => app.settings.read(PRESET)).toBe(preset);

    await page.keyboard.press("t");
    await expect.poll(async () => (await sessionState(page)).tool).toBe("trim");
    await expect(page.getByTestId("tool-trim")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("o");
    await expect.poll(async () => (await sessionState(page)).tool).toBe("offset");
    await expect(page.getByTestId("tool-trim")).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("t");
    await expect.poll(async () => (await sessionState(page)).tool).toBe("trim");
    expect(app.errors).toEqual([]);
  });
}

test("T then a click on the part of a line behind a crossing trims it there; O starts the offset tool that waits for a curve", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await sketchWith(app, "standard");
  await command(page, "sketch.line.add", { start: { x: -20, y: 10 }, end: { x: 20, y: 10 } });
  await command(page, "sketch.line.add", { start: { x: 0, y: -10 }, end: { x: 0, y: 30 } });
  await expect.poll(async () => (await readView(page)).lines.length).toBe(2);
  const horizontal = (await readView(page)).lines[0]!;

  await page.keyboard.press("t");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("trim");
  await click(page, await at(page, 12, 10));
  // The horizontal line now ends at the crossing: its far end is at x = 0 and the part to the right is gone.
  await expect
    .poll(async () => {
      const v = await readView(page);
      const line = v.lines.find((l) => l.id === horizontal.id);
      if (!line) return "gone";
      const xs = [line.p1, line.p2].map((id) => v.points.find((p) => p.id === id)!.x);
      return Math.max(...xs).toFixed(3);
    })
    .toBe("0.000");

  await page.keyboard.press("o");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("offset");
  expect((await sessionState(page)).inProgress).toBe(false);
  expect(app.errors).toEqual([]);
});

test("outside a sketch the letters T and O start no sketch tool", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en", { [PRESET]: "fusion" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const key of ["t", "o"]) await page.keyboard.press(key);
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(page.getByTestId("tool-sketch")).toHaveAttribute("aria-pressed", "false");
  expect(app.errors).toEqual([]);
});
