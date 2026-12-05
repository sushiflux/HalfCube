// Captures the figure of the "still computing" notice of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"):
// the notice with its "Abbrechen" button over the bottom of the 3D view, while the engine works longer than 2 s on one answer.
// Needs an engine built with test commands (diagnostics.hang, see engine-watchdog.spec.ts); without them the test is skipped.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-engine
// Taken through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, in the language of the manual.
import { expect, test } from "../support/fixtures.ts";
import { around, languages, manualDisabled, openMain, pointerAway, saver, settle } from "../support/manual-shots.ts";

interface Session {
  client: {
    request(command: unknown, options?: unknown): { id: number; reply: Promise<unknown> };
    hello: { engine: { testCommands: boolean } } | null;
  };
  getStatus(): { phase: string };
}
type Hooks = { __halfcubeSession?: Session; __manualHang?: unknown };

test.describe("manual figures: engine notice", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(180_000);

  for (const lang of languages) {
    test(`figure of the still-computing notice (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      try {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await openMain(app, cdp, lang, "");
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        const testCommands = await page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.client.hello?.engine.testCommands ?? false);
        test.skip(!testCommands, "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");

        // A model computation that does not finish (the engine can interrupt it), as the notice shows it.
        await page.evaluate(() => {
          const w = window as unknown as Hooks;
          const handle = w.__halfcubeSession!.client.request({ type: "diagnostics.hang", mode: "busy" }, { busy: { kind: "model" } });
          handle.reply.catch(() => undefined);
        });
        const notice = page.getByTestId("engine-busy-notice");
        await expect(notice).toBeVisible({ timeout: 10_000 });
        await expect(page.getByTestId("engine-busy-title")).toHaveText(/\d+ s$/);
        await settle(page);
        await pointerAway(page);
        save("engine-beschaeftigt", await around(cdp, notice, 60));

        // End the hang the way the watchdog spec does: cancel it (the engine can interrupt this mode, so no restart).
        await page.getByTestId("engine-busy-cancel").click();
        await expect(notice).toHaveCount(0, { timeout: 10_000 });
        await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.getStatus().phase), { timeout: 20_000 }).toBe("ready");
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
    });
  }
});
