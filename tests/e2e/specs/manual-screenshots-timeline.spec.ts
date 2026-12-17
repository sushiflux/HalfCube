// Captures the figures of the timeline's playback bar, of moving steps and of groups (user manual chapter 9.11, folder "bilder" of docs/handbuch/de and en).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-timeline
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual, a made-up demo part.
import { expect, test } from "../support/fixtures.ts";
import { badge, capture, figureRunner, frame, languages, manualDisabled, openMain, pointerAway, restImageDone, saver } from "../support/manual-shots.ts";
import { localizeNames } from "../support/manual-parts.ts";
import { timelineDocument } from "../support/timeline-document.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";

test.describe("manual figures: the timeline's playback, reordering and groups", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(300_000);

  for (const lang of languages) {
    test(`figures of the timeline arranging (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const run = (id: string, params?: unknown) =>
        page.evaluate(([i, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(i, p), [id, params] as const);
      const step = (id: string) => page.getByTestId(`timeline-step-${id}`);
      const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const built = () =>
        page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length);
      const openIt = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(localizeNames(timelineDocument(), lang)), rest: true, set: { timelineLabels: "names", timelineGroups: "on" } });
        await expect.poll(built, { timeout: 30_000 }).toBe(2);
        // The view bar above the timeline stays out of these figures: it is hidden for the picture only.
        await page.evaluate(() => ((document.querySelector("[data-testid=navbar]") as HTMLElement).style.visibility = "hidden"));
      };
      const strip = async (above: number): Promise<Buffer> => {
        const timeline = (await page.getByTestId("timeline").boundingBox())!;
        return capture(cdp, { x: 0, y: timeline.y - above, width: 1280, height: timeline.height + above });
      };

      try {
        // Chapter 9.11: the playback bar left of the position, the marker rolled back by two steps.
        await figures.run("koerper-zeitleiste-wiedergabe", async () => {
          await openIt();
          expect((await run("timeline.rollTo", { before: "f6" })).ok).toBe(true);
          await expect(page.getByTestId("timeline-marker")).toHaveAttribute("data-position", "3");
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await badge(page, page.getByTestId("timeline-play-first"), 1, "t");
          await badge(page, page.getByTestId("timeline-play-toggle"), 2, "t");
          await badge(page, page.getByTestId("timeline-play-speed"), 3, "t");
          await badge(page, page.getByTestId("timeline-marker"), 4, "t");
          save("koerper-zeitleiste-wiedergabe", await strip(36));
        });

        // Chapter 9.11: a step dragged to a place in front of what it builds on: the red insert mark and the sentence.
        await figures.run("koerper-zeitleiste-umordnen", async () => {
          await openIt();
          await restImageDone(page);
          const from = (await step("f8").boundingBox())!;
          const to = (await step("f7").boundingBox())!;
          const y = from.y + from.height / 2;
          await page.mouse.move(from.x + from.width / 2, y);
          await page.mouse.down();
          await page.mouse.move(from.x + from.width / 2 - 10, y, { steps: 3 });
          await page.mouse.move(to.x - 1, y, { steps: 10 });
          await expect(page.getByTestId("timeline-move-refusal")).toBeVisible();
          await expect(page.getByTestId("timeline-insert-mark")).toHaveAttribute("data-refused", "true");
          const timeline = (await page.getByTestId("timeline").boundingBox())!;
          const bubble = (await page.getByTestId("timeline-move-refusal").boundingBox())!;
          const top = Math.min(bubble.y, timeline.y) - 10;
          save("koerper-zeitleiste-umordnen", await capture(cdp, { x: 0, y: top, width: 1280, height: timeline.y + timeline.height - top }));
          await page.keyboard.press("Escape");
          await page.mouse.up();
        });

        // Chapter 9.11: a group, unfolded, next to a folded one.
        await figures.run("koerper-zeitleiste-gruppe", async () => {
          await openIt();
          expect((await run("timeline.group", { steps: ["f1", "f2"], name: lang === "de" ? "Grundplatte" : "Base plate" })).ok).toBe(true);
          expect((await run("timeline.group", { steps: ["f7", "f8"], name: lang === "de" ? "Blech" : "Sheet" })).ok).toBe(true);
          const open = page.locator("[data-testid^='timeline-group-expand-']").nth(1);
          await open.click();
          await expect(step("f7")).toBeVisible();
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await frame(page, open, 2);
          await badge(page, page.locator("[data-testid^='timeline-group-count-']").first(), 1, "t");
          await badge(page, page.locator("[data-testid^='timeline-group-strip-']").nth(1), 2, "t");
          save("koerper-zeitleiste-gruppe", await strip(36));
        });
      } finally {
        figures.finish();
      }
      expect(app.errors).toEqual([]);
    });
  }
});

