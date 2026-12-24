// What the program shows of the files of linked parts, with real files and the real engine: a file changes while the project is open and the window gets the focus,
// the sign and the quiet line appear, the new states are fetched one after another, a file goes away, and a newer state that loses a reference and moves another one
// says so. Pictures lie in _build/screens/linked-watch/.
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, fileMenu, openMain, saveAs, test, type FilesHarness } from "../support/files.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt } from "../support/inspect.ts";
import { sizeWindow } from "../support/electron-app.ts";
import { expectNotTruncated } from "../support/layout.ts";
// F1 opens the manual: it is built for this run.
import "../support/manual-folder.ts";
import { documentOf, run } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const SHOTS = "_build/screens/linked-watch";
const asset = (name: string): string => join(repoRoot, "website", "assets", "parts", name);
/** A round side table (4 bodies, the parameter Höhe) and a monitor (7 bodies, the parameter Bildschirmdiagonale). */
const TABLE = asset("beistelltisch.hcube");
const SCREEN = asset("monitor.hcube");
/** The program looks by itself at most this often (link-watch.ts). */
const LOOK_WAIT_MS = 31_000;

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

const links = async (page: Page): Promise<{ component: string }[]> => ((await documentOf(page)) as unknown as { links: { component: string }[] }).links;

async function mode(page: Page, value: "light" | "dark"): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId(`mode-${value}`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

async function open(page: Page, files: FilesHarness, path: string, bodies: number): Promise<void> {
  await files.answerOpen(path);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText(basename(path), { timeout: 30_000 });
  await bodiesBuilt(page, bodies);
}

/** The user comes back from another window. */
async function comeBack(page: Page): Promise<void> {
  await page.waitForTimeout(LOOK_WAIT_MS);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function putIn(page: Page, files: FilesHarness, path: string): Promise<void> {
  await openImport(page, files, path);
  await page.getByTestId("import-target-linked").click();
}

/** A new state of a project file, made by the program itself. */
async function changed(page: Page, files: FilesHarness, from: string, to: string, bodies: number, parameter: string, value: string): Promise<void> {
  await open(page, files, from, bodies);
  const found = (await documentOf(page)).parameters.find((p) => p.name === parameter)!;
  await run(page, "parameter.set", { id: found.id, value });
  await bodiesBuilt(page, bodies);
  await saveAs(page, files, to);
}

async function choose(page: Page, id: "design" | "animation"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

const shots = (app: { electron: Parameters<typeof sizeWindow>[0]; page: Page }, value: string) => async (name: string): Promise<void> => {
  for (const width of [1440, 960]) {
    await sizeWindow(app.electron, app.page, width, 900);
    await app.page.waitForTimeout(400);
    await app.page.screenshot({ path: `${SHOTS}/${name}-${width}-${value}.png` });
  }
  await sizeWindow(app.electron, app.page, 1440, 900);
};

for (const value of ["light", "dark"] as const) {
  test(`files that change, go away and come back (${value})`, async ({ app, files }) => {
    test.setTimeout(420_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, "de");
    await sizeWindow(app.electron, page, 1440, 900);
    const shot = shots(app, value);
    for (const folder of ["Teile", "Neu", "Raum", "Weg"]) mkdirSync(files.path(folder));
    const table = join(files.path("Teile"), "Tisch.hcube");
    const screen = join(files.path("Teile"), "Monitor.hcube");
    copyFileSync(TABLE, table);
    copyFileSync(SCREEN, screen);
    // The new states are made first, away from the files the project will name.
    copyFileSync(TABLE, join(files.path("Weg"), "TischVorlage.hcube"));
    copyFileSync(SCREEN, join(files.path("Weg"), "MonitorVorlage.hcube"));
    await changed(page, files, join(files.path("Weg"), "TischVorlage.hcube"), join(files.path("Neu"), "Tisch.hcube"), 4, "Höhe", "600 mm");
    if (value === "dark") await mode(page, "dark");
    await changed(page, files, join(files.path("Weg"), "MonitorVorlage.hcube"), join(files.path("Neu"), "Monitor.hcube"), 7, "Bildschirmdiagonale", "32 in");
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);

    // Before linking, the window says what the project will note about the place of the file.
    await putIn(page, files, table);
    await expect(page.getByTestId("import-written-place")).toHaveAttribute("data-why", "later");
    await expectNotTruncated(page.getByTestId("import-note"), "import-note");
    await shot("01-import-later");
    await runImport(page);
    await bodiesBuilt(page, 4);
    const host = join(files.path("Raum"), "Raum.hcube");
    await saveAs(page, files, host);
    await putIn(page, files, screen);
    await expect(page.getByTestId("import-written-place")).toHaveAttribute("data-why", "near");
    await expect(page.getByTestId("import-written-place")).toContainText("../Teile");
    // The dialog is not higher than its room: it does not scroll.
    expect(await page.getByTestId("import-right").evaluate((e) => { const view = e.closest(".overflow-y-auto")!; return view.scrollHeight - view.clientHeight; })).toBeLessThanOrEqual(0);
    await shot("02-import-near");
    await runImport(page);
    await bodiesBuilt(page, 11);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    const [first, second] = (await links(page)).map((l) => l.component) as [string, string];
    const signOf = (component: string) => page.getByTestId(`tree-linked-component:${component}`);
    await expect(signOf(first)).toHaveAttribute("data-linked-state", "ok");
    await expect(page.getByTestId("status-linked-files")).toHaveCount(0);

    // Both files change while the project is open; coming back to the window shows it, without a dialog.
    copyFileSync(join(files.path("Neu"), "Tisch.hcube"), table);
    copyFileSync(join(files.path("Neu"), "Monitor.hcube"), screen);
    await comeBack(page);
    await expect(signOf(first)).toHaveAttribute("data-linked-state", "newer", { timeout: 20_000 });
    await expect(signOf(second)).toHaveAttribute("data-linked-state", "newer");
    await expect(page.getByTestId("status-linked-newer")).toHaveText("2 Teile haben einen neuen Stand");
    await shot("03-noticed");
    for (const width of [1440, 960]) {
      await sizeWindow(app.electron, page, width, 900);
      await page.getByTestId("status-linked-newer").click();
      await expect(page.getByTestId(`linked-new-${first}`)).toContainText("Tisch.hcube · heute, ");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/04-new-list-${width}-${value}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("linked-new-list")).toHaveCount(0);
    }
    await sizeWindow(app.electron, page, 1440, 900);

    // A double-click says when the new state was saved and offers to get it.
    await page.getByTestId(`timeline-part-${first}`).dblclick();
    await expect(page.getByTestId("linked-hint-file-state")).toContainText("Neuer Stand da, gespeichert heute, ");
    await expect(page.getByTestId("linked-hint-take-over")).toBeFocused();
    await shot("04b-hint-newer");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("linked-hint-window")).toHaveCount(0);

    // All new states, one after another: the first is taken, the second left.
    await page.getByTestId("status-linked-newer").click();
    await page.getByTestId("linked-new-all").click();
    await expect(page.getByTestId("take-over-number")).toHaveText("1 von 2", { timeout: 60_000 });
    await shot("05-all-first");
    await page.getByTestId("take-over-accept").click();
    await expect(page.getByTestId("take-over-number")).toHaveText("2 von 2", { timeout: 60_000 });
    await page.getByTestId("take-over-leave").click();
    await expect(page.getByTestId("take-over-summary")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("summary-row-taken")).toContainText("1 Teil hat den neuen Stand");
    await expect(page.getByTestId("summary-row-left")).toContainText("1 Teil gelassen");
    await shot("06-all-summary");
    await page.getByTestId("take-over-summary-done").click();
    await expect(signOf(first)).toHaveAttribute("data-linked-state", "ok");
    await expect(signOf(second)).toHaveAttribute("data-linked-state", "newer");
    await expect(page.getByTestId("status-linked-newer")).toHaveText("Ein Teil hat einen neuen Stand");

    // The second one with a click on its sign.
    await signOf(second).click();
    await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("take-over-file")).toContainText("Monitor.hcube · heute, ");
    await shot("07-one");
    await page.getByTestId("take-over-accept").click();
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);
    await expect(page.getByTestId("status-linked-files")).toHaveCount(0);
    await expect(signOf(second)).toHaveAttribute("data-linked-state", "ok");

    // A file goes away.
    renameSync(table, join(files.path("Weg"), "Tisch.hcube"));
    await comeBack(page);
    await expect(signOf(first)).toHaveAttribute("data-linked-state", "missing", { timeout: 20_000 });
    await expect(page.getByTestId("status-linked-missing")).toHaveText("Eine Datei nicht gefunden");
    await shot("08-missing");
    await page.getByTestId("status-linked-missing").click();
    await expect(page.getByTestId("component-file-state")).toContainText("Datei nicht gefunden.");
    await expect(page.getByTestId("component-open-file")).toBeDisabled();
    await shot("09-missing-properties");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("component-properties")).toHaveCount(0);
    await page.getByTestId(`tree-row-component:${first}`).click({ button: "right" });
    await expect(page.getByTestId("component-menu-openFile")).toHaveAttribute("aria-disabled", "true");
    await page.getByTestId("component-menu-takeOver").click();
    await expect(page.getByTestId("take-over-no-file")).toBeVisible({ timeout: 30_000 });
    await shot("10-no-file");

    // The same content under another name, chosen in the dialog: nothing of the part is different, so nothing is asked.
    const copy = join(files.path("Teile"), "TischKopie.hcube");
    copyFileSync(join(files.path("Weg"), "Tisch.hcube"), copy);
    await files.answerOpen(copy);
    await page.getByTestId("no-file-other").click();
    await expect(page.getByTestId("status-notice")).toContainText("Am Teil hat sich nichts geändert.", { timeout: 60_000 });
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);
    await expect(signOf(first)).toHaveAttribute("data-linked-state", "ok");

    // "Nachsehen" says what it found.
    await page.getByTestId(`tree-row-component:${first}`).click({ button: "right" });
    for (const width of [1440, 960]) {
      await sizeWindow(app.electron, page, width, 900);
      if (width === 960) await page.getByTestId(`tree-row-component:${first}`).click({ button: "right" });
      await expect(page.getByTestId("component-menu-lookFile")).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/11-menu-${width}-${value}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("component-menu-lookFile")).toHaveCount(0);
    }
    await sizeWindow(app.electron, page, 1440, 900);
    await page.getByTestId(`tree-row-component:${first}`).click({ button: "right" });
    await page.getByTestId("component-menu-lookFile").click();
    await expect(page.getByTestId("status-notice")).toContainText("Kein neuer Stand. Nachgesehen heute, ", { timeout: 20_000 });

    // A double-click says which file it is, and opens it.
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await page.getByTestId(`timeline-part-${first}`).dblclick();
    await expect(page.getByTestId("linked-hint-file-state")).toContainText("Kein neuer Stand.");
    await shot("12-hint");
    await page.getByTestId("linked-hint-open-file").click();
    await expect(page.getByTestId("document-name")).toHaveText("TischKopie.hcube", { timeout: 30_000 });
    await expect(page.getByTestId("linked-hint-window")).toHaveCount(0);
  });

  test(`what a newer state of a file loses and what to look at, from two copies that went apart (${value})`, async ({ app, files }) => {
    test.setTimeout(300_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, "de");
    await sizeWindow(app.electron, page, 1440, 900);
    const shot = shots(app, value);
    for (const folder of ["Teile", "Raum", "Vorlagen"]) mkdirSync(files.path(folder));
    const part = join(files.path("Teile"), "Tisch.hcube");
    const other = join(files.path("Vorlagen"), "Anders.hcube");

    /** Saves the side table with boxes of its own added, as somebody who went on in a copy would. */
    const copyWith = async (to: string, boxes: readonly { name: string; x: number; size: number }[], bodies: number): Promise<void> => {
      const template = join(files.path("Vorlagen"), `vorlage-${basename(to)}`);
      copyFileSync(TABLE, template);
      await open(page, files, template, 4);
      await page.evaluate((list) => {
        type Doc = { timeline: unknown[]; components: { id: string; bodies: unknown[] }[] };
        const store = (window as unknown as { __halfcube: { model: { document: { newId(kind: string): string; commit(change: (d: Doc) => Doc): void } } } }).__halfcube.model.document;
        for (const box of list) {
          const feature = store.newId("f");
          const body = store.newId("b");
          const q = { value: box.size, unit: "mm" };
          const step = { id: feature, type: "box", name: box.name, component: "root", plane: { kind: "originPlane", plane: "xy" }, center: { x: box.x, y: 0 }, width: q, depth: q, height: q, operation: "newBody", body };
          store.commit((d) => ({ ...d, timeline: [...d.timeline, step], components: d.components.map((c) => (c.id === "root" ? { ...c, bodies: [...c.bodies, { id: body, name: box.name, createdBy: feature, visible: true }] } : c)) }));
        }
      }, boxes);
      await bodiesBuilt(page, bodies);
      await saveAs(page, files, to);
    };
    await copyWith(part, [{ name: "Zapfen", x: 400, size: 40 }, { name: "Stift", x: 600, size: 30 }], 6);
    if (value === "dark") await mode(page, "dark");
    await copyWith(other, [{ name: "Deckel", x: -500, size: 120 }], 5);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);

    await putIn(page, files, part);
    await runImport(page);
    await bodiesBuilt(page, 6);
    const [component] = (await links(page)).map((l) => l.component) as [string];
    const inPart = (await documentOf(page)).components.flatMap((c) => c.bodies);
    const id = (name: string): string => (inPart as { id: string; name: string }[]).find((b) => b.name === name)!.id;
    await run(page, "selectionSet.create", { name: "Zum Drucken", members: [{ kind: "body", body: id("Zapfen") }, { kind: "body", body: id("Stift") }] });
    const host = join(files.path("Raum"), "Raum.hcube");
    await saveAs(page, files, host);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);

    copyFileSync(other, part);
    await open(page, files, host, 6);
    const sign = page.getByTestId(`tree-linked-component:${component}`);
    await expect(sign).toHaveAttribute("data-linked-state", "newer", { timeout: 20_000 });
    await sign.click();
    await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("linked-row-removed")).toContainText("Stift");
    await expect(page.locator('[data-testid^="linked-row-set-"]')).toContainText("Zum Drucken");
    await expect(page.getByTestId("take-over-doubts")).toContainText("zeigte auf");
    await expect(page.getByTestId("take-over-doubts")).toContainText("Deckel");
    await shot("13-real-losses");
    await page.getByTestId("take-over-accept").click();
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);
    await bodiesBuilt(page, 5);
  });
}

