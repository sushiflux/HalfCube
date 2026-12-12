// The settings page "Darstellung → Linien" (Konzept 2.6.1, E140): a line colour set on the page changes the line in the 3D view at once, a colour with too
// little contrast is warned about and can be taken back to the default, one line type and all of them can be reset (all only after a confirmation),
// light and dark are edited separately, the sketch lines keep their solid dash style with the reason, and the values survive a restart of the program.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { idle, openMain } from "../support/block4.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test } from "../support/fixtures.ts";
import { shootHost } from "../support/viewport.ts";
import { readSetting, settingsFileOf, writeSettings } from "../support/settings.ts";

const KEY_LIGHT = "lines.praezision.light";
const KEY_DARK = "lines.praezision.dark";

/** Pixels of the 3D view that are clearly magenta (the test colour of the grid lines; the grid's soft edges blend it with the background). */
async function magentaPixels(page: Page): Promise<number> {
  await idle(page);
  const { image } = await shootHost(page);
  let n = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const r = image.data[i]!;
    const g = image.data[i + 1]!;
    const b = image.data[i + 2]!;
    if (r > 180 && b > 180 && g < 120 && r - g > 90 && b - g > 90) n++;
  }
  return n;
}

/** Types a colour into the page's own colour picker (its hex field) and leaves the field. */
async function typeColour(page: Page, hex: string): Promise<void> {
  const field = page.getByTestId("lines-picker-hex");
  await field.fill(hex);
  await field.press("Enter");
}

async function openLines(app: Parameters<typeof openMain>[0], search = ""): Promise<Page> {
  const page = await openMain(app, "en", `&settings=lines${search}`);
  await expect(page.getByTestId("lines-settings")).toBeVisible({ timeout: 30_000 });
  return page;
}

test("a changed line colour and weight change the line in the 3D view at once and are stored for the theme and mode", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  // Nothing in the empty view is magenta before.
  expect(await magentaPixels(page)).toBeLessThan(20);

  await page.goto(page.url().replace("screen=main", "screen=main&settings=lines&line=gridMajor"));
  await expect(page.getByTestId("lines-settings")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("lines-detail")).toHaveAttribute("data-line", "gridMajor");
  await expect(page.getByTestId("settings-sub-lines")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("settings-tab-display")).toHaveAttribute("aria-selected", "true");
  await typeColour(page, "#FF00FF");
  const weight = page.getByTestId("lines-weight-field");
  await weight.fill("3");
  await weight.press("Enter");
  await expect(page.getByTestId("setting-line-gridMajor")).toHaveAttribute("data-modified", "");
  await expect(page.getByTestId("lines-card-light-value")).toContainText("#ff00ff · 3.0 px");
  // Stored after a short rest, only the changed fields, only for this theme and mode.
  await expect.poll(() => app.settings.read(KEY_LIGHT)).toBe('{"gridMajor":{"c":"#ff00ff","w":3}}');
  expect(app.settings.read(KEY_DARK)).toBeNull();

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  await expect.poll(() => magentaPixels(page), { timeout: 15_000 }).toBeGreaterThan(200);
  expect(app.errors).toEqual([]);
});

test("a colour with too little contrast is warned about in the row, the band and the note, and the default takes it back", async ({ app }) => {
  const page = await openLines(app, "&line=bodyEdge");
  await expect(page.getByTestId("lines-contrast-count")).toHaveAttribute("data-low", "0");
  await expect(page.getByTestId("lines-contrast")).not.toHaveAttribute("data-low", "");
  // The view's own colour as the edge colour: no contrast at all.
  await typeColour(page, getTheme("praezision").tokens.light.viewport);
  await expect(page.getByTestId("lines-contrast")).toHaveAttribute("data-low", "");
  await expect(page.getByTestId("lines-contrast")).toContainText("Below 3 : 1 the line is hard to see");
  await expect(page.getByTestId("setting-line-bodyEdge")).toHaveAttribute("data-low", "");
  await expect(page.getByTestId("lines-contrast-count")).toHaveAttribute("data-low", "1");
  await expect(page.getByTestId("lines-contrast-count")).toContainText("1 line type below 3 : 1");

  // The note keeps its size whether it warns or not (nothing in the dialog moves).
  const warned = await page.getByTestId("lines-contrast").boundingBox();
  await page.getByTestId("lines-take-default").click();
  await expect(page.getByTestId("lines-contrast")).not.toHaveAttribute("data-low", "");
  await expect(page.getByTestId("setting-line-bodyEdge")).not.toHaveAttribute("data-modified", "");
  expect((await page.getByTestId("lines-contrast").boundingBox())?.height).toBe(warned?.height);
  await expect.poll(() => app.settings.read(KEY_LIGHT)).toBeNull();
  expect(app.errors).toEqual([]);
});

