// Importing STEP, 3MF, STL and OBJ files through the import dialog (Datei → Importieren…, or Open with a file that is no project) in the real program with the
// real engine. The scene (a cube 20 x 20 x 20 of brass and a cylinder of radius 10 and height 30) is exported by the program itself; the files are then read
// through the (stubbed) native open dialog. A STEP file becomes one base step holding both solids with their names and volumes; a 3MF file becomes one mesh step
// per object, grouped. The document is untitled and unsaved, and saving it as a project and opening it again brings the imported bodies back without the source
// file. The dialog names the unit of the file (a STEP file in inches, converted by the engine), offers a unit for a mesh file that names none, says what the
// reading found, and refuses a file that cannot be read.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, readDocument, test, type FilesHarness } from "../support/files.ts";
import { boxTriangles, measureScene, openScene, stlBinary } from "../support/inspect.ts";
import { run } from "../support/materials.ts";
import { importDialog, openImport, runImport } from "../support/import.ts";

const CUBE = 20 * 20 * 20;
const POST = Math.PI * 10 * 10 * 30;

async function exportAs(page: Page, files: FilesHarness, format: "step" | "3mf", name: string): Promise<string> {
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-export").click();
  await expect(page.getByTestId("export-dialog")).toBeVisible();
  await page.getByTestId(`export-format-${format}`).click();
  const path = files.path(name);
  await files.answerSave(path);
  await page.getByTestId("export-run").click();
  await expect(page.getByTestId("export-saved")).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("export-dialog")).toHaveCount(0);
  return path;
}

/** Opens a project through Ctrl+O, answering "discard" if the program asks about unsaved changes. */
async function openFile(page: Page, files: FilesHarness, path: string): Promise<void> {
  await files.answerOpen(path);
  await page.keyboard.press("Control+o");
  await dropChanges(page);
}

/** Opens a file to import through Ctrl+O: the import dialog is there, the target is a new document; "Importieren" takes it over. */
async function openAsImport(page: Page, files: FilesHarness, path: string): Promise<void> {
  await files.answerOpen(path);
  await page.keyboard.press("Control+o");
  // Open asks about unsaved changes before the file dialog; the import dialog does not ask a second time.
  await dropChanges(page);
  await expect(importDialog(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-content")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("import-target-new")).toHaveAttribute("aria-checked", "true");
  await runImport(page);
  await expect(page.getByTestId("save-discard")).toHaveCount(0);
}

/** The same STEP file with its length unit changed to inches: the numbers stay, the file now says they are inches. */
function inInches(path: string): string {
  const text = readFileSync(path, "latin1");
  // Every context of the file (the file has one per product) names its unit, so all of them are changed.
  const unit = /\(\s*LENGTH_UNIT\(\)\s*NAMED_UNIT\(\*\)\s*SI_UNIT\(\.MILLI\.,\.METRE\.\)\s*\)/g;
  expect(text.match(unit)?.length ?? 0).toBeGreaterThan(0);
  const replaced = text
    .replace(unit, "( CONVERSION_BASED_UNIT('INCH',#990001) LENGTH_UNIT() NAMED_UNIT(#990002) )")
    .replace(/ENDSEC;\s*END-ISO-10303-21;\s*$/, "#990001 = LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#990003);\n#990002 = DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.);\n#990003 = ( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) );\nENDSEC;\nEND-ISO-10303-21;\n");
  expect(replaced).toContain("CONVERSION_BASED_UNIT");
  const out = path.replace(/\.step$/, "-inch.step");
  writeFileSync(out, replaced, "latin1");
  return out;
}

/** Answers "Save changes?" with "Don't save" when the program asks. */
async function dropChanges(page: Page): Promise<void> {
  const discard = page.getByTestId("save-discard");
  const asked = await discard.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false);
  if (asked) await discard.click();
}

interface Imported {
  steps: { type: string; name: string }[];
  groups: number;
  bodies: { name: string; createdBy: string }[];
}

const imported = (page: Page): Promise<Imported> =>
  page.evaluate(() => {
    type Doc = { timeline: { type: string; name: string }[]; stepGroups?: unknown[]; components: { bodies: { name: string; createdBy: string }[] }[] };
    const model = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): Doc } } } }).__halfcube.model;
    const doc = model.document.getSnapshot();
    return {
      steps: doc.timeline.map((f) => ({ type: f.type, name: f.name })),
      groups: (doc.stepGroups ?? []).length,
      bodies: doc.components.flatMap((c) => c.bodies.map((b) => ({ name: b.name, createdBy: b.createdBy }))),
    };
  });

