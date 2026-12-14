// "3D drucken" in the real program, at the narrowest supported window width (960 px), in German and English. No real slicer is ever looked for or
// started: every launch of the tests points the search at a folder of its own (empty, or with stand-in program files) and writes a start into a log
// instead of starting anything (support/electron-app.ts). Checked: the split button sits at the right end of the tab row without pushing anything out,
// a click without any slicer says so (with "Programm wählen…" and "3MF speichern…"), the first click with slicers asks which one, the file is then
// written into the cache folder and the chosen program would be started with it as the only argument; the second click asks nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { launchElectron, printProgramsFolder, printSpawnLog, sizeWindow, type LaunchedElectron } from "../support/electron-app.ts";
import { extrudeWithDialog, makeSketchWithRectangle, startMain } from "../support/files.ts";
import { expectNoHorizontalOverflow } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

const cleanups: (() => Promise<void>)[] = [];
test.afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c().catch(() => undefined);
});

/** A launch with its own data folder; `slicers` puts stand-in program files where the search looks (they are never started). */
async function launch(lang: Lang, slicers: readonly ("bambu" | "orca")[] = []): Promise<{ launched: LaunchedElectron; page: Page }> {
  const launched = await launchElectron({ language: lang });
  cleanups.push(() => launched.close());
  const folder = printProgramsFolder(launched.userData);
  const files = { bambu: join(folder, "Bambu Studio", "bambu-studio.exe"), orca: join(folder, "OrcaSlicer", "orca-slicer.exe") };
  for (const id of slicers) {
    mkdirSync(join(files[id], ".."), { recursive: true });
    writeFileSync(files[id], "not a program");
  }
  const page = await startMain(launched, lang);
  await sizeWindow(launched.app, page, NARROWEST_WIDTH, 800);
  return { launched, page };
}

/** One body: a rectangle extruded by 10 mm. */
async function makeBody(page: Page): Promise<void> {
  await makeSketchWithRectangle(page);
  await extrudeWithDialog(page, "10");
  await expect(page.getByTestId("print-button")).toBeEnabled({ timeout: 30_000 });
}

const spawns = (launched: LaunchedElectron): { program: string; args: string[]; detached: boolean; shell: boolean; stdio: string }[] => {
  const log = printSpawnLog(launched.userData);
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as never) : [];
};

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const label = lang === "de" ? "German" : "English";

  test(`the button sits at the right of the tab row at 960 px and a click without any slicer says so (${label})`, async () => {
    test.setTimeout(180_000);
    const { launched, page } = await launch(lang);
    const button = page.getByTestId("print-button");
    // Without a body there is nothing to print: the button is there, but disabled.
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button).toHaveText(lang === "de" ? "3D drucken" : "3D print");
    await makeBody(page);

    // The split button lies inside the tab row, right of the tab, fully inside the window, and the page has no horizontal overflow.
    const row = await page.getByTestId("toolbar-tab-row").boundingBox();
    const group = await page.getByTestId("print-button-group").boundingBox();
    const tab = await page.getByTestId("tab-body").boundingBox();
    const width = await page.evaluate(() => window.innerWidth);
    expect(row && group && tab).toBeTruthy();
    expect(group!.x).toBeGreaterThan(tab!.x + tab!.width);
    expect(group!.x + group!.width).toBeLessThanOrEqual(width);
    expect(group!.y).toBeGreaterThanOrEqual(row!.y);
    expect(group!.y + group!.height).toBeLessThanOrEqual(row!.y + row!.height + 0.5);
    // The text of the button is not cut.
    expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 0.5)).toBe(true);
    await expectNoHorizontalOverflow(page, "the tab row with the print button");

    await button.click();
    const dialog = page.getByTestId("print-none-dialog");
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toContainText(lang === "de" ? "Kein Slicer gefunden" : "No slicer found");
    await expect(page.getByTestId("print-none-pick")).toHaveText(lang === "de" ? "Programm wählen…" : "Choose program…");
    await expect(page.getByTestId("print-none-save")).toHaveText(lang === "de" ? "3MF speichern…" : "Save 3MF…");
    await expectNoHorizontalOverflow(page, "the dialog without a slicer");
    await page.getByTestId("print-none-cancel").click();
    await expect(dialog).toHaveCount(0);

    // The arrow's menu says the same and still offers another program, the dialog and the settings.
    await page.getByTestId("print-arrow").click();
    await expect(page.getByTestId("print-menu-nothing")).toBeVisible();
    await expect(page.getByTestId("print-menu-other")).toBeVisible();
    await expect(page.getByTestId("print-menu-options")).toBeVisible();
    await expect(page.getByTestId("print-menu-settings")).toBeVisible();
    // "Einstellungen…" opens the page "Drucken": no slicer yet, the quality, the cache folder; the tab bar with the new tab still fits.
    await page.getByTestId("print-menu-settings").click();
    const settings = page.getByTestId("settings-dialog");
    await expect(settings).toBeVisible();
    await expect(page.getByTestId("settings-tab-print")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("settings-tab-print")).toHaveText(lang === "de" ? "Drucken" : "Printing");
    await expect(page.getByTestId("print-settings-nothing")).toBeVisible();
    await expect(page.getByTestId("print-settings-quality-normal")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("print-settings-cache-path")).toHaveText(join(launched.userData, "data", "print-cache"));
    const tabs = await page.getByTestId("settings-tab-updates").boundingBox();
    const box = await settings.boundingBox();
    expect(tabs!.x + tabs!.width).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
    await expectNoHorizontalOverflow(page, "the settings page Drucken");
    await page.getByTestId("print-settings-clear").click();
    await expect(page.getByTestId("print-settings-status")).toHaveText(lang === "de" ? "Der Zwischenspeicher war schon leer." : "The cache folder was already empty.");
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);

    expect(spawns(launched)).toEqual([]);
    expect(launched.errors).toEqual([]);
  });
}

