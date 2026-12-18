// Captures the figures of the settings chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 12
// (settings: colour theme, navigation) and chapter 13 (graphics quality: the tab, the same part at three levels, the display accuracy).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-settings
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// parts only. The settings of a figure are stored in the program's settings file before the page loads, as the settings dialog would store them.
import type { Page } from "@playwright/test";
import { de } from "../../../app/src/i18n/de.ts";
import { en } from "../../../app/src/i18n/en.ts";
import { expect, test } from "../support/fixtures.ts";
import {
  around, badge, capture, clearMarks, composeGrid, documentText, figureRunner, frame, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle, standardView, worldPoint, type Point,
} from "../support/manual-shots.ts";
import { buildPartB, buildPartC } from "../support/manual-parts.ts";

const catalogue = { de, en } as const;

/** The 3D view's box on the page. */
const viewBox = async (page: Page) => (await page.getByTestId("viewport-host").boundingBox())!;

/** A picture of `width` x `height` CSS pixels around the middle of the 3D view. */
async function viewMiddle(page: Page, cdp: Parameters<typeof capture>[0], width: number, height: number): Promise<Buffer> {
  const v = await viewBox(page);
  return capture(cdp, { x: v.x + (v.width - width) / 2, y: v.y + (v.height - height) / 2, width, height });
}