async function expectVolumes(page: Page, tolerance: number): Promise<void> {
  await expect
    .poll(async () => (await readDocument(page)).volumes.sort((a, b) => a - b), { timeout: 60_000 })
    .toHaveLength(2);
  const [small, large] = (await readDocument(page)).volumes.sort((a, b) => a - b);
  expect(Math.abs(small! - CUBE) / CUBE).toBeLessThan(tolerance);
  expect(Math.abs(large! - POST) / POST).toBeLessThan(tolerance);
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

test("a STEP and a 3MF file open as new documents: one base step with exact solids, one mesh step per 3MF object", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "en", scale: 1 });
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass", language: "en" });
  const step = await exportAs(page, files, "step", "Part-CAD.step");
  const threeMf = await exportAs(page, files, "3mf", "Part-print.3mf");
  expect(readFileSync(step).subarray(0, 13).toString("latin1")).toBe("ISO-10303-21;");

  // STEP: the open dialog offers the import formats; the import dialog shows the file, the unit and the bodies, and "Importieren" makes one base step with
  // both solids, named as in the file.
  await files.answerOpen(step);
  await page.keyboard.press("Control+o");
  await dropChanges(page);
  await expect(importDialog(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-file-name")).toHaveText("Part-CAD.step");
  await expect(page.getByTestId("import-format")).toContainText("STEP");
  await expect(page.getByTestId("import-body")).toHaveCount(2, { timeout: 60_000 });
  await expect(page.getByTestId("import-content")).toContainText("Cube");
  await expect(page.getByTestId("import-unit")).toContainText("Millimetres");
  await expect(page.getByTestId("import-target-insert")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByTestId("import-target-new")).toHaveAttribute("aria-checked", "true");
  // The component of the exported part is the one assembly of the file: it becomes the new document itself, with its name.
  await expect(page.getByTestId("import-layout-keep")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("import-component")).toHaveCount(1);
  await expect(page.getByTestId("import-report-foot")).toContainText("Nothing was repaired");
  await runImport(page);
  await expect(page.getByTestId("save-discard")).toHaveCount(0);
  await expect.poll(async () => (await imported(page)).steps.map((s) => s.type), { timeout: 60_000 }).toEqual(["cadImport"]);
  const opens = (await files.calls()).filter((c) => c.kind === "open");
  expect(opens.at(-1)!.extensions).toEqual(expect.arrayContaining(["hcube", "step", "stp", "iges", "igs", "3mf", "stl", "obj"]));
  const fromStep = await imported(page);
  expect(fromStep.steps[0]!.name).toBe("Part-CAD");
  expect(fromStep.bodies.map((b) => b.name).sort()).toEqual(["Cube", "Post"]);
  await expectVolumes(page, 1e-6);
  const facts = await readDocument(page);
  expect(facts.dirty).toBe(true);
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");

  // Saved as a project, the base step keeps its shapes: with the source file gone, the project opens with both solids.
  const project = files.path("imported.hcube");
  await files.answerSave(project);
  await page.keyboard.press("Control+Shift+s");
  await expect(page.getByTestId("document-name")).toHaveText("imported.hcube", { timeout: 60_000 });
  rmSync(step);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await dropChanges(page);
  await expect.poll(async () => (await imported(page)).steps).toEqual([]);
  await openFile(page, files, project);
  await expect(page.getByTestId("document-name")).toHaveText("imported.hcube", { timeout: 60_000 });
  expect((await imported(page)).steps.map((s) => s.type)).toEqual(["cadImport"]);
  await expectVolumes(page, 1e-6);

  // 3MF: one mesh step per object, in one group, the bodies named as in the file; the volumes are those of the triangle meshes.
  await openAsImport(page, files, threeMf);
  await expect.poll(async () => (await imported(page)).steps.map((s) => s.type), { timeout: 60_000 }).toEqual(["meshImport", "meshImport"]);
  const from3mf = await imported(page);
  expect(from3mf.groups).toBe(1);
  expect(from3mf.bodies.map((b) => b.name).sort()).toEqual(["Cube", "Post"]);
  await expectVolumes(page, 0.01);
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
});

test("a STEP file in inches: the dialog names the unit and the factor, the size is the real one in millimetres, and the body is 25.4 times as big", async ({ app, files }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "en", scale: 1 });
  const step = await exportAs(page, files, "step", "Part-inch.step");
  const inch = inInches(step);
  await openImport(page, files, inch);
  await expect(page.getByTestId("import-unit")).toContainText("Inches");
  await expect(page.getByTestId("import-unit")).toContainText("times 25.4");
  await expect(page.getByTestId("import-unit")).toContainText("read from the file");
  // Nothing to choose: the file names its unit, so the engine converted it. The size is the real one in millimetres, the file's own numbers are shown beside it.
  await expect(page.getByTestId("import-unit-mm")).toHaveCount(0);
  await expect(page.getByTestId("import-unit")).toContainText("in the file: 80 × 20 × 30 Inches");
  await expect(page.getByTestId("import-size")).toContainText("2,032 × 508 × 762 mm");
  await page.getByTestId("import-target-insert").click();
  await runImport(page);
  await expect.poll(async () => (await imported(page)).steps.map((s) => s.type), { timeout: 60_000 }).toEqual(["box", "cylinder", "sketch", "cadImport"]);
  // The imported cube is 20 inches long: the model builds it a moment after the step is in the timeline.
  await expect.poll(async () => Math.max(...(await readDocument(page)).volumes), { timeout: 60_000 }).toBeGreaterThan(CUBE * 25.4 ** 3 * 0.99);
});

