// The dialog "Appearance" and the dialogs of the components (new component, properties, the list of components to choose from), checked the way the
// other dialogs are: "nothing moves" at the narrowest window the program allows (960 px) in German and English, and the real contrast of their text
// and frames in every theme, light and dark. Layout: the dialog, its title, its fields and its buttons stay where they are and as large as they are
// while the message, the list and the choice change; every text is shown complete; nothing sticks out of the window. Contrast: getComputedStyle,
// composited over the real backgrounds (4.5:1 for text, 3:1 for the parts of the interface; the High-contrast theme must reach 7:1 and 4.5:1).
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { box, bodyShown, clickWorld, must, openMain, snapshot } from "../support/block4.ts";
import { setFilters } from "../support/block5.ts";
import { readContrast, type ContrastResult, type ContrastTarget } from "../support/contrast.ts";
import { expectNoHorizontalOverflow, expectNotTruncated, expectNothingMoved, settleMotion, snapshot as layoutOf, type Targets } from "../support/layout.ts";
import { openTool } from "../support/materials.ts";
import { frameAll } from "../support/mouse-ways.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

const LANGS = ["de", "en"] as const;
const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

/** A plate and a component beside it, in a document that shows its bodies. */
async function scene(page: Page): Promise<{ body: string; component: string }> {
  const plate = await box(page, { w: 40, d: 25, h: 10, x: 0, y: 0 });
  await bodyShown(page, plate.body);
  await must(page, "component.create", { name: "Rahmen", parent: "root" });
  const component = (await snapshot(page)).components.find((c) => c.name === "Rahmen")!.id;
  return { body: plate.body, component };
}

/** The plate is selected by a click on it in the view (the selection of the view, which the dialog's field "Target" can clear). */
async function selectBodyInView(page: Page): Promise<void> {
  await setFilters(page, ["body"]);
  await frameAll(page, [[8, 5, 10], [-8, -5, 10]]);
  await clickWorld(page, [8, 5, 10], "body");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSelection(): unknown[] } } }).__halfcube.viewport.getSelection().length)).toBe(1);
}

/** The new-component window has the top component as its parent, so a name that exists there is refused. */
async function parentIsTop(page: Page): Promise<void> {
  await page.getByTestId("new-component-parent").click();
  await page.getByTestId("component-choice-root").click();
  await expect(page.getByTestId("component-list")).toHaveCount(0);
}

/** The window is inside the page and nothing of it sticks out. */
async function expectInside(page: Page, locator: Locator, what: string): Promise<void> {
  const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const rect = (await locator.boundingBox())!;
  expect(rect.x, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(rect.y, `${what}: top edge`).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width, `${what}: right edge inside the window ${view.width}`).toBeLessThanOrEqual(view.width);
  expect(rect.y + rect.height, `${what}: bottom edge inside the window ${view.height}`).toBeLessThanOrEqual(view.height);
}

