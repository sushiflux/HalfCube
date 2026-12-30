// The template for new drawings from keeping to forgetting, the button that tries a filling again, the card of a dimension whose place a section does not show
// any more, and that nothing moves at the hints and cards of the fourth stage in any language at the two narrow window sizes.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import {
  click,
  documentOf,
  drawingOf,
  openDrawing,
  places,
  ready,
  run,
  sectionWithHoleDistance,
  sheetOf,
  topCorners,
  viewOf,
} from "../support/drawing-fourth.ts";
import { expect, test } from "../support/fixtures.ts";
import { boxOn, documentWith } from "../support/inspect.ts";
import { SESSION_KEY } from "../support/manual-shots.ts";
import { openTool } from "../support/tools.ts";

const second = () => documentWith([boxOn("f1", "Brett", [0, 0], [120, 80, 8], { body: "b1" })], [{ id: "b1", name: "Brett", createdBy: "f1" }]);

/** A drawing is made by the button of the model; after one was deleted the workspace of the sheet is left first. */
const newDrawing = async (page: Page) => {
  if ((await page.getByTestId("drawing-button").count()) === 0) {
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
  }
  await page.getByTestId("drawing-button").click();
  await ready(page);
};

test("the template is kept, taken by a new drawing but not by a new sheet of an old one, and forgotten", async ({ app }, info) => {
  test.setTimeout(400_000);
  const { page } = app;
  await openDrawing(app);
  const paperOf = async (index = 0): Promise<[string, boolean, string]> => {
    const sheet = await sheetOf(page, index);
    return [sheet.paper, sheet.landscape, (await drawingOf(page)).way];
  };
  const usual = await paperOf();
  const id = (await drawingOf(page)).id;
  const first = async () => (await sheetOf(page)).id;
  await run(page, "drawing.setPaper", { id, sheet: await first(), paper: "A2", landscape: false });
  await run(page, "drawing.setWay", { id, way: "chain" });
  await ready(page);
  await page.getByTestId("tool-drawingPaper").click();
  await page.getByTestId("sheet-template-keep").click();
  await expect(page.getByTestId("sheet-template-holds")).toContainText("Gemerkt: A2");
  await page.screenshot({ path: info.outputPath("template-kept.png") });
  await page.keyboard.press("Escape");
  await expect.poll(() => app.settings.read("drawing.template")).not.toBeNull();
  const stored = app.settings.read("drawing.template")!;

  // Another sheet of the drawing there is goes by that drawing, not by what was kept in between.
  await run(page, "drawing.setPaper", { id, sheet: await first(), paper: "A4", landscape: true });
  await ready(page);
  await page.getByTestId("sheet-add").click();
  await page.getByTestId("sheet-add-menu").getByRole("menuitem").last().click();
  await expect.poll(async () => (await drawingOf(page)).sheets.length).toBe(2);
  const added = await sheetOf(page, 1);
  expect([added.paper, added.landscape]).not.toEqual(["A2", false]);

  // Forgetting it in this run of the program: the next new drawing is the usual one again.
  await run(page, "drawing.delete", { id });
  await newDrawing(page);
  expect(await paperOf()).toEqual(["A2", false, "chain"]);

  // Another document, in a program started anew with what was stored.
  await app.open("?screen=main&lang=de&theme=praezision&mode=light", { "settings.updateCheck": "manual", "drawing.template": stored }, { [SESSION_KEY]: serializeDocument(second()) });
  await newDrawing(page);
  expect(await paperOf()).toEqual(["A2", false, "chain"]);
  await page.getByTestId("tool-drawingPaper").click();
  await page.getByTestId("sheet-template-forget").click();
  await expect(page.getByTestId("sheet-template-forget")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect.poll(() => app.settings.read("drawing.template")).toBeNull();
  // Forgetting changes nothing of the drawing there is.
  expect(await paperOf()).toEqual(["A2", false, "chain"]);
  await run(page, "drawing.delete", { id: (await drawingOf(page)).id });
  await newDrawing(page);
  const [paper, landscape, way] = await paperOf();
  expect(paper).not.toBe("A2");
  expect([landscape, way]).toEqual([usual[1], usual[2]]);
  expect(app.errors).toEqual([]);
});

/** Makes the worker of the fillings fail until `restore`: the way a filling is given up, without a hook in the program. */
const breakShading = (page: Page) =>
  page.evaluate(() => {
    const Real = window.Worker;
    (window as unknown as { __restoreWorker(): void }).__restoreWorker = () => {
      window.Worker = Real;
    };
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (options?.name === "shade") throw new Error("the test stops the filling");
        super(url, options);
      }
    };
  });
