// Captures the figures of the "less protection" notice of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"):
// chapter 3.5 (the chip "Weniger Schutz" in the status bar) and chapter 3.7 (the notice in "Über HalfCube").
// The chip and the notice appear only when the engine runs below an AppContainer; this spec starts its own program with the sandbox launcher
// told to use the weaker level (HALFCUBE_ENGINE_SANDBOX=low, see engine-sandbox.spec.ts), so the real chip and the real notice are shown.
// Needs an engine with the sandbox launcher next to it; without one the test is skipped.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sandbox
// Taken through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, in the language of the manual.
import { expect, test as base } from "../support/fixtures.ts";
import { launchElectron, sandboxLaunchers, type LaunchedElectron } from "../support/electron-app.ts";
import { around, capture, clearMarks, frame, languages, manualDisabled, openMain, padded, pointerAway, saver, settle } from "../support/manual-shots.ts";

// The program of this file runs the engine at the weaker sandbox level; every other spec keeps the default one.
const test = base.extend<object, { electronHandle: LaunchedElectron }>({
  electronHandle: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const launched = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_ENGINE_SANDBOX: "low" } });
      await provide(launched);
      await launched.close();
    },
    { scope: "worker" },
  ],
});

test.describe("manual figures: less protection notice", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(180_000);

  for (const lang of languages) {
    test(`figures of the chip and the notice (${lang})`, async ({ app, electronHandle }) => {
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      try {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openMain(app, cdp, lang, "");
        test.skip(sandboxLaunchers(electronHandle.pid).length === 0, "the engine of this run has no sandbox launcher next to it");
        const chip = page.getByTestId("status-sandbox");
        await expect(chip).toBeVisible({ timeout: 60_000 });

        // Chapter 3.5: the right end of the status bar with the chip framed.
        await settle(page);
        await pointerAway(page);
        await frame(page, chip, 3);
        const bar = (await page.getByTestId("status-bar").boundingBox())!;
        const width = 560;
        save("statusleiste-weniger-schutz", await capture(cdp, padded({ x: bar.x + bar.width - width, y: bar.y, width, height: bar.height }, { x: 0, y: 14 })));

        // Chapter 3.7: the chip opens "About" on the tab Info, the notice under the early-access note. The page is taller than the other
        // figures' 800 px so the dialog (as high as the window allows) shows the whole tab, "Version kopieren" included.
        await clearMarks(page);
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 960, deviceScaleFactor: 2, mobile: false });
        await chip.click();
        const notice = page.getByTestId("about-sandbox-notice");
        await expect(notice).toBeVisible();
        await settle(page);
        await pointerAway(page);
        await frame(page, notice, 3);
        save("fenster-ueber-weniger-schutz", await around(cdp, page.getByRole("dialog").first(), 14));
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
    });
  }
});
