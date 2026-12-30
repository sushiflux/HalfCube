// The sheet itself in the program: a tolerance and a fit at a dimension, another paper and a size of one's own, more fields in the title block, what is drawn by hand, and
// how the tools give way to each other. In light and dark, in German and English.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const bracket = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "bracket.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}
const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};

for (const [mode, lang, width] of [["light", "de", 1920], ["dark", "en", 1280]] as const) {
  test(`tolerances, paper and drawing by hand (${mode}, ${lang}, ${width})`, async ({ app }, info) => {
    test.setTimeout(240_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });
    const click = (id: string) => page.getByTestId(id).click();
    await openScene(app, await page.context().newCDPSession(page), bracket, 1, { lang, mode, scale: 1, size: { width, height: width === 1920 ? 1080 : 760 } });
    await click("drawing-button");
    await ready(page);
    const made = await sheetOf(page);

    // ---------------------------------------------------------------- a tolerance: seen at once, kept with Enter, one undo step
    const first = made.dimensions.find((d) => d.kind === "distance")!, one = async () => (await sheetOf(page)).dimensions.find((d) => d.id === first.id)!;
    await page.getByTestId(`sheet-dimension-${first.id}`).focus();
    await page.keyboard.press("Enter");
    await click("tol-kind-even");
    await page.getByTestId("tol-value").fill("0,1");
    expect((await one()).tolerance).toBeUndefined();
    await shot("tolerance");
    await page.getByTestId("tol-value").press("Enter");
    await expect.poll(async () => (await one()).tolerance).toEqual({ kind: "even", value: 0.1 });
    // In the field Ctrl+Z takes back what was typed there.
    await click("undo");
    await expect.poll(async () => (await one()).tolerance).toBeUndefined();
    await click("tol-kind-fit");
    await click("tol-class");
    await shot("classes");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
    await expect(page.getByTestId("sheet-bar")).toHaveCount(0);
    expect(await sheetOf(page)).toEqual(made);

    // ---------------------------------------------------------------- the paper, and more fields in the title block
    await click("tool-drawingPaper");
    await click("drawing-paper-A2");
    await expect.poll(async () => (await sheetOf(page)).paper).toBe("A2");
    if ((await page.getByTestId("sheet-paper-stamp").count()) === 0) await click("tool-drawingPaper");
    await click("sheet-paper-stamp");
    await shot("paper");
    await page.keyboard.press("Escape");
    await ready(page);
    await click("sheet-field-number");
    await page.getByTestId("sheet-text").fill("HC-12");
    await page.getByTestId("sheet-text").press("Enter");
    await expect.poll(async () => (await sheetOf(page)).title.number).toBe("HC-12");
    await ready(page);
    await shot("title-block");

    // ---------------------------------------------------------------- by hand, and the tools give way to each other
    await click("tool-drawingViews");
    await click("drawing-views-brokenOut");
    await expect(page.getByTestId("sheet-view-tool-area")).toBeAttached();
    await click("tool-drawingByHand");
    await click("drawing-hand-rectangle");
    await expect(page.getByTestId("sheet-view-tool-area")).toHaveCount(0);
    const paper = (await page.getByTestId("drawing-paper").boundingBox())!;
    await page.mouse.click(paper.x + paper.width * 0.6, paper.y + paper.height * 0.6);
    await page.mouse.move(paper.x + paper.width * 0.7, paper.y + paper.height * 0.7, { steps: 3 });
    await shot("rectangle");
    await page.mouse.click(paper.x + paper.width * 0.7, paper.y + paper.height * 0.7);
    await expect.poll(async () => (await sheetOf(page)).shapes?.length).toBe(1);
    await click("tool-drawingViews");
    await click("drawing-views-brokenOut");
    await expect(page.getByTestId("sheet-view-tool-area")).toBeAttached();
    await expect(page.getByTestId("drawing-hint")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawing-hint")).toHaveCount(0);
    await shot("by-hand");
  });
}

test("the table of changes opens inside the window from the revision field and takes the first row", async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  const size = { width: 1280, height: 800 };
  await openScene(app, await page.context().newCDPSession(page), bracket, 1, { lang: "de", mode: "light", scale: 1, size });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  // The row with number, mass and state is switched on at the paper.
  await page.getByTestId("tool-drawingPaper").click();
  await page.getByTestId("sheet-paper-stamp").check();
  if ((await page.getByTestId("drawing-paper-menu").count()) > 0) await page.keyboard.press("Escape");
  await ready(page);
  await page.getByTestId("sheet-field-revision").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-revision-table").click();
  const window_ = page.getByTestId("sheet-revisions");
  await expect(window_).toBeVisible();
  // There is no table on the sheet yet; the window stands beside its field all the same, wholly on the screen.
  await expect(window_).toBeInViewport({ ratio: 1 });
  await page.getByTestId("sheet-revision-new-text").fill("Bohrungen versetzt");
  await page.getByTestId("sheet-revision-add").click();
  await expect(page.getByTestId("sheet-revision-row")).toHaveCount(1);
  await ready(page);
  await expect(window_).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(window_).toHaveCount(0);
  await expect(page.getByTestId("sheet-field-revisions")).toBeAttached();
});
