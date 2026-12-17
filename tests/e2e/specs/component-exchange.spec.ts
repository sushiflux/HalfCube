// Components through the function dialogs, the files and the bill of materials in the real program with the real engine: "As new component" in the dialogs of an
// extrusion and a box (one step of undo, nothing moved when a step is edited); an assembly of three levels with umlauts and more than sixty bodies exported to
// STEP and 3MF and read back with its tree, into a new document and into the active component; the choices of the import dialog; the boxes of the export dialog
// and the table of the bill of materials, indented by level. Pictures of the dialogs lie in _build/screens/component-exchange/.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, makeSketchWithRectangle, openMain, test, type FilesHarness } from "../support/files.ts";
import { importDialog, openImport, runImport } from "../support/import.ts";
import { boxOn, documentWith, openScene } from "../support/inspect.ts";
import { expectNothingMoved, expectNotTruncated, snapshot } from "../support/layout.ts";
import { documentOf, openTool, undoDepth } from "../support/materials.ts";

const SHOTS = "_build/screens/component-exchange";
const COLUMNS = 8;
const RODS = 64;

/** Frame (a plate) > Füße (two feet) > Dübel (64 pegs), and a component of its own beside the frame. */
function assembly(): HalfCubeDocument {
  const parts = [
    { ...boxOn("f1", "Platte", [0, 0], [200, 200, 4], { body: "b1" }), component: "c1" },
    { ...boxOn("f2", "Fuß links", [-60, 0], [20, 20, 30], { body: "b2" }), component: "c2" },
    { ...boxOn("f3", "Fuß rechts", [60, 0], [20, 20, 30], { body: "b3" }), component: "c2" },
    ...Array.from({ length: RODS }, (_, i) => ({
      ...boxOn(`f${i + 4}`, `Dübel ${i + 1}`, [-80 + 20 * (i % COLUMNS), -200 - 20 * Math.floor(i / COLUMNS)], [8, 8, 12], { body: `b${i + 4}` }),
      component: "c3",
    })),
    { ...boxOn("f90", "Gehäuse", [0, 200], [60, 40, 25], { body: "b90" }), component: "c4" },
  ];
  const doc = documentWith([], []);
  const component = (id: string, name: string, parent?: string) => ({
    ...doc.components[0]!,
    id,
    name,
    ...(parent ? { parent } : {}),
    bodies: parts.filter((p) => p.component === id).map((p) => ({ id: p.body, name: p.name, createdBy: p.id, visible: true })),
  });
  return {
    ...doc,
    timeline: parts as unknown as HalfCubeDocument["timeline"],
    components: [component("root", "Maschine"), component("c1", "Träger"), component("c2", "Füße", "c1"), component("c3", "Dübel", "c2"), component("c4", "Gehäuse")] as HalfCubeDocument["components"],
  };
}
const TREE = { "Maschine": [], "Maschine/Träger": ["Platte"], "Maschine/Träger/Füße": ["Fuß links", "Fuß rechts"], "Maschine/Träger/Füße/Dübel": Array.from({ length: RODS }, (_, i) => `Dübel ${i + 1}`).sort(), "Maschine/Gehäuse": ["Gehäuse"] };

/** The bodies of every component under its path from the top. */
function treeOf(doc: HalfCubeDocument): Record<string, string[]> {
  const at = new Map(doc.components.map((c) => [c.id, c]));
  const root = doc.components[0]!;
  const path = (c: HalfCubeDocument["components"][number]): string => (c.id === root.id ? c.name : `${path(at.get(c.parent ?? root.id) ?? root)}/${c.name}`);
  return Object.fromEntries(doc.components.map((c) => [path(c), c.bodies.map((b) => b.name).sort()]));
}

async function open(app: Parameters<typeof openScene>[0], lang: "de" | "en" = "de"): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), assembly(), RODS + 4, { scale: 1, lang });
  mkdirSync(SHOTS, { recursive: true });
  return page;
}

