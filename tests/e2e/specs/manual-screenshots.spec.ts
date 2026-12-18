// Captures the figures of the update chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder").
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots
// The program is the suite's Electron program (inactive window on the secondary monitor, no window of its own is opened): the figures
// are captured through the DevTools protocol with a device-metrics override of 1280 x 800 CSS pixels at scale 2, which is also why
// the composed figures are laid out inside the page itself instead of in a page of their own.
// The page looks as the installed Windows program on the Nightly channel (?updates-look=windows, dev builds only: version "(α)", desktop
// environment in the error text) and the demo shows a fixed check time (14:32).
// The states come from the dev-only demo updater (?updates-demo=..., app/src/updates/demo-bridge.ts), which shows made-up versions and
// texts only. Theme "Präzision", light, device scale 2, one image set per language with the UI in that language. Every figure shows
// only the part that is explained, with some surroundings; the first one carries a frame around the explained control.
import { expect, test } from "../support/fixtures.ts";
import { around, capture, compose, frame, languages, manualDisabled, openMain, saver, settle } from "../support/manual-shots.ts";

test.describe("manual figures: updates", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(240_000);

  for (const lang of languages) {
    test(`figures of the update chapters (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const icon = page.getByTestId("about-button");
      const open = (search: string, check: "manual" | "start" = "manual") => openMain(app, cdp, lang, search, { check });

      try {
        // Figure 1: the dot on the "i", framed, with the neighbouring buttons of the title bar.
        await open("updates-demo=found&updates-auto=off");
        await expect(icon).toHaveAttribute("data-update-icon", "found");
        await settle(page);
        await frame(page, icon);
        const ib = (await icon.boundingBox())!;
        save("update-info-punkt", await capture(cdp, { x: ib.x - 150, y: Math.max(0, ib.y - 14), width: 150 + ib.width + 90, height: ib.height + 28 }));

        // Figure 2: the marks of all states in a row (found, downloading, ready, on exit, failed).
        const marks: Buffer[] = [];
        for (const [search, state] of [
          ["updates-demo=found&updates-auto=off", "found"],
          ["updates-demo=dl", "dl"],
          ["updates-demo=ready", "ready"],
          ["updates-demo=exit", "exit"],
          ["updates-demo=faildl", "failed"],
        ] as const) {
          await open(search);
          await expect(icon).toHaveAttribute("data-update-icon", state);
          await settle(page);
          marks.push(await around(cdp, icon, 8));
        }
        save("update-info-zustaende", await compose(page, cdp, marks, "row", 14));

        // Figure 3: the update slot in "About HalfCube" in four states, one below the other.
        const slots: Buffer[] = [];
        for (const [search, state] of [
          ["updates-demo=found&updates-auto=off", "found"],
          ["updates-demo=dl", "dl"],
          ["updates-demo=ready", "ready"],
          ["updates-demo=faildl", "faildl"],
        ] as const) {
          await open(`${search}&about=info`);
          const slot = page.getByTestId("update-slot");
          await expect(slot).toHaveAttribute("data-slot", state, { timeout: 20_000 });
          await settle(page);
          slots.push(await around(cdp, slot, 6));
        }
        save("update-karte-zustaende", await compose(page, cdp, slots, "column", 14));

        // Figure 4: settings, tab "Updates", with the default "at every start" (the other figures run with checks off).
        await open("updates-demo=uptodate&settings=updates", "start");
        await expect(page.getByTestId("settings-tab-updates")).toHaveAttribute("aria-selected", "true");
        await expect(page.getByTestId("settings-version")).toBeVisible();
        const result = page.getByTestId("settings-result");
        await expect(result).toBeVisible({ timeout: 20_000 });
        // The automatic check of the start runs first; the figure shows the finished result of a check by hand ("up to date"), not the running one.
        await expect(result.locator("span[aria-hidden=true]")).toHaveCount(0, { timeout: 20_000 });
        await page.getByTestId("settings-check").click();
        await expect(result.locator("svg")).toBeVisible({ timeout: 20_000 });
        await settle(page);
        await page.mouse.move(2, 2);
        save("update-einstellungen", await around(cdp, page.getByRole("dialog"), 14));

        // Figure 5: the update window (installed and new version, size, skipped versions, new features).
        await open("updates-demo=ready&update=window");
        await expect(page.getByTestId("update-window")).toBeVisible();
        await settle(page);
        save("update-fenster", await around(cdp, page.getByTestId("update-window"), 14));

        // Figure 6: the restart warning (needs a design with steps).
        await open("updates-demo=ready");
        for (let i = 0; i < 2; i++) {
          await page.getByTestId("tool-sketch").click();
          await page.getByTestId("tree-row-plane:xy").click();
          await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
          await page.evaluate(() =>
            (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<unknown> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }),
          );
          await page.getByTestId("finish-sketch").click();
          await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
        }
        await icon.click();
        await page.getByTestId("update-slot-restart").click();
        await expect(page.getByTestId("restart-warning")).toBeVisible();
        await settle(page);
        await page.mouse.move(2, 2);
        save("update-neustart-warnung", await around(cdp, page.getByRole("alertdialog"), 14));

        // Figure 7: the complete error message of a failed download ("Details").
        await open("updates-demo=faildl&about=info");
        await page.getByTestId("update-slot-details").click();
        await expect(page.getByTestId("update-window").getByRole("alert")).toBeVisible();
        await settle(page);
        await page.mouse.move(2, 2);
        save("update-fehler-details", await around(cdp, page.getByTestId("update-window"), 14));

        // Figure 8: "What's new", opened by itself on the first start after an update.
        await open("updates-demo=news");
        await expect(page.getByTestId("news-window")).toBeVisible({ timeout: 20_000 });
        await settle(page);
        await page.mouse.move(2, 2);
        save("update-was-ist-neu", await around(cdp, page.getByTestId("news-window"), 14));

        // Figure 9: "Alle Änderungen", the complete changelog of the channel in the app (opened from "Was ist neu").
        await page.getByTestId("all-changes-link").click();
        await expect(page.getByTestId("changes-window")).toBeVisible();
        await settle(page);
        await page.mouse.move(2, 2);
        save("update-alle-aenderungen", await around(cdp, page.getByTestId("changes-window"), 14));
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
    });
  }
});