const restoreShading = (page: Page) => page.evaluate(() => (window as unknown as { __restoreWorker(): void }).__restoreWorker());

test("a view that could not be filled says so, and the button tries again", async ({ app }, info) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openDrawing(app);
  await breakShading(page);
  const id = (await viewOf(page, "pictorial"))!.id;
  await page.getByTestId(`sheet-view-${id}`).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-bar-shaded").click();
  await page.keyboard.press("Escape");
  const toggle = page.getByTestId("drawing-notices-toggle");
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  await toggle.click();
  const notices = page.getByTestId("drawing-notices");
  await expect(notices).toContainText("Das Schattieren hat nicht geklappt, darum sind nur die Linien da.");
  await expect(page.getByTestId("drawing-paper").locator("svg image")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("shade-failed.png") });

  // Still failing: the notice comes back and nothing else changes.
  const before = await notices.boundingBox();
  await page.getByTestId("drawing-shade-retry").click();
  await expect(notices).toContainText("Das Schattieren hat nicht geklappt");
  await expect.poll(() => notices.boundingBox()).toEqual(before);

  await restoreShading(page);
  await page.getByTestId("drawing-shade-retry").click();
  await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });
  await expect(page.getByTestId("drawing-shade-retry")).toHaveCount(0);
  await expect(page.getByTestId("drawing-notices-toggle")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("shade-again.png") });
  // The program writes down why the filling broke off.
  expect(app.errors.filter((e) => !e.includes("the test stops the filling"))).toEqual([]);
});

