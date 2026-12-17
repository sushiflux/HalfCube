// Saving and opening a project through the real window and the real engine: a sketch with an extrude and the document unit
// survive "Save", "New" and "Open"; the title bar's tab and the window title say whether there are unsaved changes; Ctrl+S and
// the "File" menu run the same commands; a cancelled dialog changes nothing. The native file dialogs are answered by the test
// (tests/e2e/support/files.ts), the files are real files in a folder of the test.
import { existsSync, readFileSync, statSync } from "node:fs";
import type { Page } from "@playwright/test";
import { chooseUnit, expect, expectOneBodyWithVolume, extrudeWithDialog, lockFileOf, makeSketchWithRectangle, openMain, readDocument, readLock, sketchWithWidth, test } from "../support/files.ts";
import { projectEntry } from "../support/project-file.ts";

const tab = (page: Page) => page.getByTestId("document-tab");
const name = (page: Page) => page.getByTestId("document-name");

async function expectSaved(page: Page, fileName: string): Promise<void> {
  await expect(name(page)).toHaveText(fileName);
  await expect(tab(page)).toHaveAttribute("data-unsaved", "false");
  await expect(page.getByTestId("unsaved-dot")).toBeHidden();
  await expect.poll(() => page.title()).toMatch(new RegExp(`^${fileName.replace(".", "\\.")} – HalfCube`));
  expect(await page.title()).not.toContain("●");
}

async function expectUnsaved(page: Page, fileName: string): Promise<void> {
  await expect(name(page)).toHaveText(fileName);
  await expect(tab(page)).toHaveAttribute("data-unsaved", "true");
  await expect(page.getByTestId("unsaved-dot")).toBeVisible();
  await expect(page.getByTestId("unsaved-dot")).toHaveAccessibleName("Unsaved changes");
  await expect.poll(() => page.title()).toMatch(new RegExp(`^${fileName.replace(".", "\\.")} ● – HalfCube`));
}

test("a sketch with an extrude and the unit survive Save, New and Open; the tab dot and the window title follow", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");

  // A new program: untitled, nothing unsaved, nothing to run through "Save as" yet.
  await expectSaved(page, "Untitled");
  expect(await readDocument(page)).toMatchObject({ timeline: [], lengthUnit: "mm", dirty: false });

  // A change: the sketch and the extrude (two steps). The tab shows the dot and the window title the dot, in the same breath.
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "12.5");
  await expectOneBodyWithVolume(page, 40 * 25 * 12.5);
  await expectUnsaved(page, "Untitled");

  // The unit is part of the document: inches.
  await chooseUnit(page, "in");
  expect((await readDocument(page)).lengthUnit).toBe("in");
  const before = await readDocument(page);
  expect(before.timeline.map((f) => [f.type, f.name])).toEqual([
    ["sketch", "Sketch1"],
    ["extrude", "Extrude1"],
  ]);

  // Ctrl+S without a file asks for one: the user cancels first, nothing happens.
  await files.answerSave(null);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "save").length).toBe(1);
  await expectUnsaved(page, "Untitled");
  expect(existsSync(files.path("part.hcube"))).toBe(false);

  // Ctrl+S again, now the user chooses a file. The dialog was modal to the window and filtered to project files.
  const target = files.path("part.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expectSaved(page, "part.hcube");
  const saves = (await files.calls()).filter((c) => c.kind === "save");
  expect(saves).toHaveLength(2);
  expect(saves[1]).toMatchObject({ modal: true, extensions: ["hcube"] });
  expect(saves[1]!.title).toBe("Save project");

  // The file is a ZIP container, and the program holds a lock next to it (hidden, named like Office's "~$" files).
  expect(readFileSync(target).subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
  expect(statSync(target).size).toBeGreaterThan(300);
  // The history is stored without line breaks and indentation: a large document then needs less than half of the room.
  const history = projectEntry(target, "history.json");
  expect(history).toBe(JSON.stringify(JSON.parse(history)));
  expect(existsSync(lockFileOf(target))).toBe(true);
  expect(readLock(target)).toMatchObject({ app: "HalfCube" });
  // Saving left the work as it was.
  expect(await readDocument(page)).toMatchObject({ dirty: false, lengthUnit: "in" });

  // "Save" has nothing to do now: the menu entry is disabled; Ctrl+S opens no dialog.
  await page.getByTestId("file-menu-button").click();
  await expect(page.getByTestId("file-menu-save")).toBeDisabled();
  await expect(page.getByTestId("file-menu-saveAs")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("file-menu-list")).toHaveCount(0);
  await page.keyboard.press("Control+s");

  // New: the document is empty and untitled again, in millimetres; the lock of the file is let go.
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expectSaved(page, "Untitled");
  await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
  expect((await readDocument(page)).lengthUnit).toBe("mm");
  await expect.poll(() => existsSync(lockFileOf(target)), { message: "the lock file goes with the document" }).toBe(false);
  expect((await files.calls()).filter((c) => c.kind === "save")).toHaveLength(2);

  // Open: cancelled first, nothing changes; then the file.
  await files.answerOpen(null);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-open").click();
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "open").length).toBe(1);
  await expectSaved(page, "Untitled");
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expectSaved(page, "part.hcube");
  const opens = (await files.calls()).filter((c) => c.kind === "open");
  expect(opens[1]).toMatchObject({ modal: true, extensions: expect.arrayContaining(["hcube"]) });
  expect(opens[1]!.title).toBe("Open project");

  // Everything came back: both steps with their values, the unit, and the body (rebuilt by the engine).
  const after = await readDocument(page);
  expect(after.timeline).toEqual(before.timeline.map((f) => ({ ...f })));
  expect(after.timeline[1]).toMatchObject({ type: "extrude", distance: 12.5 });
  expect(after.lengthUnit).toBe("in");
  expect(after.dirty).toBe(false);
  await expectOneBodyWithVolume(page, 40 * 25 * 12.5);
  await expect(page.getByTestId("units-chip")).toHaveCount(0);
  await expect(page.getByTestId("status-unit")).toContainText("in");
  expect(readLock(target)).toMatchObject({ app: "HalfCube" });

  // A change after opening makes it unsaved again, Ctrl+S writes to the same file without asking, and the dot goes.
  await chooseUnit(page, "mm");
  await expectUnsaved(page, "part.hcube");
  const saveDialogs = (await files.calls()).filter((c) => c.kind === "save").length;
  await page.keyboard.press("Control+s");
  await expectSaved(page, "part.hcube");
  expect((await files.calls()).filter((c) => c.kind === "save")).toHaveLength(saveDialogs);
  expect((await readDocument(page)).lengthUnit).toBe("mm");
  expect(app.errors).toEqual([]);
});

