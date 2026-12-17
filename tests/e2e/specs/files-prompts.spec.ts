// The questions the file functions ask, through the real window: "Save changes?" before New and Open (Save, Don't save, Cancel,
// Esc), the lock warning for a project that someone else has open ("Open anyway" / "Cancel"), the silent takeover of a lock that
// an earlier crash of this very program left behind, and the problem dialogs of a project that is newer, no project at all, or
// damaged (complete, never cut off, copyable). Native file dialogs are answered by the test (tests/e2e/support/files.ts).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import type { Page } from "@playwright/test";
import { DOCUMENT_FORMAT } from "../../../app/src/engine/generated/protocol.ts";
import {
  chooseUnit,
  dialogCount,
  expect,
  extrudeWithDialog,
  fileMenu,
  foreignLock,
  deadPid,
  lockFileOf,
  lockKeyOf,
  lockV2,
  makeSketchWithRectangle,
  newerFormatFile,
  notAProjectFile,
  openMain,
  ownStaleLock,
  readDocument,
  readLock,
  saveAs,
  test,
  truncated,
  writeLock,
  type FilesHarness,
} from "../support/files.ts";
import type { AppUnderTest } from "../support/fixtures.ts";

const saveDialog = (page: Page) => page.getByTestId("save-dialog");
const lockDialog = (page: Page) => page.getByTestId("lock-dialog");

/** A project file on disk with a sketch and an extrude (made by the program itself), and the window back at a new document. */
async function makeProject(app: AppUnderTest, files: FilesHarness, name: string, distance = "12.5"): Promise<string> {
  const { page } = app;
  const path = files.path(name);
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, distance);
  await saveAs(page, files, path);
  await fileMenu(page, "new");
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
  // The lock of the file went with the document, so nobody holds the project any more.
  await expect.poll(() => existsSync(lockFileOf(path))).toBe(false);
  return path;
}

/** A small valid project (sketch only), for the damaged-file case; the window ends up at a new document. */
async function makeSketchProject(app: AppUnderTest, files: FilesHarness): Promise<string> {
  const { page } = app;
  const path = files.path("valid.hcube");
  await makeSketchWithRectangle(page, 20, 10);
  await saveAs(page, files, path);
  await fileMenu(page, "new");
  await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
  return path;
}

