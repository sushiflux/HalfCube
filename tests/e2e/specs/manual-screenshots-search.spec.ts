// Captures the figure of the command search for the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 10 (the command search).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs manual-screenshots-search
// The program is the suite's Electron program (inactive window on the secondary monitor), 1280 x 800 CSS pixels at scale 2, theme "Praezision", light,
// the made-up demo part A (tests/e2e/support/manual-parts.ts).
import { expect, test } from "../support/fixtures.ts";
import { aroundAll, badge, clearMarks, figureRunner, languages, manualDisabled, openMain, restImageDone, saver } from "../support/manual-shots.ts";
import { buildPartA } from "../support/manual-parts.ts";

// What is typed: the start of a word that has hits in all three groups, in each language.
const QUERY = { de: "ma", en: "di" } as const;

test.describe("manual figures: the command search", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figure of the command search (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await figures.run("ansicht-befehlssuche", async () => {
        await openMain(app, cdp, lang, "");
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
        await buildPartA(page);
        await restImageDone(page);
        // S with the pointer in the view: the list opens there; the text is typed like a user would.
        await page.mouse.move(520, 300, { steps: 3 });
        await page.keyboard.press("s");
        await expect(page.getByTestId("command-search")).toBeVisible();
        await page.keyboard.type(QUERY[lang]);
        await expect(page.locator("[data-testid^='command-search-row-']").first()).toBeVisible();
        await restImageDone(page);
        const list = page.getByTestId("command-search");
        await badge(page, page.getByTestId("command-search-input"), 1, "l");
        // 2 marks a row that shows everything the caption names (symbol, name, place, key and the grey reason); 3 marks a group name, on the left where it is written.
        const rowWithReason = page.locator("[data-testid^='command-search-row-']").filter({ has: page.getByTestId("command-search-reason") }).first();
        await expect(rowWithReason).toBeVisible();
        await badge(page, rowWithReason, 2, "l");
        await badge(page, page.locator("[data-testid^='command-search-group-']").nth(1).locator("> div").first(), 3, "l");
        save("ansicht-befehlssuche", await aroundAll(cdp, [list], 36));
        await clearMarks(page);
      });
      figures.finish();
      expect(app.errors).toEqual([]);
    });
  }
});
