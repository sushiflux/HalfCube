// the parameter dialog ("Change parameters") in the real program (native engine, protocol 9). What is checked:
// the dialog opens from "Sketch > Modify", from "Body > Modify" and by the address (parameters=1); a parameter is made, used as the
// formula of a dimension and changed, and the body follows in ONE undo step; renaming changes the formula; deleting a parameter that is used is refused
// with a message; the comment and the favourite (the star) stay after Save and Open; the dimension d0 and the distance of the extrusion are model parameters that can
// be changed; with a sketch open the model values are only shown. The messages come before any blur (typed with pressSequentially), in German and English,
// and nothing moves, also at the narrowest window width. The table is one flat list: the filter bar (All | Favourites | User | Model) and the search field narrow it, a click chooses a row for Copy and Delete (a copy gets a free name, a used parameter is not deleted).
import { existsSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, fileMenu, readDocument, test } from "../support/files.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";
import { command, openMain, openSketch, settled } from "../support/sketch-drive.ts";
import { bodyVolume, lineBetween, readSketch, type Lang } from "../support/sketch-modify.ts";

const dialog = (page: Page) => page.getByTestId("parameters-dialog");
const message = (page: Page) => page.getByTestId("param-message");
const tableRows = (page: Page) => page.locator('[data-testid^="param-row-"]');

/** Chooses a row with a click on its value, which holds no field. */
const chooseRow = (page: Page, id: string) => page.getByTestId(`param-row-${id}`).locator("td").nth(3).click();

/** A sketch with a 40 x 25 rectangle, both sizes dimensioned (d0 = 40, d1 = 25), finished and extruded by 10 mm: a body of 10000 mm³. */
async function plate(page: Page, distance = "10"): Promise<void> {
  await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 25 } });
  const s = await readSketch(page);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [40, 0])], value: "40 mm" });
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [0, 25])], value: "25 mm" });
  await page.getByTestId("finish-sketch-palette").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
  await extrudeWithDialog(page, distance);
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(10000, 0);
}

/** Opens the dialog from the group "Modify" of the body tab (no sketch open). */
async function openFromBody(page: Page): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId("toolmenu-parameters").click();
  await expect(dialog(page)).toBeVisible();
}

/** Opens the dialog from the group "Modify" of the sketch tab. */
async function openFromSketch(page: Page): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId("toolmenu-sketch-parameters").click();
  await expect(dialog(page)).toBeVisible();
}

async function closeDialog(page: Page): Promise<void> {
  await page.getByTestId("param-close").click();
  await expect(dialog(page)).toHaveCount(0);
}

/** Makes a user parameter in the dialog the way the user does: "New parameter", name, expression, "Create". Returns its id. */
async function addParameter(page: Page, name: string, expression: string): Promise<string> {
  await page.getByTestId("param-add").click();
  await page.getByTestId("param-new-name").fill(name);
  await page.getByTestId("param-new-expression").fill(expression);
  await expect(page.getByTestId("param-create")).toBeEnabled();
  await page.getByTestId("param-create").click();
  await expect(page.getByTestId("param-new")).toHaveCount(0);
  return parameterId(page, name);
}

/** The id of a user parameter by its name, from the name fields of the table. */
async function parameterId(page: Page, name: string): Promise<string> {
  await expect
    .poll(() => page.evaluate((n) => Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).some((i) => i.value === n), name), { message: `the table has a parameter ${name}` })
    .toBe(true);
  return page.evaluate((n) => {
    const field = Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).find((i) => i.value === n)!;
    return field.getAttribute("data-testid")!.slice("param-name-".length);
  }, name);
}

/** The expression field of a model value by the step and field it belongs to ("Sketch1 › d0"). */
const modelExpression = (page: Page, owner: RegExp) => page.getByRole("textbox", { name: owner });

/** Types a text into a field of the table and confirms it with Enter. */
async function enter(page: Page, testId: string, text: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.fill(text);
  await field.press("Enter");
}

