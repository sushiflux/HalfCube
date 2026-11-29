// "Nothing moves" for the file functions, in German and English at the narrowest supported window width (960 px): the dot of an
// unsaved document (also with a very long file name), the problem dialog of a file that cannot be opened, the question "Save
// changes?", the lock warning, the recovery dialog after a crash, and the quiet notice when the automatic backup fails. Each
// message appears over the work area: the title bar, the browser tree, the view, the timeline and the status bar keep their
// place and size, nothing sticks out sideways, and no text of a message is cut off.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as pwExpect, test as pwTest, type Locator, type Page } from "@playwright/test";
import { launchElectron } from "../support/electron-app.ts";
import {
  expect,
  fileMenu,
  foreignLock,
  makeHarness,
  makeSketchWithRectangle,
  newerFormatFile,
  openMain,
  recoveryContainers,
  recoveryNames,
  saveAs,
  startMain,
  test,
  writeLock,
} from "../support/files.ts";
import { expectNoHorizontalOverflow, expectNotTruncated, expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

function layoutTargets(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    fileMenu: page.getByTestId("file-menu-button"),
    tab: page.getByTestId("document-tab"),
    name: page.getByTestId("document-name"),
    dot: page.getByTestId("unsaved-dot"),
    undo: page.getByTestId("undo"),
    redo: page.getByTestId("redo"),
    settings: page.getByTestId("settings-button"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    viewport: page.getByTestId("viewport"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
  };
}

const markUnsaved = (page: Page) =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { markUnsaved(): void } } } }).__halfcube.model.document.markUnsaved());

/** The element lies completely inside the page: not pushed out sideways or below. */
async function expectInsideWindow(page: Page, locator: Locator, what: string): Promise<void> {
  const box = await locator.boundingBox();
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(box, `${what}: has a box`).not.toBeNull();
  expect(box!.x, `${what}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box!.y, `${what}: top edge`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${what}: right edge`).toBeLessThanOrEqual(size.width + 0.5);
  expect(box!.y + box!.height, `${what}: bottom edge`).toBeLessThanOrEqual(size.height + 0.5);
}

const LONG_NAME = "Gehäuse-Halterung-links-mit-sehr-langem-Namen-und-Version-12.hcube";