test.describe("save changes? before New and Open", () => {
  test("New: Cancel and Esc keep everything, Don't save drops the changes, Save writes first", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);

    // The question: names the document, says what is at stake and what comes next; the focus is on the main action, not on the
    // destructive button.
    await fileMenu(page, "new");
    const dialog = page.getByRole("alertdialog", { name: "Save changes to Untitled?" });
    await expect(dialog).toBeVisible();
    await expect(saveDialog(page)).toContainText("You have made changes that are not in any file yet.");
    await expect(saveDialog(page)).toContainText("If you do not save, they are lost. This cannot be undone.");
    await expect(saveDialog(page)).toContainText("Then a new document is created.");
    await expect(page.getByTestId("save-confirm")).toBeFocused();
    await expect(page.getByTestId("save-discard")).toHaveText("Don’t save");
    await expect(page.getByTestId("save-cancel")).toHaveText("Cancel");
    await expect(page.getByTestId("save-confirm")).toHaveText("Save");

    // Cancel: nothing happens, and no file dialog was shown.
    await page.getByTestId("save-cancel").click();
    await expect(dialog).toHaveCount(0);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

    // Esc means Cancel, too.
    await fileMenu(page, "new");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);
    expect(await dialogCount(files, "save")).toBe(0);

    // Save with the native dialog cancelled: the document is NOT replaced (the user did not get what was promised).
    await files.answerSave(null);
    await fileMenu(page, "new");
    await page.getByTestId("save-confirm").click();
    await expect.poll(() => dialogCount(files, "save")).toBe(1);
    await expect(dialog).toHaveCount(0);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

    // Save: the file dialog asks for a name, the file is written, and then the new document comes.
    const target = files.path("kept.hcube");
    await files.answerSave(target);
    await fileMenu(page, "new");
    await page.getByTestId("save-confirm").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect(readFileSync(target).subarray(0, 2).toString("latin1")).toBe("PK");
    expect(await dialogCount(files, "save")).toBe(2);

    // Don't save: the changes are dropped without any file dialog.
    await makeSketchWithRectangle(page);
    await fileMenu(page, "new");
    await page.getByTestId("save-discard").click();
    await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect(await dialogCount(files, "save")).toBe(2);
    expect(app.errors).toEqual([]);
  });

  test("Open: the question comes before the file dialog; Cancel shows no file dialog, Don't save and Save lead to it", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const a = await makeProject(app, files, "a.hcube", "12.5");
    const b = await makeProject(app, files, "b.hcube", "7");

    // A document with unsaved changes (a sketch only).
    await makeSketchWithRectangle(page, 10, 10);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

    await page.keyboard.press("Control+o");
    const dialog = page.getByRole("alertdialog", { name: "Save changes to Untitled?" });
    await expect(dialog).toBeVisible();
    await expect(saveDialog(page)).toContainText("Then you choose the file to open.");
    await page.getByTestId("save-cancel").click();
    await expect(dialog).toHaveCount(0);
    expect(await dialogCount(files, "open")).toBe(0);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);

    // Don't save: now the file dialog; a.hcube opens and the sketch of the changes is gone.
    await files.answerOpen(a);
    await page.keyboard.press("Control+o");
    await page.getByTestId("save-discard").click();
    await expect(page.getByTestId("document-name")).toHaveText("a.hcube");
    expect(await dialogCount(files, "open")).toBe(1);
    expect((await readDocument(page)).timeline).toMatchObject([{ type: "sketch" }, { type: "extrude", distance: 12.5 }]);
    expect(await dialogCount(files, "save")).toBe(2);

    // Save: a.hcube has a file, so it is written without a file dialog, then b.hcube opens.
    await chooseUnit(page, "cm");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    const before = readFileSync(a);
    await files.answerOpen(b);
    await page.keyboard.press("Control+o");
    await expect(page.getByRole("alertdialog", { name: "Save changes to a.hcube?" })).toBeVisible();
    await expect(saveDialog(page)).toContainText("You have made changes since the last save");
    await page.getByTestId("save-confirm").click();
    await expect(page.getByTestId("document-name")).toHaveText("b.hcube");
    expect(await dialogCount(files, "save")).toBe(2);
    expect(readFileSync(a).equals(before)).toBe(false);
    expect((await readDocument(page)).timeline).toMatchObject([{ type: "sketch" }, { type: "extrude", distance: 7 }]);
    // The unit the user chose was saved with a.hcube, b.hcube has its own (mm).
    expect((await readDocument(page)).lengthUnit).toBe("mm");
    await files.answerOpen(a);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("a.hcube");
    expect((await readDocument(page)).lengthUnit).toBe("cm");
    expect(app.errors).toEqual([]);
  });

  test("the question is in German too, with the right buttons", async ({ app }) => {
    const { page } = app;
    await openMain(app, "de");
    await makeSketchWithRectangle(page);
    await fileMenu(page, "new");
    await expect(page.getByRole("alertdialog", { name: "Änderungen an Unbenannt speichern?" })).toBeVisible();
    await expect(saveDialog(page)).toContainText("Du hast Änderungen gemacht, die noch in keiner Datei stehen.");
    await expect(page.getByTestId("save-discard")).toHaveText("Nicht speichern");
    await expect(page.getByTestId("save-cancel")).toHaveText("Abbrechen");
    await expect(page.getByTestId("save-confirm")).toHaveText("Speichern");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("save-dialog")).toHaveCount(0);
  });
});

