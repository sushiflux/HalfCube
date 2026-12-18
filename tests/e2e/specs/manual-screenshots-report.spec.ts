// Captures the figure of the chapter "Einen Fehler melden" / "Reporting a bug" of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"):
// the report window, opened from "About HalfCube", with a made-up example text.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs manual-screenshots-report
// The page looks as in the other manual figures (theme "Präzision", light, 1280 x 800 CSS pixels at scale 2, one image set per language).
// Nothing is sent; only the form is filled with made-up text, no real names, paths or computer names.
import { expect, test } from "../support/fixtures.ts";
import { around, languages, manualDisabled, openMain, saver, settle } from "../support/manual-shots.ts";

const texts = {
  de: { subject: "Abrunden schlägt bei einer Kante fehl", what: "Ich habe eine Kante an meinem Würfel abgerundet. Statt der Rundung zeigt HalfCube eine Fehlermeldung.", steps: "1. Würfel zeichnen und extrudieren.\n2. Eine Kante wählen und Abrunden öffnen.\n3. Radius 30 mm eingeben." },
  en: { subject: "Rounding fails on one edge", what: "I rounded an edge of my cube. Instead of the rounding, HalfCube shows an error message.", steps: "1. Draw a cube and extrude it.\n2. Select one edge and open Fillet.\n3. Enter a radius of 30 mm." },
} as const;

test.describe("manual figures: reporting a bug", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(120_000);

  for (const lang of languages) {
    test(`figure of the report window (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await openMain(app, cdp, lang, "about=info");
        await page.getByTestId("about-report").click();
        const window = page.getByTestId("report-window");
        await expect(window).toBeVisible();
        await page.getByTestId("report-subject").fill(texts[lang].subject);
        await page.getByTestId("report-what").fill(texts[lang].what);
        const steps = page.getByTestId("report-steps");
        if ((await steps.count()) > 0) await steps.fill(texts[lang].steps);
        await settle(page);
        await page.mouse.move(2, 2);
        save("fehler-melden-fenster", await around(cdp, window, 14));
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
    });
  }
});
