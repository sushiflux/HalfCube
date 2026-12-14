// The import dialog in the real program: the command Datei → Importieren… with a file the stubbed native dialog answers, and the buttons of the dialog.
import type { Page } from "@playwright/test";
import { expect, type FilesHarness } from "./files.ts";

export const importDialog = (page: Page) => page.getByTestId("import-dialog");

/** Runs Datei → Importieren… with this file; the dialog is open and has read the file (or says why not) afterwards. */
export async function openImport(page: Page, files: FilesHarness, path: string): Promise<void> {
  await files.answerOpen(path);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-import").click();
  await expect(importDialog(page)).toBeVisible({ timeout: 30_000 });
  // Reading is over when the format is named or the error is there.
  await expect(page.getByTestId("import-content").or(page.getByTestId("import-error")).first()).toBeVisible({ timeout: 120_000 });
}

/** "Importieren" and the dialog is gone. */
export async function runImport(page: Page): Promise<void> {
  await expect(page.getByTestId("import-run")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("import-run").click();
  await expect(importDialog(page)).toHaveCount(0, { timeout: 60_000 });
}

/** Imports a file into the open document with the defaults (or the unit chosen for a file that names none). */
export async function importFile(page: Page, files: FilesHarness, path: string, options: { unit?: "mm" | "cm" | "m" | "in" } = {}): Promise<void> {
  await openImport(page, files, path);
  if (options.unit) await page.getByTestId(`import-unit-${options.unit}`).click();
  await runImport(page);
}

/** Opens the step's own dialog (offset, file, unit) of the last step of the timeline. */
export async function editLastStep(page: Page): Promise<void> {
  const id = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.at(-1)!.id);
  await page.getByTestId(`timeline-step-${id}`).dblclick();
  await expect(page.getByTestId("mesh-import-dialog")).toBeVisible();
}