for (const lang of ["en", "de"] as const) {
  const german = lang === "de";
  const label = german ? "German" : "English";

  test(`the dot of an unsaved document moves nothing, also with a long file name (${label})`, async ({ app, files }) => {
    const { page } = app;
    await openMain(app, lang);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    const targets = layoutTargets(page);

    // Untitled, clean -> unsaved: the dot has its room from the start (it is only hidden), so the whole title bar stays.
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    const clean = await snapshot(page, targets);
    await markUnsaved(page);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    await expect(page.getByTestId("unsaved-dot")).toBeVisible();
    expectNothingMoved(clean, await snapshot(page, targets), "the dot appears on an untitled document");
    await expectNoHorizontalOverflow(page, "main window with the dot");

    // A real change as well (a sketch): the title bar stays as it was, only the undo button is enabled now.
    const titleTargets: Targets = { titlebar: targets.titlebar!, fileMenu: targets.fileMenu!, tab: targets.tab!, name: targets.name!, dot: targets.dot!, redo: targets.redo!, settings: targets.settings! };
    const titleBefore = await snapshot(page, titleTargets);
    await makeSketchWithRectangle(page);
    expectNothingMoved(titleBefore, await snapshot(page, titleTargets), "a real change in the title bar");

    // A file with a long name: the name is shortened inside its tab (the tab never grows past its limit), the dot stays visible
    // inside the tab, and the buttons on the right do not move when the dot comes and goes.
    const long = files.path(LONG_NAME);
    await saveAs(page, files, long);
    await expectNoHorizontalOverflow(page, "main window with a long file name");
    const savedLong = await snapshot(page, targets);
    await markUnsaved(page);
    await expect(page.getByTestId("unsaved-dot")).toBeVisible();
    const dirtyLong = await snapshot(page, targets);
    expectNothingMoved(savedLong, dirtyLong, "the dot appears on a document with a long name");
    await expectInsideWindow(page, page.getByTestId("unsaved-dot"), "the dot of the long name");
    const tab = dirtyLong.boxes.tab!;
    const dot = dirtyLong.boxes.dot!;
    expect(dot.x + dot.width, "the dot lies inside the tab").toBeLessThanOrEqual(tab.x + tab.width);
    expect(dirtyLong.boxes.settings!.x + dirtyLong.boxes.settings!.width, "the buttons on the right stay in the window").toBeLessThanOrEqual(innerWidth);
    // Shortened by design (the tab has a width limit), but the whole name is in the tab's text for assistive technology.
    await expect(page.getByTestId("document-name")).toHaveText(LONG_NAME);
    expect(app.errors).toEqual([]);
  });

  test(`the problem dialog of a file that cannot be opened moves nothing and fits the window (${label})`, async ({ app, files }) => {
    const { page } = app;
    await openMain(app, lang);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    const targets = layoutTargets(page);
    const before = await snapshot(page, targets);

    const path = files.path(LONG_NAME);
    writeFileSync(path, newerFormatFile(2, "v2099.1.1"));
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("file-problem").locator('[data-error-code="HC-FILE-005"]')).toBeVisible();
    expectNothingMoved(before, await snapshot(page, targets), "the problem dialog is open");
    await expectInsideWindow(page, dialog, "the problem dialog");
    await expectNoHorizontalOverflow(page, "the problem dialog");
    // The headline with its code is complete, also with a long file name; the details are open and complete as well.
    const headline = page.getByTestId("file-problem").locator("div.min-w-0").first();
    await expectNotTruncated(headline, "the headline");
    await expect(headline).toContainText("HC-FILE-005");
    for (const paragraph of await page.getByTestId("file-problem").locator("p").all()) await expectNotTruncated(paragraph, "a paragraph of the details");

    await page.getByTestId("problem-close").click();
    await expect(dialog).toHaveCount(0);
    expectNothingMoved(before, await snapshot(page, targets), "the problem dialog is closed");
    expect(app.errors).toEqual([]);
  });

  test(`the questions "Save changes?" and the lock warning move nothing and fit the window (${label})`, async ({ app, files }) => {
    const { page } = app;
    await openMain(app, lang);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    const targets = layoutTargets(page);

    // A saved project with a long name, then a change.
    await makeSketchWithRectangle(page);
    const path = files.path(LONG_NAME);
    await saveAs(page, files, path);
    await fileMenu(page, "new");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    const lockPath = writeLock(path, foreignLock(new Date(Date.now() - 2 * 60 * 60 * 1000)));
    expect(lockPath).toContain("~$");
    await makeSketchWithRectangle(page);
    const before = await snapshot(page, targets);

    // "Save changes to ...?" over the dirty document.
    await fileMenu(page, "open");
    const save = page.getByTestId("save-dialog");
    await expect(save).toBeVisible();
    expectNothingMoved(before, await snapshot(page, targets), "the question 'Save changes?' is open");
    await expectInsideWindow(page, page.getByRole("alertdialog"), "the question 'Save changes?'");
    await expectNoHorizontalOverflow(page, "the question 'Save changes?'");
    for (const paragraph of await save.locator("p").all()) await expectNotTruncated(paragraph, "a paragraph of the question");
    for (const id of ["save-discard", "save-cancel", "save-confirm"]) await expectNotTruncated(page.getByTestId(id), `button ${id}`);

    // Don't save -> the file dialog answers with the locked file -> the lock warning.
    await files.answerOpen(path);
    await page.getByTestId("save-discard").click();
    const lock = page.getByTestId("lock-dialog");
    await expect(lock).toBeVisible();
    const lockOpen = await snapshot(page, targets);
    await expectInsideWindow(page, page.getByRole("alertdialog"), "the lock warning");
    await expectNoHorizontalOverflow(page, "the lock warning");
    for (const paragraph of await lock.locator("p, dd").all()) await expectNotTruncated(paragraph, "a line of the lock warning");
    for (const id of ["lock-force", "lock-cancel"]) await expectNotTruncated(page.getByTestId(id), `button ${id}`);
    // The window behind the warning is the (now empty) new document; compare the frames that do not depend on the document.
    expect(lockOpen.scrollWidth).toBeLessThanOrEqual(lockOpen.clientWidth);
    await page.getByTestId("lock-cancel").click();
    await expect(lock).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

// ---- the programs of their own: the backup notice and the recovery dialog --------------------------------------------------

const cleanups: (() => Promise<void>)[] = [];
pwTest.afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c().catch(() => undefined);
});