test.describe("lock file next to the project", () => {
  test("a lock of someone else (format 1, an older HalfCube): Cancel leaves everything, Open anyway takes the lock over", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const path = await makeProject(app, files, "shared.hcube");
    const since = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const lock = writeLock(path, foreignLock(since));
    const lockText = readFileSync(lock, "utf8");

    // Cancel is the main action and has the focus; the dialog names file, user, computer and the time (an older lock carries the names).
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    const dialog = page.getByRole("alertdialog", { name: "shared.hcube is already open" });
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("lock-cancel")).toBeFocused();
    await expect(page.getByTestId("lock-force")).toHaveText("Open anyway");
    const box = lockDialog(page);
    await expect(box).toContainText(path);
    await expect(box).toContainText("colleague");
    await expect(box).toContainText("OTHER-PC");
    await expect(box).toContainText("ago");
    await expect(box).toContainText("If you open it anyway, both sides can save and overwrite each other’s changes.");
    await page.getByTestId("lock-cancel").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    expect(readFileSync(lock, "utf8")).toBe(lockText);

    // Esc is Cancel, too.
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    expect(readFileSync(lock, "utf8")).toBe(lockText);

    // Open anyway: the file opens, the lock is now ours.
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(dialog).toBeVisible();
    await page.getByTestId("lock-force").click();
    await expect(page.getByTestId("document-name")).toHaveText("shared.hcube");
    expect((await readDocument(page)).timeline).toMatchObject([{ type: "sketch" }, { type: "extrude" }]);
    const mainPid = await app.electron.evaluate(() => process.pid);
    expect(readLock(path)).toMatchObject({ app: "HalfCube", pid: mainPid });
    expect(readLock(path).user).not.toBe("colleague");
    expect(app.errors).toEqual([]);
  });

  test("the lock file names nobody: program, process, time and an owner mark, no user or computer name", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const path = await makeProject(app, files, "anonymous.hcube");
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("anonymous.hcube");
    const text = readFileSync(lockFileOf(path), "utf8");
    const mainPid = await app.electron.evaluate(() => process.pid);
    expect(JSON.parse(text)).toEqual({ v: 2, app: "HalfCube", pid: mainPid, since: expect.any(String), owner: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    for (const name of [userInfo().username, hostname()].filter((n) => n.length >= 4)) expect(text.toLowerCase()).not.toContain(name.toLowerCase());
  });

  test("a lock of someone else (format 2) says someone else and since when, without a computer row", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const path = await makeProject(app, files, "theirs-v2.hcube");
    // Made by another user's HalfCube: another key.
    writeLock(path, lockV2(new Uint8Array(randomBytes(32)), { user: "colleague", host: "OTHER-PC", pid: 4242, since: new Date(Date.now() - 3 * 60 * 60 * 1000) }));
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(page.getByRole("alertdialog", { name: "theirs-v2.hcube is already open" })).toBeVisible();
    await expect(page.getByTestId("lock-holder")).toHaveText("Someone else, or on another computer");
    await expect(lockDialog(page)).toContainText("ago");
    await expect(lockDialog(page).getByText("Computer", { exact: true })).toHaveCount(0);
    await page.getByTestId("lock-cancel").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  });

  test("an own lock of format 2 whose program still runs names this user's other HalfCube; a crashed one is taken over silently", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const busy = await makeProject(app, files, "busy-v2.hcube");
    const crashed = await makeProject(app, files, "crashed-v2.hcube");
    // The key of this program's user data folder exists since its first lock (makeProject saved and opened).
    const key = lockKeyOf(app.settings.file);
    const me = { user: userInfo().username, host: hostname() };
    // The test runner's own process: same user, same computer, alive.
    writeLock(busy, lockV2(key, { ...me, pid: process.pid, since: new Date() }));
    await files.answerOpen(busy);
    await page.keyboard.press("Control+o");
    await expect(page.getByRole("alertdialog", { name: "busy-v2.hcube is already open" })).toBeVisible();
    await expect(page.getByTestId("lock-holder")).toHaveText("You, in another HalfCube program on this computer");
    await page.getByTestId("lock-cancel").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");

    const stale = lockV2(key, { ...me, pid: deadPid(), since: new Date(Date.now() - 60 * 60 * 1000) });
    writeLock(crashed, stale);
    await files.answerOpen(crashed);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("crashed-v2.hcube");
    await expect(page.getByTestId("lock-dialog")).toHaveCount(0);
    const now = JSON.parse(readFileSync(lockFileOf(crashed), "utf8")) as { pid: number; owner: string };
    expect(now.pid).toBe(await app.electron.evaluate(() => process.pid));
    expect(now.owner).not.toBe(stale.owner);
    expect(app.errors).toEqual([]);
  });

  test("a lock of a program that is still running is foreign even for the same user", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const path = await makeProject(app, files, "busy.hcube");
    // The test runner's own process: same user, same computer, and it is alive.
    const alive = ownStaleLock(new Date());
    writeLock(path, { ...alive, pid: process.pid });
    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(page.getByRole("alertdialog", { name: "busy.hcube is already open" })).toBeVisible();
    await page.getByTestId("lock-cancel").click();
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  });

  test("a stale lock of this very program (the process is gone) is taken over without a question", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const path = await makeProject(app, files, "crashed.hcube");
    const stale = ownStaleLock(new Date(Date.now() - 60 * 60 * 1000));
    writeLock(path, stale);

    await files.answerOpen(path);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("crashed.hcube");
    await expect(page.getByTestId("lock-dialog")).toHaveCount(0);
    const mainPid = await app.electron.evaluate(() => process.pid);
    const now = readLock(path);
    expect(now.pid).toBe(mainPid);
    expect(now.pid).not.toBe(stale.pid);
    expect(now.since).not.toBe(stale.since);
    expect(app.errors).toEqual([]);
  });

  test("Save as onto a file that someone else has open asks: Save anyway overwrites, Cancel keeps the unsaved state", async ({ app, files }) => {
    const { page } = app;
    await openMain(app, "en");
    const target = await makeProject(app, files, "theirs.hcube");
    const lock = writeLock(target, foreignLock(new Date(Date.now() - 5 * 60 * 1000)));
    const lockText = readFileSync(lock, "utf8");
    const original = readFileSync(target);

    await makeSketchWithRectangle(page, 5, 5);
    await files.answerSave(target);
    await fileMenu(page, "saveAs");
    const dialog = page.getByRole("alertdialog", { name: "theirs.hcube is already open" });
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("lock-force")).toHaveText("Save anyway");
    await expect(lockDialog(page)).toContainText("If you save anyway, you overwrite the file that is open there");
    await page.getByTestId("lock-cancel").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    expect(readFileSync(target).equals(original)).toBe(true);
    expect(readFileSync(lock, "utf8")).toBe(lockText);

    await files.answerSave(target);
    await fileMenu(page, "saveAs");
    await expect(dialog).toBeVisible();
    await page.getByTestId("lock-force").click();
    await expect(page.getByTestId("document-name")).toHaveText("theirs.hcube");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect(readFileSync(target).equals(original)).toBe(false);
    expect(readLock(target).user).not.toBe("colleague");
  });
});

