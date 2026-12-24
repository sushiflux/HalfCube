// Captures the figures of the user manual about parts that are inserted several times (9.52, folder "bilder" of docs/handbuch/de and en): a part chosen with a click
// and moved with its arrow, a part inserted again with Ctrl+V and marked where it sits, a part opened at its place, and the question before parts are moved
// that are built together.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-parts
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up wall shelf.
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, test } from "../support/fixtures.ts";
import { shelf } from "../support/manual-device.ts";
import { around, badge, capture, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle, worldPoint, type Vec3 } from "../support/manual-shots.ts";

interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): Record<string, unknown>; setCameraPose(pose: Record<string, unknown>, animate: boolean): void; paneViewport(slot: number): { moveHandles: { data: { start: number[]; offset: number[] } | null } } };
  };
}

/** On the left side of the rib of the middle bracket and of the right one (seen from the front left, under the board), and on top of the board. */
const BRACKET: Vec3 = [-2.5, -25, 85], RIGHT: Vec3 = [107.5, -25, 85], BOARD: Vec3 = [-60, -50, 128];

test.describe("manual figures: parts", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of parts that are inserted several times (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      // The shelf seen from the front left and above.
      const openShelf = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(shelf(lang)), rest: true });
        await page.evaluate(() => {
          const v = (window as unknown as Hooks).__halfcube.viewport;
          v.setCameraPose({ ...v.getCameraPose(), target: [0, -40, 85], eye: [-300, -470, 210], up: [0, 0, 1] }, false);
        });
        await restImageDone(page);
      };
      const click = async (p: Vec3): Promise<void> => {
        const at = await worldPoint(page, p);
        await page.mouse.move(at.x, at.y);
        await page.mouse.click(at.x, at.y);
      };
      /** Pulls the arrow of an axis by some pixels. */
      const pull = async (axis: 0 | 1 | 2, px: number): Promise<void> => {
        const d = (await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.paneViewport(0).moveHandles.data))!;
        const from = d.start.map((v, i) => v + d.offset[i]!) as Vec3;
        const a = await worldPoint(page, from);
        const b = await worldPoint(page, from.map((v, i) => (i === axis ? v + 1 : v)) as Vec3);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const on = (by: number) => ({ x: a.x + ((b.x - a.x) / len) * by, y: a.y + ((b.y - a.y) / len) * by });
        await page.mouse.move(on(60).x, on(60).y, { steps: 3 });
        await page.mouse.down();
        await page.mouse.move(on(60 + px).x, on(60 + px).y, { steps: 10 });
        await page.mouse.up();
      };
      const viewAndTree = async (): Promise<Buffer> => {
        const view = (await page.getByTestId("viewport-host").boundingBox())!;
        return capture(cdp, { x: 0, y: view.y, width: 1280, height: view.height });
      };

      try {
        // 9.52: a click chooses the middle bracket with its arrows and its row; pulled forward, the thin box stays where it stood and the value stands on the line.
        await figures.run("teile-bewegen", async () => {
          await openShelf();
          await click(BRACKET);
          await expect(page.getByTestId("part-handles")).toHaveAttribute("data-shown", "true");
          await pull(0, 90);
          await expect(page.getByTestId("part-move-field")).toBeVisible();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("tree-chosen-number"), 1, "r");
          await badge(page, await worldPoint(page, [-12, -40, 60]), 2, "l");
          await badge(page, page.getByTestId("part-move-field"), 3, "b");
          save("teile-bewegen", await viewAndTree());
        });

        // 9.52: Ctrl+V puts the bracket in again where the pointer is; the dashed outline shows the face it sits on.
        await figures.run("teile-einsetzen", async () => {
          await openShelf();
          await click(BRACKET);
          await page.keyboard.press("Control+c");
          const at = await worldPoint(page, BOARD);
          await page.mouse.move(at.x, at.y);
          await page.keyboard.press("Control+v");
          await expect(page.getByTestId("clipboard-notice")).toBeVisible();
          await restImageDone(page);
          // The pointer stays where the part went in, so the dashed outline of the face it sits on stays shown (the pointer itself is not in the picture).
          await settle(page);
          await badge(page, page.getByTestId("clipboard-notice"), 1, "t");
          save("teile-einsetzen", await viewAndTree());
        });

        // 9.52: a double-click opens the middle bracket at its place; the others are pale, the line above the view says whom a change reaches.
        await figures.run("teile-an-der-stelle", async () => {
          await openShelf();
          const at = await worldPoint(page, BRACKET);
          await page.mouse.move(at.x, at.y);
          await page.mouse.dblclick(at.x, at.y);
          await expect(page.getByTestId("context-also")).toBeVisible();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("context-also"), 1, "b");
          save("teile-an-der-stelle", await viewAndTree());
        });

        // 9.52: before the board moves, which a step of the pin is joined to, the program asks.
        await figures.run("teile-zusammen", async () => {
          await openShelf();
          await click(BOARD);
          await expect(page.getByTestId("part-handles")).toHaveAttribute("data-shown", "true");
          await pull(1, 60);
          await expect(page.getByTestId("move-together-dialog")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          // The whole question with its title and buttons: the panel the content sits in.
          const panel = page.locator('[aria-modal="true"]').filter({ has: page.getByTestId("move-together-dialog") });
          save("teile-zusammen", await around(cdp, panel, 14));
          await page.keyboard.press("Escape");
          await click(RIGHT);
        });
      } finally {
        figures.finish();
      }
    });
  }
});
