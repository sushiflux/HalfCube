// The fields of the table of changes, and the other fields of a sheet that are confirmed with Enter: what is typed stays, the focus stays where it is, undo and redo are
// the document's unless something typed is still to be applied, and after a deleted row the focus goes on. And the arrow keys walk along the slanted faces when a view
// straight at one is wanted.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { slantedBlock } from "../support/drawing-block.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const bracket = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "bracket.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } };
}
const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot());
const rowsOf = async (page: Page) => (await documentOf(page)).drawings![0]!.revisions ?? [];
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};

test("the fields of the table of changes and of a dimension keep the focus and what is typed", async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), bracket, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1280, height: 800 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);

  // ---------------------------------------------------------------- a dimension: Enter keeps the focus, an undo shows in the field
  const first = (await documentOf(page)).drawings![0]!.sheets[0]!.dimensions.find((d) => d.kind === "distance")!;
  const after = async () => (await documentOf(page)).drawings![0]!.sheets[0]!.dimensions.find((d) => d.id === first.id)!.after;
  await page.getByTestId(`sheet-dimension-${first.id}`).focus();
  await page.keyboard.press("Enter");
  const addition = page.getByTestId("sheet-bar-after");
  await addition.fill("tief");
  await addition.press("Enter");
  await expect.poll(after).toBe("tief");
  await expect(addition).toBeFocused();
  await expect(addition).toHaveValue("tief");
  // Nothing is typed since: the keys are the document's.
  await page.keyboard.press("Control+z");
  await expect.poll(after).toBeUndefined();
  await expect(addition).toHaveValue("");
  await page.keyboard.press("Control+y");
  await expect.poll(after).toBe("tief");
  await expect(addition).toHaveValue("tief");
  // Something is typed and not applied: the keys are the field's own.
  await page.keyboard.press("End");
  await page.keyboard.type("er");
  await page.keyboard.press("Control+z");
  await expect(addition).not.toHaveValue("tiefer");
  expect(await after()).toBe("tief");
  await addition.fill("tief");
  await expect(addition).toBeFocused();
  // With nothing left to apply Esc closes the card although the field has the focus.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sheet-bar")).toHaveCount(0);

  // ---------------------------------------------------------------- three rows of the table
  await page.getByTestId("tool-drawingPaper").click();
  await page.getByTestId("sheet-paper-stamp").check();
  if ((await page.getByTestId("drawing-paper-menu").count()) > 0) await page.keyboard.press("Escape");
  await ready(page);
  await page.getByTestId("sheet-field-revision").focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-revision-table").click();
  // Before the first row too it stands wholly on the screen.
  await expect(page.getByTestId("sheet-revisions")).toBeInViewport({ ratio: 1 });
  const rows = page.getByTestId("sheet-revision-row");
  const added = page.getByTestId("sheet-revision-new-text");
  for (const [i, text] of ["erste", "zweite", "dritte"].entries()) {
    await added.fill(text);
    await added.press("Enter");
    await expect(rows).toHaveCount(i + 1);
    await ready(page);
  }
  // The focus is still in the empty field for a new row: the keys take the last row away and bring it back.
  await expect(added).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("Control+y");
  await expect(rows).toHaveCount(3);
  const field = (row: number, column: "mark" | "text" | "date" | "name") => rows.nth(row).getByTestId(`sheet-revision-${column}`);

  // ---------------------------------------------------------------- Tab and typing on at once: both are kept
  await field(0, "mark").fill("X");
  await page.keyboard.press("Tab");
  await page.keyboard.type("neu gefasst");
  await expect(field(0, "text")).toBeFocused();
  await expect(field(0, "text")).toHaveValue("neu gefasst");
  await expect(field(0, "mark")).toHaveValue("X");
  await page.keyboard.press("Tab");
  await expect.poll(async () => (await rowsOf(page))[0]).toMatchObject({ mark: "X", text: "neu gefasst" });
  await expect(field(0, "date")).toBeFocused();

  // ---------------------------------------------------------------- Enter keeps the focus
  await field(0, "name").fill("Kim");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await rowsOf(page))[0]!.name).toBe("Kim");
  await expect(field(0, "name")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" Berg");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await rowsOf(page))[0]!.name).toBe("Kim Berg");
  await expect(field(0, "name")).toBeFocused();

  // ---------------------------------------------------------------- undo and redo: the document's, unless something typed is still to be applied
  const name = async () => (await rowsOf(page))[0]!.name;
  await page.keyboard.press("Control+z");
  await expect.poll(name).toBe("Kim");
  await expect(field(0, "name")).toHaveValue("Kim");
  await expect(field(0, "name")).toBeFocused();
  await page.keyboard.press("Control+y");
  await expect.poll(name).toBe("Kim Berg");
  await page.keyboard.press("Control+z");
  await expect.poll(name).toBe("Kim");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(name).toBe("Kim Berg");
  await expect(field(0, "name")).toHaveValue("Kim Berg");
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await page.keyboard.press("Control+z");
  await expect(field(0, "name")).toHaveValue("Kim Berg");
  expect(await name()).toBe("Kim Berg");

  // ---------------------------------------------------------------- a deleted row: the focus goes on, and nothing typed in it stays behind
  const remove = (row: number) => rows.nth(row).getByTestId("sheet-revision-delete");
  await field(0, "mark").fill("");
  await expect(field(0, "mark")).toHaveAttribute("aria-invalid", "true");
  await remove(0).click();
  await expect(rows).toHaveCount(2);
  await expect(field(0, "text")).toHaveValue("zweite");
  await expect(field(0, "mark")).toHaveValue((await rowsOf(page))[0]!.mark);
  await expect(field(1, "text")).toHaveValue("dritte");
  // To the row that moved up.
  await expect(remove(0)).toBeFocused();
  await ready(page);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(3);
  await expect(field(0, "text")).toHaveValue("neu gefasst");
  await expect(field(0, "mark")).toHaveValue("X");
  await ready(page);
  // The last row: to the one before.
  await remove(2).focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(2);
  await expect(remove(1)).toBeFocused();
  await ready(page);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(remove(0)).toBeFocused();
  await ready(page);
  // The only row: to the button that adds one.
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("sheet-revision-add")).toBeFocused();
  await ready(page);
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(1);
  await ready(page);

  // ---------------------------------------------------------------- opened at the field of the state, the window stays the table when its last row goes
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sheet-revisions")).toHaveCount(0);
  await page.getByTestId("sheet-field-revision").focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await remove(0).click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("sheet-revision-add")).toBeFocused();
});

test("the arrow keys walk along the slanted faces, there and back", async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), slantedBlock(), 2, { lang: "en", mode: "dark", scale: 1, size: { width: 1280, height: 760 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  await page.getByTestId("tool-drawingViews").click();
  await page.getByTestId("drawing-views-slanted").click();
  await expect(page.getByTestId("sheet-view-tool-area")).toBeFocused();
  const under = page.getByTestId("sheet-view-area");
  const shown = async (): Promise<string> => {
    await expect(under).toBeAttached();
    return (await under.getAttribute("d"))!;
  };
  await page.keyboard.press("ArrowRight");
  const one = await shown();
  await page.keyboard.press("ArrowRight");
  await expect(under).not.toHaveAttribute("d", one);
  const two = await shown();
  await page.keyboard.press("ArrowLeft");
  await expect(under).toHaveAttribute("d", one);
  await page.keyboard.press("ArrowDown");
  await expect(under).toHaveAttribute("d", two);
  // Enter takes the face, and the new view waits for its place.
  await page.keyboard.press("Enter");
  await expect(under).toHaveCount(0);
  await expect(page.getByTestId("drawing-hint")).toBeVisible();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
  await expect(page.getByTestId("drawing-hint")).toHaveCount(0);
});
