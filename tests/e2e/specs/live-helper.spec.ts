// The live helper in the real window: the introduction on the first start (once only), the hints of a view with the frame round the real
// control, the question mark that shows them again, a control that is not there being skipped, and the helper waiting while a dialog owns the
// screen. The harness turns the helper off for every other spec ("help.seen" is stored as all seen); here a test stores its own value.
// Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";

const MAIN = "?screen=main&lang=en";

async function openMain(app: AppUnderTest, seen: string, search = MAIN): Promise<Page> {
  const { page } = app;
  await app.open(search, { "help.seen": seen });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  return page;
}

const intro = (page: Page) => page.getByTestId("intro-dialog");
const layer = (page: Page) => page.getByTestId("hint-layer");
const count = (page: Page) => page.getByTestId("hint-count");

test("the introduction comes by itself on the first start, ends with Esc and never comes again", async ({ app }) => {
  const page = await openMain(app, "none");
  await expect(intro(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("intro-step")).toHaveText("Step 1 of 6");
  // The hints do not start by themselves after the introduction.
  await expect(layer(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(intro(page)).toHaveCount(0);
  await expect.poll(() => app.settings.read("help.seen")).toContain("intro");

  await page.reload();
  await expect(page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
  // The helper waits a moment after the window is ready; nothing comes in that time or after it.
  await page.waitForTimeout(2500);
  await expect(intro(page)).toHaveCount(0);
  await expect(layer(page)).toHaveCount(0);
});

test("the introduction goes through six steps and offers the hints at the end", async ({ app }) => {
  const page = await openMain(app, "none");
  await expect(intro(page)).toBeVisible({ timeout: 30_000 });
  for (let step = 1; step < 6; step++) {
    await expect(page.getByTestId("intro-step")).toHaveText(`Step ${step} of 6`);
    await page.getByTestId("intro-next").click();
  }
  await expect(page.getByTestId("intro-step")).toHaveText("Step 6 of 6");
  await page.getByTestId("intro-hints").click();
  await expect(intro(page)).toHaveCount(0);
  await expect(layer(page)).toBeVisible();
  await expect(count(page)).toHaveText(/^1 of \d+$/);
});

test("the question mark shows the hints again, the frame sits round the real control, Esc ends them", async ({ app }) => {
  const page = await openMain(app, "intro,main,sketch");
  await page.waitForTimeout(1500);
  await expect(layer(page)).toHaveCount(0);

  await page.getByTestId("hint-button").click();
  await expect(layer(page)).toBeVisible();
  await expect(page.getByTestId("hint-title")).toHaveText("Start here");
  const frame = await page.getByTestId("hint-frame").boundingBox();
  const control = await page.getByTestId("tool-sketch").boundingBox();
  expect(frame && control).toBeTruthy();
  // The frame is the control plus a little room all round.
  expect(frame!.x).toBeLessThanOrEqual(control!.x);
  expect(frame!.y).toBeLessThanOrEqual(control!.y);
  expect(frame!.x + frame!.width).toBeGreaterThanOrEqual(control!.x + control!.width);
  expect(frame!.y + frame!.height).toBeGreaterThanOrEqual(control!.y + control!.height);
  expect(frame!.width).toBeLessThan(control!.width + 24);

  await page.getByTestId("hint-next").click();
  await expect(count(page)).toHaveText(/^2 of \d+$/);
  await page.keyboard.press("Escape");
  await expect(layer(page)).toHaveCount(0);
  // The focus is back on the question mark.
  await expect(page.getByTestId("hint-button")).toBeFocused();
});

test("a control that is not there is skipped, and the last card opens the manual", async ({ app }) => {
  const page = await openMain(app, "intro,main,sketch");
  await expect(page.getByTestId("tool-sketch")).toBeVisible();
  // Without the timeline in the page the hint about it has nothing to point at.
  await page.evaluate(() => document.querySelector('[data-hint="timeline"]')?.setAttribute("data-hint", "removed"));

  await page.getByTestId("hint-button").click();
  await expect(layer(page)).toBeVisible();
  const total = Number((await count(page).innerText()).replace(/^1 of /, ""));
  expect(total).toBeGreaterThanOrEqual(2);
  const titles: string[] = [];
  for (let i = 0; i < total; i++) {
    titles.push(await page.getByTestId("hint-title").innerText());
    if (i < total - 1) await page.getByTestId("hint-next").click();
  }
  expect(titles).not.toContain("The timeline");
  await expect(page.getByTestId("hint-manual")).toBeVisible();
  await page.getByTestId("hint-manual").click();
  await expect(layer(page)).toHaveCount(0);
  await expect(page.getByTestId("help-panel")).toBeVisible();
});

test("the helper waits while a dialog is open and comes when it is closed", async ({ app }) => {
  const page = await openMain(app, "none", `${MAIN}&settings=help`);
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2500);
  await expect(intro(page)).toHaveCount(0);

  // The question mark waits as well.
  await expect(page.getByTestId("hint-button")).toBeDisabled();

  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(intro(page)).toBeVisible({ timeout: 15_000 });
});

test("restarting the introduction and the hints in the settings brings them back", async ({ app }) => {
  const page = await openMain(app, "intro,main,sketch", `${MAIN}&settings=help`);
  await expect(page.getByTestId("help-restart")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("help-restart").click();
  await expect(page.getByTestId("help-restart-state").locator("span")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(intro(page)).toBeVisible({ timeout: 15_000 });
});

test("the sketch shows its hints once by itself on the first visit, each frame inside the window, and not on the next visit", async ({ app }) => {
  const page = await openMain(app, "intro,main");
  await openSketchOnPlane(page, "xy");
  await expect(layer(page)).toHaveAttribute("data-view", "sketch", { timeout: 15_000 });
  const total = Number(/of (\d+)$/.exec((await count(page).textContent()) ?? "")?.[1]);
  expect(total).toBe(7);
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  for (let step = 1; step <= total; step++) {
    await expect(count(page)).toHaveText(`${step} of ${total}`);
    const card = (await page.getByTestId("hint-card").boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.y).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(size.width);
    expect(card.y + card.height).toBeLessThanOrEqual(size.height);
    if ((await page.getByTestId("hint-title").textContent()) === "The state of your sketch") {
      // The palette runs on behind the timeline in a low window: the frame ends where the palette can no longer be seen.
      const line = (await page.getByTestId("timeline").boundingBox())!;
      await expect.poll(async () => { const f = (await page.getByTestId("hint-frame").boundingBox())!; return f.y + f.height; }).toBeLessThanOrEqual(line.y + 6);
    }
    if (step < total) await page.getByTestId("hint-next").click();
  }
  await page.keyboard.press("Escape");
  await expect(layer(page)).toHaveCount(0);
  // The Escape was for the hints: the sketch is still open.
  await expect(page.getByTestId("finish-sketch")).toBeVisible();

  await page.getByTestId("finish-sketch").click();
  await openSketchOnPlane(page, "xy");
  await page.waitForTimeout(2500);
  await expect(layer(page)).toHaveCount(0);
});