async function openExport(page: Page, format: string): Promise<void> {
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-export").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
  await page.getByTestId(`export-format-${format}`).click();
}

async function exportTo(page: Page, files: FilesHarness, name: string): Promise<string> {
  const path = files.path(name);
  await files.answerSave(path);
  await page.getByTestId("export-run").click();
  await expect(page.getByTestId("export-saved")).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
  return path;
}

/** Nothing in the dialog (or the table) reaches past its right edge. The row of steps behind it may: it scrolls. */
async function expectInsideDialog(page: Page, id: string): Promise<void> {
  const out = await page.getByTestId(id).evaluate((el) => {
    const right = el.getBoundingClientRect().right + 1;
    return [...el.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > right && e.closest(".hc-tip") === null).map((e) => `${e.tagName} ${e.textContent?.slice(0, 40) ?? ""}`);
  });
  expect(out, id).toEqual([]);
}

const activate = (page: Page, id: string) => page.evaluate((c) => (window as unknown as { __halfcube: { model: { document: { activateComponent(id: string): unknown } } } }).__halfcube.model.document.activateComponent(c), id);

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

test("as new component: the box in the dialog, one step of undo, its name, off for another result and for a finished step", async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  mkdirSync(SHOTS, { recursive: true });
  await openMain(app, "de");
  await makeSketchWithRectangle(page, 40, 25);
  await page.keyboard.press("e");
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible();
  const box = page.getByTestId("extrude-new-component");
  const name = page.getByTestId("extrude-new-component-name");
  await expect(box).not.toBeChecked();
  const targets = { dialog, row: page.getByTestId("extrude-new-component-row"), ok: page.getByTestId("extrude-ok") };
  const before = await snapshot(page, targets);
  await page.screenshot({ path: `${SHOTS}/extrude-off.png` });
  await box.click();
  await expect(name).toBeVisible();
  expectNothingMoved(before, await snapshot(page, targets), "the box ticked");
  await name.fill("");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  expectNothingMoved(before, await snapshot(page, targets), "no name");
  await page.screenshot({ path: `${SHOTS}/extrude-no-name.png` });
  await name.fill("Gehäuse");
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/extrude-on.png` });
  const steps = await undoDepth(page);
  await page.getByTestId("extrude-ok").click();
  await expect(dialog).toHaveCount(0);
  const made = await documentOf(page);
  expect(treeOf(made)).toMatchObject({ [`${made.components[0]!.name}/Gehäuse`]: [made.components[1]!.bodies[0]!.name] });
  expect(await undoDepth(page)).toBe(steps + 1);

  // Editing the step moves nothing: the box is there, off and locked.
  const step = made.timeline.at(-1)!.id;
  await page.getByTestId(`timeline-step-${step}`).dblclick();
  await expect(dialog).toBeVisible();
  await expect(box).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/extrude-edit.png` });
  await page.getByTestId("extrude-cancel").click();

  // One undo takes the body and its component away.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await documentOf(page)).components.length).toBe(1);
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await documentOf(page)).components.map((c) => c.name)).toContain("Gehäuse");
});

