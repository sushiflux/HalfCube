// "Nothing moves" in the dialogs of the extended construction tools, in German and English at the narrowest window the program allows (960 px wide): the
// bar that pages through crossings, its hint line, the message under a wrong number, the warning card and the failure card change what they say, and
// the dialog, its title, its fields, the bar and the buttons stay where they are and as large as they are; the cards stand under the window, inside the
// screen and complete. Typing in the share field shows its message while the number is still being typed, before any blur or click.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { openMain } from "../support/block4.ts";
import { expectNotTruncated, expectNothingMoved, snapshot as layoutOf, type LayoutSnapshot, type Targets } from "../support/layout.ts";
import {
  acrossPoints,
  apartPoints,
  boxEdge,
  buildScene,
  circlePoints,
  clickThe,
  curveOf,
  cylinderRim,
  edgeOf,
  frameFree,
  readyToConfirm,
  rimOf,
  startTool,
  uprightPoints,
} from "../support/construction-more.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const LANGS = ["de", "en"] as const;

const panel = (page: Page): Locator => page.getByTestId("construction-panel");

/** What must stand still while the dialog's messages change. */
function targetsOf(page: Page, fields: string[]): Targets {
  const targets: Targets = {
    dialog: page.getByTestId("construction-dialog"),
    title: page.getByTestId("construction-dialog").locator("h2"),
    ok: page.getByTestId("construction-ok"),
    cancel: page.getByTestId("construction-cancel"),
    close: page.getByTestId("construction-close"),
  };
  for (const key of fields) targets[key] = page.getByTestId(`construction-${key}`);
  return targets;
}

/** The card under the dialog is inside the window and shows its whole text. */
async function expectCardWhole(page: Page, card: Locator, what: string): Promise<void> {
  await expect(card, what).toBeVisible();
  const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const box = (await card.boundingBox())!;
  expect(box.x, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${what}: top edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what}: right edge inside the window ${view.width}`).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height, `${what}: bottom edge inside the window ${view.height}`).toBeLessThanOrEqual(view.height);
  await expectNotTruncated(card, what);
}

for (const lang of LANGS) {
  test.describe(`nothing moves in the construction dialogs (${lang}, ${NARROWEST_WIDTH} px)`, () => {
    test("two curves: one crossing, two, the other way round, none; the bar, the hint and the failure card change, the dialog does not", async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH), "the window is as narrow as the program allows").toBeLessThanOrEqual(NARROWEST_WIDTH);
      const scene = await buildScene(page);
      await startTool(page, "twoCurves");
      await frameFree(page);
      const fixed = targetsOf(page, ["curve1", "curve2"]);
      const targets: Targets = { ...fixed, bar: page.getByTestId("construction-which"), hint: page.getByTestId("construction-hint") };
      // Before anything is chosen the bar is not there yet; the fields and buttons are measured from the start.
      const empty = await layoutOf(page, fixed);

      await clickThe(page, curveOf(scene, scene.circle), circlePoints());
      await clickThe(page, curveOf(scene, scene.across), acrossPoints());
      await readyToConfirm(page);
      const two = await layoutOf(page, targets);
      same(empty, two, "two curves chosen: the dialog and its fields");

      await page.getByTestId("construction-which").getByTestId("browse-next").click();
      const second = await layoutOf(page, targets);
      same(two, second, "the second crossing: nothing moves");

      await page.getByTestId("construction-curve2-clear").click();
      await clickThe(page, curveOf(scene, scene.upright), uprightPoints());
      await readyToConfirm(page);
      const one = await layoutOf(page, targets);
      same(two, one, "one crossing: nothing moves");

      await page.getByTestId("construction-curve1-clear").click();
      await clickThe(page, curveOf(scene, scene.circle), circlePoints());
      await page.getByTestId("construction-curve2-clear").click();
      await clickThe(page, curveOf(scene, scene.apart), apartPoints());
      await expect(page.getByTestId("construction-failure")).toBeVisible();
      const none = await layoutOf(page, targets);
      same(two, none, "no crossing: the failure card appears, the dialog does not move");
      await expectCardWhole(page, page.getByTestId("construction-failure"), "the failure card of no crossing");
      await expect(panel(page)).toBeVisible();
      expect(app.errors).toEqual([]);
    });

    test("normal to a curve with a point beyond its end: the warning card appears under the dialog and nothing of the dialog moves", async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH), "the window is as narrow as the program allows").toBeLessThanOrEqual(NARROWEST_WIDTH);
      const scene = await buildScene(page);
      await startTool(page, "normalToCurve");
      await frameFree(page);
      const targets = targetsOf(page, ["curve", "point"]);
      const empty = await layoutOf(page, targets);
      await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      const edge = await layoutOf(page, targets);
      same(empty, edge, "the curve chosen");
      await clickThe(page, rimOf(scene), cylinderRim());
      await readyToConfirm(page);
      const card = page.getByTestId("construction-warning");
      await expectCardWhole(page, card, "the warning card");
      const warned = await layoutOf(page, targets);
      same(empty, warned, "the point beyond the end: the warning card appears, the dialog does not move");
      // Cleared, the card goes and the dialog still stands.
      await page.getByTestId("construction-point-clear").click();
      await expect(card).toHaveCount(0);
      same(empty, await layoutOf(page, targets), "the point cleared again");
      expect(app.errors).toEqual([]);
    });

    test("point along a path: a share outside 0 to 1 says so while it is typed, before any blur or click, and the dialog does not move", async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH), "the window is as narrow as the program allows").toBeLessThanOrEqual(NARROWEST_WIDTH);
      const scene = await buildScene(page);
      await startTool(page, "pointAlongPath");
      await frameFree(page);
      await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      await clickThe(page, edgeOf(scene, "top-right"), boxEdge.topRight());
      await readyToConfirm(page);
      const targets = { ...targetsOf(page, ["path", "fraction"]), hint: page.getByTestId("construction-hint") };
      const fraction = page.getByTestId("construction-fraction");
      const valid = await layoutOf(page, targets);

      // Typed key by key: the message shows at the first wrong value, with the field still focused.
      await fraction.click();
      await fraction.press("Control+a");
      await fraction.pressSequentially("7");
      const hint = page.getByTestId("construction-hint");
      await expect(hint).toHaveAttribute("data-invalid", "true");
      await expect(hint).toBeVisible();
      await expect(fraction).toBeFocused();
      await expect(fraction).toHaveAttribute("aria-invalid", "true");
      await expectNotTruncated(hint, "the message of the wrong share");
      const wrong = await layoutOf(page, targets);
      same(valid, wrong, "a wrong share: the message appears, the dialog does not move");
      await expect(page.getByTestId("construction-ok")).toBeDisabled();

      // Back to a good number: the message goes, the dialog is where it was.
      await fraction.press("Control+a");
      await fraction.pressSequentially("0.5");
      await expect(hint).not.toHaveAttribute("data-invalid", "true");
      await expect(fraction).not.toHaveAttribute("aria-invalid", "true");
      same(valid, await layoutOf(page, targets), "the share corrected");
      expect(app.errors).toEqual([]);
    });
  });
}

/**
 * Nothing moved or changed its size. The chip of a selection field is the one thing that may get wider: it hugs what is chosen (its text goes from
 * "nothing chosen" to the name of the curve), its place and its height stay.
 */
function same(before: LayoutSnapshot, after: LayoutSnapshot, what: string): void {
  expectNothingMoved(before, after, what, { width: ["curve", "curve1", "curve2", "point", "path"] });
}
