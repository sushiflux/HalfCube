// The settings page "Tastatur": a key is recorded in the row, a fixed key (Space) is refused with its reason while the recording goes on,
// a key another command has is never overwritten silently (take away, swap, cancel), a row and all rows go back to the preset (all only after a
// confirmation), a preset switch keeps the own changes, a new key really starts its command and shows in the tooltip, and everything survives a restart.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { box, openMain } from "../support/block4.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { readSetting, settingsFileOf, writeSettings } from "../support/settings.ts";

const PRESET = "keys.preset";
const OVERRIDES = "keys.overrides";

const row = (page: Page, id: string) => page.getByTestId(`keys-row-${id.replace(":", "-")}`);
const keyOf = (page: Page, id: string) => row(page, id).getByTestId("keys-key");

async function openKeys(app: AppUnderTest): Promise<Page> {
  const page = await openMain(app, "en", "&settings=keys");
  await expect(page.getByTestId("keys-settings")).toBeVisible({ timeout: 30_000 });
  return page;
}

/** Clicks the key of a row, checks the row records, and presses `key`. */
async function record(page: Page, id: string, key: string): Promise<void> {
  await keyOf(page, id).click();
  await expect(row(page, id)).toHaveAttribute("data-recording", "");
  await page.keyboard.press(key);
}

test("the page lists the commands with their keys, the preset with the trademark notice, and the fixed keys with their reason", async ({ app }) => {
  const page = await openKeys(app);
  await expect(page.getByTestId("settings-tab-keys")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("keys-preset-standard")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("keys-brand-notice")).toHaveText("Autodesk Fusion is a trademark of Autodesk, Inc. HalfCube is not affiliated with Autodesk.");
  await expect(row(page, "body:extrude")).toHaveAttribute("data-key", "E");
  await expect(row(page, "body:extrude").getByTestId("keys-scope")).toHaveText("Everywhere");
  await expect(row(page, "sketch:line")).toHaveAttribute("data-key", "L");
  // The sketch letters of the HalfCube preset.
  await expect(row(page, "sketch:arc3p")).toHaveAttribute("data-key", "A");
  await expect(row(page, "sketch:project")).toHaveAttribute("data-key", "J");
  await expect(row(page, "select:filters")).toHaveAttribute("data-key", "Shift+F");
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "");
  await expect(page.getByTestId("keys-fixed-repeat")).toContainText("The Space bar always repeats the last action");
  await expect(page.getByTestId("keys-reset-all")).toBeDisabled();
  // The search finds by word start and by key; the filter "No key" hides the rows that have one.
  await page.getByTestId("keys-search").fill("ctrl+z");
  await expect(page.getByTestId("keys-fixed-undo")).toBeVisible();
  await expect(row(page, "body:extrude")).toHaveCount(0);
  await page.getByTestId("keys-search").fill("");
  await page.getByTestId("keys-filter-none").click();
  await expect(row(page, "body:extrude")).toHaveCount(0);
  await expect(row(page, "body:hole")).toBeVisible();
  await expect(page.getByTestId("keys-group-fixed")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("a recorded key is applied at once and stored; Space is refused with the reason while the recording goes on; Esc cancels without closing the dialog", async ({ app }) => {
  const page = await openKeys(app);
  await record(page, "body:hole", "Space");
  await expect(page.getByTestId("keys-message")).toHaveAttribute("data-kind", "refused");
  await expect(page.getByTestId("keys-message")).toContainText("Space cannot be used: The Space bar always repeats the last action");
  await expect(row(page, "body:hole")).toHaveAttribute("data-recording", "");
  // A modifier alone is ignored, the recording goes on.
  await page.keyboard.press("Shift");
  await expect(row(page, "body:hole")).toHaveAttribute("data-recording", "");
  await page.keyboard.press("Escape");
  await expect(row(page, "body:hole")).not.toHaveAttribute("data-recording", "");
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "");

  await record(page, "body:hole", "j");
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "J");
  await expect(row(page, "body:hole")).toHaveAttribute("data-changed", "");
  await expect.poll(() => app.settings.read(OVERRIDES)).toBe('{"body:hole":"J"}');
  await expect(page.getByTestId("keys-reset-all")).toBeEnabled();
  expect(app.errors).toEqual([]);
});

