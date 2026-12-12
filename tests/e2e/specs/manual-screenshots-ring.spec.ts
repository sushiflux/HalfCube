// Captures the figure of the ring menu for the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 10 (the ring menu in the view).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs manual-screenshots-ring
// The program is the suite's Electron program (inactive window on the secondary monitor), 1280 x 800 CSS pixels at scale 2, theme "Praezision", light,
// the made-up demo part A (tests/e2e/support/manual-parts.ts).
import { expect, test } from "../support/fixtures.ts";
import { worldPoint, aroundAll, badge, clearMarks, figureRunner, languages, manualDisabled, openMain, restImageDone, saver } from "../support/manual-shots.ts";
import { buildPartA } from "../support/manual-parts.ts";

test.describe("manual figures: the ring menu", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figure of the ring menu (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await figures.run("ansicht-ringmenue", async () => {
        await openMain(app, cdp, lang, "");
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
        await buildPartA(page);
        await restImageDone(page);
        // The right button held on the top face of the plate: the ring and the list of the body open there.
        const spot = await worldPoint(page, [30, 20, 10]);
        await page.mouse.move(spot.x, spot.y, { steps: 3 });
        await page.mouse.down({ button: "right" });
        await expect(page.getByTestId("ring-menu")).toBeVisible({ timeout: 5_000 });
        await page.mouse.up({ button: "right" });
        // The pointer on the "Fillet" field: its name stands under the ring.
        const centre = (await page.getByTestId("ring-centre").boundingBox())!;
        const angle = ((-90 + 60 * 3) * Math.PI) / 180;
        await page.mouse.move(centre.x + centre.width / 2 + 63 * Math.cos(angle), centre.y + centre.height / 2 + 63 * Math.sin(angle), { steps: 4 });
        await expect(page.getByTestId("ring-field-fillet")).toHaveAttribute("data-active", "");
        await restImageDone(page);
        await badge(page, page.getByTestId("ring-field-extrude"), 1, "t");
        await badge(page, page.getByTestId("ring-centre"), 2, "c");
        await badge(page, page.getByTestId("ring-list"), 3, "r");
        save("ansicht-ringmenue", await aroundAll(cdp, [page.getByTestId("ring-svg"), page.getByTestId("ring-tag"), page.getByTestId("ring-list")], 30));
        await clearMarks(page);
      });
      figures.finish();
      expect(app.errors).toEqual([]);
    });
  }
});