const words = {
  en: {
    file: "File",
    system: "Engine message",
    notProject: (n: string) => `${n} is not a HalfCube project file`,
    damaged: (n: string) => `${n} is damaged`,
    newer: (n: string) => `${n} comes from a newer HalfCube version`,
    notProjectText: "HalfCube recognises its files by their content, not by their extension. This file does not have the expected structure. Nothing was changed.",
    damagedText: "The file is a HalfCube project, but it was cut off or altered, or its content does not match its checksum or the document format.",
    newerText: `The file has file format ${DOCUMENT_FORMAT + 1}; this version of HalfCube reads file formats up to ${DOCUMENT_FORMAT} (written by v2099.1.1). Update HalfCube to open the file. It was not opened and stays unchanged.`,
    formatLine: `File format of the file: ${DOCUMENT_FORMAT + 1}`,
    supportedLine: `Highest readable file format: ${DOCUMENT_FORMAT}`,
    writtenLine: "Written by: v2099.1.1",
    untitled: "Untitled",
  },
  de: {
    file: "Datei",
    system: "Meldung der Engine",
    notProject: (n: string) => `${n} ist keine HalfCube-Projektdatei`,
    damaged: (n: string) => `${n} ist beschädigt`,
    newer: (n: string) => `${n} stammt aus einer neueren HalfCube-Version`,
    notProjectText: "HalfCube erkennt seine Dateien am Inhalt, nicht an der Endung. Diese Datei hat den erwarteten Aufbau nicht. Es wurde nichts geändert.",
    damagedText: "Die Datei ist ein HalfCube-Projekt, aber sie ist abgeschnitten oder verändert worden",
    newerText: `Die Datei hat das Dateiformat ${DOCUMENT_FORMAT + 1}; diese Version von HalfCube liest Dateiformate bis ${DOCUMENT_FORMAT} (geschrieben mit v2099.1.1). Aktualisiere HalfCube, um die Datei zu öffnen. Sie wurde nicht geöffnet und bleibt unverändert.`,
    formatLine: `Dateiformat der Datei: ${DOCUMENT_FORMAT + 1}`,
    supportedLine: `Höchstes lesbares Dateiformat: ${DOCUMENT_FORMAT}`,
    writtenLine: "Geschrieben mit: v2099.1.1",
    untitled: "Unbenannt",
  },
} as const;