test.describe("manual figures: settings", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(600_000);

  for (const lang of languages) {
    test(`figures of the settings chapters (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const text = catalogue[lang];
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const open = (search = "", options: Parameters<typeof openMain>[4] = {}) => openMain(app, cdp, lang, search, options);
      const ready = async () => {
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      };
      const dialog = () => page.getByTestId("settings-dialog");
      const dialogBox = () => page.getByRole("dialog").first();
      // A window opens with the focus on its close tab; its focus ring would look like a mark in the figure.
      const dropTabFocus = () => page.evaluate(() => (document.activeElement?.closest("[data-corner-tab]") as HTMLElement | null)?.blur());

      try {
        // Chapter 12.2: the tab "Appearance": the list of the seven colour themes with their swatches, "Präzision" chosen.
        await figures.run("einstellungen-darstellung", async () => {
          await open("settings=display");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("theme-praezision")).toHaveAttribute("aria-checked", "true");
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, page.getByTestId("setting-theme"), 2);
          save("einstellungen-darstellung", await around(cdp, dialogBox(), 14));
        });

        // Chapter 15.4: the row "Language" scrolled into view, with all six languages in the list.
        await figures.run("einstellungen-sprache", async () => {
          await open("settings=display");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          const row = page.getByTestId("setting-language");
          await row.scrollIntoViewIfNeeded();
          await expect(page.getByTestId("language-ru")).toBeVisible();
          await page.getByTestId("language-ru").scrollIntoViewIfNeeded();
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, row, 2);
          save("einstellungen-sprache", await around(cdp, row, 24));
        });

        // Chapter 15.8: the page "Appearance → Lines": the list of line types on the left, the chosen "Body edges" with its sample scenes, light and dark
        // side by side, colour, weight and contrast on the right (nothing changed, so every value is the theme's).
        await figures.run("einstellungen-linien", async () => {
          await open("settings=lines&line=bodyEdge");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("lines-detail")).toHaveAttribute("data-line", "bodyEdge");
          await expect(page.getByTestId("lines-settings")).toHaveAttribute("data-edited-mode", "light");
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, page.getByTestId("setting-line-bodyEdge"), 2);
          save("einstellungen-linien", await around(cdp, dialogBox(), 14));
        });

        // Chapter 12.8: the tab "Navigation": the input device "Mouse" with its help text.
        await figures.run("einstellungen-navigation", async () => {
          await open("settings=navigation");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("input-mouse")).toHaveAttribute("aria-checked", "true");
          await expect(page.getByTestId("input-device-help")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, page.getByTestId("setting-input-device"), 2);
          save("einstellungen-navigation", await around(cdp, dialogBox(), 14));
        });

        // Chapter 15.13: the tab "Keyboard": the preset "Fusion-like" with the trademark notice, the list of commands with their keys, and the
        // question below "Hole" after the key W was recorded for it (W belongs to "Switch selection mode"): take away, swap (Hole has H), cancel.
        await figures.run("einstellungen-tastatur", async () => {
          await open("settings=keys");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          await page.getByTestId("keys-preset-fusion").click();
          await expect(page.getByTestId("keys-settings")).toHaveAttribute("data-preset", "fusion");
          await page.getByTestId("keys-row-body-hole").getByTestId("keys-key").click();
          await expect(page.getByTestId("keys-row-body-hole")).toHaveAttribute("data-recording", "");
          await page.keyboard.press("w");
          await expect(page.getByTestId("keys-conflict")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, page.getByTestId("keys-conflict"), 2);
          save("einstellungen-tastatur", await around(cdp, dialogBox(), 14));
        });

        // Chapter 13.1: the tab "Graphics": the level "High" (the default).
        await figures.run("grafik-einstellungen", async () => {
          await open("settings=graphics");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("graphics-quality-high")).toHaveAttribute("aria-checked", "true");
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, page.getByTestId("setting-graphics-quality"), 2);
          save("grafik-einstellungen", await around(cdp, dialogBox(), 14));
        });

        // Chapter 16.6: the row "Saved computations" at the foot of the same tab: the explanation, the button "Clear" (1) and the line that says how
        // much is kept (2). The throw-away data folder of the test holds nothing, so the line says so.
        await figures.run("grafik-gemerkte-berechnungen", async () => {
          await open("settings=graphics");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          const row = page.getByTestId("setting-saved-steps");
          await row.scrollIntoViewIfNeeded();
          await expect(page.getByTestId("saved-steps-clear")).toBeEnabled();
          await expect(page.getByTestId("saved-steps-status")).not.toBeEmpty();
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, row, 4);
          await badge(page, page.getByTestId("saved-steps-clear"), 1, "r");
          await badge(page, page.getByTestId("saved-steps-status"), 2, "r");
          save("grafik-gemerkte-berechnungen", await around(cdp, row, 24));
          await clearMarks(page);
        });

        // Chapter 13.1: the same tab with the section "Individual settings" opened (closed by default, see the figure above).
        await figures.run("grafik-einzeln", async () => {
          await open("settings=graphics");
          await expect(dialog()).toBeVisible({ timeout: 30_000 });
          const toggle = page.getByTestId("graphics-individual-toggle");
          await expect(toggle).toHaveAttribute("aria-expanded", "false");
          await toggle.click();
          await expect(toggle).toHaveAttribute("aria-expanded", "true");
          await expect(page.getByTestId("graphics-individual")).toBeVisible();
          // The opened section is taller than the dialog: scroll its head to the top so the options are in the picture.
          await toggle.evaluate((el) => el.scrollIntoView({ block: "start" }));
          await settle(page);
          await pointerAway(page);
          await dropTabFocus();
          await frame(page, toggle, 2);
          save("grafik-einzeln", await around(cdp, dialogBox(), 14));
        });

        // Chapter 13.1: the same part at the three levels (set the way the tab stores them), the same camera, the rest image finished.
        await figures.run("grafik-vergleich", async () => {
          await open();
          await ready();
          await buildPartB(page);
          const doc = await documentText(page);
          const pieces: { image: Buffer; caption: string }[] = [];
          for (const level of ["standard", "high", "maximum"] as const) {
            await open("", { doc, set: { graphicsQuality: level, graphicsBase: level === "maximum" ? "maximum" : level === "standard" ? "standard" : "high" }, rest: true });
            await expect(page.getByTestId("status-early")).toBeVisible();
            await pointerAway(page);
          await dropTabFocus();
            pieces.push({ image: await viewMiddle(page, cdp, 400, 300), caption: text.main.settings.graphics[level] });
          }
          save("grafik-vergleich", await composeGrid(page, cdp, pieces, { columns: 3, gap: 12 }));
        });

        // Chapter 13.5: the display accuracy at the edge of a small boss, from above, orthographic and zoomed in: "Normal" and "Very fine".
        await figures.run("grafik-genauigkeit", async () => {
          await open();
          await ready();
          await buildPartC(page);
          const doc = await documentText(page);
          const pieces: { image: Buffer; caption: string }[] = [];
          for (const accuracy of ["normal", "veryFine"] as const) {
            await open("", { doc, set: { displayAccuracy: accuracy, startProjection: "orthographic" }, rest: true });
            await standardView(page, "top");
            const boss = await worldPoint(page, [30, 20, 25]);
            await zoomAt(page, boss, 9);
            await restImageDone(page);
            await pointerAway(page);
          await dropTabFocus();
            const at = await worldPoint(page, [30, 20, 25]);
            pieces.push({ image: await centreCrop(cdp, at, 300, 300), caption: text.main.settings.graphics[accuracy === "normal" ? "accuracyNormal" : "accuracyVeryFine"] });
          }
          save("grafik-genauigkeit", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12 }));
        });
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      figures.finish();
    });
  }
});

/** Zooms the 3D view with the mouse wheel around a page point (wheel up zooms in), then waits for the rest image. */
async function zoomAt(page: Page, at: Point, notches: number): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 3 });
  for (let i = 0; i < notches; i++) await page.mouse.wheel(0, -100);
  await restImageDone(page);
}

/** A picture of width x height CSS pixels centred on a page point. */
async function centreCrop(cdp: Parameters<typeof capture>[0], at: Point, width: number, height: number): Promise<Buffer> {
  return capture(cdp, { x: Math.max(0, at.x - width / 2), y: Math.max(0, at.y - height / 2), width, height });
}
