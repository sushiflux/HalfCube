// The end of the program and what comes after a crash, each with a program of its own (the shared one of the worker cannot be
// closed or killed): the window asks before it closes with unsaved changes (Cancel keeps it open, Don't save and Save close it),
// a clean end leaves no backup and no lock behind, and after the program was killed the next start offers the backup of the
// document (restore opens it as unsaved work, discard deletes it, "decide later" keeps it) and takes over the stale lock of the
// file silently. The native file dialogs are answered by the test (tests/e2e/support/files.ts).
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { builtBodies } from "../support/components.ts";
import { launchElectron, type LaunchedElectron } from "../support/electron-app.ts";
import {
  chooseUnit,
  fileMenu,
  lockFileOf,
  makeHarness,
  makeSketchWithRectangle,
  readDocument,
  readLock,
  recoveryContainers,
  recoveryNames,
  recoveryRecords,
  saveAs,
  startMain,
  type FilesHarness,
} from "../support/files.ts";
import { documentOf } from "../support/materials.ts";
import { projectEntry } from "../support/project-file.ts";
import { settingsFileOf, writeSettings } from "../support/settings.ts";

interface Session {
  launched: LaunchedElectron;
  page: Page;
  files: FilesHarness;
  dir: string;
}

const cleanups: (() => Promise<void>)[] = [];
test.afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c().catch(() => undefined);
});

