// Captures the figure of the list of broken references for the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 9.9 (choosing a lost face again).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs manual-screenshots-broken-references
// The program is the suite's Electron program (inactive window on the secondary monitor), 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the
// manual; the made-up document is the box with a sketch and an extrusion whose top face an earlier step merges away (tests/e2e/support/broken-references-document.ts).
import { expect, test } from "../support/fixtures.ts";
import { BREAK_REFERENCES, intactReferencesDocument } from "../support/broken-references-document.ts";
import { aroundAll, badge, clearMarks, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle } from "../support/manual-shots.ts";
import { localizeNames } from "../support/manual-parts.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";

test.describe("manual figures: the list of broken references", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figure of the list of broken references (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await figures.run("koerper-defekte-bezuege", async () => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(localizeNames(intactReferencesDocument(), lang)), rest: true });
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        const broke = await page.evaluate(
          ([id, params]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(id, params),
          [BREAK_REFERENCES.id, BREAK_REFERENCES.params] as const,
        );
        expect(broke.ok).toBe(true);
        await expect(page.getByTestId("status-broken")).toBeVisible({ timeout: 30_000 });
        await restImageDone(page);
        await page.getByTestId("status-broken").click();
        const list = page.getByTestId("broken-dialog");
        await expect(list).toBeVisible();
        await expect(page.getByTestId("broken-sentence-text")).not.toBeEmpty();
        await settle(page);
        await pointerAway(page);
        await badge(page, page.getByTestId("status-broken"), 1, "t");
        await badge(page, page.getByTestId("broken-table"), 2, "l");
        await badge(page, page.getByTestId("broken-sentence"), 3, "l");
        await badge(page, page.getByTestId("broken-show-f5"), 4, "t");
        await badge(page, page.getByTestId("broken-repick-f5"), 5, "t");
        save("koerper-defekte-bezuege", await aroundAll(cdp, [page.getByRole("dialog"), page.getByTestId("status-broken")], 30));
        await clearMarks(page);
      });
      figures.finish();
      expect(app.errors).toEqual([]);
    });
  }
});
