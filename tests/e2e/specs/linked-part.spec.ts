// A part from a file in the real program with the real engine, the whole way: put in so that it stays connected, looked at in the tree and the timeline, refused
// where it would change, its file changed and the new state fetched, and let go of. Pictures lie in _build/screens/linked-part/.
import { copyFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, fileMenu, openMain, saveAs, test, type FilesHarness } from "../support/files.ts";
import { importDialog, openImport, runImport } from "../support/import.ts";
import { bodiesBuilt, boxOn } from "../support/inspect.ts";
import { sizeWindow } from "../support/electron-app.ts";
import { expectNotTruncated } from "../support/layout.ts";
import { documentOf, run, undoByKey } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";
import { colourDistance, decodePng, pixelAt, type Image } from "../support/png.ts";
import { projectEntryBytes } from "../support/project-file.ts";
import { namesAt } from "../support/shelf.ts";

const SHOTS = "_build/screens/linked-part";
/** A round side table: 4 bodies, 19 steps, the parameters Durchmesser and Höhe. */
const PART = join(repoRoot, "website", "assets", "parts", "beistelltisch.hcube");
const STEP = join(repoRoot, "tests", "fixtures", "engine", "step-number-twice.stp");
const BODIES = 4;

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

async function mode(page: Page, value: "light" | "dark"): Promise<void> {
  await page.getByTestId("settings-button").click();
  await page.getByTestId(`mode-${value}`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

async function openProject(page: Page, files: FilesHarness, path: string, bodies: number): Promise<void> {
  await files.answerOpen(path);
  await fileMenu(page, "open");
  // Both documents have the same number of bodies: the name says that the other one is there.
  await expect(page.getByTestId("document-name")).toHaveText(basename(path));
  await bodiesBuilt(page, bodies);
}

for (const value of ["light", "dark"] as const) {
  test(`a part from a file, the whole way (${value})`, async ({ app, files }) => {
    test.setTimeout(300_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, "de");
    await sizeWindow(app.electron, page, 1440, 900);
    const shot = async (name: string): Promise<void> => {
      for (const width of [1440, 960]) {
        await sizeWindow(app.electron, page, width, 900);
        // Windows and dialogs fade in: the picture is taken when they stand.
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/${name}-${width}-${value}.png` });
      }
      await sizeWindow(app.electron, page, 1440, 900);
    };

    // The file the part comes from, and the document it is put into.
    const part = files.path("Beistelltisch.hcube");
    const host = files.path("Wohnzimmer.hcube");
    // A copy of its own: an opened file is locked, and the runs of the two modes work at the same time.
    const original = files.path("Vorlage.hcube");
    copyFileSync(PART, original);
    await openProject(page, files, original, BODIES);
    // The mode is chosen once the first document stands.
    if (value === "dark") await mode(page, "dark");
    await saveAs(page, files, part);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);

    await openImport(page, files, part);
    await expect(page.getByTestId("import-target-insert")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("import-target-linked").click();
    await expect(page.getByTestId("import-target-linked")).toHaveAttribute("aria-checked", "true");
    await expectNotTruncated(page.getByTestId("import-note"), "import-note");
    await shot("01-import");
    await runImport(page);
    await bodiesBuilt(page, BODIES);
    await saveAs(page, files, host);

    const doc = await documentOf(page);
    const component = (doc as unknown as { links: { component: string }[] }).links[0]!.component;
    await expect(page.getByTestId(`tree-linked-component:${component}`)).toBeVisible();
    await expect(page.getByTestId(`timeline-part-${component}`)).toBeVisible();
    await shot("02-part");
    await page.getByTestId(`timeline-part-expand-${component}`).click();
    await expect(page.getByTestId(`timeline-part-steps-${component}`)).toBeVisible();
    await shot("03-timeline-open");
    await page.getByTestId(`timeline-part-expand-${component}`).click();

    // The file is named where one would edit the part.
    await page.getByTestId(`timeline-part-${component}`).dblclick();
    await expect(page.getByTestId("linked-hint-window")).toContainText("Beistelltisch.hcube");
    await shot("04-hint");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("linked-hint-window")).toHaveCount(0);

    // The menu closes when the window changes its size: it is opened once for each width.
    for (const width of [1440, 960]) {
      await sizeWindow(app.electron, page, width, 900);
      await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
      await expect(page.getByTestId("component-menu-takeOver")).toBeVisible();
      // Its material and its look are set in the file.
      await expect(page.getByTestId("menu-material")).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByTestId("menu-appearance")).toHaveAttribute("aria-disabled", "true");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/05-menu-${width}-${value}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("component-menu-takeOver")).toHaveCount(0);
    }
    await sizeWindow(app.electron, page, 1440, 900);
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-properties").click();
    await expect(page.getByTestId("component-file")).toContainText("Beistelltisch.hcube");
    await shot("06-properties");
    await page.keyboard.press("Escape");

    await run(page, "parameters.open", {});
    await expect(page.getByTestId("parameters-dialog")).toBeVisible();
    await page.getByTestId("parameters-dialog").locator('[data-testid^="param-row-"]').first().click();
    await expect(page.getByTestId("param-message-text")).toContainText("kommt aus einer Datei");
    await shot("07-parameters");
    await page.keyboard.press("Escape");

    // A file that is no project cannot be the file of a part: said in words, nothing changed.
    await files.answerOpen(STEP);
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-otherFile").click();
    await expect(page.getByTestId("file-problem")).toContainText("Ein Teil aus Datei braucht eine");
    await shot("07b-not-a-project");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("file-problem")).toHaveCount(0);
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);

    // The file gets a new state.
    await openProject(page, files, part, BODIES);
    const height = (await documentOf(page)).parameters.find((p) => p.name === "Höhe")!;
    await run(page, "parameter.set", { id: height.id, value: "600 mm" });
    await bodiesBuilt(page, BODIES);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await openProject(page, files, host, BODIES);

    // Saved again it is noticed, and the file the part names is read without a dialog.
    await expect(page.getByTestId(`tree-linked-component:${component}`)).toHaveAttribute("data-linked-state", "newer", { timeout: 20_000 });
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-takeOver").click();
    await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });
    await shot("08-take-over");
    await page.getByTestId("take-over-accept").click();
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);
    await bodiesBuilt(page, BODIES);
    await shot("09-taken");

    // The same state once more: nothing to take over.
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-takeOver").click();
    await expect(page.getByTestId("take-over-ok")).toBeVisible({ timeout: 60_000 });
    await shot("10-same");
    await page.getByTestId("take-over-ok").click();

    // Once more the same file: the window says that it is here already.
    await openImport(page, files, part);
    await expect(page.getByTestId("import-already")).toBeVisible();
    await shot("11-already");
    await page.getByTestId("import-cancel").click();
    await expect(importDialog(page)).toHaveCount(0);

    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-detach").click();
    await expect(page.getByTestId(`tree-linked-component:${component}`)).toHaveCount(0);
    await expect(page.getByTestId(`timeline-part-${component}`)).toHaveCount(0);
    await shot("12-detached");
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId(`tree-linked-component:${component}`)).toBeVisible();
  });
}

test("the list of a new state and another document", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openMain(app, "de");
  await sizeWindow(app.electron, page, 1440, 900);
  const original = files.path("Vorlage.hcube");
  copyFileSync(PART, original);
  const part = files.path("Beistelltisch.hcube");
  const host = files.path("Wohnzimmer.hcube");
  await openProject(page, files, original, BODIES);
  await saveAs(page, files, part);
  await fileMenu(page, "new");
  await bodiesBuilt(page, 0);
  await openImport(page, files, part);
  await page.getByTestId("import-target-linked").click();
  await runImport(page);
  await bodiesBuilt(page, BODIES);
  await saveAs(page, files, host);
  const component = ((await documentOf(page)) as unknown as { links: { component: string }[] }).links[0]!.component;
  const heightHere = async (): Promise<string[]> => (await documentOf(page)).parameters.filter((p) => p.name.startsWith("Höhe")).map((p) => (p as unknown as { expression: string }).expression);
  const before = await heightHere();
  await openProject(page, files, part, BODIES);
  const height = (await documentOf(page)).parameters.find((p) => p.name === "Höhe")!;
  await run(page, "parameter.set", { id: height.id, value: "600 mm" });
  await bodiesBuilt(page, BODIES);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await openProject(page, files, host, BODIES);

  const list = async (): Promise<void> => {
    await files.answerOpen(part);
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-otherFile").click();
    await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });
  };

  // A file saved while the list is open holds the old state, and so does its picture. Each save goes to a file of its own, so every one is written.
  let copies = 0;
  const saved = async (): Promise<Image> => {
    const target = files.path(`Stand${++copies}.hcube`);
    await saveAs(page, files, target);
    return decodePng(projectEntryBytes(target, "thumbnails/preview.png"));
  };
  // Two pictures of the same view differ in the smoothing of their edges only: what counts are the pixels that are clearly another colour.
  const share = (a: Image, b: Image): number => {
    let other = 0;
    for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (colourDistance(pixelAt(a, x, y), pixelAt(b, x, y)) > 40) other++;
    return other / (a.width * a.height);
  };
  await list();
  const whileOpen = await saved();
  await expect(page.getByTestId("take-over-accept")).toBeVisible();
  await page.getByTestId("take-over-leave").click();
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  const left = await saved();
  await list();
  await page.getByTestId("take-over-accept").click();
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await bodiesBuilt(page, BODIES);
  const taken = await saved();
  console.log(`[thumbnail] open vs left ${share(whileOpen, left)}, taken vs left ${share(taken, left)}`);
  expect(share(whileOpen, left)).toBeLessThan(0.01);
  expect(share(taken, left)).toBeGreaterThan(0.03);
  await openProject(page, files, host, BODIES);

  // With the keyboard in the list its keys are its own, as with every dialog. With the keyboard back on the window Ctrl+N works, and the list goes with its document.
  const leaveList = (): Promise<void> => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await list();
  await page.getByTestId("take-over-accept").focus();
  await page.keyboard.press("Control+n");
  await expect(page.getByTestId("document-name")).toHaveText("Wohnzimmer.hcube");
  await expect(page.getByTestId("take-over-window")).toBeVisible();
  await leaveList();
  await page.keyboard.press("Control+n");
  await expect(page.getByTestId("document-name")).toHaveText("Unbenannt");
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await bodiesBuilt(page, 0);
  await openProject(page, files, host, BODIES);
  expect(await heightHere()).toEqual(before);

  // Another file opened over the list, by the keyboard and by the menu.
  await list();
  await files.answerOpen(original);
  await leaveList();
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("Vorlage.hcube");
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await bodiesBuilt(page, BODIES);
  await openProject(page, files, host, BODIES);
  expect(await heightHere()).toEqual(before);
  await list();
  await openProject(page, files, part, BODIES);
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await openProject(page, files, host, BODIES);
  expect(await heightHere()).toEqual(before);

  // A file dropped onto the window is not taken while the list is open, as with every dialog.
  await list();
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([80, 75, 3, 4])], "anderes.hcube"));
    for (const type of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  });
  await expect(page.getByTestId("file-notice")).toBeVisible();
  await expect(importDialog(page)).toHaveCount(0);
  await expect(page.getByTestId("take-over-accept")).toBeVisible();

  // And the list still takes the new state.
  await page.getByTestId("take-over-accept").click();
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

  // With unsaved work the question comes first: "cancel" keeps document and list, going on closes the list with its document.
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await openProject(page, files, part, BODIES);
  await run(page, "parameter.set", { id: height.id, value: "700 mm" });
  await bodiesBuilt(page, BODIES);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await openProject(page, files, host, BODIES);
  await run(page, "parameter.add", { name: "Eigen", value: "5 mm" });
  await list();
  await leaveList();
  await page.keyboard.press("Control+n");
  await page.getByTestId("save-cancel").click();
  await expect(page.getByTestId("document-name")).toHaveText("Wohnzimmer.hcube");
  await expect(page.getByTestId("take-over-accept")).toBeVisible();
  await leaveList();
  await page.keyboard.press("Control+n");
  await page.getByTestId("save-discard").click();
  await expect(page.getByTestId("document-name")).toHaveText("Unbenannt");
  await expect(page.getByTestId("take-over-window")).toHaveCount(0);
});

/** A report with every kind of thing to lose and to look at, as the engine would never give it all at once. */
const reportWith = (doubts: number) => ({
  state: "newer",
  file: "Beistelltisch.hcube",
  bodies: { changed: { count: 3, names: ["Tischplatte", "Fußplatte", "Plattenschrauben"] }, added: { count: 1, names: ["Ablage"] }, removed: { count: 1, names: ["Bodenring"] } },
  innerParts: 0,
  losses: [
    { kind: "jointReference", joint: "j1", name: "Deckel drehen", side: "a" },
    { kind: "jointLink", joint: "j2", name: "Schublade folgt" },
    { kind: "analysis", analysis: "a1", name: "Schnitt durch die Mitte", deleted: true },
  ],
  doubts: [
    { kind: "selectionSet", id: "w1", name: "Zapfen", things: [{ before: "Zapfen", after: "Deckel" }] },
    { kind: "joint", id: "j3", name: "Tür", things: [{ after: "Scharnierfläche" }] },
    ...Array.from({ length: doubts }, (_, i) => ({ kind: "selectionSet", id: `w${i + 2}`, name: `Satz ${i + 2}`, things: [{ before: "Bohrung", after: "Fase" }] })),
  ],
  failing: { count: 0, names: [] },
});

for (const value of ["light", "dark"] as const) {
  test(`what a newer state loses and what to look at (${value})`, async ({ app, files }) => {
    test.setTimeout(300_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, "de");
    await sizeWindow(app.electron, page, 1440, 900);
    const original = files.path("Vorlage.hcube");
    copyFileSync(PART, original);
    await openProject(page, files, original, BODIES);
    if (value === "dark") await mode(page, "dark");
    const part = files.path("Beistelltisch.hcube");
    await saveAs(page, files, part);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);
    await openImport(page, files, part);
    await page.getByTestId("import-target-linked").click();
    await runImport(page);
    await bodiesBuilt(page, BODIES);
    const component = ((await documentOf(page)) as unknown as { links: { component: string }[] }).links[0]!.component;

    // The window only draws the report: the command answers with one made up here.
    const answerWith = (doubts: number): Promise<void> =>
      page.evaluate((report) => {
        const commands = (window as unknown as { __halfcube: { model: { commands: { run: (...args: unknown[]) => unknown; realRun?: (...args: unknown[]) => unknown } } } }).__halfcube.model.commands;
        const real = commands.realRun ?? commands.run.bind(commands);
        commands.realRun = real;
        commands.run = (...args: unknown[]) =>
          args[0] === "linkedPart.takeOver" ? Promise.resolve({ ok: true, result: { kind: "ready", report, accept: () => ({ kind: "done" }), cancel: () => undefined } }) : real(...args);
      }, reportWith(doubts));
    const open = async (): Promise<void> => {
      await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
      await page.getByTestId("component-menu-takeOver").click();
      await expect(page.getByTestId("take-over-doubts")).toBeVisible();
    };
    const shot = async (name: string): Promise<void> => {
      for (const width of [1440, 960]) {
        await sizeWindow(app.electron, page, width, 900);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/${name}-${width}-${value}.png` });
      }
      await sizeWindow(app.electron, page, 1440, 900);
    };

    await answerWith(0);
    await open();
    for (const key of ["jointReference", "jointLink", "analysis-a1"]) await expect(page.getByTestId(`linked-row-${key}`)).toBeVisible();
    await expect(page.getByTestId("linked-row-analysis-a1")).toContainText("fällt weg");
    await expect(page.getByTestId("linked-row-holds")).toHaveCount(0);
    await expect(page.getByTestId("linked-doubt-selectionSet-w1")).toContainText("zeigte auf „Zapfen“, jetzt auf „Deckel“");
    await expect(page.getByTestId("linked-doubt-joint-j3")).toContainText("zeigte ins Leere, jetzt auf „Scharnierfläche“");
    await shot("13-losses");
    await page.getByTestId("take-over-leave").click();

    // A long list scrolls inside the window; its buttons stay where they are.
    await answerWith(20);
    await open();
    const window_ = page.getByTestId("take-over-window");
    const before = await window_.boundingBox();
    const view = page.getByTestId("linked-list");
    await expect(view).toHaveAttribute("tabindex", "0");
    expect(await view.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
    await view.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect(page.getByTestId("linked-doubt-selectionSet-w21")).toBeInViewport();
    expect(await window_.boundingBox()).toEqual(before);
    await expect(page.getByTestId("take-over-accept")).toBeInViewport();
    await shot("14-long-list");
  });
}

/** The words of the two rows about lamps, as the list of a new state shows them. */
const LAMP_ROWS = {
  de: { seat: "Leuchte „Oben“ verliert ihre Stelle", target: "Leuchte „Zielt“ verliert ihr Ziel", gone: "Ihre Fläche fehlt" },
  en: { seat: "Light “Oben” loses its place", target: "Light “Zielt” loses its target", gone: "Its face is gone" },
} as const;

for (const lang of ["de", "en"] as const) {
  test(`lamps that lose their place or their target are named by a newer state (${lang})`, async ({ app, files }) => {
    test.setTimeout(300_000);
    const { page } = app;
    mkdirSync(SHOTS, { recursive: true });
    await openMain(app, lang);
    await sizeWindow(app.electron, page, 1440, 900);

    // A part of its own: a base with a raised block joined to it, and a post beside them.
    await page.evaluate(
      (timeline) =>
        (window as unknown as { __halfcube: { model: { document: { commit(next: (now: { components: object[] }) => object): void } } } }).__halfcube.model.document.commit((now) => ({
          ...now,
          nextId: 1000,
          timeline,
          components: now.components.map((c) => ({ ...c, bodies: [{ id: "b1", name: "Sockel", createdBy: "f1", visible: true }, { id: "b2", name: "Pfosten", createdBy: "f3", visible: true }] })),
        })),
      [boxOn("f1", "Base", [0, 0], [400, 200, 50], { body: "b1" }), boxOn("f2", "Block", [100, 0], [80, 80, 150], { body: "b1", operation: "join" }), boxOn("f3", "Post", [400, 0], [60, 60, 200], { body: "b2" })],
    );
    await bodiesBuilt(page, 2);
    const part = files.path("Gestell.hcube");
    const host = files.path("Zimmer.hcube");
    await saveAs(page, files, part);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);
    await openImport(page, files, part);
    await page.getByTestId("import-target-linked").click();
    await runImport(page);
    await bodiesBuilt(page, 2);

    const doc = await documentOf(page);
    const component = (doc as unknown as { links: { component: string }[] }).links[0]!.component;
    const bodyNamed = (name: string): string => doc.components.flatMap((c) => c.bodies).find((b) => b.name === name)!.id;
    const base = bodyNamed("Sockel");
    const onBase = async (x: number, z: number) => ({ body: base, face: (await namesAt(page, base, [x, 0, z])).face, point: { x, y: 0, z } });
    await run(page, "lamp.create", { kind: "bulb", name: "Oben", seat: await onBase(100, 150), lift: 40 });
    await run(page, "lamp.create", { kind: "bulb", name: "Bleibt", seat: await onBase(-150, 50), lift: 40 });
    await run(page, "lamp.create", { kind: "spot", name: "Zielt", seat: await onBase(-60, 50), target: { body: bodyNamed("Pfosten"), point: { x: 400, y: 0, z: 200 } } });
    await saveAs(page, files, host);

    /** What the list of lights says about the three: what each has lost ("" nothing). */
    const lost = async (expected: [string, string, string]): Promise<void> => {
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-render").click();
      const rows = page.getByTestId("lights-list").getByRole("listitem");
      await expect(rows).toHaveCount(3);
      for (const [i, name] of ["Oben", "Bleibt", "Zielt"].entries()) await expect(rows.filter({ hasText: name })).toHaveAttribute("data-missing", expected[i]!);
      if (expected[0] !== "") await expect(rows.filter({ hasText: "Oben" })).toContainText(LAMP_ROWS[lang].gone);
      await page.screenshot({ path: `${SHOTS}/16-lamps-list-${lang}-${expected[0] || "whole"}.png` });
      await page.getByTestId("workspace-button").click();
      await page.getByTestId("workspace-design").click();
    };
    await lost(["", "", ""]);

    // The new state of the file has neither the block nor the post.
    await openProject(page, files, part, 2);
    await run(page, "timeline.delete", { steps: ["f2", "f3"] });
    await bodiesBuilt(page, 1);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await openProject(page, files, host, 2);
    await expect(page.getByTestId(`tree-linked-component:${component}`)).toHaveAttribute("data-linked-state", "newer", { timeout: 20_000 });
    await page.getByTestId(`tree-row-component:${component}`).click({ button: "right" });
    await page.getByTestId("component-menu-takeOver").click();
    await expect(page.getByTestId("take-over-accept")).toBeVisible({ timeout: 60_000 });

    const seatRow = page.getByTestId("linked-row-lampSeat");
    const targetRow = page.getByTestId("linked-row-lampTarget");
    await expect(seatRow).toContainText(LAMP_ROWS[lang].seat);
    await expect(targetRow).toContainText(LAMP_ROWS[lang].target);
    await expect(page.getByTestId("take-over-window")).not.toContainText("Bleibt");
    for (const width of [1440, 960]) {
      await sizeWindow(app.electron, page, width, 900);
      await expectNotTruncated(seatRow, "linked-row-lampSeat");
      await expectNotTruncated(targetRow, "linked-row-lampTarget");
      // Windows and dialogs fade in: the picture is taken when they stand.
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/15-lamps-${lang}-${width}.png` });
    }
    await sizeWindow(app.electron, page, 1440, 900);
    await page.getByTestId("take-over-accept").click();
    await expect(page.getByTestId("take-over-window")).toHaveCount(0);
    await bodiesBuilt(page, 1);
    await lost(["face", "", ""]);

    await undoByKey(page);
    await bodiesBuilt(page, 2);
    await lost(["", "", ""]);
  });
}