test("one line type is reset with its own button, all of them only after a confirmation; light and dark are separate", async ({ app }) => {
  const page = await openLines(app, "&line=axisX");
  await typeColour(page, "#112233");
  await page.getByTestId("setting-line-hover").click();
  await typeColour(page, "#445566");
  // The dark mode of the same theme: its own values, the light ones stay.
  await page.getByTestId("lines-mode-dark").click();
  await expect(page.getByTestId("lines-settings")).toHaveAttribute("data-edited-mode", "dark");
  await expect(page.getByTestId("lines-editing")).toContainText("Dark");
  await expect(page.getByTestId("setting-line-hover")).not.toHaveAttribute("data-modified", "");
  await typeColour(page, "#abcdef");
  await expect.poll(() => app.settings.read(KEY_DARK)).toBe('{"hover":{"c":"#abcdef"}}');
  await expect(page.getByTestId("lines-card-dark-value")).toContainText("#abcdef");
  await expect(page.getByTestId("lines-card-light-value")).toContainText("#445566");
  // The window itself stays light.
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light");

  // Back to light by its card; the row's own reset takes back one line type.
  await page.getByTestId("lines-card-light").click();
  await expect(page.getByTestId("lines-settings")).toHaveAttribute("data-edited-mode", "light");
  await page.getByTestId("lines-reset-line").click();
  await expect(page.getByTestId("setting-line-hover")).not.toHaveAttribute("data-modified", "");
  await expect(page.getByTestId("setting-line-axisX")).toHaveAttribute("data-modified", "");
  await expect(page.getByTestId("lines-reset-line")).toBeDisabled();
  await expect.poll(() => app.settings.read(KEY_LIGHT)).toBe('{"axisX":{"c":"#112233"}}');

  // Reset all asks first; Cancel keeps everything.
  await page.getByTestId("lines-reset-all").click();
  const confirm = page.getByRole("alertdialog", { name: "Reset all lines?" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("The values for Dark and the other colour themes stay.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("setting-line-axisX")).toHaveAttribute("data-modified", "");
  await page.getByTestId("lines-reset-all").click();
  await page.getByRole("alertdialog", { name: "Reset all lines?" }).getByRole("button", { name: "Reset" }).click();
  await expect(page.getByTestId("setting-line-axisX")).not.toHaveAttribute("data-modified", "");
  await expect(page.getByTestId("lines-reset-all")).toBeDisabled();
  await expect.poll(() => app.settings.read(KEY_LIGHT)).toBeNull();
  // Only light was reset.
  expect(app.settings.read(KEY_DARK)).toBe('{"hover":{"c":"#abcdef"}}');
  expect(app.errors).toEqual([]);
});

test("the sketch lines keep their solid dash style with the reason; a construction line takes a dash style", async ({ app }) => {
  const page = await openLines(app, "&line=sketchFull");
  await expect(page.getByTestId("lines-dash-locked")).toContainText("Solid");
  await expect(page.getByTestId("lines-dash-reason")).toHaveText("Sketch lines are always solid: a dashed line reads as a construction line.");
  await expect(page.getByTestId("lines-dash-solid")).toHaveCount(0);
  for (const id of ["sketchUnder", "sketchOver"]) {
    await page.getByTestId(`setting-line-${id}`).click();
    await expect(page.getByTestId("lines-dash-locked")).toBeVisible();
  }
  await page.getByTestId("setting-line-construction").click();
  await expect(page.getByTestId("lines-dash-locked")).toHaveCount(0);
  await page.getByTestId("lines-dash-dotted").click();
  await expect(page.getByTestId("lines-dash-dotted")).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => app.settings.read(KEY_LIGHT)).toBe('{"construction":{"d":"dotted"}}');
  // The list follows the arrow keys.
  await page.getByTestId("setting-line-construction").press("ArrowDown");
  await expect(page.getByTestId("lines-detail")).toHaveAttribute("data-line", "centre");
  await expect.poll(() => page.url()).toContain("line=centre");
  expect(app.errors).toEqual([]);
});

test("the dialog keeps one size on every page", async ({ app }) => {
  const page = await openLines(app);
  const box = async () => page.getByTestId("settings-dialog").locator("xpath=ancestor::*[@role='dialog'][1]").boundingBox();
  const lines = await box();
  for (const tab of ["display", "view", "graphics", "navigation", "sketch", "updates"]) {
    await page.getByTestId(`settings-tab-${tab}`).click();
    expect(await box(), tab).toEqual(lines);
  }
  await page.getByTestId("settings-tab-display").click();
  await page.getByTestId("settings-sub-lines").click();
  await expect(page.getByTestId("lines-settings")).toBeVisible();
  expect(await box()).toEqual(lines);
  expect(lines!.width).toBeLessThanOrEqual(1000);
});

test.describe("after a restart", () => {
  test.describe.configure({ timeout: 180_000 });
  let folder: string;
  let running: LaunchedElectron | undefined;

  test.beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-lines-"));
  });
  test.afterEach(async () => {
    await running?.close();
    running = undefined;
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("the line styles of both modes survive a restart and apply from the first frame", async () => {
    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const file = settingsFileOf(running.userData);
    await running.close();
    running = undefined;
    writeSettings(file, { "welcome.hidden": "1", [KEY_LIGHT]: '{"dimText":{"c":"#123456"}}', [KEY_DARK]: '{"dimText":{"c":"#654321"}}' });

    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const { page } = running;
    await page.waitForLoadState("domcontentloaded");
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--c-dim-text")), { timeout: 60_000 }).toBe("#123456");
    await expect(page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
    // Changed on the page: written to the file and read again after the next restart.
    await page.goto(page.url().replace(/\?.*$/, "") + "?screen=main&lang=en&settings=lines&line=dimText");
    await expect(page.getByTestId("lines-settings")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("lines-card-light-value")).toContainText("#123456");
    await expect(page.getByTestId("lines-card-dark-value")).toContainText("#654321");
    await expect(page.getByTestId("lines-no-weight")).toBeVisible();
    await typeColour(page, "#0a0b0c");
    await expect.poll(() => readSetting(file, KEY_LIGHT)).toBe('{"dimText":{"c":"#0a0b0c"}}');
    expect(running.errors).toEqual([]);
    await running.close();
    running = undefined;

    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    await running.page.waitForLoadState("domcontentloaded");
    await expect.poll(() => running!.page.evaluate(() => document.documentElement.style.getPropertyValue("--c-dim-text")), { timeout: 60_000 }).toBe("#0a0b0c");
    expect(readSetting(file, KEY_DARK)).toBe('{"dimText":{"c":"#654321"}}');
  });
});