test("an STL file without a unit: millimetres are suggested with the size, the choice changes the size and the body that comes in", async ({ app, files }) => {
  test.setTimeout(120_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "en", scale: 1 });
  const stl = files.path("Bracket.stl");
  writeFileSync(stl, stlBinary(boxTriangles([0, 0, 0], [20, 30, 40])));
  await openImport(page, files, stl);
  await expect(page.getByTestId("import-format")).toContainText("STL");
  await expect(page.getByTestId("import-unit-note")).toContainText("Assumed: Millimetres");
  await expect(page.getByTestId("import-size")).toContainText("20 × 30 × 40 mm");
  // The open scene is not empty: the file goes into it.
  await expect(page.getByTestId("import-target-insert")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("import-report")).toContainText("no unit");
  await page.getByTestId("import-unit-cm").click();
  await expect(page.getByTestId("import-size")).toContainText("200 × 300 × 400 mm");
  await expect(page.getByTestId("import-unit-note")).toContainText("Chosen: Centimetres");
  await runImport(page);
  await expect.poll(async () => (await imported(page)).steps.map((s) => s.type), { timeout: 60_000 }).toEqual(["box", "cylinder", "sketch", "meshImport"]);
  const step = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { type: string; unit?: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.at(-1));
  expect(step).toMatchObject({ type: "meshImport", unit: "cm" });
  // One undo step: the scene is as before.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await imported(page)).steps.map((s) => s.type)).toEqual(["box", "cylinder", "sketch"]);
});

test("a file with the wrong extension is read as what it is, with a hint, and a file that cannot be read is refused in the dialog with HC-FILE-009", async ({ app, files }) => {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "en", scale: 1 });
  const wrong = files.path("Bracket-as-step.step");
  writeFileSync(wrong, stlBinary(boxTriangles([0, 0, 0], [20, 30, 40])));
  await openImport(page, files, wrong);
  await expect(page.getByTestId("import-format")).toContainText("STL");
  await expect(page.getByTestId("import-mismatch")).toContainText(".step");
  await expect(page.getByTestId("import-run")).toBeEnabled();
  await page.getByTestId("import-cancel").click();
  await expect(importDialog(page)).toHaveCount(0);

  const fake = files.path("not-really.step");
  writeFileSync(fake, "This is a text file, not a STEP file.\n");
  await openImport(page, files, fake);
  await expect(page.getByTestId("import-error")).toContainText("HC-FILE-009");
  await expect(page.getByTestId("import-run")).toBeDisabled();
  await expect(page.getByTestId("import-content")).toHaveCount(0);
  // The same file with another file chosen in the dialog: the dialog reads it and goes on.
  const good = files.path("Bracket.stl");
  writeFileSync(good, stlBinary(boxTriangles([0, 0, 0], [20, 30, 40])));
  await files.answerOpen(good);
  await page.getByTestId("import-other-file").click();
  await expect(page.getByTestId("import-content")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-error")).toHaveCount(0);
  await page.getByTestId("import-cancel").click();
  // Nothing changed: the scene is still there.
  expect((await imported(page)).steps.map((s) => s.type)).toEqual(["box", "cylinder", "sketch"]);
});

test("Datei → Importieren… and a file dropped on the window open the same dialog", async ({ app, files }) => {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "en", scale: 1 });
  const stl = files.path("Dropped.stl");
  writeFileSync(stl, stlBinary(boxTriangles([0, 0, 0], [20, 30, 40])));
  await page.getByTestId("file-menu-button").click();
  const entries = await page.getByRole("menuitem").allInnerTexts();
  const at = entries.findIndex((t) => /Import/.test(t));
  expect(at).toBeGreaterThan(-1);
  expect(entries[at + 1]).toMatch(/Export/);
  await page.keyboard.press("Escape");
  // A file dropped on the window: the dialog opens with it, nothing is read from the disc by the page itself.
  const data = readFileSync(stl).toString("base64");
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "Dropped.stl"));
    for (const type of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, data);
  await expect(importDialog(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("import-file-name")).toHaveText("Dropped.stl");
  await expect(page.getByTestId("import-content")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("import-cancel").click();
  await expect(importDialog(page)).toHaveCount(0);
});