for (const lang of ["en", "de"] as const) {
  test.describe(`problem dialogs of a file that cannot be opened (${lang === "de" ? "German" : "English"})`, () => {
    const w = words[lang];

    /** Opens `path` through the open dialog and returns the problem notice; the document stays what it was. */
    async function openBad(app: AppUnderTest, files: FilesHarness, path: string, code: string) {
      const { page } = app;
      await files.answerOpen(path);
      await page.keyboard.press("Control+o");
      const notice = page.locator(`[data-testid="file-problem"] [data-error-code="${code}"]`);
      await expect(notice).toBeVisible();
      return notice;
    }

    test("HC-FILE-005: a newer format version is refused, complete and copyable", { tag: "@clipboard" }, async ({ app, files }) => {
      const { page } = app;
      await openMain(app, lang);
      const path = files.path("future.hcube");
      writeFileSync(path, newerFormatFile(DOCUMENT_FORMAT + 1, "v2099.1.1"));
      const notice = await openBad(app, files, path, "HC-FILE-005");
      await expect(notice).toContainText(`${w.newer("future.hcube")} (HC-FILE-005)`);
      // The details are open from the start (defaultOpen) and every line is there: the sentences, the file and the versions.
      await expect(notice).toContainText(w.newerText);
      await expect(notice).toContainText(`${w.file}: ${path}`);
      await expect(notice).toContainText(w.formatLine);
      await expect(notice).toContainText(w.supportedLine);
      await expect(notice).toContainText(w.writtenLine);
      await expect(notice).toContainText(`${w.system}:`);
      await expect(notice).toContainText("v2099.1.1");

      // Nothing cut off: the headline, and every paragraph of the details.
      const clipped = await page.getByTestId("file-problem").evaluate((root) => {
        const bad: string[] = [];
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("p, div.min-w-0"))) {
          const cs = getComputedStyle(el);
          if (cs.textOverflow === "ellipsis") bad.push(`ellipsis: ${el.textContent?.slice(0, 40)}`);
          if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== "visible") bad.push(`clipped: ${el.textContent?.slice(0, 40)}`);
        }
        return bad;
      });
      expect(clipped).toEqual([]);

      // Copy: the clipboard holds the complete message with its code, the file and the versions.
      await notice.locator("button[data-copy-state]").click();
      await expect(notice.locator("button[data-copy-state]")).toHaveAttribute("data-copy-state", "copied");
      const copied = await app.readClipboard();
      for (const part of [w.newer("future.hcube"), "HC-FILE-005", w.newerText, path, w.formatLine, w.supportedLine, w.writtenLine]) {
        expect(copied, `the copied text contains "${part}"`).toContain(part);
      }

      // Closing it leaves the document as it was, and no lock file stays behind for a file that was never opened.
      await page.getByTestId("problem-close").click();
      await expect(page.getByTestId("file-problem")).toHaveCount(0);
      await expect(page.getByTestId("document-name")).toHaveText(w.untitled);
      await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
      expect(existsSync(lockFileOf(path))).toBe(false);
      expect(app.errors).toEqual([]);
    });

    test("HC-FILE-003: a file that is no project, HC-FILE-004: a damaged project", { tag: "@clipboard" }, async ({ app, files }) => {
      const { page } = app;
      await openMain(app, lang);
      const valid = await makeSketchProject(app, files);
      const text = files.path("list.hcube");
      writeFileSync(text, notAProjectFile());
      const damaged = files.path("cut.hcube");
      writeFileSync(damaged, truncated(readFileSync(valid)));

      const first = await openBad(app, files, text, "HC-FILE-003");
      await expect(first).toContainText(`${w.notProject("list.hcube")} (HC-FILE-003)`);
      await expect(first).toContainText(w.notProjectText);
      await expect(first).toContainText(`${w.file}: ${text}`);
      await first.locator("button[data-copy-state]").click();
      await expect(first.locator("button[data-copy-state]")).toHaveAttribute("data-copy-state", "copied");
      const copied = await app.readClipboard();
      for (const part of [w.notProject("list.hcube"), "HC-FILE-003", w.notProjectText, text]) expect(copied).toContain(part);
      await page.getByTestId("problem-close").click();
      await expect(page.getByTestId("file-problem")).toHaveCount(0);

      const second = await openBad(app, files, damaged, "HC-FILE-004");
      await expect(second).toContainText(`${w.damaged("cut.hcube")} (HC-FILE-004)`);
      await expect(second).toContainText(w.damagedText);
      await expect(second).toContainText(`${w.file}: ${damaged}`);
      await expect(second).toContainText(`${w.system}:`);
      await second.locator("button[data-copy-state]").click();
      await expect(second.locator("button[data-copy-state]")).toHaveAttribute("data-copy-state", "copied");
      const copiedDamaged = await app.readClipboard();
      for (const part of [w.damaged("cut.hcube"), "HC-FILE-004", w.damagedText, damaged]) expect(copiedDamaged).toContain(part);
      await page.getByTestId("problem-close").click();

      await expect(page.getByTestId("document-name")).toHaveText(w.untitled);
      expect(existsSync(lockFileOf(text))).toBe(false);
      expect(existsSync(lockFileOf(damaged))).toBe(false);
      expect(app.errors).toEqual([]);
    });
  });
}
