// Roadmap 2.4 in the real program: the CSV export and import of the parameter dialog and "Automatische Berechnung". The native file dialogs are the stubbed ones of
// support/files.ts. What is checked: the export writes a UTF-8 file with the byte order mark, the head line of the language and one row per user parameter, protects
// a cell that starts like a formula and says nothing when the dialog is cancelled; the import of a file with one bad row shows the summary with the reason BEFORE
// anything changes, changes nothing on "Abbrechen", applies the good rows as ONE undo step; with the calculation off two changed values wait (the document keeps
// the old ones) until "Berechnen" applies both as ONE undo step; closing with waiting changes asks, and every answer does what it says; nothing moves.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { expectNothingMoved, snapshot } from "../support/layout.ts";
import { command, openMain } from "../support/sketch-drive.ts";

type Lang = "de" | "en";
const LANGS: readonly Lang[] = ["de", "en"];

const dialog = (page: Page) => page.getByTestId("parameters-dialog");
const message = (page: Page) => page.getByTestId("param-message");

interface Facts {
  name: string;
  expression: string;
  value: number;
  comment: string;
  favorite: boolean;
}

/** The user parameters of the document, as the file would see them. */
const parameters = (page: Page): Promise<Facts[]> =>
  page.evaluate(() => {
    const doc = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { parameters: { name: string; expression?: string; value: { value: number }; comment?: string; favorite?: boolean }[] } } } } }).__halfcube.model.document.getSnapshot();
    return doc.parameters.map((p) => ({ name: p.name, expression: p.expression ?? "", value: p.value.value, comment: p.comment ?? "", favorite: p.favorite === true }));
  });

async function start(app: Parameters<typeof openMain>[0], lang: Lang): Promise<Page> {
  await openMain(app, `lang=${lang}`);
  const { page } = app;
  await command(page, "parameter.add", { name: "Breite", value: "40 mm" });
  await command(page, "parameter.add", { name: "Hoehe", value: "2 * Breite" });
  return page;
}

async function openDialog(page: Page): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId("toolmenu-parameters").click();
  await expect(dialog(page)).toBeVisible();
}

async function closeDialog(page: Page): Promise<void> {
  await page.getByTestId("param-close").click();
  await expect(dialog(page)).toHaveCount(0);
}

/** The id of a user parameter by its name, from the document. */
const idOf = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { parameters: { id: string; name: string }[] } } } } }).__halfcube.model.document.getSnapshot().parameters.find((p) => p.name === n)!.id, name);

const written = (path: string): boolean => existsSync(path) && statSync(path).size > 0;

/** The id of the row of a parameter by its name. */
const rowId = (page: Page, name: string): Promise<string> =>
  page.evaluate((n) => {
    const field = Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).find((i) => i.value === n)!;
    return field.getAttribute("data-testid")!.slice("param-name-".length);
  }, name);

async function type(page: Page, id: string, text: string): Promise<void> {
  const field = page.getByTestId(`param-expression-${id}`);
  await field.fill(text);
  await field.press("Enter");
}