test("the dialog opens from Sketch > Modify and from Body > Modify, and shows one table with the filter bar; with a sketch open the model values are only shown", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 25 } });
  const s = await readSketch(page);
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [40, 0])], value: "40 mm" });
  await openFromSketch(page);
  await expect(page.getByTestId("param-filter-all")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("param-col-expression")).toBeVisible();
  // The sketch owns its values until it is finished: the field is read-only and the message line says so.
  await expect(message(page)).toHaveAttribute("data-kind", "sketch-open");
  const d0 = modelExpression(page, /^Expression of .* › d0$/);
  await expect(d0).toHaveAttribute("aria-readonly", "true");
  await expect(d0).toHaveValue("40 mm");
  // A user parameter can be made while the sketch is open.
  await addParameter(page, "gap", "3");
  await closeDialog(page);
  await page.getByTestId("finish-sketch-palette").click();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
  await openFromBody(page);
  await expect(message(page)).not.toHaveAttribute("data-kind", "sketch-open");
  await expect(modelExpression(page, /^Expression of .* › d0$/)).not.toHaveAttribute("aria-readonly", "true");
  await closeDialog(page);
  expect(app.errors).toEqual([]);
});

test("the dialog opens by the address (parameters=1) and closes with its button and with Esc", async ({ app }) => {
  const { page } = app;
  await openMain(app, "lang=en&parameters=1");
  await expect(dialog(page)).toBeVisible({ timeout: 30_000 });
  await closeDialog(page);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await openFromSketch(page);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("a parameter used as the formula of a dimension: changing it moves the body, ONE undo step; renaming changes the formula; deleting it is refused", async ({ app }) => {
  const { page } = app;
  await openSketch(app);
  await plate(page);
  await openFromBody(page);
  const id = await addParameter(page, "w", "45");
  await expect(page.getByTestId(`param-value-${id}`)).toContainText("45");
  // d0 becomes the formula w: the plate is 45 mm wide.
  const d0 = modelExpression(page, /^Expression of .* › d0$/);
  await d0.fill("w");
  await d0.press("Enter");
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(45 * 25 * 10, 0);
  await expect(d0).toHaveValue("w");
  // The parameter changes: the body follows, in one undo step.
  await enter(page, `param-expression-${id}`, "30 mm");
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(30 * 25 * 10, 0);
  // The window leaves the rest of the program usable: one undo step takes the change of the parameter back while it is open.
  await page.getByTestId("undo").click();
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(45 * 25 * 10, 0);

  // Renaming changes the formula that uses it.
  await enter(page, `param-name-${id}`, "width");
  await expect(modelExpression(page, /^Expression of .* › d0$/)).toHaveValue("width");
  expect(await bodyVolume(page)).toBeCloseTo(45 * 25 * 10, 0);

  // Deleting a parameter that a formula uses is refused with a message; the parameter stays. The row is chosen first.
  await chooseRow(page, id);
  await page.getByTestId("param-delete").click();
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  await expect(message(page)).toContainText("Cannot delete");
  await expect(message(page)).toContainText("width");
  await expect(message(page).getByRole("button")).toHaveCount(1);
  await expect(page.getByTestId(`param-row-${id}`)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("the distance of the extrusion (a formula on a parameter) and the dimension d1 are model parameters that can be changed, one undo step each", async ({ app }) => {
  const { page } = app;
  await openSketch(app);
  await command(page, "parameter.add", { name: "h", value: "10 mm" });
  await plate(page, "h");
  await openFromBody(page);
  await expect(page.getByTestId("param-filter-model")).toBeVisible();
  const distance = modelExpression(page, /^Expression of Extrude1/);
  await expect(distance).toHaveValue("h");
  await distance.fill("20 mm");
  await distance.press("Enter");
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(40 * 25 * 20, 0);
  const d1 = modelExpression(page, /^Expression of .* › d1$/);
  await expect(d1).toHaveValue("25 mm");
  await d1.fill("10 mm");
  await d1.press("Enter");
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(40 * 10 * 20, 0);
  // One undo step per value.
  await closeDialog(page);
  await page.getByTestId("undo").click();
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(40 * 25 * 20, 0);
  await page.getByTestId("undo").click();
  await expect.poll(() => bodyVolume(page), { timeout: 30_000 }).toBeCloseTo(40 * 25 * 10, 0);
  expect(app.errors).toEqual([]);
});

for (const lang of ["de", "en"] as const satisfies readonly Lang[]) {
  const w = {
    badName: lang === "de" ? "„1w“ ist kein gültiger Name" : "\"1w\" is not a valid name",
    head: lang === "de" ? "Ausdruck nicht lesbar" : "Expression cannot be read",
    filter: lang === "de" ? "Benutzer" : "User",
  };

  test(`a wrong name and a wrong expression are named while typed, before any blur, and nothing moves (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    await openFromSketch(page);
    await expect(page.getByTestId("param-filter-user")).toContainText(w.filter);
    const id = await addParameter(page, "w", "45");
    const targets = { table: page.getByRole("table"), message: message(page), close: page.getByTestId("param-close"), filters: page.getByTestId("param-filter-user") };
    // A wrong name for a new parameter.
    await page.getByTestId("param-add").click();
    await page.getByTestId("param-new-name").pressSequentially("1");
    await page.getByTestId("param-new-name").pressSequentially("w");
    await expect(message(page)).toHaveAttribute("data-kind", "error");
    await expect(page.getByTestId("param-message-text")).toContainText(w.badName);
    await expect(page.getByTestId("param-create")).toBeDisabled();
    await expectNotTruncated(page.getByTestId("param-message-text"), "the message of the name");
    await page.getByTestId("param-cancel-new").click();

    // The expression of the parameter: valid first, then wrong.
    const field = page.getByTestId(`param-expression-${id}`);
    await field.click();
    await field.fill("4");
    await field.pressSequentially("0");
    await expect(message(page)).not.toHaveAttribute("data-kind", "error");
    const calm = await snapshot(page, targets);
    await field.pressSequentially("+");
    await expect(message(page)).toHaveAttribute("data-kind", "error");
    await expect(page.getByTestId("param-message-text")).not.toHaveText("");
    expect(await message(page).innerText()).toContain(w.head);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    expectNothingMoved(calm, await snapshot(page, targets), `parameters ${lang}: while the message is shown`);
    // Esc takes the typed text back; the dialog stays.
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeVisible();
    await expect(field).toHaveValue("45 mm");
    expect(app.errors).toEqual([]);
  });

  test(`nothing moves when the message of the dialog comes and goes, at the narrowest window width (${lang})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, `lang=${lang}`);
    await app.setWidth(NARROWEST_WIDTH);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await settled(page);
    await openFromSketch(page);
    const id = await addParameter(page, "w", "45");
    const targets = { table: page.getByRole("table"), message: message(page), close: page.getByTestId("param-close") };
    const field = page.getByTestId(`param-expression-${id}`);
    await field.click();
    await field.fill("40");
    const calm = await snapshot(page, targets);
    await field.pressSequentially("+");
    await expect(message(page)).toHaveAttribute("data-kind", "error");
    expectNothingMoved(calm, await snapshot(page, targets), `parameters ${lang}: narrow window, while the message is shown`);
    await field.fill("40");
    await expect(message(page)).not.toHaveAttribute("data-kind", "error");
    expectNothingMoved(calm, await snapshot(page, targets), `parameters ${lang}: narrow window, after the message is gone`);
    expect(app.errors).toEqual([]);
  });
}

test("the comment and the favourite of a parameter stay after Save, New and Open", async ({ app, files }) => {
  const { page } = app;
  await openSketch(app);
  await plate(page);
  await openFromBody(page);
  const id = await addParameter(page, "w", "45");
  await page.getByTestId("param-tab-comment").click();
  await enter(page, `param-comment-${id}`, "Width of the plate");
  await page.getByTestId(`param-favorite-${id}`).click();
  await expect(page.getByTestId(`param-favorite-${id}`)).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("param-filter-favorite").click();
  await expect(tableRows(page)).toHaveCount(1);
  await closeDialog(page);

  const target = files.path("parameters.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect.poll(() => existsSync(target), { timeout: 20_000 }).toBe(true);
  await fileMenu(page, "new");
  await expect.poll(async () => (await readDocument(page)).timeline, { timeout: 20_000 }).toEqual([]);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect.poll(async () => (await readDocument(page)).timeline.length, { timeout: 30_000 }).toBe(2);

  await openFromBody(page);
  await page.getByTestId("param-filter-favorite").click();
  await expect(tableRows(page)).toHaveCount(1);
  const again = await parameterId(page, "w");
  await chooseRow(page, again);
  await page.getByTestId("param-tab-comment").click();
  await expect(page.getByTestId(`param-comment-${again}`)).toHaveValue("Width of the plate");
  await expect(page.getByTestId(`param-favorite-${again}`)).toHaveAttribute("aria-pressed", "true");
  expect(app.errors).toEqual([]);
});

test("the filter bar and the search narrow the one table; a click chooses a row for Copy and Delete; a copy gets a free name; the star makes a favourite", async ({ app }) => {
  const { page } = app;
  await openSketch(app);
  await plate(page);
  await openFromBody(page);
  const wall = await addParameter(page, "wall", "45");
  const gap = await addParameter(page, "gap", "10");
  const rows = tableRows(page);
  // One flat table: the two user parameters, then the dimensions d0 and d1. The plain distance "10" of the extrusion is no model value (only a formula field is one).
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId("param-filter-model")).toContainText("2");
  await expect(page.getByTestId("param-filter-user")).toContainText("2");
  await expect(page.getByTestId("param-filter-favorite")).toContainText("0");
  const targets = { message: message(page), close: page.getByTestId("param-close"), filters: page.getByTestId("param-filter-all"), search: page.getByTestId("param-search") };
  const calm = await snapshot(page, targets);

  // The views.
  await page.getByTestId("param-filter-user").click();
  await expect(rows).toHaveCount(2);
  await page.getByTestId("param-filter-model").click();
  await expect(rows).toHaveCount(2);
  await page.getByTestId("param-filter-favorite").click();
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("param-empty")).toContainText("No favourites yet");
  await page.getByTestId("param-filter-all").click();

  // The search field: a hit, then nothing with the way back.
  await page.getByTestId("param-search").fill("wall");
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId(`param-row-${wall}`)).toBeVisible();
  await page.getByTestId("param-search-clear").click();
  await expect(rows).toHaveCount(4);
  await page.getByTestId("param-search").fill("zzz");
  await expect(rows).toHaveCount(0);
  await expect(page.getByTestId("param-empty")).toContainText('No parameter matches "zzz"');
  await page.getByTestId("param-empty-reset").click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId("param-search")).toHaveValue("");
  // Nothing moved while the views and the search changed.
  expectNothingMoved(calm, await snapshot(page, targets), "parameters: after the views and the search");

  // A parameter just made is the chosen row, so Copy and Delete are open at first.
  await expect(page.getByTestId(`param-row-${gap}`)).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("param-copy")).not.toHaveAttribute("aria-disabled", "true");
  // Copy and Delete wait for a user parameter to be chosen; a model value does not count.
  await page.locator('[data-testid^="param-row-dimension:"]').first().locator("td").nth(3).click();
  await expect(page.getByTestId("param-copy")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("param-delete")).toHaveAttribute("aria-disabled", "true");

  // A copy has the expression and the kind and a free name, and the keyboard is in its name field.
  await chooseRow(page, gap);
  await expect(page.getByTestId(`param-row-${gap}`)).toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("param-copy")).not.toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("param-copy").click();
  const copy = await parameterId(page, "gap_2");
  await expect(page.getByTestId(`param-expression-${copy}`)).toHaveValue("10 mm");
  await expect(page.getByTestId(`param-name-${copy}`)).toBeFocused();
  await expect(rows).toHaveCount(5);

  // The star makes a favourite; in the view of the favourites the row goes when the star is taken away.
  await page.getByTestId(`param-favorite-${wall}`).click();
  await expect(page.getByTestId(`param-favorite-${wall}`)).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("param-filter-favorite").click();
  await expect(rows).toHaveCount(1);
  await page.getByTestId(`param-favorite-${wall}`).click();
  await expect(rows).toHaveCount(0);
  await page.getByTestId("param-filter-all").click();

  // Delete takes the chosen parameter away (nothing uses it).
  await chooseRow(page, copy);
  await page.getByTestId("param-delete").click();
  await expect(page.getByTestId(`param-row-${copy}`)).toHaveCount(0);
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId("param-delete")).toHaveAttribute("aria-disabled", "true");
  expect(app.errors).toEqual([]);
});