test("a dimension whose place the section does not show any more says so on its card, and comes back", async ({ app }, info) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openDrawing(app);
  const id = (await drawingOf(page)).id;
  const { view, dimension } = await sectionWithHoleDistance(page);
  const choose = async () => {
    await page.getByTestId(`sheet-dimension-${dimension}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-bar")).toBeVisible();
  };

  // Where the section runs now, there is no hole.
  await run(page, "drawing.view.editSection", { id, view, move: { leg: 0, at: -15 } });
  await ready(page);
  // The part is as it was: only the view shows less of it.
  await expect(page.getByTestId("drawing-badge")).toContainText("1 Maß zeigt auf eine Stelle, die hier nicht zu sehen ist");
  await expect(page.getByTestId("drawing-badge")).not.toContainText("Das Teil hat sich geändert");
  await expect(page.getByTestId("drawing-badge")).not.toContainText("verloren");
  await choose();
  const bar = page.getByTestId("sheet-bar");
  await expect(bar).toContainText("Diese Ansicht zeigt die Stelle nicht mehr");
  await expect(bar).toContainText("Das Maß kommt wieder, sobald die Ansicht sie wieder zeigt.");
  await page.screenshot({ path: info.outputPath("not-shown.png") });
  await page.keyboard.press("Escape");
  await page.getByTestId("output-button").click();
  await page.getByTestId("output-format-pdf").click();
  await expect(page.getByTestId("output-notes")).toContainText("fehlt in der Ausgabe, weil die Ansicht seine Stelle nicht mehr zeigt.", { timeout: 90_000 });
  await expect(page.getByTestId("output-notes")).not.toContainText("Kante verloren");
  await page.getByTestId("output-close").click();

  await run(page, "drawing.view.editSection", { id, view, move: { leg: 0, at: 0 } });
  await ready(page);
  await choose();
  await expect(bar).not.toContainText("Diese Ansicht zeigt die Stelle nicht mehr");
  await expect(page.getByTestId("drawing-badge-hidden")).toHaveCount(0);
  expect((await documentOf(page)).drawings![0]!.sheets[0]!.dimensions.map((d) => d.id)).toContain(dimension);
  expect(app.errors).toEqual([]);
});

const LANGS = ["de", "en", "es", "fr", "it", "ru", "pseudo"] as const;
const SIZES = [
  { width: 960, height: 600 },
  { width: 1280, height: 800 },
] as const;

for (const lang of LANGS) {
  for (const size of SIZES) {
    test(`nothing moves at the hints, the cards and the template rows (${lang}, ${size.width})`, async ({ app }, info) => {
      test.setTimeout(300_000);
      const { page } = app;
      await openDrawing(app, { lang: lang as "de", size });
      const boxes = (...ids: string[]) => Promise.all(ids.map((i) => page.getByTestId(i).boundingBox()));
      const whole = async (testId: string) => {
        const part = page.getByTestId(testId);
        await expect(part).toBeVisible();
        const box = (await part.boundingBox())!;
        expect(box.x, `${testId} left`).toBeGreaterThanOrEqual(0);
        expect(box.y, `${testId} top`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${testId} right`).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height, `${testId} bottom`).toBeLessThanOrEqual(size.height);
        expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth), `${testId} cut`).toBeLessThanOrEqual(1);
      };
      const tool = async (name: string) => {
        await openTool(page, "marks", "drawingByHand");
        await page.getByTestId(`drawing-hand-${name}`).click();
        await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
      };

      await tool("pitch");
      await whole("drawing-hand-hint");
      const dots = await places(page, "sheet-coordinate-hole");
      const still = await boxes("drawing-hand-count", "drawing-hand-done");
      for (const i of [0, 1, 2, dots.length - 1]) await click(page, dots[i]!);
      await expect(page.getByTestId("drawing-hand-refusal")).toBeVisible();
      await whole("drawing-hand-refusal");
      await whole("drawing-hand-hint");
      expect(await boxes("drawing-hand-count", "drawing-hand-done")).toEqual(still);
      await page.screenshot({ path: info.outputPath(`pitch-${lang}-${size.width}.png`) });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await tool("ordinate");
      const view = await topCorners(page);
      await click(page, { x: view.left, y: view.bottom });
      await whole("drawing-hand-hint");
      const hint = await boxes("drawing-hand-table", "drawing-hand-replace", "drawing-hand-done", "drawing-hand-hint");
      for (const dot of await places(page, "sheet-coordinate-hole")) await click(page, dot);
      expect(await boxes("drawing-hand-table", "drawing-hand-replace", "drawing-hand-done", "drawing-hand-hint")).toEqual(hint);
      await page.screenshot({ path: info.outputPath(`ordinate-${lang}-${size.width}.png`) });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      // With a table of changes the paper window holds its most rows and scrolls in the small window.
      await run(page, "drawing.revision.add", { id: (await drawingOf(page)).id, mark: "A", text: "M6" });
      await ready(page);
      await openTool(page, "sheet", "drawingPaper");
      // No bar of the window is squeezed away.
      for (const bar of await page.getByTestId("drawing-paper-menu").getByRole("radiogroup").all()) expect((await bar.boundingBox())!.height).toBeGreaterThanOrEqual(24);
      await page.getByTestId("sheet-template-keep").scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`paper-before-${lang}-${size.width}.png`) });
      const keep = await boxes("sheet-template-keep");
      await page.getByTestId("sheet-template-keep").click();
      await expect(page.getByTestId("sheet-template-holds")).toBeVisible();
      expect(await boxes("sheet-template-keep")).toEqual(keep);
      // The window scrolls where it is taller than the screen.
      await page.getByTestId("sheet-template-forget").scrollIntoViewIfNeeded();
      await whole("sheet-template-forget");
      await page.screenshot({ path: info.outputPath(`paper-${lang}-${size.width}.png`) });
      await page.keyboard.press("Escape");

      const { view: section } = await sectionWithHoleDistance(page);
      await run(page, "drawing.view.editSection", { id: (await drawingOf(page)).id, view: section, move: { leg: 0, at: -15 } });
      await ready(page);
      await whole("drawing-badge-hidden");
      await whole("drawing-badge");
      // Two rows at the most, beside whatever else the sheet has to say.
      expect((await page.getByTestId("drawing-badge").boundingBox())!.height).toBeLessThanOrEqual(64);
      await page.screenshot({ path: info.outputPath(`hidden-${lang}-${size.width}.png`) });
      expect(app.errors).toEqual([]);
    });
  }
}