/** Undo steps in the window's history, counted by undoing to the beginning and redoing back (the dialog must be closed). */
const undoDepth = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const store = (window as unknown as { __halfcube: { model: { document: { undo(): boolean; redo(): boolean } } } }).__halfcube.model.document;
    let n = 0;
    while (store.undo()) n++;
    for (let i = 0; i < n; i++) store.redo();
    return n;
  });

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const lang of LANGS) {
  test(`export writes the user parameters as a CSV file with the head of the language, protected against formulas (${lang})`, async ({ app, files }) => {
    test.setTimeout(120_000);
    const page = await start(app, lang);
    await command(page, "parameter.comment", { id: await idOf(page, "Breite"), comment: "=1+1" });
    await openDialog(page);
    const target = files.path("parameter.csv");

    // A cancelled save dialog writes nothing and says nothing wrong.
    await page.getByTestId("param-export").click();
    await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "save").length).toBe(1);
    await expect(message(page)).not.toHaveAttribute("data-kind", "error");
    expect(written(target)).toBe(false);

    await files.answerSave(target);
    await page.getByTestId("param-export").click();
    await expect.poll(() => written(target), { message: "the file was written" }).toBe(true);
    const bytes = readFileSync(target);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = bytes.toString("utf8").slice(1);
    const head = lang === "de" ? "Name;Einheit;Ausdruck;Kommentar;Favorit" : "Name,Unit,Expression,Comment,Favorite";
    const sep = lang === "de" ? ";" : ",";
    const lines = text.split("\r\n");
    expect(lines[0]).toBe(head);
    expect(lines[1]).toBe(["Breite", "mm", "40 mm", "'=1+1", lang === "de" ? "nein" : "no"].join(sep));
    expect(lines[2]).toBe(["Hoehe", "mm", "2 * Breite", "", lang === "de" ? "nein" : "no"].join(sep));
    expect(lines[3]).toBe("");
    // The save dialog was asked for CSV files.
    const call = (await files.calls()).filter((c) => c.kind === "save").at(-1)!;
    expect(call.extensions).toContain("csv");
    // The file name is shown in the quiet line, and the document is untouched.
    await expect(message(page)).toContainText("parameter.csv");
    expect(await parameters(page)).toHaveLength(2);
    await closeDialog(page);
  });
}

test("import: a file with one bad row shows the summary first, 'Abbrechen' changes nothing, 'Importieren' applies the good rows as ONE undo step", async ({ app, files }) => {
  test.setTimeout(150_000);
  const page = await start(app, "de");
  const csv = [
    "Name;Einheit;Ausdruck;Kommentar;Favorit",
    "Tiefe;mm;12 mm;Neu aus Datei;ja",
    "breite;mm;55 mm;;",
    "Kaputt;mm;2 +;;",
    "Winkel;°;30°;;nein",
    "",
  ].join("\r\n");
  const file = files.path("eingang.csv");
  writeFileSync(file, "﻿" + csv, "utf8");
  const before = await parameters(page);
  const depth = await undoDepth(page);

  await openDialog(page);
  await files.answerOpen(file);
  await page.getByTestId("param-import").click();
  const summary = page.getByTestId("param-import-dialog");
  await expect(summary).toBeVisible();
  await expect(page.getByTestId("param-import-file")).toContainText("eingang.csv");
  // Four rows, each with its result; the bad one with the reason, and nothing has changed in the document yet.
  await expect(page.getByTestId("param-import-row-2")).toHaveAttribute("data-result", "add");
  await expect(page.getByTestId("param-import-row-3")).toHaveAttribute("data-result", "update");
  await expect(page.getByTestId("param-import-row-4")).toHaveAttribute("data-result", "skip");
  await expect(page.getByTestId("param-import-row-5")).toHaveAttribute("data-result", "add");
  await expect(page.getByTestId("param-import-note-4")).not.toHaveText("");
  expect(await parameters(page)).toEqual(before);

  // Cancel: nothing changes, the dialog is back.
  await page.getByTestId("param-import-cancel").click();
  await expect(summary).toHaveCount(0);
  expect(await parameters(page)).toEqual(before);

  await files.answerOpen(file);
  await page.getByTestId("param-import").click();
  await expect(summary).toBeVisible();
  await page.getByTestId("param-import-apply").click();
  await expect(summary).toHaveCount(0);
  await expect.poll(async () => (await parameters(page)).map((p) => p.name)).toEqual(["Breite", "Hoehe", "Tiefe", "Winkel"]);
  const after = await parameters(page);
  expect(after.find((p) => p.name === "Breite")).toMatchObject({ expression: "55 mm", value: 55 });
  expect(after.find((p) => p.name === "Hoehe")?.value).toBe(110);
  expect(after.find((p) => p.name === "Tiefe")).toMatchObject({ expression: "12 mm", comment: "Neu aus Datei", favorite: true });
  // The new row is in the table, and the quiet line says what happened.
  await expect(page.locator('[data-testid^="param-name-"]')).toHaveCount(4);
  await expect(message(page)).toContainText("1");

  // ONE undo step for the whole import.
  await closeDialog(page);
  expect(await undoDepth(page)).toBe(depth + 1);
  await page.getByTestId("undo").click();
  await expect.poll(() => parameters(page)).toEqual(before);
});

