// A newer state of the file of a linked part is noticed in the real program: after the first picture, without a click and without a
// dialog. The interface is not asked here: what it shows comes from the state read below (app/src/files/link-watch.ts).
import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { dialogCount, expect, fileMenu, foreignLock, lockFileOf, openMain, saveAs, test, writeLock, type FilesHarness } from "../support/files.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt } from "../support/inspect.ts";
import { documentOf, run } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const BODIES = 4;

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

interface Watch {
  getState(): { looking: boolean; parts: Map<string, { state: string; file: string; folder?: string; why?: string }>; newer: string[]; missing: string[]; toAsk: string[] };
}
type Hooks = { __halfcube: { model: { commands: { workspace: { files: { linked: Watch } }; run(id: string, params: object, options: object): Promise<{ ok: boolean; result: { kind: string; accept(): unknown } }> } } } };

/** The user presses a key that does nothing: the main process reads and opens files of parts only after an input it saw itself. */
const act = (page: Page) => page.keyboard.press("Shift");

const states = (page: Page) => page.evaluate(() => [...(window as unknown as Hooks).__halfcube.model.commands.workspace.files.linked.getState().parts.values()].map(({ state, file, folder }) => ({ state, file, folder })));
const links = async (page: Page) => ((await documentOf(page)) as unknown as { links: { component: string; folder?: string }[] }).links;

async function open(page: Page, files: FilesHarness, path: string): Promise<void> {
  await files.answerOpen(path);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText(basename(path), { timeout: 30_000 });
  await bodiesBuilt(page, BODIES);
}

test("a newer state is noticed after the picture, taken over without a dialog, and the folder follows a save elsewhere", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openMain(app, "de");
  for (const folder of ["Teile", "Raum", "Archiv"]) mkdirSync(files.path(folder));
  const part = join(files.path("Teile"), "Tisch.hcube");
  const host = join(files.path("Raum"), "Raum.hcube");
  copyFileSync(join(repoRoot, "website", "assets", "parts", "beistelltisch.hcube"), part);

  // Never saved: no folder yet. The first save writes it, and the document does not count as changed.
  await openImport(page, files, part);
  await page.getByTestId("import-target-insert").click();
  await page.getByTestId("import-target-linked").click();
  await runImport(page);
  await bodiesBuilt(page, BODIES);
  expect((await links(page))[0]!.folder).toBeUndefined();
  await saveAs(page, files, host);
  await expect.poll(async () => (await links(page))[0]!.folder).toBe("../Teile");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  expect(await states(page)).toEqual([{ state: "current", file: "Tisch.hcube", folder: "../Teile" }]);
  const { component } = (await links(page))[0]!;

  // The file gets a newer state; the project is opened again and notices it by itself. That the folder is in the file is seen here too.
  await open(page, files, part);
  const height = (await documentOf(page)).parameters.find((p) => p.name === "Höhe")!;
  await run(page, "parameter.set", { id: height.id, value: "600 mm" });
  await bodiesBuilt(page, BODIES);
  await fileMenu(page, "save");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await open(page, files, host);
  await expect.poll(() => states(page), { timeout: 20_000 }).toEqual([{ state: "newer", file: "Tisch.hcube", folder: "../Teile" }]);

  const dialogs = await dialogCount(files, "open");
  await act(page);
  const taken = await page.evaluate(async (id) => {
    const answer = await (window as unknown as Hooks).__halfcube.model.commands.run("linkedPart.takeOver", { component: id, known: true }, { source: "ui" });
    return { kind: answer.result.kind, end: answer.result.accept() };
  }, component);
  expect(taken).toEqual({ kind: "ready", end: { kind: "done", component } });
  expect(await dialogCount(files, "open")).toBe(dialogs);
  await bodiesBuilt(page, BODIES);
  expect(await states(page)).toMatchObject([{ state: "current" }]);
  await run(page, "edit.undo", {});
  expect(await states(page)).toMatchObject([{ state: "newer" }]);
  await run(page, "edit.redo", {});

  // Saved in another place the folder is told from there, and the document stays saved.
  await saveAs(page, files, join(files.path("Teile"), "Raum.hcube"));
  await expect.poll(async () => (await links(page))[0]!.folder).toBeUndefined();
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await fileMenu(page, "new");
});