/** A program of its own (language `lang`) on the data folder `userData` (a new one when omitted), with the native file dialogs stubbed. */
async function startSession(lang: "en" | "de", userData?: string): Promise<Session> {
  const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-files-"));
  const launched = await launchElectron({ language: lang, ...(userData ? { userDataFolder: userData } : {}) });
  cleanups.push(async () => {
    await launched.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const page = await startMain(launched, lang);
  const files = await makeHarness(launched.app, dir);
  return { launched, page, files, dir };
}

/** Closes the window the way the title bar's X does: the program may veto it. */
const requestClose = (s: Session) =>
  s.launched.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

const windowCount = (s: Session) => s.launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

/** Waits until the autosave has written an entry of a document with this name. */
/** Clicks a button that closes the window: the page can be gone before the click call has returned. */
async function clickThatCloses(target: Locator): Promise<void> {
  await target.click().catch((error: unknown) => {
    if (!String(error).includes("has been closed")) throw error;
  });
}

async function waitForBackup(s: Session, name: string): Promise<void> {
  await expect
    .poll(() => (recoveryContainers(s.launched.userData).length > 0 ? recoveryNames(s.launched.userData) : []), { message: `an automatic backup of ${name}`, timeout: 30_000 })
    .toContain(name);
}

/** The history of the newest backup container of a data folder, or undefined while there is none. */
function recoveryHistory(userData: string): Record<string, unknown> | undefined {
  const name = recoveryContainers(userData).at(-1);
  try {
    return name === undefined ? undefined : (JSON.parse(projectEntry(join(userData, "data", "recovery", name), "history.json")) as Record<string, unknown>);
  } catch {
    // The program is just writing it.
    return undefined;
  }
}

test.describe("closing the window", () => {
  test("a document without changes closes at once", async () => {
    const s = await startSession("en");
    const closed = s.launched.app.waitForEvent("close");
    await requestClose(s);
    await closed;
    expect(recoveryRecords(s.launched.userData)).toEqual([]);
  });

  test("unsaved changes: Cancel and Esc keep the window, Save with a cancelled file dialog keeps it, Don't save closes and leaves no backup", async () => {
    const s = await startSession("en");
    const { page } = s;
    await makeSketchWithRectangle(page);
    await waitForBackup(s, "Untitled");

    await requestClose(s);
    const dialog = page.getByRole("alertdialog", { name: "Save changes to Untitled?" });
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("save-dialog")).toContainText("Then HalfCube closes.");
    await expect(page.getByTestId("save-confirm")).toBeFocused();
    await page.getByTestId("save-cancel").click();
    await expect(dialog).toHaveCount(0);
    expect(await windowCount(s)).toBe(1);
    expect((await readDocument(page)).timeline.map((f) => f.type)).toEqual(["sketch"]);

    await requestClose(s);
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    expect(await windowCount(s)).toBe(1);

    // "Save", but the user cancels the file dialog: the window stays, the work stays.
    await s.files.answerSave(null);
    await requestClose(s);
    await page.getByTestId("save-confirm").click();
    await expect.poll(async () => (await s.files.calls()).filter((c) => c.kind === "save").length).toBe(1);
    await expect(dialog).toHaveCount(0);
    expect(await windowCount(s)).toBe(1);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

    // Don't save: the window closes; the backup of the dropped document goes with it.
    const closed = s.launched.app.waitForEvent("close");
    await requestClose(s);
    await expect(dialog).toBeVisible();
    await clickThatCloses(page.getByTestId("save-discard"));
    await closed;
    expect(recoveryRecords(s.launched.userData)).toEqual([]);
    expect(recoveryContainers(s.launched.userData)).toEqual([]);
  });

  test("unsaved changes: Save writes the file, then the window closes; the file's lock and the backup are gone", async () => {
    const s = await startSession("en");
    const { page } = s;
    await makeSketchWithRectangle(page);
    await waitForBackup(s, "Untitled");
    const target = join(s.dir, "closing.hcube");
    await s.files.answerSave(target);

    const closed = s.launched.app.waitForEvent("close");
    await requestClose(s);
    await clickThatCloses(page.getByTestId("save-confirm"));
    await closed;
    expect(readFileSync(target).subarray(0, 2).toString("latin1")).toBe("PK");
    expect(recoveryRecords(s.launched.userData)).toEqual([]);
    expect(recoveryContainers(s.launched.userData)).toEqual([]);
    // The lock of the saved file is removed at the end of the program, not left next to the project.
    expect(existsSync(lockFileOf(target)), "the lock file next to the project is gone after the window closed").toBe(false);
  });
});

test.describe("after the program was killed", () => {
  test("the offer of the backup comes first, however long the search for backups takes; the introduction waits until it is answered", async () => {
    const first = await startSession("en");
    await makeSketchWithRectangle(first.page);
    await waitForBackup(first, "Untitled");
    await first.launched.kill();

    const second = await startSession("en", first.launched.userData);
    const { page } = second;
    await expect(page.getByTestId("recovery-dialog")).toBeVisible();
    // The same start once more, with the introduction due and a slow search (longer than the moment the introduction waits by itself).
    writeSettings(settingsFileOf(second.launched.userData), { "help.seen": "none" });
    await second.launched.app.evaluate(({ ipcMain }) => {
      type Handler = (...args: unknown[]) => unknown;
      const channel = "halfcube:recovery-list";
      const list = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers.get(channel)!;
      ipcMain.removeHandler(channel);
      ipcMain.handle(channel, async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return list(...args);
      });
    });
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("recovery-dialog")).toBeVisible();
    await expect(page.getByTestId("intro-dialog")).toHaveCount(0);
    await page.getByTestId("recovery-later").click();
    await expect(page.getByTestId("recovery-dialog")).toHaveCount(0);
    await expect(page.getByTestId("intro-dialog")).toBeVisible();
  });

  test("the backup is offered: restore opens it as unsaved work, saving removes the backup", async () => {
    const first = await startSession("en");
    await makeSketchWithRectangle(first.page, 30, 20);
    await waitForBackup(first, "Untitled");
    await first.launched.kill();
    expect(recoveryRecords(first.launched.userData)).toHaveLength(1);

    const second = await startSession("en", first.launched.userData);
    const { page } = second;
    const dialog = page.getByTestId("recovery-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("dialog", { name: "HalfCube did not close properly" })).toBeVisible();
    await expect(dialog).toContainText("There is an automatic backup of one document with changes that had not been saved.");
    const row = page.getByTestId("recovery-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Untitled");
    await expect(row).toContainText("Backed up automatically:");
    await expect(row).toContainText("Never saved");
    await expect(page.getByTestId("recovery-later")).toHaveText("Decide later");
    await expect(page.getByTestId("recovery-restore")).toHaveText("Restore");
    await expect(page.getByTestId("recovery-discard")).toHaveText("Discard");
    // The document of the window is empty until the user decides.
    expect((await readDocument(page)).timeline).toEqual([]);

    await page.getByTestId("recovery-restore").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("document-name")).toHaveText("Untitled");
    // Restored work is unsaved work: the dot is on, and the sketch is back.
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    expect((await readDocument(page)).timeline).toMatchObject([{ type: "sketch", name: "Sketch1" }]);
    // The backup stays until the document is saved or dropped: a second crash would not lose it.
    expect(recoveryRecords(second.launched.userData)).toHaveLength(1);

    const target = join(second.dir, "restored.hcube");
    await second.files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("restored.hcube");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await expect.poll(() => recoveryRecords(second.launched.userData)).toEqual([]);
    await expect.poll(() => recoveryContainers(second.launched.userData)).toEqual([]);
    expect(second.launched.errors).toEqual([]);
  });

  test("a document that belongs to a file comes back under its name, and the file's stale lock is taken over silently", async () => {
    const first = await startSession("en");
    const path = join(first.dir, "part.hcube");
    await makeSketchWithRectangle(first.page);
    await saveAs(first.page, first.files, path);
    await expect.poll(() => recoveryRecords(first.launched.userData)).toEqual([]);
    await chooseUnit(first.page, "cm");
    await waitForBackup(first, "part.hcube");
    expect(existsSync(lockFileOf(path))).toBe(true);
    const deadPid = readLock(path).pid;
    await first.launched.kill();
    // The lock of the killed program is still there.
    expect(existsSync(lockFileOf(path))).toBe(true);

    const second = await startSession("en", first.launched.userData);
    const { page } = second;
    const row = page.getByTestId("recovery-row");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("part.hcube");
    await expect(row).toContainText("Saved file:");
    await expect(row).not.toContainText("was changed since the backup");
    await page.getByTestId("recovery-restore").click();
    // No lock question: it is this program's own lock of a process that is gone.
    await expect(page.getByTestId("lock-dialog")).toHaveCount(0);
    await expect(page.getByTestId("recovery-dialog")).toHaveCount(0);
    await expect(page.getByTestId("document-name")).toHaveText("part.hcube");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
    const restored = await readDocument(page);
    expect(restored.lengthUnit).toBe("cm");
    expect(restored.timeline.map((f) => f.type)).toEqual(["sketch"]);
    expect(readLock(path).pid).toBe(second.launched.pid);
    expect(readLock(path).pid).not.toBe(deadPid);

    // Save goes to the file itself, without a file dialog.
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    expect((await second.files.calls()).filter((c) => c.kind === "save")).toHaveLength(0);
    await expect.poll(() => recoveryRecords(second.launched.userData)).toEqual([]);
    expect(second.launched.errors).toEqual([]);
  });

  test("an assembly comes back as it was: the tree of components, their colours and eyes, where every body and step belongs, and the open rollback marker", async () => {
    const first = await startSession("en");
    const run = async (id: string, params: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const answer = await first.page.evaluate(([i, p]) => (window as unknown as { __halfcube: { model: { commands: { run(i: string, p: unknown): Promise<{ ok: boolean; result?: Record<string, unknown> }> } } } }).__halfcube.model.commands.run(i, p), [id, params] as const);
      expect(answer.ok, `${id} ${JSON.stringify(answer)}`).toBe(true);
      return answer.result!;
    };
    const mm = (value: number) => ({ value, unit: "mm" });
    const block = (x: number, newComponent?: string) => run("box.create", { plane: "xy", width: mm(10), depth: mm(10), height: mm(10), centerX: x, centerY: 0, ...(newComponent ? { newComponent } : {}) });
    // "Head" with "Nozzle" in it and "Frame" beside it, made the way the window makes them; a pattern gives "Frame" two bodies of one step.
    const head = String((await run("component.create", { name: "Head" }))["component"]);
    await block(0);
    await block(20, "Nozzle");
    await run("component.setColor", { component: head, color: 7 });
    await run("component.activate", { component: "root" });
    await run("component.create", { name: "Frame" });
    await block(40);
    const last = String((await block(60))["feature"]);
    await run("component.setVisible", { components: [head], visible: false });
    await run("timeline.rollTo", { before: last });
    const before = await documentOf(first.page);
    expect(before.components.map((c) => [c.name, before.components.find((x) => x.id === c.parent)?.name ?? null, c.bodies.length])).toEqual([[before.components[0]!.name, null, 0], ["Head", null, 1], ["Nozzle", "Head", 1], ["Frame", null, 2]]);
    // The backup that is there when the program dies is the one of the last change.
    await expect.poll(() => recoveryHistory(first.launched.userData)?.["rollbackBefore"], { message: "the automatic backup of the last change", timeout: 30_000 }).toBe(last);
    await first.launched.kill();

    const { page, launched } = await startSession("en", first.launched.userData);
    await page.getByTestId("recovery-restore").click();
    await expect(page.getByTestId("recovery-dialog")).toHaveCount(0);
    const restored = await documentOf(page);
    expect(restored.components).toEqual(before.components);
    expect(restored.timeline).toEqual(before.timeline);
    expect(restored.rollbackBefore).toBe(last);
    // The document opens with the top component active, the hidden one stays hidden, and what stands before the marker is built.
    await expect(page.getByTestId("tree-row-component:root")).toBeVisible();
    await expect.poll(() => builtBodies(page)).toEqual(before.components.flatMap((c) => c.bodies).filter((b) => b.createdBy !== last).map((b) => b.id).sort());
    expect(launched.errors).toEqual([]);
  });

  test("Decide later keeps the backup for the next start; Discard deletes it for good (German)", async () => {
    // The backup carries the document's name as the title bar showed it when it was written, so the German name is written in German.
    const first = await startSession("de");
    await makeSketchWithRectangle(first.page);
    await waitForBackup(first, "Unbenannt");
    await first.launched.kill();

    // "Decide later": the window works as usual, the backup stays on disk.
    const second = await startSession("de", first.launched.userData);
    await expect(second.page.getByTestId("recovery-dialog")).toBeVisible();
    await second.page.getByTestId("recovery-later").click();
    await expect(second.page.getByTestId("recovery-dialog")).toHaveCount(0);
    expect((await readDocument(second.page)).timeline).toEqual([]);
    expect(recoveryRecords(first.launched.userData)).toHaveLength(1);
    // A clean end of this program does not touch backups of other, crashed ones.
    const closed = second.launched.app.waitForEvent("close");
    await requestClose(second);
    await closed;
    expect(recoveryRecords(first.launched.userData)).toHaveLength(1);

    // The next start offers it again; Discard removes it and the dialog goes.
    const third = await startSession("de", first.launched.userData);
    const { page } = third;
    await expect(page.getByRole("dialog", { name: "HalfCube wurde nicht ordnungsgemäß beendet" })).toBeVisible();
    await expect(page.getByTestId("recovery-row")).toContainText("Unbenannt");
    await expect(page.getByTestId("recovery-row")).toContainText("Noch nie gespeichert");
    await expect(page.getByTestId("recovery-later")).toHaveText("Später entscheiden");
    await expect(page.getByTestId("recovery-restore")).toHaveText("Wiederherstellen");
    await expect(page.getByTestId("recovery-discard")).toHaveText("Verwerfen");
    await page.getByTestId("recovery-discard").click();
    // Discarding deletes unsaved work for good, so it asks first; the focus is on "Abbrechen".
    const sure = page.getByRole("alertdialog", { name: "Sicherung verwerfen?" });
    await expect(sure).toContainText("„Unbenannt“");
    await expect(sure.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    await sure.getByRole("button", { name: "Verwerfen" }).click();
    await expect(page.getByTestId("recovery-dialog")).toHaveCount(0);
    await expect.poll(() => recoveryRecords(first.launched.userData)).toEqual([]);
    await expect.poll(() => recoveryContainers(first.launched.userData)).toEqual([]);
    expect((await readDocument(page)).timeline).toEqual([]);
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    // Nothing left to offer: a menu "New" runs without any question.
    await fileMenu(page, "new");
    await expect(page.getByTestId("save-dialog")).toHaveCount(0);
    expect(third.launched.errors).toEqual([]);
  });
});