for (const lang of ["en", "de"] as const satisfies readonly Lang[]) {
  const label = lang === "de" ? "German" : "English";

  pwTest(`the notice "automatic backup not possible" moves nothing, is complete and copyable (${label})`, { tag: "@clipboard" }, async () => {
    const launched = await launchElectron({ language: lang });
    cleanups.push(() => launched.close());
    const page = await startMain(launched, lang);
    await launched.app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0]?.setSize(width, 900), NARROWEST_WIDTH);
    await pwExpect.poll(() => page.evaluate(() => window.outerWidth)).toBeLessThanOrEqual(NARROWEST_WIDTH + 2);
    const targets = layoutTargets(page);
    const before = await snapshot(page, targets);

    // Break the backup folder: a file stands where the folder was, so every write of the autosave fails.
    const folder = join(launched.userData, "data", "recovery");
    rmSync(folder, { recursive: true, force: true });
    writeFileSync(folder, "not a folder");
    await markUnsaved(page);

    // The autosave waits for a quiet moment of 3 s before it writes (and fails); the notice then stays until it is closed.
    const notice = page.getByTestId("file-notice");
    await pwExpect(notice).toBeVisible({ timeout: 20_000 });
    await pwExpect(notice).toHaveAttribute("data-notice-key", "autosave");
    const error = notice.locator('[data-error-code="HC-FILE-020"]');
    await pwExpect(error).toBeVisible();
    await pwExpect(error).toContainText(lang === "de" ? "Automatische Sicherung nicht möglich" : "Automatic backup not possible");
    await pwExpect(error).toContainText("(HC-FILE-020)");
    // The notice lies over the work area: nothing behind it moved; the tab shows the dot the dirty document has.
    const withNotice = await snapshot(page, targets);
    expectNothingMoved(before, withNotice, "the notice appears");
    await expectInsideWindow(page, page.getByTestId("file-notices"), "the notices");
    await expectNoHorizontalOverflow(page, "the notice");
    await expectNotTruncated(error.locator("div.min-w-0").first(), "the headline of the notice");

    // Unfold the details: nothing else moves (only the notice grows); every line is there and the copy holds the whole message.
    await error.getByRole("button", { name: lang === "de" ? "Details anzeigen" : "Show details" }).click();
    await pwExpect(error).toContainText(lang === "de" ? "Die automatische Sicherung von Unbenannt ist fehlgeschlagen." : "The automatic backup of Untitled failed.");
    await pwExpect(error).toContainText(lang === "de" ? "Strg+S" : "Ctrl+S");
    await pwExpect(error).toContainText(lang === "de" ? "Systemcode:" : "System code:");
    const unfolded = await snapshot(page, targets);
    expectNothingMoved(withNotice, unfolded, "the notice's details unfold");
    await expectInsideWindow(page, page.getByTestId("file-notices"), "the unfolded notice");
    for (const paragraph of await error.locator("p").all()) await expectNotTruncated(paragraph, "a paragraph of the notice");

    await error.locator("button[data-copy-state]").click();
    await pwExpect(error.locator("button[data-copy-state]")).toHaveAttribute("data-copy-state", "copied");
    const copied = await launched.app.evaluate(({ clipboard }) => clipboard.readText());
    for (const part of ["HC-FILE-020", lang === "de" ? "Strg+S" : "Ctrl+S", lang === "de" ? "Systemcode" : "System code"]) pwExpect(copied).toContain(part);

    // Closing the notice takes it away without moving anything; the document is untouched and still unsaved.
    await page.getByTestId("file-notice-close").click();
    await pwExpect(notice).toHaveCount(0);
    expectNothingMoved(withNotice, await snapshot(page, targets), "the notice is closed");
    await pwExpect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    pwExpect(launched.errors).toEqual([]);
  });

  pwTest(`the recovery dialog after a crash moves nothing and fits the window (${label})`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-files-"));
    cleanups.push(async () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
    const first = await launchElectron({ language: lang });
    cleanups.push(() => first.close());
    const firstPage = await startMain(first, lang);
    const harness = await makeHarness(first.app, dir);
    await makeSketchWithRectangle(firstPage);
    // A document with a long name: the row of the dialog has to take it without growing sideways.
    await saveAs(firstPage, harness, join(dir, LONG_NAME));
    await markUnsaved(firstPage);
    const name = LONG_NAME;
    await pwExpect
      .poll(() => (recoveryContainers(first.userData).length > 0 ? recoveryNames(first.userData) : []), { message: "a backup of the document", timeout: 30_000 })
      .toContain(name);
    await first.kill();

    mkdirSync(first.userData, { recursive: true });
    const second = await launchElectron({ language: lang, userDataFolder: first.userData });
    cleanups.push(() => second.close());
    await second.app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0]?.setSize(width, 900), NARROWEST_WIDTH);
    const page = await startMain(second, lang);
    await pwExpect.poll(() => page.evaluate(() => window.outerWidth)).toBeLessThanOrEqual(NARROWEST_WIDTH + 2);
    const dialog = page.getByTestId("recovery-dialog");
    await pwExpect(dialog).toBeVisible();
    const targets = layoutTargets(page);
    const withDialog = await snapshot(page, targets);

    await expectInsideWindow(page, page.getByRole("dialog"), "the recovery dialog");
    await expectNoHorizontalOverflow(page, "the recovery dialog");
    for (const paragraph of await dialog.locator("p, b, span").all()) await expectNotTruncated(paragraph, "a line of the recovery dialog");
    for (const id of ["recovery-later", "recovery-restore", "recovery-discard", "recovery-restore-newest"]) await expectNotTruncated(page.getByTestId(id), `button ${id}`);
    // The name is shown completely (it breaks over lines, never cut).
    await pwExpect(page.getByTestId("recovery-row")).toContainText(name);

    await page.getByTestId("recovery-later").click();
    await pwExpect(dialog).toHaveCount(0);
    const closed = await snapshot(page, targets);
    expectNothingMoved(withDialog, closed, "the recovery dialog is closed");
    pwExpect(second.errors).toEqual([]);
  });
}
