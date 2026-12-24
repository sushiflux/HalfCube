// Captures the figures of the components chapter of the user manual (9.52, folder "bilder" of docs/handbuch/de and en): the small window that makes a
// component, the browser with the active component, and the view with the timeline of the active component.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-components
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up demo
// device (a small 3D printer made of boxes).
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, test } from "../support/fixtures.ts";
import { printer } from "../support/manual-device.ts";
import { around, badge, capture, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle } from "../support/manual-shots.ts";

interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): Record<string, unknown>; setCameraPose(pose: Record<string, unknown>, animate: boolean): void };
    model: { commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean }> } };
  };
}

test.describe("manual figures: components", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of the components chapter (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const run = (id: string, params: Record<string, unknown>) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);

      // The device seen from the front left and above, upright; the print head is the active component.
      const openDevice = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(printer(lang)), rest: true });
        await page.evaluate(() => {
          const v = (window as unknown as Hooks).__halfcube.viewport;
          v.setCameraPose({ ...v.getCameraPose(), target: [0, -10, 165], eye: [-360, -560, 520], up: [0, 0, 1] }, false);
        });
        await restImageDone(page);
      };
      // The print head active, with the folder of its sketches folded: the figures are about the components, not about the sketches each body is drawn on.
      const activateHead = async (): Promise<void> => {
        await run("component.activate", { component: "c4" });
        const sketches = page.getByTestId("tree-row-folder:sketches:c4");
        await expect(sketches).toHaveAttribute("aria-expanded", "true");
        await sketches.locator("button").first().click();
        await expect(sketches).toHaveAttribute("aria-expanded", "false");
      };

      try {
        // 9.52: the small window "New component" with the name and where it belongs.
        await figures.run("komponenten-neu", async () => {
          await openDevice();
          await run("component.activate", { component: "c4" });
          await page.getByTestId("tool-newComponent").click();
          await expect(page.getByTestId("new-component-window")).toBeVisible();
          await page.getByTestId("new-component-name").fill(lang === "de" ? "Zahnriemen" : "Belt");
          await settle(page);
          await pointerAway(page);
          save("komponenten-neu", await around(cdp, page.getByTestId("new-component-window"), 16));
          await page.keyboard.press("Escape");
        });

        // 9.52: the browser with the active component: filled circle, band, the short line of another component in its colour, the eye.
        await figures.run("komponenten-browser", async () => {
          await openDevice();
          await activateHead();
          await expect(page.getByTestId("active-component-mark")).toBeVisible();
          await restImageDone(page);
          await pointerAway(page);
          // No badge covers what another row says: 1 in the free strip at the left edge of its row, 2 and 4 to the right of the panel in their rows, 3 right
          // above the line it names, where the row of the origin is empty.
          const middle = async (id: string): Promise<number> => {
            const row = (await page.getByTestId(id).boundingBox())!;
            return row.y + row.height / 2;
          };
          const panel = (await page.getByTestId("browser-tree").boundingBox())!;
          await badge(page, { x: panel.x + 13, y: await middle("active-component-mark") }, 1, "c");
          await badge(page, page.getByTestId("tree-row-component:c4"), 2, "r");
          const line = (await page.getByTestId("tree-line-component:c1").boundingBox())!;
          await badge(page, { x: line.x - 6, y: line.y - 13 }, 3, "c");
          await badge(page, { x: panel.x + panel.width + 16, y: await middle("tree-eye-component:c3") }, 4, "c");
          const tree = (await page.getByTestId("browser-tree").boundingBox())!;
          save("komponenten-browser", await capture(cdp, { x: tree.x, y: tree.y, width: tree.width + 40, height: Math.min(tree.height, 420) }));
        });

        // 9.52: the view below the toolbar: the path at the top left, the other components pale, and the timeline with "+N in others".
        await figures.run("komponenten-ansicht", async () => {
          await openDevice();
          await activateHead();
          await expect(page.getByTestId("context-path")).toBeVisible();
          await expect(page.getByTestId("timeline-others-count")).toBeVisible();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("context-path"), 1, "b");
          await badge(page, page.getByTestId("context-to-assembly"), 2, "b");
          await badge(page, page.getByTestId("timeline-others-count"), 3, "t");
          const view = (await page.getByTestId("viewport-host").boundingBox())!;
          const timeline = (await page.getByTestId("timeline").boundingBox())!;
          save("komponenten-ansicht", await capture(cdp, { x: 0, y: view.y, width: 1280, height: timeline.y + timeline.height - view.y }));
        });
      } finally {
        figures.finish();
      }
    });
  }
});
