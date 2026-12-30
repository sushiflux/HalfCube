// The bar of a dimension on the sheet: one that has just been placed stays chosen after the tool ends, and its bar must be there to be seen.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}

test("the bar of a dimension that was just placed is visible after the tool ends", async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  const sheet = () => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("sheet-edit").locator('[data-testid^="sheet-dimension-"]').first()).toBeAttached();
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
  const made = await sheet();
  const top = made.views.find((v) => v.kind === "top")!;

  await page.getByTestId("tool-drawingDimension").click();
  const level = (
    await page.getByTestId("sheet-edit").evaluate((svg, id) => [...svg.querySelectorAll(`[data-testid="sheet-edge"][data-view="${id}"]`)].map((g) => {
      const box = g.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
    }), top.id)
  ).filter((e) => e.height < 2 && e.width > 40).sort((a, b) => a.y - b.y);
  const first = level[0]!, second = level.at(-1)!;
  await page.mouse.click(first.x, first.y);
  await page.mouse.click(second.x, second.y);
  await page.mouse.click(Math.min(first.x, second.x) - first.width / 2 - 30, (first.y + second.y) / 2);
  await expect.poll(async () => (await sheet()).dimensions.length).toBe(made.dimensions.length + 1);
  const added = (await sheet()).dimensions.at(-1)!;

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-drawingDimension")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("status-selection")).toContainText("Auswahl: Maß");
  await expect(page.getByTestId("sheet-bar")).toBeVisible();

  // Choosing it again with the keyboard keeps the bar.
  await page.getByTestId(`sheet-dimension-${added.id}`).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-bar")).toBeVisible();
});