test("a key another command has asks: Cancel keeps both, take away leaves the other without a key, swap gives it the old key", async ({ app }) => {
  const page = await openKeys(app);
  // W belongs to "Switch selection mode" (3D).
  await record(page, "body:hole", "w");
  const conflict = page.getByTestId("keys-conflict");
  await expect(conflict).toContainText("The key W already belongs to “Switch selection mode” (3D).");
  // Hole has no key yet: nothing to swap.
  await expect(page.getByTestId("keys-swap")).toHaveCount(0);
  await page.getByTestId("keys-cancel").click();
  await expect(conflict).toHaveCount(0);
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "");
  await expect(row(page, "select:nextTool")).toHaveAttribute("data-key", "W");

  await record(page, "body:hole", "w");
  await page.getByTestId("keys-take").click();
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "W");
  await expect(row(page, "select:nextTool")).toHaveAttribute("data-key", "");
  await expect.poll(() => app.settings.read(OVERRIDES)).toBe('{"body:hole":"W","select:nextTool":""}');

  // The search (S, everywhere) wants E of Extrude (everywhere): swapped, Extrude gets S.
  await record(page, "search:open", "e");
  await expect(conflict).toContainText("“Extrude” (Everywhere)");
  await page.getByTestId("keys-swap").click();
  await expect(row(page, "search:open")).toHaveAttribute("data-key", "E");
  await expect(row(page, "body:extrude")).toHaveAttribute("data-key", "S");
  expect(app.errors).toEqual([]);
});

test("a row goes back to its preset key through the same question; all rows only after a confirmation", async ({ app }) => {
  const page = await openKeys(app);
  await record(page, "search:open", "e");
  await page.getByTestId("keys-swap").click();
  await expect(row(page, "body:extrude")).toHaveAttribute("data-key", "S");
  // Resetting the search asks, because Extrude has its S now; swapping puts both back on their preset keys.
  await row(page, "search:open").getByTestId("keys-reset").click();
  await expect(page.getByTestId("keys-conflict")).toContainText("The key S already belongs to “Extrude”");
  await page.getByTestId("keys-swap").click();
  await expect(row(page, "search:open")).toHaveAttribute("data-key", "S");
  await expect(row(page, "body:extrude")).toHaveAttribute("data-key", "E");
  await expect.poll(() => app.settings.read(OVERRIDES)).toBeNull();

  await record(page, "body:hole", "j");
  await record(page, "sketch:line", "Delete");
  await expect(page.getByTestId("keys-message")).toContainText("Del cannot be used");
  await page.keyboard.press("k");
  await expect(row(page, "sketch:line")).toHaveAttribute("data-key", "K");
  await page.getByTestId("keys-reset-all").click();
  const confirm = page.getByRole("alertdialog", { name: "Reset all your own keys?" });
  await expect(confirm).toContainText("2 own keys go back to the preset HalfCube.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "J");
  await page.getByTestId("keys-reset-all").click();
  await page.getByRole("alertdialog", { name: "Reset all your own keys?" }).getByRole("button", { name: "Reset" }).click();
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "");
  await expect(row(page, "sketch:line")).toHaveAttribute("data-key", "L");
  await expect(page.getByTestId("keys-reset-all")).toBeDisabled();
  await expect.poll(() => app.settings.read(OVERRIDES)).toBeNull();
  expect(app.errors).toEqual([]);
});

test("a preset switch keeps the own changes and names a preset key that stays free", async ({ app }) => {
  const page = await openKeys(app);
  // Move gets F in the standard preset; Fusion-like gives F to Fillet.
  await record(page, "body:move", "f");
  await record(page, "body:measure", "j");
  await page.getByTestId("keys-preset-fusion").click();
  await expect(page.getByTestId("keys-settings")).toHaveAttribute("data-preset", "fusion");
  await expect.poll(() => app.settings.read(PRESET)).toBe("fusion");
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "H");
  await expect(row(page, "sketch:trim")).toHaveAttribute("data-key", "T");
  await expect(row(page, "body:measure")).toHaveAttribute("data-key", "J");
  await expect(row(page, "body:move")).toHaveAttribute("data-key", "F");
  await expect(row(page, "body:fillet")).toHaveAttribute("data-key", "");
  await expect(page.getByTestId("keys-message")).toHaveAttribute("data-kind", "dropped");
  await expect(page.getByTestId("keys-message")).toContainText("Fillet (F)");
  expect(app.settings.read(OVERRIDES)).toBe('{"body:measure":"J","body:move":"F"}');
  // Back to the standard preset: the own changes are still there.
  await page.getByTestId("keys-preset-standard").click();
  await expect(row(page, "body:measure")).toHaveAttribute("data-key", "J");
  await expect(row(page, "body:hole")).toHaveAttribute("data-key", "");
  expect(app.errors).toEqual([]);
});

