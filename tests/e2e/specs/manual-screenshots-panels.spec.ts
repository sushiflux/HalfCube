// Captures the figure of the movable panels in the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"), chapter 3: the
// sketch palette held over the lower quarter of the browser's group, with the compass (1), the ghost rectangle with its size (2) and the
// copy of the header at the pointer (3).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-panels
// The program is the suite's Electron program (inactive window on the secondary monitor); the figure is captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual.
import { expect, test } from "../support/fixtures.ts";
import { badge, capture, endDrag, figureRunner, holdDrag, languages, manualDisabled, openMain, saver, settle } from "../support/manual-shots.ts";

test.describe("manual figures: movable panels", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figure of the movable panels (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      // Chapter 3.8: the palette dragged from its home place under the axis navigator to the lower quarter of the browser.
      await figures.run("fenster-bereiche-andocken", async () => {
        await openMain(app, cdp, lang, "", { rest: true });
        await page.getByTestId("tool-sketch").click();
        await page.getByTestId("tree-row-plane:xy").click();
        await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
        await settle(page);
        const handle = (await page.getByTestId("panel-handle-palette").boundingBox())!;
        const column = (await page.getByTestId("dock-column-left").boundingBox())!;
        const target = { x: column.x + column.width * 0.55, y: column.y + column.height * 0.86 };
        await holdDrag(page, { x: handle.x + 50, y: handle.y + handle.height / 2 }, [{ x: handle.x + 60, y: handle.y + 30 }, target], 10);
        await expect(page.getByTestId("dock-overlay")).toHaveAttribute("data-zone", "after");
        await settle(page);
        await badge(page, page.getByTestId("dock-arm-tab-browser"), 1, "r");
        await badge(page, page.getByTestId("dock-preview-label"), 2, "t");
        await badge(page, page.getByTestId("dock-drag-copy"), 3, "r");
        save("fenster-bereiche-andocken", await capture(cdp, { x: 0, y: 0, width: 1280, height: 800 }));
        await endDrag(page);
      });

      figures.finish();
      expect(app.errors).toEqual([]);
    });
  }
});