test("the first click asks which slicer, then the file goes into the cache folder and the program gets it as the only argument; the next click asks nothing", async () => {
  test.setTimeout(180_000);
  const { launched, page } = await launch("de", ["bambu", "orca"]);
  await makeBody(page);
  await page.getByTestId("print-button").click();

  const first = page.getByTestId("print-first-dialog");
  await expect(first).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("dialog")).toContainText("Welcher Slicer?");
  await expect(page.getByTestId("print-slicer-bambu")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("print-slicer-orca")).toContainText("OrcaSlicer");
  await expectNoHorizontalOverflow(page, "the first dialog");
  await page.getByTestId("print-slicer-orca").click();
  await expect(page.getByTestId("print-first-open")).toHaveText("In OrcaSlicer öffnen");
  await page.getByTestId("print-first-open").click();

  const sent = page.getByTestId("print-sent");
  await expect(sent).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("print-sent-headline")).toContainText("an OrcaSlicer übergeben");
  // Bambu Studio's colour question is only named when the file goes to Bambu Studio.
  await expect(sent).not.toContainText("Filament");
  const orca = join(printProgramsFolder(launched.userData), "OrcaSlicer", "orca-slicer.exe");
  await expect.poll(() => spawns(launched).length).toBe(1);
  const [start] = spawns(launched);
  expect(start!.program).toBe(orca);
  expect(start!.args).toHaveLength(1);
  expect(start!.args[0]!.startsWith(join(launched.userData, "data", "print-cache"))).toBe(true);
  expect(start!.args[0]!.endsWith(".3mf")).toBe(true);
  expect({ detached: start!.detached, shell: start!.shell, stdio: start!.stdio }).toEqual({ detached: true, shell: false, stdio: "ignore" });
  // The file is a ZIP package (3MF).
  expect(readFileSync(start!.args[0]!).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  await page.getByTestId("print-sent-close").click();

  // The second click asks nothing and goes to the remembered program; the tooltip names it.
  await page.getByTestId("print-button").click();
  await expect(page.getByTestId("print-sent")).toBeVisible({ timeout: 60_000 });
  await expect(first).toHaveCount(0);
  await expect.poll(() => spawns(launched).length).toBe(2);
  expect(spawns(launched)[1]!.program).toBe(orca);

  // Through the arrow's menu the other program is used and remembered; the notice then names Bambu Studio's colour question.
  await page.getByTestId("print-sent-close").click();
  await page.getByTestId("print-arrow").click();
  await expect(page.getByTestId("print-menu-open-orca")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("print-menu-open-bambu").click();
  await expect(page.getByTestId("print-sent")).toContainText("Bambu Studio fragt beim Öffnen", { timeout: 60_000 });
  await expect.poll(() => spawns(launched).length).toBe(3);
  expect(spawns(launched)[2]!.program).toBe(join(printProgramsFolder(launched.userData), "Bambu Studio", "bambu-studio.exe"));
  expect(launched.errors).toEqual([]);
});
