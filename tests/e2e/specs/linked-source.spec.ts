// Where the file of a linked part is, in the real program: the choice in the dialog is remembered on this computer, the page asks through the bridge and learns no
// path, a changed file is noticed, and a project from elsewhere has nothing touched without a click. The interface for it comes on top of this; here the calls are made directly.
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { SourceFolder, SourceFoldersRequest, SourceLook, SourceRead } from "../../../app/src/files/source-types.ts";
import { expect, fileMenu, openMain, saveAs, test } from "../support/files.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt } from "../support/inspect.ts";
import { documentOf } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const PARTS = join(repoRoot, "website", "assets", "parts");

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

type Bridge = { desktopBridge: { files: { sources: { look(r: unknown): Promise<SourceLook[]>; folders(r: unknown): Promise<SourceFolder[]>; read(s: string): Promise<SourceRead> } } } };

const token = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem("halfcube.session.file")!) as { file: { token: string } }).file.token);
/** The user presses a key that does nothing: the main process answers what is only for a click just after an input it saw itself. */
const act = (page: Page) => page.keyboard.press("Shift");
const lookNow = (page: Page, request: object) => page.evaluate(async (r) => (await (window as unknown as Bridge).desktopBridge.files.sources.look(r)).map((l) => ("head" in l ? { ...l, head: new TextDecoder("latin1").decode(l.head) } : l)), request);
const look = async (page: Page, request: { token: string; links: object[]; asked: boolean }) => {
  if (request.asked) await act(page);
  return lookNow(page, request);
};
const folders = (page: Page, request: SourceFoldersRequest) => page.evaluate((r) => (window as unknown as Bridge).desktopBridge.files.sources.folders(r), request);

test("the place of a chosen file is remembered here, and nowhere else", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openMain(app, "de");
  mkdirSync(files.path("Teile"));
  mkdirSync(files.path("Raum"));
  const part = join(files.path("Teile"), "Tisch.hcube");
  const host = join(files.path("Raum"), "Raum.hcube");
  copyFileSync(join(PARTS, "beistelltisch.hcube"), part);

  // The program is shared with the tests before this one, and it remembers their files too.
  const memory = join(await app.electron.evaluate(({ app: electron }) => electron.getPath("sessionData")), "linked-files.json");
  const remembered = (): string[] => (existsSync(memory) ? (JSON.parse(readFileSync(memory, "utf8")) as { files: unknown[] }).files.map((f) => JSON.stringify(f)) : []);
  const before = new Set(remembered());

  await openImport(page, files, part);
  await page.getByTestId("import-target-insert").click();
  await page.getByTestId("import-target-linked").click();
  await runImport(page);
  await bodiesBuilt(page, 4);
  await saveAs(page, files, host);

  const doc = await documentOf(page);
  const { document, file, digest } = (doc as unknown as { links: { document: string; file: string; digest: string }[] }).links[0]!;
  const own = { document, file };
  expect(own.file).toBe("Tisch.hcube");
  await expect.poll(() => remembered().filter((f) => !before.has(f)).length).toBe(1);

  // What would be written into the project, then the look the program may make by itself.
  const open = await token(page);
  expect(await folders(page, { token: open, from: null, files: [own] })).toEqual([{ kind: "folder", folder: "../Teile" }]);
  const link = { ...own, folder: "../Teile" };
  expect(await look(page, { token: open, links: [link], asked: false })).toMatchObject([{ state: "unchanged", digest, place: "remembered" }]);

  // Another file in its place: noticed, and its manifest is in what came.
  copyFileSync(join(PARTS, "barhocker.hcube"), part);
  const [changed] = await look(page, { token: open, links: [link], asked: false });
  expect(changed).toMatchObject({ state: "head", place: "remembered" });
  expect((changed as unknown as { head: string }).head).toContain('"historyDigest"');
  const readIt = () => page.evaluate(async (s) => {
    const r = await (window as unknown as Bridge).desktopBridge.files.sources.read(s);
    return r.kind === "read" ? { name: r.displayName, bytes: r.bytes.byteLength } : r;
  }, (changed as { source: string }).source);
  await page.evaluate(() => (globalThis as unknown as { document: { body: { click(): void } } }).document.body.click());
  // Longer than an input counts: what the page claims to be a click is none.
  await page.waitForTimeout(10_500);
  expect(await readIt()).toMatchObject({ kind: "error", error: { systemCode: "ECANCELED" } });
  expect(await lookNow(page, { token: open, links: [{ ...link, folder: "../Anders" }], asked: true })).toEqual([{ state: "notLooked", why: "unconfirmed" }]);
  await act(page);
  const read = await readIt();
  expect(read).toEqual({ name: "Tisch.hcube", bytes: readFileSync(part).byteLength });

  // A place only the project names, and a folder that became a link.
  expect(await look(page, { token: open, links: [{ ...link, folder: "../Anders" }], asked: false })).toEqual([{ state: "notLooked", why: "unconfirmed" }]);
  expect(await look(page, { token: open, links: [{ ...link, folder: "//server/share" }], asked: true })).toEqual([{ state: "refused", why: "name" }]);
  renameSync(files.path("Teile"), files.path("Echt"));
  symlinkSync(files.path("Echt"), files.path("Teile"), "junction");
  expect(await look(page, { token: open, links: [link], asked: false })).toEqual([{ state: "notLooked", why: "link" }]);
  expect(await look(page, { token: open, links: [link], asked: true })).toEqual([{ state: "refused", why: "link" }]);

  // A newer state is chosen in a dialog for projects only.
  await files.answerOpen(null);
  await page.evaluate((id) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<unknown> } } } }).__halfcube.model.commands.run("linkedPart.takeOver", { component: id }), (doc as unknown as { links: { component: string }[] }).links[0]!.component);
  expect((await files.calls()).at(-1)).toMatchObject({ kind: "open", extensions: ["hcube"], modal: true });

  // The saved project holds the name of the file and no place of it.
  const saved = readFileSync(host).toString("latin1");
  expect(saved).not.toContain("halfcube-e2e-files");
  await fileMenu(page, "new");
});