test("Save as writes a second file and the document continues in it", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page);
  const first = files.path("first.hcube");
  const second = files.path("second.hcube");

  await files.answerSave(first);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-save").click();
  await expectSaved(page, "first.hcube");

  // Save as asks again although the document has a file; the first file stays as it was, its lock goes.
  const firstBytes = readFileSync(first);
  await files.answerSave(second);
  await page.keyboard.press("Control+Shift+s");
  await expectSaved(page, "second.hcube");
  expect(readFileSync(first).equals(firstBytes)).toBe(true);
  expect(existsSync(second)).toBe(true);
  await expect.poll(() => existsSync(lockFileOf(first))).toBe(false);
  expect(existsSync(lockFileOf(second))).toBe(true);

  // A cancelled "Save as" leaves the document and its file alone.
  await files.answerSave(null);
  await page.keyboard.press("Control+Shift+s");
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "save").length).toBe(3);
  await expectSaved(page, "second.hcube");
  expect(app.errors).toEqual([]);
});

test("Ctrl+S works while a dimension field has the keyboard (an open undo group does not turn the command away)", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  const dimId = await sketchWithWidth(page, 60);
  // The field of the dimension is open and holds what the user is typing.
  await page.getByTestId(`dim-${dimId}`).dblclick();
  const input = page.getByTestId("dim-input");
  await expect(input).toBeVisible();
  await input.fill("45");

  const target = files.path("typing.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("typing.hcube");
  expect(readFileSync(target).subarray(0, 2).toString("latin1")).toBe("PK");
  // No "command was not run" notice (HC-FILE-040): the command ran.
  await expect(page.getByTestId("file-notice")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("the welcome screen's \"Open project\" runs the real file dialog and opens the project", async ({ app, files }) => {
  const { page } = app;
  // A project to open: made in the main window first.
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "9");
  const path = files.path("welcome.hcube");
  await files.answerSave(path);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("welcome.hcube");

  // A fresh start of the window: the welcome screen over an empty document.
  await app.open("?lang=en");
  const welcome = page.getByRole("dialog", { name: "Sketch first, then build." });
  await expect(welcome).toBeVisible({ timeout: 60_000 });
  await welcome.getByRole("button", { name: "Next" }).click();
  await page.getByRole("dialog", { name: "What this pre-release can do" }).getByRole("button", { name: "Next" }).click();
  const second = page.getByRole("dialog", { name: "How do you want to start?" });
  await expect(second).toBeVisible();

  // Cancelling the file dialog keeps the welcome screen.
  await files.answerOpen(null);
  await second.getByRole("button", { name: /Open or import/ }).click();
  await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "open").length).toBe(1);
  await expect(second).toBeVisible();

  // A chosen file opens, and the welcome screen goes.
  await files.answerOpen(path);
  await second.getByRole("button", { name: /Open or import/ }).click();
  await expect(second).toHaveCount(0);
  await expect(page.getByTestId("document-name")).toHaveText("welcome.hcube");
  expect((await readDocument(page)).timeline).toMatchObject([{ type: "sketch" }, { type: "extrude", distance: 9 }]);
  expect(app.errors).toEqual([]);
});
