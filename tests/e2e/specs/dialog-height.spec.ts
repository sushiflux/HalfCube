// The function dialog with "As new component" uses the room of the view: at a window 868 px high the result and the box are in view without scrolling, with
// the hint of the component directly under the box; at 800 px and at a window as low as one with a 125 % interface (868 px / 1.25) the box is reachable by
// scrolling. With a failure card the card lies over the lower part of the content and never over Cancel and OK. Pictures lie in _build/screens/reste/.
import { mkdirSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, makeSketchWithRectangle, openMain, test } from "../support/files.ts";
import { openScene } from "../support/inspect.ts";
import { lostExtrudeFaceDocument } from "../support/timeline-document.ts";

const SHOTS = "_build/screens/reste";

async function size(page: Page, width: number, height: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
}

const rect = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  });

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const mode of ["light", "dark"] as const) {
  test(`extrude dialog, ${mode}: the box "as new component" is in view at 868 px, reachable at 800 and 694 px, its hint stands under it`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, "de");
    await page.evaluate((m) => document.documentElement.setAttribute("data-mode", m), mode);
    await makeSketchWithRectangle(page, 40, 25);
    await page.keyboard.press("e");
    await expect(page.getByTestId("extrude-dialog")).toBeVisible();
    const box = page.getByTestId("extrude-new-component");
    await box.click();
    await page.getByTestId("extrude-new-component-name").fill("Gehäuse");
    for (const [width, height] of [[1424, 868], [1424, 800], [1139, 694]] as const) {
      await size(page, width, height);
      await page.waitForTimeout(400);
      const row = await rect(page, "extrude-new-component-row");
      const hint = await rect(page, "extrude-hint");
      const ok = await rect(page, "extrude-ok");
      const scroll = await page.getByTestId("extrude-dialog").evaluate((el) => {
        const thumb = el.querySelector<HTMLElement>("[data-scroll-thumb]");
        return thumb ? { scrolls: true } : { scrolls: false };
      });
      await page.screenshot({ path: `${SHOTS}/extrude-${height}-${mode}.png` });
      // The hint is the box's neighbour right under it, and the buttons stay under everything.
      expect(hint.top).toBeGreaterThanOrEqual(row.bottom - 1);
      expect(hint.top - row.bottom, "the hint sits directly under the box").toBeLessThan(12);
      if (height === 868) {
        expect(scroll.scrolls, "nothing scrolls at 868 px").toBe(false);
        expect(row.bottom).toBeLessThan(ok.top);
      } else {
        // The box can be brought into view and used.
        await box.scrollIntoViewIfNeeded();
        await box.click();
        await expect(box).not.toBeChecked();
        await box.click();
        await expect(box).toBeChecked();
      }
    }
  });
}

for (const mode of ["light", "dark"] as const) {
  // A step whose face is gone: the engine cannot compute it, so the dialog shows a real, lasting failure card (HC-EXTRUDE-REFERENCE_LOST).
  test(`extrude dialog with a real failure (${mode}): the card never covers Cancel and OK, the window does not move, the box stays reachable`, async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openScene(app, await page.context().newCDPSession(page), lostExtrudeFaceDocument(), 1, { lang: "de", scale: 1, mode, size: { width: 1424, height: 868 } });
    await page.getByTestId("timeline-step-f4").dblclick();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    const box = page.getByTestId("extrude-new-component");
    // The two buttons are hit by a real click point: what lies at the centre of each is the button itself.
    const hits = (el: Locator) =>
      el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return at !== null && node.contains(at);
      });
    const frame = () =>
      page.getByTestId("extrude-dialog").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, left: r.left, width: r.width, height: r.height };
      });
    for (const [width, height] of [[1424, 868], [1139, 694]] as const) {
      await size(page, width, height);
      const failure = page.getByTestId("extrude-failure");
      await expect(failure).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(500);
      const before = await frame();
      expect(await hits(page.getByTestId("extrude-cancel")), `Cancel is free (${height})`).toBe(true);
      expect(await hits(page.getByTestId("extrude-ok")), `OK is free (${height})`).toBe(true);
      await page.screenshot({ path: `${SHOTS}/extrude-failure-${height}-${mode}.png` });
      // Unfolded the card grows upwards, the footer stays free and the window stays as it was.
      const arrow = failure.locator("button[aria-expanded]").first();
      await arrow.click();
      await page.waitForTimeout(500);
      expect(await hits(page.getByTestId("extrude-cancel")), `Cancel is free, unfolded (${height})`).toBe(true);
      expect(await hits(page.getByTestId("extrude-ok")), `OK is free, unfolded (${height})`).toBe(true);
      expect(await frame(), `the window did not move, unfolded (${height})`).toEqual(before);
      await page.screenshot({ path: `${SHOTS}/extrude-failure-open-${height}-${mode}.png` });
      await arrow.click();
      await page.waitForTimeout(300);
      // The box can be scrolled out from under the card: its centre is then hit by the box itself.
      await box.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      expect(await hits(box), `the box is not under the card (${height})`).toBe(true);
      await page.screenshot({ path: `${SHOTS}/extrude-failure-box-${height}-${mode}.png` });
    }
  });
}

test("extrude dialog: at 868 px nothing scrolls in any language", async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  mkdirSync(SHOTS, { recursive: true });
  const over: Record<string, number> = {};
  for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
    await app.open(`?screen=main&lang=${lang}`);
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await size(page, 1424, 868);
    await makeSketchWithRectangle(page, 40, 25);
    await page.keyboard.press("e");
    const dialog = page.getByTestId("extrude-dialog");
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(400);
    over[lang] = await dialog.evaluate((el) => Math.max(0, ...[...el.querySelectorAll("*")].filter((x) => getComputedStyle(x).overflowY === "auto").map((x) => x.scrollHeight - x.clientHeight)));
    await page.screenshot({ path: `${SHOTS}/extrude-868-${lang}.png` });
    await page.getByTestId("extrude-cancel").click();
  }
  expect(over).toEqual({ de: 0, en: 0, es: 0, fr: 0, it: 0, ru: 0 });
});
