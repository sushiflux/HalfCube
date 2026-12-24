// Captures the figures of the user manual about the animation workspace (9.56 to 9.59, folder "bilder" of docs/handbuch/de and en): the menu of the workspaces, the
// window with its timeline, a part moved in the view, the timeline with a chosen bar, a text over the view, a movement that lost its connection and the
// window "Video ausgeben" while choosing, working and done.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-animation
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up bedside
// cabinet with a door and a drawer.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { clickAt, connectCabinet, snapshot } from "../support/connected-cabinet.ts";
import { expect, test } from "../support/files.ts";
import { look } from "../support/inspect.ts";
import { nightstand } from "../support/manual-device.ts";
import { aroundAll, badge, capture, figureRunner, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, type Lang, type Vec3 } from "../support/manual-shots.ts";

const DOOR: Vec3 = [40, -208, 340];
const DRAWER: Vec3 = [-130, -208, 530];
const FRONT_RIGHT: Vec3 = [0.55, -1, 0.45];
const TEXT = { de: "Die Tür öffnet bis 90°", en: "The door opens to 90°" } as const;

const VIDEO_NAME = { de: "Nachttisch Animation 1", en: "Bedside cabinet Animation 1" } as const;

interface Hooks {
  __halfcube: { model: { commands: { run(id: string, params: object): Promise<{ ok: boolean }> } } };
}
const run = async (page: Page, id: string, params: object): Promise<void> => {
  expect((await page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const)).ok).toBe(true);
};
const moveCount = async (page: Page) => (await snapshot(page)).animations?.[0]?.moves.length ?? 0;