test("import: a file that is no parameter table is refused with a message, and a cancelled dialog does nothing", async ({ app, files }) => {
  const page = await start(app, "en");
  const file = files.path("fremd.csv");
  writeFileSync(file, "Foo,Bar\r\n1,2\r\n", "utf8");
  await openDialog(page);
  await files.answerOpen(file);
  await page.getByTestId("param-import").click();
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  await expect(message(page)).toContainText("Foo");
  await expect(page.getByTestId("param-import-dialog")).toHaveCount(0);
  await page.getByTestId("param-import").click();
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "open").length).toBe(2);
  await expect(page.getByTestId("param-import-dialog")).toHaveCount(0);
  expect(await parameters(page)).toHaveLength(2);
});

test("with 'Automatische Berechnung' off, changed values wait until 'Berechnen' applies them as ONE undo step", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "de");
  const before = await parameters(page);
  const depth = await undoDepth(page);
  await openDialog(page);
  const breite = await rowId(page, "Breite");
  const hoehe = await rowId(page, "Hoehe");
  const auto = page.getByTestId("param-auto");
  await expect(auto).toBeChecked();
  await expect(page.getByTestId("param-calculate")).toBeHidden();

  await auto.uncheck();
  await expect(page.getByTestId("param-calculate")).toBeVisible();
  await expect(page.getByTestId("param-calculate")).toBeDisabled();

  await type(page, breite, "50 mm");
  await type(page, hoehe, "3 * Breite");
  // Nothing changed in the document; the fields show what was typed, the values show old and new, and the footer counts.
  expect(await parameters(page)).toEqual(before);
  await expect(page.getByTestId(`param-expression-${breite}`)).toHaveValue("50 mm");
  await expect(page.getByTestId(`param-expression-${breite}`)).toHaveAttribute("data-queued", "true");
  await expect(page.getByTestId(`param-preview-${breite}`)).toContainText("50");
  await expect(page.getByTestId(`param-preview-${hoehe}`)).toContainText("150");
  await expect(page.getByTestId("param-pending")).toContainText("2");
  await expect(page.getByTestId("param-calculate")).toBeEnabled();
  // Import waits while changes wait.
  await expect(page.getByTestId("param-import")).toHaveAttribute("aria-disabled", "true");

  await page.getByTestId("param-calculate").click();
  await expect.poll(async () => (await parameters(page)).map((p) => p.value)).toEqual([50, 150]);
  await expect(page.getByTestId("param-pending")).toHaveText("");
  await expect(page.getByTestId(`param-expression-${breite}`)).not.toHaveAttribute("data-queued", "true");

  await closeDialog(page);
  expect(await undoDepth(page)).toBe(depth + 1);
  await page.getByTestId("undo").click();
  await expect.poll(() => parameters(page)).toEqual(before);
});

