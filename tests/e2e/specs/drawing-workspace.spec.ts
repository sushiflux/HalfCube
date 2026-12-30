// The drawing workspace in the program: one click on "Zeichnung" makes the finished sheet of the part, in light and in dark; a reload keeps the workspace and
// the open drawing; undo takes the drawing away and redo brings it back; going back shows the model as before.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;

const drawingsOf = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } } }).__halfcube.model.document.getSnapshot().drawings?.length ?? 0);

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("sheet-svg").locator('[data-owner="dimension"]').first()).toBeAttached();
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

for (const mode of ["light", "dark"] as const) {
  test(`one click makes the finished sheet, and it stays (${mode})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode, scale: 1, size: { width: 1440, height: 900 } });

    await page.getByTestId("drawing-button").click();
    await finished(page);
    await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "drawing");
    expect(await drawingsOf(page)).toBe(1);
    await expect(page.getByTestId("drawings-count")).toHaveText("1");
    // The paper is white in every theme.
    await expect(page.getByTestId("drawing-paper")).toHaveCSS("background-color", "rgb(255, 255, 255)");

    // Undo takes the drawing away, and the sheet says so; redo brings it back.
    await page.keyboard.press("Control+z");
    await expect.poll(() => drawingsOf(page)).toBe(0);
    await expect(page.getByTestId("drawing-empty")).toHaveAttribute("data-reason", "gone");
    await page.keyboard.press("Control+y");
    await finished(page);

    // Workspace and open drawing are in the address, so a reload keeps them.
    const address = new URL(page.url()).searchParams;
    expect(address.get("workspace")).toBe("drawing");
    const id = address.get("drawing");
    expect(id).toMatch(/^z/);
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await finished(page);
    expect(new URL(page.url()).searchParams.get("drawing")).toBe(id);

    // Back to modelling: the view and its tools are there again, the button opens the drawing that exists.
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await expect(page.getByTestId("drawing-stage")).toHaveCount(0);
    await expect(page.getByTestId("navbar")).toBeVisible();
    await page.getByTestId("drawing-button").click();
    await finished(page);
    expect(await drawingsOf(page)).toBe(1);
    expect(app.errors).toEqual([]);
  });
}