test.describe("manual figures: animation", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(600_000);

  for (const lang of languages) {
    test(`figures of the animation workspace (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      /** The cabinet with its door and its drawer connected and limited, in the design workspace. */
      const openCabinet = async (language: Lang): Promise<{ door: string; drawer: string }> => {
        await openMain(app, cdp, language, "", { doc: serializeDocument(nightstand(language)), rest: true });
        await look(page, [-260, -150, 250], FRONT_RIGHT, 2300);
        await restImageDone(page);
        const joints = await connectCabinet(page);
        await page.keyboard.press("Escape");
        await run(page, "joint.setLimits", { joint: joints.door, limits: [{ min: 0, max: 90 }] });
        await run(page, "joint.setLimits", { joint: joints.drawer, limits: [{ min: 0, max: 260 }] });
        return joints;
      };
      const animate = async (): Promise<void> => {
        await page.getByTestId("workspace-button").click();
        await page.getByTestId("workspace-animation").click();
        await expect(page.getByTestId("animation-timeline")).toBeVisible();
        await look(page, [-60, -260, 300], FRONT_RIGHT, 2100);
        await restImageDone(page);
      };
      const tool = async (id: string, added: number): Promise<void> => {
        const count = await moveCount(page);
        await page.getByTestId(`tool-${id}`).click();
        await expect.poll(() => moveCount(page)).toBe(count + added);
      };
      /** A click on the ruler at a moment. */
      const seek = async (ms: number): Promise<void> => {
        const box = (await page.getByTestId("animation-ruler").boundingBox())!;
        const max = Number(await page.getByTestId("animation-playhead").getAttribute("aria-valuemax"));
        await page.mouse.click(box.x + (box.width * ms) / (max * 1000), box.y + box.height / 2);
      };
      /** Door and drawer open and close, one after the other. */
      const openBoth = async (): Promise<void> => {
        await clickAt(page, DOOR);
        await expect(page.getByTestId("joint-bar")).toBeVisible();
        await tool("animOpenClose", 2);
        await page.keyboard.press("Escape");
        await seek(500);
        await clickAt(page, DRAWER);
        await expect(page.getByTestId("joint-bar")).toBeVisible();
        await tool("animOpenClose", 2);
        await page.keyboard.press("Escape");
      };
      /** From the top edge of the view down to the lower edge of the timeline. */
      const viewAndTimeline = async (): Promise<Buffer> => {
        const view = (await page.getByTestId("viewport-host").boundingBox())!;
        const timeline = (await page.getByTestId("animation-timeline").boundingBox())!;
        return capture(cdp, { x: 0, y: view.y, width: 1280, height: timeline.y + timeline.height - view.y });
      };

      try {
        await figures.run("animation-arbeitsbereich", async () => {
          await openCabinet(lang);
          await page.getByTestId("workspace-button").click();
          await expect(page.getByTestId("workspace-menu")).toBeVisible();
          await pointerAway(page);
          await badge(page, page.getByTestId("workspace-button"), 1, "t");
          await badge(page, page.getByTestId("workspace-animation"), 2, "r");
          save("animation-arbeitsbereich", await aroundAll(cdp, [page.getByTestId("workspace-button"), page.getByTestId("workspace-menu")], 30));
        });

        await figures.run("animation-fenster", async () => {
          await openCabinet(lang);
          await animate();
          await openBoth();
          await page.getByTestId("animation-to-end").click();
          await tool("animExplode", 1);
          await seek(800);
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("tool-animOpenClose"), 1, "b");
          await badge(page, page.getByTestId("animation-badge"), 2, "r");
          await badge(page, page.getByTestId("tree-row-animations"), 3, "r");
          await badge(page, page.getByTestId("animation-clock"), 4, "r");
          await badge(page, page.getByTestId("video-button"), 5, "b");
          save("animation-fenster", await capture(cdp, { x: 0, y: 0, width: 1280, height: 800 }));
        });

        await figures.run("animation-bewegen", async () => {
          await openCabinet(lang);
          await animate();
          await clickAt(page, DOOR);
          await expect(page.getByTestId("joint-bar")).toBeVisible();
          await page.getByTestId("joint-value-0").fill("70");
          await page.keyboard.press("Enter");
          await expect.poll(() => moveCount(page)).toBe(1);
          await page.getByTestId("joint-value-0").blur();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("joint-slider-0"), 1, "b");
          await badge(page, page.getByTestId("animation-bar"), 2, "r");
          await badge(page, page.getByTestId("animation-start"), 3, "t");
          save("animation-bewegen", await viewAndTimeline());
        });

        await figures.run("animation-zeitleiste", async () => {
          await openCabinet(lang);
          await animate();
          await openBoth();
          await page.getByTestId("animation-to-end").click();
          await tool("animTurntable", 1);
          await page.getByTestId("animation-bar").first().click();
          await expect(page.getByTestId("animation-move-fields")).toBeVisible();
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("animation-ruler"), 3, "l");
          await badge(page, page.getByTestId("animation-bar").first(), 1, "r");
          await badge(page, page.getByTestId("animation-move-fields"), 2, "l");
          save("animation-zeitleiste", await capture(cdp, (await page.getByTestId("animation-timeline").boundingBox())!));
        });

        await figures.run("animation-text", async () => {
          await openCabinet(lang);
          await animate();
          await openBoth();
          await page.getByTestId("animation-to-end").click();
          const count = await moveCount(page);
          await page.getByTestId("tool-animText").click();
          await expect.poll(() => moveCount(page)).toBe(count + 1);
          await expect(page.getByTestId("animation-text-input")).toBeFocused();
          await page.keyboard.type(TEXT[lang]);
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("animation-text")).toContainText(TEXT[lang]);
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, page.getByTestId("animation-text-input"), 1, "b");
          await badge(page, page.getByTestId("animation-text").locator("p"), 2, "l");
          save("animation-text", await viewAndTimeline());
        });

        await figures.run("animation-warnung", async () => {
          const { door } = await openCabinet(lang);
          await animate();
          await openBoth();
          await page.getByTestId("workspace-button").click();
          await page.getByTestId("workspace-design").click();
          await run(page, "joint.delete", { joints: [door] });
          await page.getByTestId("workspace-button").click();
          await page.getByTestId("workspace-animation").click();
          await page.getByTestId("animation-bar").first().click();
          await expect(page.getByTestId("animation-retarget")).toBeVisible();
          await pointerAway(page);
          await badge(page, page.getByTestId("animation-warning"), 1, "l");
          await badge(page, page.getByTestId("animation-retarget"), 2, "b");
          save("animation-warnung", await capture(cdp, (await page.getByTestId("animation-timeline").boundingBox())!));
        });
        await figures.run("animation-video", async () => {
          await openCabinet(lang);
          await animate();
          await openBoth();
          await page.getByTestId("video-button").click();
          const stage = page.getByTestId("video-dialog");
          await expect(stage).toHaveAttribute("data-stage", "choice");
          const window_ = page.getByRole("dialog");
          const picture = async (name: string): Promise<void> => {
            await pointerAway(page);
            save(name, await aroundAll(cdp, [window_], 0));
          };
          // The window has come in completely.
          await page.waitForTimeout(400);
          await picture("animation-video-fenster");
          // The largest size takes long enough to be photographed on its way.
          await page.getByTestId("video-size-3840x2160").click();
          await files.answerSave(files.path(`${VIDEO_NAME[lang]}.mp4`));
          await page.getByTestId("video-start").click();
          await expect.poll(async () => Number((await page.getByRole("progressbar").getAttribute("aria-valuenow")) ?? 0), { intervals: [20], timeout: 120_000 }).toBeGreaterThanOrEqual(35);
          await picture("animation-video-laeuft");
          await expect(stage).toHaveAttribute("data-stage", "saved", { timeout: 300_000 });
          await picture("animation-video-gespeichert");
        });
      } finally {
        figures.finish();
      }
    });
  }
});