test("three levels with umlauts and 68 bodies go out to STEP and 3MF and come back as they were", async ({ app, files }) => {
  test.setTimeout(300_000);
  const page = await open(app);
  expect(treeOf(await documentOf(page))).toEqual(TREE);

  await openExport(page, "step");
  for (const [id, level] of [["c1", "1"], ["c2", "2"], ["c3", "3"]] as const) await expect(page.getByTestId(`export-component-row-${id}`)).toHaveAttribute("data-level", level);
  await expectInsideDialog(page, "export-dialog");
  await page.screenshot({ path: `${SHOTS}/export.png` });
  const step = await exportTo(page, files, "Maschine.step");
  await openExport(page, "3mf");
  const threeMf = await exportTo(page, files, "Maschine.3mf");

  for (const file of [step, threeMf]) {
    const kind = file.endsWith(".step") ? "step" : "3mf";
    await openImport(page, files, file);
    await expect(page.getByTestId("import-layout-keep")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("import-target-new").click();
    await expect(page.getByTestId("import-body")).toHaveCount(RODS + 4, { timeout: 60_000 });
    await expectNotTruncated(page.getByTestId("import-layout-note"), "the note of the structure");
    await expectInsideDialog(page, "import-dialog");
    const targets = { dialog: importDialog(page), note: page.getByTestId("import-layout-note"), content: page.getByTestId("import-content"), run: page.getByTestId("import-run") };
    const before = await snapshot(page, targets);
    await page.screenshot({ path: `${SHOTS}/import-${kind}-keep.png` });
    for (const layout of ["one", "flat"]) {
      await page.getByTestId(`import-layout-${layout}`).click();
      expectNothingMoved(before, await snapshot(page, targets), `the structure ${layout}`);
      await expectNotTruncated(page.getByTestId("import-layout-note"), `the note of ${layout}`);
      await page.screenshot({ path: `${SHOTS}/import-${kind}-${layout}.png` });
    }
    await page.getByTestId("import-layout-keep").click();
    await page.getByTestId("import-run").click();
    // The open document has unsaved changes: the program asks before it is replaced.
    await page.getByTestId("save-discard").click({ timeout: 3_000 }).catch(() => undefined);
    await expect(importDialog(page)).toHaveCount(0, { timeout: 60_000 });
    const tree = treeOf(await documentOf(page));
    if (kind === "step") expect(tree).toEqual(TREE);
    // The root of a 3MF file has no name of its own there: what it holds is the same.
    else expect(Object.values(tree).sort((a, b) => a.length - b.length)).toEqual(Object.values(TREE).sort((a, b) => a.length - b.length));
  }
});

test("a file comes into the active component as one step of undo, or as a single component", async ({ app, files }) => {
  test.setTimeout(240_000);
  const page = await open(app);
  await openExport(page, "step");
  // Only what is in the feet: the box of a component stands for everything in it.
  await page.getByTestId("export-none").click();
  await page.getByTestId("export-component-c2").click();
  await expect(page.getByTestId("export-count")).toContainText(String(RODS + 2));
  await page.screenshot({ path: `${SHOTS}/export-subtree.png` });
  const step = await exportTo(page, files, "Füße.step");

  await activate(page, "c4");
  const steps = await undoDepth(page);
  await openImport(page, files, step);
  await runImport(page);
  const kept = treeOf(await documentOf(page));
  const under = Object.entries(kept).filter(([path]) => path.startsWith("Maschine/Gehäuse/"));
  expect(under.flatMap(([, bodies]) => bodies)).toHaveLength(RODS + 2);
  expect(under.some(([path]) => path.endsWith("/Füße/Dübel"))).toBe(true);
  expect(await undoDepth(page)).toBe(steps + 1);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => treeOf(await documentOf(page))).toEqual(TREE);

  await openImport(page, files, step);
  await page.getByTestId("import-layout-one").click();
  await runImport(page);
  const one = Object.entries(treeOf(await documentOf(page))).filter(([path]) => path.startsWith("Maschine/Gehäuse/"));
  expect(one.map(([path, bodies]) => [path, bodies.length])).toEqual([["Maschine/Gehäuse/Füße", RODS + 2]]);
});

test("the bill of materials follows the components", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await open(app);
  await openTool(page, "bom");
  await expect(page.getByTestId("bom-table")).toBeVisible();
  for (const [id, level] of [["c1", "0"], ["c2", "1"], ["c3", "2"], ["c4", "0"]] as const) await expect(page.getByTestId(`bom-group-${id}`)).toHaveAttribute("data-level", level);
  await expectInsideDialog(page, "bom-table");
  await page.screenshot({ path: `${SHOTS}/bom.png` });
});