test("a new key starts its command in the 3D view and shows in the tooltip; the recording itself starts nothing", async ({ app }) => {
  const page = await openKeys(app);
  // Recording E (Extrude's key) for Measure: the conflict question comes, no Extrude starts.
  await record(page, "body:measure", "e");
  await expect(page.getByTestId("keys-conflict")).toBeVisible();
  await page.getByTestId("keys-cancel").click();
  await record(page, "body:measure", "j");
  await expect(row(page, "body:measure")).toHaveAttribute("data-key", "J");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  // The help card of the tool names the key (it replaces the small tooltip of the tools that have a card).
  await page.getByTestId("tool-measure").hover();
  await expect(page.getByTestId("tool-help-card")).toHaveAttribute("data-tool", "body:measure");
  await expect(page.getByTestId("tool-help-key")).toHaveText("J");
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
  await box(page);
  const view = page.getByTestId("viewport-host");
  const area = (await view.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.keyboard.press("j");
  await expect(page.getByTestId("measure-hint")).toBeVisible({ timeout: 15_000 });
  expect(app.errors).toEqual([]);
});

test("a key recorded for a sketch tool starts it in an open sketch and shows in the tooltip", async ({ app }) => {
  const page = await openKeys(app);
  // Trim has T in the preset; give it Y: T becomes free, Y starts Trim.
  await record(page, "sketch:trim", "y");
  await expect(row(page, "sketch:trim")).toHaveAttribute("data-key", "Y");
  await expect.poll(() => app.settings.read(OVERRIDES)).toBe('{"sketch:trim":"Y"}');
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await page.getByTestId("tool-trim").hover();
  await expect(page.getByTestId("tool-help-card")).toHaveAttribute("data-tool", "sketch:trim");
  await expect(page.getByTestId("tool-help-key")).toHaveText("Y");
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
  await page.keyboard.press("t");
  await expect(page.getByTestId("tool-trim")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("y");
  await expect(page.getByTestId("tool-trim")).toHaveAttribute("aria-pressed", "true");
  expect(app.errors).toEqual([]);
});

test.describe("after a restart", () => {
  test.describe.configure({ timeout: 180_000 });
  let folder: string;
  let running: LaunchedElectron | undefined;

  test.beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-keys-"));
  });
  test.afterEach(async () => {
    await running?.close();
    running = undefined;
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test("the preset and the own keys survive a restart", async () => {
    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const file = settingsFileOf(running.userData);
    await running.close();
    running = undefined;
    writeSettings(file, { "welcome.hidden": "1", [PRESET]: "fusion", [OVERRIDES]: '{"body:measure":"J"}' });

    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    const { page } = running;
    await page.waitForLoadState("domcontentloaded");
    await expect(page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
    await page.goto(page.url().replace(/\?.*$/, "") + "?screen=main&lang=en&settings=keys");
    await expect(page.getByTestId("keys-settings")).toHaveAttribute("data-preset", "fusion", { timeout: 60_000 });
    await expect(row(page, "body:measure")).toHaveAttribute("data-key", "J");
    await expect(row(page, "body:hole")).toHaveAttribute("data-key", "H");
    await record(page, "sketch:line", "k");
    await expect.poll(() => readSetting(file, OVERRIDES)).toBe('{"body:measure":"J","sketch:line":"K"}');
    expect(running.errors).toEqual([]);
    await running.close();
    running = undefined;

    running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
    await running.page.waitForLoadState("domcontentloaded");
    await expect(running.page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
    await running.page.goto(running.page.url().replace(/\?.*$/, "") + "?screen=main&lang=en&settings=keys");
    await expect(row(running.page, "sketch:line")).toHaveAttribute("data-key", "K", { timeout: 60_000 });
    expect(readSetting(file, PRESET)).toBe("fusion");
  });
});
