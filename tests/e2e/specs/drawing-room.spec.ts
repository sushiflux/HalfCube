// The drawing workspace in the smallest window: a menu opens although its tool has moved under the name of its group, the bar and the line below a text field stay
// on the table, and our own words are read whole in the tree and in the status line, in the languages with long words too.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";
import { openTool } from "../support/tools.ts";

const corner = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "cabinet-corner.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}

type SceneLang = NonNullable<NonNullable<Parameters<typeof openScene>[4]>["lang"]>;

const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);

async function start(app: AppUnderTest, lang: string): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), corner, 3, { lang: lang as SceneLang, mode: "light", scale: 1, size: { width: 960, height: 640 } });
  await page.getByTestId("drawing-button").click();
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
  return page;
}

/** Lies whole on the table of the drawing. */
async function expectOnTable(page: Page, part: Locator): Promise<void> {
  await expect(part).toBeVisible();
  const table = (await page.getByTestId("drawing-stage").boundingBox())!, box = (await part.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(table.x);
  expect(box.y).toBeGreaterThanOrEqual(table.y);
  expect(box.x + box.width).toBeLessThanOrEqual(table.x + table.width);
  expect(box.y + box.height).toBeLessThanOrEqual(table.y + table.height);
  // Nothing inside it sticks out of it.
  expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

for (const [lang, group, tool, menu, entry] of [
  ["ru", "measures", "drawingAuto", "drawing-way-menu", "drawing-way-chain"],
  ["fr", "marks", "drawingByHand", "drawing-hand-menu", "drawing-hand-rectangle"],
] as const) {
  test(`${menu} opens under the name of its group when its tool has no button (${lang}, 960)`, async ({ app }) => {
    test.setTimeout(180_000);
    const page = await start(app, lang);
    await expect(page.getByTestId(`tool-${tool}`)).toHaveCount(0);
    const name = page.getByTestId(`toolgroup-${group}-menu`);
    await openTool(page, group, tool);
    const list = page.getByTestId(menu);
    await expect(list).toBeVisible();
    const under = (await name.boundingBox())!, box = (await list.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(under.y + under.height - 1);
    expect(box.y).toBeLessThan(under.y + under.height + 20);
    expect(box.x).toBeLessThan(under.x + under.width);
    expect(box.x + box.width).toBeGreaterThan(under.x);
    const before = await page.evaluate(() => JSON.stringify((window as unknown as Model).__halfcube.model.document.getSnapshot().drawings));
    await page.getByTestId(entry).click();
    await expect(list).toHaveCount(0);
    if (tool === "drawingByHand") {
      // It starts a tool: the sheet has the focus, so the points can be set with the keys at once.
      await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
      await page.keyboard.press("Enter");
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
    } else await expect(name).toBeFocused();
    await expect.poll(() => page.evaluate(() => JSON.stringify((window as unknown as Model).__halfcube.model.document.getSnapshot().drawings))).not.toBe(before);
    expect(app.errors).toEqual([]);
  });
}

test("the line below a text field stays on the table (German, 960)", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "de");
  const about = page.getByTestId("sheet-text-about");
  const long = "Ein Text, der auf dem Blatt in seinem Feld keinen Platz mehr findet und darum endet";
  for (const field of ["title", "date"]) {
    await page.getByTestId(`sheet-field-${field}`).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("sheet-text").fill(long);
    await expect(about).toContainText("Wird auf dem Blatt abgeschnitten");
    await expectOnTable(page, about);
    await page.keyboard.press("Escape");
    await expect(about).toHaveCount(0);
  }
  // The general tolerance has a window of its own, which says the same.
  await page.getByTestId("sheet-field-tolerance").focus();
  await page.keyboard.press("Enter");
  const window = page.getByTestId("sheet-tolerance"), before = (await window.boundingBox())!;
  await page.getByTestId("sheet-text").fill(long);
  await expect(window).toContainText("Wird auf dem Blatt abgeschnitten");
  await expect(window).toBeInViewport({ ratio: 1 });
  expect(await window.boundingBox()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(window).toHaveCount(0);
  await openTool(page, "marks", "drawingNote");
  await expect(about).toContainText("An eine Linie hängen");
  await expectOnTable(page, about);
  expect(app.errors).toEqual([]);
});

test("the bar of a view takes a second line when its words need more room than the table has", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "pseudo");
  const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;
  await page.getByTestId(`sheet-view-${front.id}`).focus();
  await page.keyboard.press("Enter");
  const bar = page.getByTestId("sheet-bar");
  await expectOnTable(page, bar);
  expect((await bar.boundingBox())!.height).toBeGreaterThan(50);
  await expectOnTable(page, page.getByTestId("sheet-bar-shorten"));
  await expectOnTable(page, page.getByTestId("sheet-bar-delete"));
  expect(app.errors).toEqual([]);
});

test("the names of the views are read whole in the tree, and a tooltip of the tree stays in the window (Spanish)", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "es");
  const left = (await sheetOf(page)).views.find((v) => v.kind === "left")!;
  const row = page.locator(`[data-testid$=":${left.id}"][data-testid^="tree-row-drawing:"]`);
  const name = row.getByText("Vista desde la izquierda");
  await expect(name).toBeVisible();
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).textOverflow !== "ellipsis")).toBe(true);
  const box = (await row.boundingBox())!, words = (await name.boundingBox())!;
  expect(words.y).toBeGreaterThanOrEqual(box.y);
  expect(words.y + words.height).toBeLessThanOrEqual(box.y + box.height);
  // The tooltip of the drawing lies over the tree and is not cut by it.
  await expect(page.locator(".hc-tip[data-fixed]", { has: page.getByTestId("drawing-name") })).toHaveAttribute("data-tip", /Clic para abrir$/);
  expect(app.errors).toEqual([]);
});

test("the status line has room for our own words (Russian, 960)", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "ru");
  await openTool(page, "marks", "drawingGrain");
  await page.locator('[data-testid="sheet-sign-grain"]').first().focus();
  await page.keyboard.press("Enter");
  const line = page.getByTestId("status-selection");
  await expect(line).toHaveText("Выбрано: Направление волокон декора");
  expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect((await page.getByTestId("status-left").boundingBox())!.height).toBeLessThan(30);
  // Where the line is too short for a longer one, the whole text is in our own tooltip, above the bar.
  const tip = page.locator(".hc-tip", { has: line });
  await line.hover();
  await expect(tip).toHaveAttribute("data-tip", "Выбрано: Направление волокон декора");
  await expect.poll(() => tip.evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
  expect(app.errors).toEqual([]);
});
