// The special views on the sheet of the program: the list under "Ansicht", a half section, a place that is broken out, a view straight at a slanted face, several
// breaks and parts drawn apart on a sheet of their own. Every action is one undo step, and Esc leaves nothing behind. In light and dark, in German and English.
import type { Page } from "@playwright/test";
import type { Drawing, DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { slantedBlock as block } from "../support/drawing-block.ts";
import { openScene } from "../support/inspect.ts";

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}
const drawingOf = (page: Page): Promise<Drawing> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!);
const sheetOf = async (page: Page): Promise<DrawingSheet> => (await drawingOf(page)).sheets[0]!;
const viewOf = async (page: Page, kind: DrawingView["kind"]): Promise<DrawingView | undefined> => (await sheetOf(page)).views.find((v) => v.kind === kind && !v.explode);
const undo = (page: Page) => page.keyboard.press("Control+z");
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};
const pick = async (page: Page, entry: string): Promise<void> => {
  await page.getByTestId("tool-drawingViews").click();
  await page.getByTestId(`drawing-views-${entry}`).click();
};
const boxOf = async (page: Page, view: DrawingView) => (await page.getByTestId(`sheet-view-${view.id}`).boundingBox())!;

for (const [mode, lang, width] of [["light", "de", 1920], ["dark", "en", 1280]] as const) {
  test(`special views (${mode}, ${lang}, ${width})`, async ({ app }, info) => {
    test.setTimeout(400_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });
    await openScene(app, await page.context().newCDPSession(page), block(), 2, { lang, mode, scale: 1, size: { width, height: width === 1920 ? 1040 : 760 } });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const made = await sheetOf(page), hint = page.getByTestId("drawing-hint"), bar = page.getByTestId("sheet-bar");
    const front = (await viewOf(page, "front"))!;
    const at = await boxOf(page, front);

    // ---------------------------------------------------------------- the list
    await page.getByTestId("tool-drawingViews").click();
    const menu = page.getByTestId("drawing-views-menu");
    await expect(menu.getByRole("menuitemcheckbox")).toHaveCount(7);
    await expect(menu.locator("svg[viewBox='0 0 48 34']")).toHaveCount(5);
    await shot("menu");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    // ---------------------------------------------------------------- broken out: drawn in one stroke, its depth typed and taken from an edge
    await pick(page, "brokenOut");
    await expect(hint).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await pick(page, "brokenOut");
    const [cx, cy, r] = [at.x + at.width * 0.26, at.y + at.height * 0.4, at.width * 0.15];
    await page.mouse.move(cx + r, cy);
    await page.mouse.down();
    for (let i = 1; i < 24; i++) await page.mouse.move(cx + r * Math.cos((i / 24) * 2 * Math.PI), cy + r * Math.sin((i / 24) * 2 * Math.PI));
    await shot("outline");
    expect(await sheetOf(page)).toEqual(made);
    await page.mouse.up();
    await expect.poll(async () => (await viewOf(page, "front"))!.brokenOut?.length).toBe(1);
    await ready(page);
    await expect(page.getByTestId("sheet-bar-depth")).toHaveValue("20");
    await shot("broken-out");
    await page.getByTestId("sheet-bar-depth").fill("16");
    await page.getByTestId("sheet-bar-depth").press("Enter");
    await ready(page);
    await expect(page.getByTestId("sheet-bar-depth")).toHaveValue("16");
    const before = (await viewOf(page, "front"))!.brokenOut;
    await page.getByTestId("sheet-bar-depth-edge").click();
    await expect(hint).toBeVisible();
    const edge = page.getByTestId("sheet-edge").first();
    await expect(edge).toBeAttached();
    await shot("depth-edge");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sheet-bar-depth")).toHaveValue("16");
    expect((await viewOf(page, "front"))!.brokenOut).toEqual(before);
    await page.getByTestId("sheet-bar-delete").click();
    await expect.poll(async () => (await viewOf(page, "front"))!.brokenOut).toBeUndefined();
    await undo(page);
    await undo(page);
    await undo(page);
    await expect.poll(async () => await sheetOf(page)).toEqual(made);
    await ready(page);

    // ---------------------------------------------------------------- corner by corner, Esc takes the last corner back
    await pick(page, "brokenOut");
    await page.mouse.click(cx - r, cy - r);
    await page.mouse.click(cx + r, cy - r);
    await page.mouse.click(cx + r, cy + r);
    await expect(page.getByTestId("drawing-finish-line")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("drawing-finish-line")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(hint).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    expect(await sheetOf(page)).toEqual(made);

    // ---------------------------------------------------------------- several breaks
    await pick(page, "breaks");
    await page.mouse.click(at.x + at.width * 0.55, at.y + at.height * 0.7);
    await page.mouse.move(at.x + at.width * 0.65, at.y + at.height * 0.7, { steps: 3 });
    await shot("break");
    await page.mouse.click(at.x + at.width * 0.65, at.y + at.height * 0.7);
    await expect.poll(async () => (await viewOf(page, "front"))!.shorten?.axis).toBe("horizontal");
    await ready(page);
    await expect(page.getByTestId("sheet-bar-breaks")).toBeVisible();
    await page.getByTestId("sheet-bar-break-more").click();
    const short = await boxOf(page, front).catch(() => at);
    await page.mouse.click(short.x + short.width * 0.8, short.y + short.height * 0.8);
    await page.mouse.click(short.x + short.width * 0.88, short.y + short.height * 0.8);
    await expect.poll(async () => (await viewOf(page, "front"))!.shorten?.keep?.length).toBe(1);
    await ready(page);
    await shot("breaks");
    await undo(page);
    await undo(page);
    await expect.poll(async () => await sheetOf(page)).toEqual(made);
    await ready(page);

    // ---------------------------------------------------------------- straight at the slanted face, picked as an area and as an edge
    const top = (await viewOf(page, "top"))!, over = await boxOf(page, top);
    await pick(page, "slanted");
    await page.mouse.move(over.x + over.width * 0.75, over.y + over.height * 0.3, { steps: 3 });
    await expect(page.getByTestId("sheet-view-area")).toBeAttached();
    await shot("slanted-area");
    // Its middle lies 35 above the ground, in a picture of 70.
    const slant = { x: at.x + at.width * 0.75, y: at.y + at.height * 0.5 };
    await page.mouse.move(slant.x, slant.y, { steps: 3 });
    await expect(page.getByTestId("sheet-view-area")).toBeAttached();
    await shot("slanted-pick");
    await page.mouse.click(slant.x, slant.y);
    const paper = (await page.getByTestId("drawing-paper").boundingBox())!;
    const free = { x: paper.x + paper.width * 0.86, y: paper.y + paper.height * 0.4 };
    await page.mouse.move(free.x, free.y, { steps: 4 });
    await expect(hint).toBeVisible();
    await page.waitForTimeout(800);
    await shot("slanted-place");
    expect(await sheetOf(page)).toEqual(made);
    await page.mouse.click(free.x, free.y);
    await expect.poll(async () => (await viewOf(page, "auxiliary"))?.letter).toBe("A");
    await ready(page);
    const auxiliary = (await viewOf(page, "auxiliary"))!;
    await expect(page.getByTestId(`sheet-facing-${auxiliary.id}`)).toBeAttached();
    await shot("slanted");
    await undo(page);
    await expect.poll(async () => await sheetOf(page)).toEqual(made);
    await ready(page);

    // ---------------------------------------------------------------- a half section: the line first, then the check mark at it
    await pick(page, "half");
    await page.mouse.click(over.x - 14, over.y + over.height * 0.5);
    await page.mouse.click(over.x + over.width + 14, over.y + over.height * 0.5);
    await page.getByTestId("drawing-finish-line").click();
    await page.mouse.move(free.x, free.y, { steps: 3 });
    await page.mouse.click(free.x, free.y);
    await expect.poll(async () => (await viewOf(page, "section"))?.cut?.half?.keep).toBeDefined();
    await ready(page);
    const half = (await viewOf(page, "section"))!;
    await expect(page.getByTestId("sheet-bar-half")).toBeChecked();
    await shot("half");
    await page.getByTestId("sheet-bar-more").click();
    await shot("half-more");
    await page.getByTestId("sheet-bar-half-side").click();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.half!.keep).not.toBe(half.cut!.half!.keep);
    await page.getByTestId("sheet-bar-half-axis").click();
    await expect(hint).toBeVisible();
    const round = page.getByTestId("sheet-edge").first();
    await round.focus();
    await shot("half-axis");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.half!.hold).toBeDefined();
    await ready(page);
    await page.getByTestId("sheet-bar-half").click();
    await expect.poll(async () => (await viewOf(page, "section"))!.cut!.half).toBeUndefined();
    // The half section came in one step, then the other half, the axis and the whole section.
    for (let i = 0; i < 4; i++) await undo(page);
    await expect.poll(async () => await sheetOf(page)).toEqual(made);
    await ready(page);

    // ---------------------------------------------------------------- parts drawn apart
    await pick(page, "explosion");
    await expect.poll(async () => (await drawingOf(page)).sheets.some((s) => s.views.some((v) => v.explode)), { timeout: 60_000 }).toBe(true);
    await ready(page);
    await expect(bar).toBeVisible();
    await expect(page.getByTestId("sheet-bar-explode")).toBeChecked();
    await shot("explosion");
    const exploded = async () => (await drawingOf(page)).sheets.flatMap((s) => s.views).find((v) => v.explode)!;
    const amount = (await exploded()).explode!.amount;
    const slider = page.getByTestId("sheet-bar-amount");
    await slider.focus();
    await slider.press("PageDown");
    await expect(page.getByTestId("sheet-view-parts")).toBeAttached({ timeout: 10_000 });
    await shot("explosion-slider");
    expect((await exploded()).explode!.amount).toBe(amount);
    await expect.poll(async () => (await exploded()).explode!.amount).not.toBe(amount);
    await ready(page);
    const guides = (await exploded()).explode!.guides === true;
    await page.getByTestId("sheet-bar-guides").click();
    await expect.poll(async () => (await exploded()).explode!.guides === true).toBe(!guides);
    await ready(page);
    await shot("explosion-guides");
  });
}
