// Review pictures of the shared building blocks of the dialogs and the status bar, for the designer (German, theme "Präzision", light and dark): a long
// warning in the status bar at the narrowest window width with its Copy button, the thread dialog, and a dialog whose first pick field has the focus (the
// focus ring is whole). Runs only when HALFCUBE_REVIEW_SHOTS names a folder; HALFCUBE_REVIEW_FIGS may name the figures wanted, separated by commas:
//   HALFCUBE_REVIEW_SHOTS=<folder> node tests/e2e/run.mjs review-shots-shared-blocks
// The window is the suite's Electron program; the pictures are captured through the DevTools protocol at scale 2 (the page is 960 CSS px wide for the
// status bar, 1280 for the dialogs). Made-up demo parts only.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { clickWorld, lookAt, mm, must, openFromMenu, shown } from "../support/block4.ts";
import { modelSettled, openModify } from "../support/block5.ts";
import { frameIn, WITH_TOOLS, withTools } from "../support/block5-scenes.ts";
import { capture, openMain, padded, pointerAway, restImageDone, settle, type Lang } from "../support/manual-shots.ts";
import { timelineDocument } from "../support/timeline-document.ts";

const reviewOut = process.env.HALFCUBE_REVIEW_SHOTS;
const only = (process.env.HALFCUBE_REVIEW_FIGS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const LANG: Lang = "de";

interface Ctx {
  app: AppUnderTest;
  page: Page;
  cdp: CDPSession;
  mode: "light" | "dark";
}

const figures: Record<string, (c: Ctx) => Promise<Buffer>> = {
  // A refusal while a sketch is open, at 960 px: the line wraps upward over the view, "Kopieren" stands beside it, the pointer rests on it.
  "statuszeile-warnung-960": async ({ app, page, cdp, mode }) => {
    await openMain(app, cdp, LANG, "", { mode, doc: serializeDocument(timelineDocument()) });
    await expect.poll(() => shown(page).then((b) => b.filter((x) => !x.preview).length), { timeout: 30_000 }).toBe(2);
    await page.getByTestId("tree-row-sketch:f7").dblclick();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 960, height: 800, deviceScaleFactor: 2, mobile: false });
    await page.getByTestId("timeline-step-f8").focus();
    await page.keyboard.press("Delete");
    const notice = page.getByTestId("status-notice");
    await expect(notice).toHaveAttribute("data-open", "true");
    const at = (await notice.boundingBox())!;
    // The pointer rests on the line, so it stays (a warning is held while the pointer is on it), and the picture has no pointer.
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 3 });
    await settle(page);
    const n = (await notice.boundingBox())!;
    const top = Math.max(0, n.y - 90);
    return capture(cdp, { x: 0, y: top, width: 960, height: 800 - top });
  },

  "dialog-gewinde": async ({ app, page, cdp, mode }) => {
    await openMain(app, cdp, LANG, "", { mode });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20) });
    await expect.poll(async () => (await shown(page)).length).toBe(1);
    await lookAt(page, [0, 0, 10], 60);
    await openFromMenu(page, "create", "thread");
    await expect(page.getByTestId("thread-dialog")).toBeVisible({ timeout: 15_000 });
    await clickWorld(page, [2.2, -4.5, 10], "face");
    await expect(page.getByTestId("thread-pitch")).not.toHaveText("–");
    await restImageDone(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await pointerAway(page);
    await settle(page);
    return capture(cdp, padded((await page.getByTestId("thread-dialog").boundingBox())!, 10));
  },

  // The combine dialog right after it opened: nothing is blurred, so the focus stands where the program puts it.
  "dialog-fokus-auswahlfeld": async ({ app, page, cdp, mode }) => {
    await openMain(app, cdp, LANG, "", { mode });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
    await withTools(page);
    await frameIn(page, WITH_TOOLS);
    await restImageDone(page);
    await openModify(page, "combine");
    await expect(page.getByTestId("combine-dialog")).toBeVisible({ timeout: 15_000 });
    await modelSettled(page);
    await pointerAway(page);
    await settle(page);
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? `${el.tagName.toLowerCase()}[data-testid=${el.getAttribute("data-testid") ?? ""}]` : "none";
    });
    test.info().annotations.push({ type: "focus", description: focused });
    return capture(cdp, padded((await page.getByTestId("combine-dialog").boundingBox())!, 10));
  },
};

test.describe("review pictures: shared building blocks", () => {
  test.skip(reviewOut === undefined || reviewOut === "", "only when HALFCUBE_REVIEW_SHOTS names a folder");
  test.setTimeout(600_000);

  for (const mode of ["light", "dark"] as const) {
    test(`review pictures, German, theme Präzision, ${mode}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      mkdirSync(reviewOut!, { recursive: true });
      const failures: string[] = [];
      const wanted = Object.keys(figures).filter((n) => only.length === 0 || only.includes(n));
      try {
        for (const name of wanted) {
          try {
            writeFileSync(join(reviewOut!, `${name}-${mode}.png`), await figures[name]!({ app, page, cdp, mode }));
          } catch (e) {
            failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      if (failures.length > 0) throw new Error(`${failures.length} picture(s) failed:\n${failures.join("\n---\n")}`);
    });
  }
});