test("the keyboard stays with the user, a held key acts once, and what cannot run says why", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openMain(app, "de");
  await sizeWindow(app.electron, page, 1440, 900);
  for (const folder of ["Teile", "Neu", "Raum", "Weg"]) mkdirSync(files.path(folder));
  const table = join(files.path("Teile"), "Tisch.hcube");
  const other = join(files.path("Teile"), "Anders.hcube");
  copyFileSync(TABLE, table);
  copyFileSync(SCREEN, other);
  copyFileSync(TABLE, join(files.path("Weg"), "TischVorlage.hcube"));
  await changed(page, files, join(files.path("Weg"), "TischVorlage.hcube"), join(files.path("Neu"), "Tisch.hcube"), 4, "Höhe", "600 mm");
  await fileMenu(page, "new");
  await bodiesBuilt(page, 0);
  await putIn(page, files, table);
  await runImport(page);
  await bodiesBuilt(page, 4);
  const host = join(files.path("Raum"), "Raum.hcube");
  await saveAs(page, files, host);
  const notice = page.getByTestId("status-notice");
  const failure = page.getByTestId("take-over-failure");
  const focus = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.tagName);
  const occurrences = async () => ((await documentOf(page)) as unknown as { occurrences?: unknown[] }).occurrences ?? [];

  // "Once more" placed with a double-click places once: one undo takes it all back.
  const before = await occurrences();
  await putIn(page, files, table);
  await page.getByTestId("import-place-again").dblclick();
  await expect(page.getByTestId("import-dialog")).toHaveCount(0);
  await run(page, "linkedPart.look", {});
  expect((await occurrences()).length).toBeGreaterThan(before.length);
  await run(page, "edit.undo", {});
  expect(await occurrences()).toEqual(before);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  const component = (await links(page))[0]!.component;
  const step = page.getByTestId(`timeline-part-${component}`);
  const sign = page.getByTestId(`tree-linked-component:${component}`);

  // Something changes in the background while a name is typed: the window says it and leaves the keyboard alone.
  await step.dblclick();
  await expect(page.getByTestId("linked-hint-open-file")).toBeFocused();
  await page.getByTestId("tree-row-component:root").click();
  await page.keyboard.press("F2");
  await expect.poll(focus).toBe("tree-rename");
  const typed = await focus();
  copyFileSync(join(files.path("Neu"), "Tisch.hcube"), table);
  // The program looks on asking only right after a real input.
  await page.keyboard.press("Shift");
  await run(page, "linkedPart.look", {});
  await expect(page.getByTestId("linked-hint-take-over")).toBeVisible();
  expect(await focus()).toBe(typed);
  await page.keyboard.press("Escape");
  await page.getByTestId("linked-hint-window-close").click();

  // In the menu of the part the block "Durchsichtigkeit" goes like a submenu when the pointer rests on another entry, and Esc still takes the preview back.
  const row = page.getByTestId(`tree-row-component:${component}`);
  const block = page.getByTestId("transparency-submenu");
  const stored = async () => JSON.stringify((await documentOf(page)).components);
  const untouched = await stored();
  await row.click({ button: "right" });
  await expect(block).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.getByTestId("component-menu-takeOver").hover();
  await expect(block).toBeHidden();
  await expect(page.getByTestId("transparency-entry")).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("transparency-entry").hover();
  await expect(block).toBeVisible();
  // Across another entry into the block: it stays.
  await page.getByTestId("component-menu-takeOver").hover();
  await page.getByTestId("transparency-slider").hover();
  await page.waitForTimeout(500);
  await expect(block).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
  expect(await stored()).toBe(untouched);
  // The book and F1 open the chapter of the parts from a file for the chosen part.
  await row.click();
  await page.keyboard.press("F1");
  const manual = page.getByTestId("help-panel");
  await expect(manual).toHaveAttribute("data-section", "s-9-61");
  await page.keyboard.press("F1");
  await expect(manual).toBeHidden();
  await page.getByTestId("tree-row-component:root").click();

  // In the animation workspace and in a sketch the parts say why nothing happens, never an error.
  await choose(page, "animation");
  await page.getByTestId("status-linked-newer").click();
  await expect(notice).toContainText("Geht in der Konstruktion");
  await expect(page.getByTestId("linked-new-list")).toHaveCount(0);
  await choose(page, "design");
  // A window of a part stays away there like every window that changes the model, and comes back without taking the focus. F1 from inside it opens the chapter.
  await step.dblclick();
  const hint = page.getByTestId("linked-hint-window");
  await expect(hint).toBeVisible();
  await page.keyboard.press("F1");
  await expect(manual).toHaveAttribute("data-section", "s-9-61");
  await page.keyboard.press("F1");
  await expect(manual).toBeHidden();
  await choose(page, "animation");
  await expect(hint).toHaveCount(0);
  await choose(page, "design");
  await expect(hint).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.closest("[data-linked-window]") ?? null)).toBeNull();
  await expect(failure).toHaveCount(0);
  await page.getByTestId("linked-hint-window-close").click();
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await sign.click();
  await expect(notice).toContainText("Beende zuerst die Skizze.");
  await expect(failure).toHaveCount(0);
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);

  // A held Enter gets the new state once and does not accept the list that appears under it; closing gives the keyboard back.
  await step.dblclick();
  await expect(page.getByTestId("linked-hint-take-over")).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(page.getByTestId("take-over-accept")).toBeFocused({ timeout: 60_000 });
  await page.keyboard.down("Enter");
  await page.waitForTimeout(500);
  await expect(page.getByTestId("take-over-accept")).toBeVisible();
  await page.keyboard.up("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await expect.poll(focus).toBe(`timeline-part-${component}`);

  // Another project taken over: the message names the part, not an id of the program.
  await files.answerOpen(other);
  await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
  await page.getByTestId("component-menu-otherFile").click();
  await page.getByTestId("take-over-accept").click({ timeout: 60_000 });
  await expect(notice).toContainText("„Tisch“ hat jetzt den neuen Stand");

  // "Datei öffnen" with a held Enter: the question about unsaved changes is not answered by the repeats, and the part stays linked.
  const now = (await links(page))[0]!.component;
  const nowStep = page.getByTestId(`timeline-part-${now}`);
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
  await nowStep.dblclick();
  await expect(page.getByTestId("linked-hint-open-file")).toBeFocused();
  await page.keyboard.down("Enter");
  await expect(page.getByTestId("save-confirm")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.down("Enter");
  await page.waitForTimeout(500);
  await expect(page.getByTestId("save-confirm")).toBeVisible();
  await page.keyboard.up("Enter");
  await page.getByTestId("save-cancel").click();
  await expect(page.getByTestId("linked-hint-window")).toHaveCount(0);
  expect(await links(page)).toHaveLength(1);
  await expect.poll(focus).toBe(`timeline-part-${now}`);

  // Detached with the keyboard: the focus does not fall to nothing.
  await nowStep.dblclick();
  await page.getByTestId("linked-hint-detach").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("linked-hint-window")).toHaveCount(0);
  await expect.poll(() => links(page).then((l) => l?.length ?? 0)).toBe(0);
  await expect.poll(focus).not.toBe("BODY");
});
