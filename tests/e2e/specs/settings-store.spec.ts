// The program settings in the settings file (SQLite in the data folder, desktop/src/settings/): they survive a restart of the program and
// are read before the first frame, the file lands in the data folder the program was given (never in the real user's folder), the settings an
// older version kept in the page's local storage are moved once, and a damaged file is put aside with a notice (HC-SETTINGS-001).
// Each test starts its own program on its own temporary data folder, restarts it on the same folder, and removes the folder at the end.
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import { readSetting, readSettings, settingsFileOf, writeSettings } from "../support/settings.ts";

const WELCOME = "Sketch first, then build.";
const NO_MORE = "Don’t show this at the next start";

// Every test starts the program two or three times.
test.describe.configure({ timeout: 180_000 });

let folder: string;
let running: LaunchedElectron | undefined;

async function start(): Promise<LaunchedElectron> {
  running = await launchElectron({ language: "en", colorMode: "light", userDataFolder: folder });
  return running;
}

async function stop(): Promise<void> {
  const program = running;
  running = undefined;
  await program?.close();
}

const welcome = (page: Page) => page.getByRole("dialog", { name: WELCOME });

test.beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-settings-"));
});

test.afterEach(async () => {
  await stop();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("settings survive a restart, are read before the first frame, and the file is in the given data folder only", async () => {
  // The real settings file of the installed program must not change while the suite runs.
  const realFile = process.env.APPDATA ? join(process.env.APPDATA, "HalfCube", "settings.sqlite") : undefined;
  const realBefore = realFile && existsSync(realFile) ? statSync(realFile).mtimeMs : null;

  const first = await start();
  const file = settingsFileOf(first.userData);
  expect(file).toBe(join(folder, "data", "settings.sqlite"));
  expect(await first.app.evaluate(({ app }) => app.getPath("userData"))).toBe(join(folder, "data"));
  await expect(welcome(first.page)).toBeVisible({ timeout: 60_000 });
  await welcome(first.page).getByText(NO_MORE).click();
  await expect(welcome(first.page).getByRole("checkbox")).toBeChecked();
  await expect.poll(() => readSetting(file, "welcome.hidden")).toBe("1");
  // The first start stored the language and the light/dark choice of the setup.
  expect(readSettings(file)).toMatchObject({ language: "en", "theme.mode": "light", "welcome.hidden": "1" });
  expect(readdirSync(folder)).toEqual(["data", "setup-choices.json"]);
  await stop();

  // Changed while the program is not running: the next start must show it in its first frame, before any script of the page ran.
  writeSettings(file, { "theme.mode": "dark", "theme.key": "graphit" });
  const second = await start();
  await second.page.waitForLoadState("domcontentloaded");
  await expect.poll(() => second.page.evaluate(() => ({ mode: document.documentElement.dataset["mode"], theme: document.documentElement.dataset["theme"] }))).toEqual({ mode: "dark", theme: "graphit" });
  // The welcome screen stays away: "do not show again" survived the restart.
  await expect(second.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(second.page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
  await expect(welcome(second.page)).toHaveCount(0);
  expect(second.errors).toEqual([]);
  await stop();

  if (realFile) expect(existsSync(realFile) ? statSync(realFile).mtimeMs : null, "the real user's settings file is never touched").toBe(realBefore);
});

test("the settings of an older version in the page's local storage are moved into the file once and then removed there", async () => {
  const first = await start();
  const file = settingsFileOf(first.userData);
  await expect(welcome(first.page)).toBeVisible({ timeout: 60_000 });
  // What an older version left in the local storage of the page (the same Chromium profile).
  await first.page.evaluate(() => {
    localStorage.setItem("halfcube.theme.mode", "dark");
    localStorage.setItem("halfcube.welcome.hidden", "1");
    localStorage.setItem("halfcube.settings.startGrid", "off");
    localStorage.setItem("halfcube.settings.notASetting", "x");
  });
  await stop();
  // A program of that older version had no settings file.
  for (const name of readdirSync(join(folder, "data"))) if (name.startsWith("settings.sqlite")) rmSync(join(folder, "data", name));

  const second = await start();
  await expect(second.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(welcome(second.page)).toHaveCount(0);
  expect(await second.page.evaluate(() => document.documentElement.dataset["mode"])).toBe("dark");
  await expect.poll(() => readSettings(file)).toMatchObject({ "theme.mode": "dark", "welcome.hidden": "1", "settings.startGrid": "off" });
  expect(readSetting(file, "settings.notASetting")).toBeNull();
  const db = new DatabaseSync(file, { readOnly: true });
  expect(db.prepare("SELECT value FROM meta WHERE key = 'legacyImported'").get()).toEqual({ value: "1" });
  db.close();
  await expect.poll(() => second.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("halfcube.")))).toEqual([]);
});

test("a damaged settings file is put aside, the program starts with the defaults and says so once, before the introduction opens (HC-SETTINGS-001)", async () => {
  const first = await start();
  const file = settingsFileOf(first.userData);
  await expect(welcome(first.page)).toBeVisible({ timeout: 60_000 });
  await stop();
  writeFileSync(file, Buffer.alloc(16_384, 0x41));

  const second = await start();
  const { page } = second;
  // The defaults: the welcome screen is back. The notice waits until it is out of the way.
  await expect(welcome(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(welcome(page)).toHaveCount(0);
  const notice = page.getByTestId("failure-dialog").getByRole("alert");
  await expect(notice).toHaveAttribute("data-error-code", "HC-SETTINGS-001", { timeout: 10_000 });
  await expect(page.getByTestId("failure-dialog")).toContainText("The settings file was damaged.");
  const kept = readdirSync(join(folder, "data")).filter((n) => /^settings\.damaged-\d{8}-\d{6}\.sqlite$/.test(n));
  expect(kept).toHaveLength(1);
  await expect(page.getByTestId("failure-dialog")).toContainText(kept[0]!);
  // The damaged file took "help.seen" with it, so the introduction is due as on a first start: it waits behind the notice for as long as that is open.
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("intro-dialog")).toHaveCount(0);
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  await expect(page.getByTestId("intro-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("intro-dialog")).toHaveCount(0);

  // The new file works, and the notice does not come back with the next page load.
  await expect.poll(() => readSetting(file, "language")).toBe("en");
  await page.reload();
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1000);
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
});