test("a queued change that is wrong is named, and Berechnen applies nothing until it is fixed; Esc takes a queued text out of the queue", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await command(page, "parameter.add", { name: "Tiefe", value: "10 mm" });
  const before = await parameters(page);
  await openDialog(page);
  const breite = await rowId(page, "Breite");
  const tiefe = await rowId(page, "Tiefe");
  await page.getByTestId("param-auto").uncheck();
  // Typed text that cannot be read is refused at once, as with the calculation on, and does not enter the queue.
  await page.getByTestId(`param-expression-${breite}`).fill("2 +");
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  await page.getByTestId(`param-expression-${breite}`).press("Escape");
  await expect(page.getByTestId("param-pending")).toHaveText("");
  // Two formulas that are fine alone but would use each other together: the second fails with the first.
  await type(page, breite, "Tiefe * 2");
  await type(page, tiefe, "Breite / 2");
  await expect(page.getByTestId("param-pending")).toContainText("2");
  await expect(page.getByTestId(`param-expression-${tiefe}`)).toHaveAttribute("aria-invalid", "true");
  await page.getByTestId("param-calculate").click();
  await expect(message(page)).toHaveAttribute("data-kind", "error");
  await expect(message(page)).toContainText("Tiefe");
  expect(await parameters(page)).toEqual(before);
  // Esc on the queued field takes its text out of the queue; what is left is fine and applies.
  await page.getByTestId(`param-expression-${tiefe}`).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId(`param-expression-${tiefe}`)).toHaveValue("10 mm");
  await expect(page.getByTestId("param-pending")).toContainText("1");
  await page.getByTestId("param-calculate").click();
  await expect.poll(async () => (await parameters(page)).map((p) => p.expression)).toEqual(["Tiefe * 2", "2 * Breite", "10 mm"]);
});

test("closing with waiting changes asks: 'Zurück' stays, 'Verwerfen' drops them, 'Berechnen' applies them and closes", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "de");
  const before = await parameters(page);
  await openDialog(page);
  const breite = await rowId(page, "Breite");
  await page.getByTestId("param-auto").uncheck();
  await type(page, breite, "60 mm");

  // Close with the button: our own question, not the system's.
  await page.getByTestId("param-close").click();
  await expect(page.getByTestId("param-confirm-text")).toBeVisible();
  await expect(page.getByTestId("param-confirm-back")).toBeFocused();
  // Esc answers the question with "Zurück", the table is still there with its waiting change.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("param-confirm-text")).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId(`param-expression-${breite}`)).toHaveValue("60 mm");

  // Discard.
  await page.getByTestId("param-close").click();
  await page.getByTestId("param-confirm-discard").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await parameters(page)).toEqual(before);
  // Reopened, nothing waits any more (the switch stays as the user left it, off).
  await openDialog(page);
  await expect(page.getByTestId("param-pending")).toHaveText("");
  await expect(page.getByTestId("param-auto")).not.toBeChecked();
  await expect(page.getByTestId(`param-expression-${breite}`)).toHaveValue("40 mm");

  // Calculate and close, with the X of the window.
  await type(page, breite, "60 mm");
  // Esc in the field itself takes its queued text back; with the focus elsewhere it asks to close.
  await page.getByTestId("param-col-name").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("param-confirm-text")).toBeVisible();
  await page.getByTestId("param-confirm-calculate").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(async () => (await parameters(page)).map((p) => p.value)).toEqual([60, 120]);
});

test("turning the calculation on again applies what waits; nothing moves while changes wait", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await openDialog(page);
  const breite = await rowId(page, "Breite");
  const targets = {
    close: page.getByTestId("param-close"),
    calculate: page.getByTestId("param-calculate"),
    table: page.getByTestId("param-col-expression"),
    message: message(page),
    auto: page.getByTestId("param-auto"),
    dialog: dialog(page),
  };
  const before = await snapshot(page, targets);
  await page.getByTestId("param-auto").uncheck();
  // "Berechnen" was invisible and takes its place; both buttons keep place and size, whatever the state (primary or neutral).
  const off = await snapshot(page, targets);
  expectNothingMoved(before, off, "switching the calculation off");
  await type(page, breite, "70 mm");
  const waiting = await snapshot(page, targets);
  expectNothingMoved(off, waiting, "a change waiting");
  await page.getByTestId("param-auto").check();
  await expect.poll(async () => (await parameters(page)).map((p) => p.value)).toEqual([70, 140]);
  await expect(page.getByTestId("param-pending")).toHaveText("");
  await expect(page.getByTestId("param-auto")).toBeChecked();
  const done = await snapshot(page, targets);
  expectNothingMoved(before, done, "the calculation on again");
});