for (const lang of LANGS) {
  test.describe(`nothing moves in the appearance and component dialogs (${lang}, ${NARROWEST_WIDTH} px)`, () => {
    test("appearance of a body: the choice is cleared, a search finds nothing, an entry is chosen; the dialog, its fields and its buttons stay", async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH), "the window is as narrow as the program allows").toBeLessThanOrEqual(NARROWEST_WIDTH);
      await scene(page);
      await selectBodyInView(page);
      await openTool(page, "appearance");
      const dialog = page.getByTestId("appearance-dialog");
      await expect(dialog).toBeVisible();
      const targets: Targets = {
        dialog,
        title: dialog.locator("h2"),
        target: page.getByTestId("appearance-target"),
        search: page.getByTestId("appearance-search"),
        list: page.getByTestId("appearance-list-block"),
        ok: page.getByTestId("appearance-ok"),
        cancel: page.getByTestId("appearance-cancel"),
        close: page.getByTestId("appearance-close"),
      };
      await expectInside(page, dialog, "the dialog");
      const first = await layoutOf(page, targets);
      // The box of a chosen name is as wide as its text (as in every dialog's pick field): its position and height are compared, not its width.
      const same = (after: Awaited<ReturnType<typeof layoutOf>>, what: string) => expectNothingMoved(first, after, what, { width: ["target"] });

      // Nothing is selected any more: the hint in the footer comes.
      await page.getByTestId("appearance-target-clear").click();
      await expect(page.getByTestId("appearance-hint")).not.toHaveText("");
      same(await layoutOf(page, targets), "no target: the hint comes");
      await expectNotTruncated(page.getByTestId("appearance-hint"), "the hint of the dialog");

      // A search that finds nothing: the list says so.
      await page.getByTestId("appearance-search").pressSequentially("qqqqzzzz");
      await expect(page.getByTestId("appearance-empty")).toBeVisible();
      same(await layoutOf(page, targets), "a search without a hit");
      await expectNotTruncated(page.getByTestId("appearance-empty"), "the line of the empty list");

      // The search is cleared and an entry chosen.
      await page.getByTestId("appearance-search").fill("");
      await page.getByTestId("appearance-row-lib:plasticblue").click();
      await expect(page.getByTestId("appearance-row-lib:plasticblue")).toHaveAttribute("aria-selected", "true");
      same(await layoutOf(page, targets), "an entry is chosen");
      await expectNotTruncated(page.getByTestId("appearance-detail"), "the detail line under the list");
      await expectInside(page, dialog, "the dialog at the end");
      await expectNoHorizontalOverflow(page, "the appearance dialog");
      expect(app.errors).toEqual([]);
    });

    test("appearance of a face: the hint for faces is said, the target field names the one face; nothing moves when the entry changes", async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH)).toBeLessThanOrEqual(NARROWEST_WIDTH);
      await scene(page);
      await setFilters(page, ["face"]);
      await frameAll(page, [[8, 5, 10], [-8, -5, 10]]);
      await clickWorld(page, [8, 5, 10], "face");
      await openTool(page, "appearance");
      const dialog = page.getByTestId("appearance-dialog");
      await expect(dialog).toBeVisible();
      const targets: Targets = { dialog, title: dialog.locator("h2"), target: page.getByTestId("appearance-target"), search: page.getByTestId("appearance-search"), list: page.getByTestId("appearance-list-block"), ok: page.getByTestId("appearance-ok"), cancel: page.getByTestId("appearance-cancel") };
      await expect(page.getByTestId("appearance-hint")).not.toHaveText("");
      const first = await layoutOf(page, targets);
      await expectNotTruncated(page.getByTestId("appearance-hint"), "the hint for faces");
      await expectNotTruncated(page.getByTestId("appearance-target"), "the field that names the face");
      for (const key of ["plasticblue", "plasticgrey"]) {
        await page.getByTestId(`appearance-row-lib:${key}`).click();
        expectNothingMoved(first, await layoutOf(page, targets), `entry ${key}`);
      }
      await expectNoHorizontalOverflow(page, "the appearance dialog for a face");
      expect(app.errors).toEqual([]);
    });

    test("new component: no name, a name that exists, a long name, the list of parents; the window, its fields and its buttons stay, the message is whole", async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH)).toBeLessThanOrEqual(NARROWEST_WIDTH);
      await scene(page);
      await page.getByTestId("tool-newComponent").click();
      const window = page.getByTestId("new-component-window");
      await expect(window).toBeVisible();
      const targets: Targets = {
        window,
        title: window.locator("h2"),
        name: page.getByTestId("new-component-name"),
        message: page.getByTestId("new-component-message"),
        parent: page.getByTestId("new-component-parent"),
        create: page.getByTestId("new-component-create"),
        cancel: page.getByTestId("new-component-cancel"),
      };
      await expectInside(page, window, "the window");
      await parentIsTop(page);
      await page.getByTestId("new-component-name").fill("");
      await page.getByTestId("new-component-name").pressSequentially("Rahmen");
      // The message stands there before any blur or click.
      await expect(page.getByTestId("new-component-message")).not.toHaveText("");
      const taken = await layoutOf(page, targets);
      await expectNotTruncated(page.getByTestId("new-component-message"), "the message of a name that exists");

      // A name of 54 characters is allowed (the limit is 64) and needs no message; one of 123 is too long and says so, completely and in its own line.
      await page.getByTestId("new-component-name").fill("Ein langer Name einer Baugruppe mit vielen Wörtern drin");
      await expect(page.getByTestId("new-component-message")).toHaveText("");
      expectNothingMoved(taken, await layoutOf(page, targets), "a long name that is allowed", { all: ["message"] });
      await page.getByTestId("new-component-name").fill("Ein sehr langer Name einer Baugruppe mit vielen Wörtern darin, der über die ganze Breite des Fensters hinausgeht und weiter");
      await expect(page.getByTestId("new-component-message")).not.toHaveText("");
      await expectNotTruncated(page.getByTestId("new-component-message"), "the message of a name that is too long");
      const long = await layoutOf(page, targets);
      expectNothingMoved(taken, long, "a name that is too long", { all: ["message"] });
      await page.getByTestId("new-component-name").fill("");
      expectNothingMoved(taken, await layoutOf(page, targets), "the name is empty again", { all: ["message"] });

      await page.getByTestId("new-component-parent").click();
      const list = page.getByTestId("component-list");
      await expect(list).toBeVisible();
      await expectInside(page, list, "the list of parents");
      await expectNotTruncated(list, "the list of parents");
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
      await expectInside(page, window, "the window at the end");
      await expectNoHorizontalOverflow(page, "the new-component window");
      expect(app.errors).toEqual([]);
    });

    test("properties of a component: the colours are chosen; the window, its content line and its buttons stay", async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      expect(await app.setWidth(NARROWEST_WIDTH)).toBeLessThanOrEqual(NARROWEST_WIDTH);
      const { component } = await scene(page);
      await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
      await page.getByTestId("component-menu-properties").click();
      const panel = page.getByTestId("component-properties");
      await expect(panel).toBeVisible();
      const targets: Targets = { panel, content: page.getByTestId("component-content"), apply: page.getByTestId("component-properties-apply"), cancel: page.getByTestId("component-properties-cancel") };
      const first = await layoutOf(page, targets);
      await expectNotTruncated(page.getByTestId("component-content"), "the content line");
      for (const colour of ["3", "5", "auto"]) {
        await page.getByTestId(`component-color-${colour}`).click();
        expectNothingMoved(first, await layoutOf(page, targets), `colour ${colour}`);
      }
      await expectNoHorizontalOverflow(page, "the properties of a component");
      expect(app.errors).toEqual([]);
    });
  });
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the appearance dialog and the component dialogs: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, "en", `&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const ui = theme === "kontrast" ? 4.5 : 3;
      const results: ContrastResult[] = [];
      // The dialogs fade in: the colours are read once nothing is moving or fading any more.
      const measure = async (targets: ContrastTarget[]) => {
        await settleMotion(page);
        results.push(...(await readContrast(page, targets)));
      };
      const { component } = await scene(page);

      // The appearance dialog: the title, the typed search, the entries (one chosen), the detail, the hint and the buttons.
      await selectBodyInView(page);
      await openTool(page, "appearance");
      await expect(page.getByTestId("appearance-dialog")).toBeVisible();
      await page.getByTestId("appearance-search").fill("plastic");
      await page.getByTestId("appearance-row-lib:plasticblue").click();
      await page.mouse.move(2, 2);
      await measure([
        { name: "appearance: the title", selector: "[data-testid='appearance-dialog'] h2", need: text },
        { name: "appearance: the typed search", selector: "[data-testid='appearance-search']", need: text },
        { name: "appearance: the frame of the search", selector: "[data-testid='appearance-search']", border: true, need: ui },
        { name: "appearance: the chosen entry", selector: "[data-testid='appearance-row-lib:plasticblue']", need: text },
        { name: "appearance: another entry", selector: "[data-testid='appearance-row-lib:plasticgrey']", need: text },
        { name: "appearance: the detail line", selector: "[data-testid='appearance-detail']", need: text },
        { name: "appearance: the button OK", selector: "[data-testid='appearance-ok']", need: text },
        { name: "appearance: the button Cancel", selector: "[data-testid='appearance-cancel']", need: text },
      ]);
      await page.getByTestId("appearance-target-clear").click();
      await expect(page.getByTestId("appearance-hint")).not.toHaveText("");
      await measure([{ name: "appearance: the hint without a target", selector: "[data-testid='appearance-hint']", need: text }]);
      await page.getByTestId("appearance-search").fill("qqqqzzzz");
      await expect(page.getByTestId("appearance-empty")).toBeVisible();
      await measure([{ name: "appearance: the line of an empty list", selector: "[data-testid='appearance-empty']", need: text }]);
      await page.getByTestId("appearance-cancel").click();
      await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);

      // The new-component window with the message of a name that exists, and the list of parents.
      await page.getByTestId("tool-newComponent").click();
      await expect(page.getByTestId("new-component-window")).toBeVisible();
      await parentIsTop(page);
      await page.getByTestId("new-component-name").fill("");
      await page.getByTestId("new-component-name").pressSequentially("Rahmen");
      await expect(page.getByTestId("new-component-message")).not.toHaveText("");
      await page.mouse.move(2, 2);
      await measure([
        { name: "new component: the title", selector: "[data-testid='new-component-window'] h2", need: text },
        { name: "new component: the message of a name that exists", selector: "[data-testid='new-component-message']", need: text },
        { name: "new component: the typed name", selector: "[data-testid='new-component-name']", need: text },
        { name: "new component: the frame of a wrong name", selector: "[data-testid='new-component-name']", border: true, need: ui },
        { name: "new component: the choice of the parent", selector: "[data-testid='new-component-parent']", need: text },
        { name: "new component: the button Cancel", selector: "[data-testid='new-component-cancel']", need: text },
      ]);
      await page.getByTestId("new-component-name").fill("Neu");
      await expect(page.getByTestId("new-component-create")).toBeEnabled();
      await measure([{ name: "new component: the button Create (enabled)", selector: "[data-testid='new-component-create']", need: text }]);
      await page.getByTestId("new-component-parent").click();
      await expect(page.getByTestId("component-list")).toBeVisible();
      await page.mouse.move(2, 2);
      await measure([{ name: "component list: an entry", selector: `[data-testid='component-choice-${component}']`, need: text }]);
      await page.keyboard.press("Escape");
      await page.getByTestId("new-component-cancel").click();
      await expect(page.getByTestId("new-component-window")).toHaveCount(0);

      // The properties of a component.
      await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
      await page.getByTestId("component-menu-properties").click();
      await expect(page.getByTestId("component-properties")).toBeVisible();
      await page.mouse.move(2, 2);
      await measure([
        { name: "properties: the content line", selector: "[data-testid='component-content']", need: text },
        { name: "properties: the button Apply", selector: "[data-testid='component-properties-apply']", need: text },
        { name: "properties: the button Cancel", selector: "[data-testid='component-properties-cancel']", need: text },
      ]);

      const failed = results.filter((r) => !r.reportOnly && r.ratio < r.need);
      test.info().annotations.push({ type: "pairs", description: results.map((r) => `${r.name}: ${r.ratio.toFixed(2)} (need ${r.need}) ${r.foreground} on ${r.background}`).join("\n") });
      expect(
        failed.map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`),
        `the pairs below their ratio in ${theme} ${mode}`,
      ).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
