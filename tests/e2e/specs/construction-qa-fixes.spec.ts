// Fixes found in the QA pass of the construction tools, checked in the real program:
//  - a tooltip opened with the mouse closes on a click and on leaving; a keyboard focus still shows it,
//  - a menu taller than the window keeps a margin to the window edge and shows that it scrolls on (and only then),
//  - the row of a coordinate system selected in the browser tree is marked in the 3D view too,
//  - the option "Pfad umkehren" / "Reverse path" is written once in the dialogs along a path.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { openMain } from "../support/block4.ts";
import { acrossPoints, buildScene, circlePoints, clickThe, curveOf, frameFree, makeSystem, readyToConfirm, startTool } from "../support/construction-more.ts";

/** The opacity of the tooltip drawn after the wrapper of a control (its `::after`), read once the show delay of 0.45 s has passed. */
async function tooltipOpacity(wrapper: Locator): Promise<number> {
  await wrapper.page().waitForTimeout(800);
  return wrapper.evaluate((el) => Number(getComputedStyle(el, "::after").opacity));
}

const selectionOf = (page: Page): Promise<unknown[]> => page.evaluate(() => [...(window as unknown as { __halfcube: { viewport: { getSelection(): unknown[] } } }).__halfcube.viewport.getSelection()]);

for (const lang of ["de", "en"] as const) {
  test(`a tooltip opened by the mouse closes on a click and when the pointer leaves; the keyboard focus still shows it (${lang})`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await openMain(app, lang);
    const scene = await buildScene(page);
    await startTool(page, "twoCurves");
    await frameFree(page);
    await clickThe(page, curveOf(scene, scene.circle), circlePoints());
    await clickThe(page, curveOf(scene, scene.across), acrossPoints());
    await readyToConfirm(page);

    const bar = page.getByTestId("construction-which");
    const wrapper = page.locator(".hc-tip", { has: bar });
    const next = bar.getByTestId("browse-next");
    const prev = bar.getByTestId("browse-prev");

    // The pointer rests on the bar: the tooltip comes after its delay.
    await prev.hover();
    expect(await tooltipOpacity(wrapper), "hovering shows the tooltip").toBe(1);
    // A click on "next" closes it at once and it stays closed while the pointer stays on the button.
    await next.click();
    await readyToConfirm(page);
    expect(await tooltipOpacity(wrapper), "after the click the tooltip is closed").toBe(0);
    // The button keeps the focus after the click; leaving with the pointer must not bring the tooltip back.
    await page.mouse.move(2, 2);
    expect(await tooltipOpacity(wrapper), "the pointer left: still closed").toBe(0);
    // The pointer is back on the bar without a click: it shows again.
    await next.hover();
    expect(await tooltipOpacity(wrapper), "hovering again shows it").toBe(1);
    await page.mouse.move(2, 2);
    expect(await tooltipOpacity(wrapper)).toBe(0);
    // The keyboard moves the focus into the bar: a focus ring is visible, so the tooltip shows.
    await page.keyboard.press("Shift+Tab");
    await expect(prev).toBeFocused();
    expect(await tooltipOpacity(wrapper), "the keyboard focus shows the tooltip").toBe(1);
    expect(app.errors).toEqual([]);
  });
}

test("a menu taller than the window keeps a margin to its edge and shows that more follows; a menu that fits shows nothing of it", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "de");
  const height = await page.evaluate(() => window.innerHeight);
  const list = page.getByTestId("toolgroup-construct-list");
  const cue = (side: "top" | "bottom"): Locator => list.locator(`[data-scroll-cue="${side}"]`);

  await page.getByTestId("toolgroup-construct-menu").click();
  await expect(list).toBeVisible();
  const box = (await list.boundingBox())!;
  expect(box.y + box.height, "a margin of 16 px to the window edge").toBeLessThanOrEqual(height - 16 + 1);
  await expect(cue("bottom"), "more follows below").toBeVisible();
  await expect(cue("top"), "nothing above at the start").toHaveCount(0);

  const scroller = list.locator("div.overflow-y-auto").first();
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(cue("top"), "more above once scrolled to the end").toBeVisible();
  await expect(cue("bottom"), "nothing below at the end").toHaveCount(0);
  await page.keyboard.press("Escape");

  // The menu of the Home button is short and fits: it looks as before.
  await page.getByTestId("nav-home-more").click();
  const fits = page.getByTestId("home-menu");
  await expect(fits).toBeVisible();
  await expect(fits.locator("[data-scroll-cue]"), "a menu that fits has no cue").toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("selecting a coordinate system or a part of it in the browser tree marks it in the 3D view; another row takes the mark away", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);
  const id = await makeSystem(page, scene);
  const row = (rowId: string): Locator => page.getByTestId(`tree-row-datum:${rowId}`);
  await expect(row(id)).toBeVisible();

  // A system that was just made is not marked as selected in the view; only a click on its row does that.
  expect(await selectionOf(page)).toEqual([]);
  await row(id).click();
  await expect.poll(() => selectionOf(page)).toEqual([{ kind: "construction", stepId: id }]);

  // One part of the system: the part alone.
  await row(id).getByRole("button").first().click();
  await row(`${id}:xy`).click();
  await expect.poll(() => selectionOf(page)).toEqual([{ kind: "construction", stepId: `${id}:xy` }]);

  // A row without construction geometry: the mark goes.
  await page.getByTestId("tree-row-folder:construction").click();
  await expect.poll(() => selectionOf(page)).toEqual([]);

  // Clicking the same row again after Esc marks it again.
  await row(id).click();
  await expect.poll(() => selectionOf(page)).toEqual([{ kind: "construction", stepId: id }]);
  await page.keyboard.press("Escape");
  await expect.poll(() => selectionOf(page)).toEqual([]);
  await row(id).click();
  await expect.poll(() => selectionOf(page)).toEqual([{ kind: "construction", stepId: id }]);
  expect(app.errors).toEqual([]);
});

test("point along a path and plane along a path name the option once, in the check box", async ({ app }) => {
  test.setTimeout(150_000);
  for (const [tool, words] of [
    ["pointAlongPath", "Pfad umkehren"],
    ["planeAlongPath", "Pfad umkehren"],
  ] as const) {
    const page = await openMain(app, "de");
    await startTool(page, tool);
    const dialog = page.getByTestId("construction-dialog");
    await expect(dialog.getByText(words, { exact: true }), `${tool}: the words stand once`).toHaveCount(1);
    await expect(page.getByTestId("construction-flip")).toBeVisible();
    await page.getByTestId("construction-cancel").click();
  }
  expect(app.errors).toEqual([]);
});