test("a project from elsewhere looks at nothing until it is asked", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openMain(app, "de");
  for (const folder of ["Teile", "Raum", "Kopie"]) mkdirSync(files.path(folder));
  mkdirSync(join(files.path("Kopie"), "Teile"));
  mkdirSync(join(files.path("Kopie"), "Raum"));
  const part = join(files.path("Teile"), "Tisch.hcube");
  const host = join(files.path("Raum"), "Raum.hcube");
  copyFileSync(join(repoRoot, "website", "assets", "parts", "beistelltisch.hcube"), part);
  await openImport(page, files, part);
  await page.getByTestId("import-target-insert").click();
  await page.getByTestId("import-target-linked").click();
  await runImport(page);
  await bodiesBuilt(page, BODIES);
  await saveAs(page, files, host);
  await expect.poll(async () => (await links(page))[0]!.folder).toBe("../Teile");
  await fileMenu(page, "new");
  await bodiesBuilt(page, 0);

  // Copied together, as to another computer: the relative folder fits, and this computer knows the file of the copy only after the click.
  copyFileSync(part, join(files.path("Kopie"), "Teile", "Tisch.hcube"));
  copyFileSync(host, join(files.path("Kopie"), "Raum", "Raum.hcube"));
  await open(page, files, join(files.path("Kopie"), "Raum", "Raum.hcube"));
  await expect.poll(() => states(page), { timeout: 20_000 }).toMatchObject([{ state: "unseen" }]);
  await act(page);
  expect(await run(page, "linkedPart.look", {})).toMatchObject({ outcome: "done", parts: [{ state: "current", folder: "../Teile" }] });
  await fileMenu(page, "new");
});

test("the file of a part is opened in the place of the document, after the question about unsaved changes", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openMain(app, "de");
  for (const folder of ["Teile", "Raum"]) mkdirSync(files.path(folder));
  const part = join(files.path("Teile"), "Tisch.hcube");
  const host = join(files.path("Raum"), "Raum.hcube");
  copyFileSync(join(repoRoot, "website", "assets", "parts", "beistelltisch.hcube"), part);
  await openImport(page, files, part);
  await page.getByTestId("import-target-insert").click();
  await page.getByTestId("import-target-linked").click();
  await runImport(page);
  await bodiesBuilt(page, BODIES);
  await saveAs(page, files, host);
  const { component } = (await links(page))[0]!;
  const dialogs = await dialogCount(files, "open");
  const name = page.getByTestId("document-name");
  // Not waited for: a question stands between the click and the answer.
  const click = async () => {
    await act(page);
    return page.evaluate((id) => (window as unknown as Hooks).__halfcube.model.commands.run("linkedPart.openFile", { component: id }, { source: "ui" }).then((a) => a.result as unknown), component);
  };

  // Gone: the state of the part comes back, and nobody is asked anything.
  await run(page, "parameter.add", { name: "Eigen", value: "5 mm" });
  renameSync(part, `${part}.weg`);
  expect(await click()).toMatchObject({ kind: "noFile", file: { component, state: "missing" } });
  renameSync(`${part}.weg`, part);

  // Kept, then somebody else has the file, then saved and opened.
  const kept = click();
  await page.getByTestId("save-cancel").click();
  expect(await kept).toEqual({ kind: "cancelled" });
  await expect(name).toHaveText("Raum.hcube");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

  writeLock(part, foreignLock(new Date()));
  const saved = click();
  await page.getByTestId("save-confirm").click();
  await expect(page.getByTestId("lock-dialog")).toBeVisible();
  await expect(page.getByTestId("lock-dialog")).not.toContainText("Teile");
  await page.getByTestId("lock-force").click();
  expect(await saved).toEqual({ kind: "opened" });
  await expect(name).toHaveText("Tisch.hcube");
  await bodiesBuilt(page, BODIES);
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  expect((await documentOf(page)).parameters.some((p) => p.name === "Eigen")).toBe(false);
  expect(await page.evaluate(() => JSON.stringify(sessionStorage.getItem("halfcube.session.file")))).not.toContain("Teile");
  expect([existsSync(lockFileOf(part)), existsSync(lockFileOf(host)), await dialogCount(files, "open")]).toEqual([true, false, dialogs]);

  await open(page, files, host);
  expect((await documentOf(page)).parameters.some((p) => p.name === "Eigen")).toBe(true);
  await fileMenu(page, "new");
});
