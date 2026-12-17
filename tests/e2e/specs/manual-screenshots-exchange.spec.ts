// Captures the figures of the exchange of components in the user manual (14.8 export, 14.9 import, folder "bilder" of docs/handbuch/de and en): the export
// dialog with the components of a device, and the import dialog with a STEP file that holds an assembly.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-exchange
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up demo
// device. The native file dialogs are answered by the test; the STEP file is written by the program itself into a throw-away folder.
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, test } from "../support/files.ts";
import { openImport } from "../support/import.ts";
import { printer } from "../support/manual-device.ts";
import { around, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle } from "../support/manual-shots.ts";

test.describe("manual figures: exchange of components", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of export and import with components (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const dialogOf = (id: string) => page.getByRole("dialog").filter({ has: page.getByTestId(id) });
      const stepFile = files.path(lang === "de" ? "Drucker.step" : "Printer.step");

      try {
        // 14.8: the export dialog with the components as boxes, STEP chosen; the file is written for the import figure.
        await figures.run("export-komponenten", async () => {
          await openMain(app, cdp, lang, "", { doc: serializeDocument(printer(lang)), rest: true });
          await page.getByTestId("file-menu-button").click();
          await page.getByTestId("file-menu-export").click();
          await expect(page.getByTestId("export-dialog")).toBeVisible();
          await page.getByTestId("export-format-step").click();
          await expect(page.getByTestId("export-component-row-c4")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          save("export-komponenten", await around(cdp, dialogOf("export-dialog"), 14));
          await files.answerSave(stepFile);
          await page.getByTestId("export-run").click();
          await expect(page.getByTestId("export-saved")).toBeVisible({ timeout: 60_000 });
          await page.keyboard.press("Escape");
          await expect(page.getByTestId("export-dialog")).toHaveCount(0);
        });

        // 14.9: the import dialog with that file: the components of the file, the choice "Layout" and the list of what the reading found.
        await figures.run("import-baugruppe", async () => {
          await openImport(page, files, stepFile);
          await page.getByTestId("import-target-new").click();
          await expect(page.getByTestId("import-layout-keep")).toHaveAttribute("aria-checked", "true");
          await expect(page.getByTestId("import-body")).toHaveCount(9, { timeout: 60_000 });
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await expect(page.getByRole("tooltip")).toHaveCount(0);
          await settle(page);
          await restImageDone(page);
          await pointerAway(page);
          save("import-baugruppe", await around(cdp, dialogOf("import-dialog"), 14));
        });
      } finally {
        figures.finish();
      }
    });
  }
});
